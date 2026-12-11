/* Seagrass Mapping Survey — standalone offline web app.
   Questions follow Field Survey Version 4. Every answer is saved
   immediately to this device (IndexedDB); the Data & export screen produces
   files for the research team. */

import {
  APP_VERSION, FOCUS_AREAS, BENEFIT_GROUPS, GOODS, OCCUPATIONS, FAMILIARITY_CHOICES,
  MAP_CHOICES, LOSS_MAP_CHOICES, CONFIDENCE_CHOICES, GOODS_USES, FREQUENCY_CHOICES,
  AFFECTED_CHOICES, GENDER_CHOICES, EDUCATION_CHOICES, AGE_CHOICES,
  RATED_BENEFITS, AWARENESS_SCALE, IMPORTANCE_SCALE, COMMUNITY_YEARS_CHOICES,
  HOUSEHOLD_INCOME_CHOICES, HOUSEHOLD_EXPENSE_CHOICES, ALTERNATIVE_INCOME_CHOICES,
  CONCERN_CHOICES, EXCLUSIVE_CONCERNS, LOSS_STATUS_CHOICES, LOSS_TIME_CHOICES,
  EASE_CHOICES, ASSISTANCE_CHOICES, SECTIONS, PHOTOS,
} from "./config.js";
import {
  openDb, getParticipant, listParticipants, putParticipant, getMeta, setMeta,
  requestPersistence,
} from "./db.js";
import { createBenefitMap } from "./map.js";
import { buildExportFiles, deliverFiles, mappedBenefits, validRanking } from "./export.js";
import { translate } from "./i18n.js";

const main = document.getElementById("main");
const nav = document.getElementById("section-nav");
const headerInfo = document.getElementById("header-info");
const saveIndicator = document.getElementById("save-indicator");
const banners = document.getElementById("banners");
const dataButton = document.getElementById("data-button");
const languageButton = document.getElementById("language-toggle");
const footer = document.getElementById("app-footer");

let language = "en";
const t = text => translate(String(text), language);
const tf = (text, values) => t(text).replace(/\{(\w+)\}/g, (_, key) => values[key] ?? "");
let record = null;
let deviceName = "";
let lastExportAt = null;
let showingData = false;
let exportMessage = ""; // Survives the Data screen re-rendering after an export.
let hexes = null;
let seagrassExtent = null;
let activeMap = null;
let writeChain = Promise.resolve();

// ---------- small DOM helpers ----------

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") el.className = value;
    else if (key === "text") el.textContent = t(value);
    else if (["alt", "title", "aria-label", "placeholder"].includes(key)) el.setAttribute(key, t(value));
    else if (key.startsWith("on")) el[key.toLowerCase()] = value;
    else if (key in el && typeof value !== "string") el[key] = value;
    else el.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(t(String(child))));
  }
  return el;
}

let idCounter = 0;
const uid = prefix => `${prefix}-${++idCounter}`;

function card(title, ...children) {
  return h("section", { class: "card" }, title ? h("h2", { text: title }) : null, ...children);
}

function caption(text) { return h("p", { class: "caption", text }); }
function info(text) { return h("div", { class: "info", text }); }

function button(label, onClick, kind = "") {
  return h("button", { type: "button", class: `btn ${kind}`.trim(), onClick, text: label,
    "data-original-label": label });
}

/** Radio list with a "Clear answer" link (all questions are optional). */
function radios(name, choices, value, onChange, label = "Select one (optional)") {
  const group = uid(name);
  const field = h("fieldset", { class: "choices" }, h("legend", { text: label }));
  for (const choice of choices) {
    const id = uid(name);
    field.append(h("label", { class: "choice", for: id },
      h("input", {
        type: "radio", name: group, id, value: choice, checked: value === choice,
        onChange: () => onChange(choice),
      }),
      h("span", { text: choice })));
  }
  if (value) field.append(h("button", {
    type: "button", class: "link", text: "Clear answer", onClick: () => onChange(null),
  }));
  return field;
}

function select(label, choices, value, onChange, placeholder = "Select one (optional)") {
  const id = uid("select");
  const el = h("select", { id, onChange: () => onChange(el.value || null) },
    h("option", { value: "", text: placeholder }),
    choices.map(choice => h("option", { value: choice, text: choice, selected: choice === value })));
  return h("div", { class: "field" }, h("label", { for: id, text: label }), el);
}

function textInput(label, value, onInput, multiline = false) {
  const id = uid("text");
  const el = h(multiline ? "textarea" : "input", {
    id, maxlength: multiline ? "5000" : "1000",
    ...(multiline ? {} : { type: "text" }),
  });
  el.value = value || "";
  el.addEventListener("input", () => onInput(el.value));
  return h("div", { class: "field" }, h("label", { for: id, text: label }), el);
}

function ratingQuestion(benefits, scale, values, key) {
  return h("div", { class: "rating-list" }, benefits.map(benefit => {
    const id = uid(key);
    const control = h("select", { id, onChange: event => {
      const next = { ...(record.answers[key] || {}) };
      if (event.target.value) next[benefit] = Number(event.target.value);
      else delete next[benefit];
      answer(key, next, { rerender: false });
    } },
    h("option", { value: "", text: "Select one (optional)" }),
    scale.map((label, index) => h("option", {
      value: String(index + 1), selected: values?.[benefit] === index + 1,
    }, String(index + 1), " = ", label)));
    return h("div", { class: "rating-item" }, h("label", { for: id, text: benefit }), control);
  }));
}

// ---------- participant records ----------

function newParticipantId() {
  const hex = crypto.getRandomValues(new Uint8Array(4));
  return "P-" + Array.from(hex, b => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

function blankRecord(id) {
  return {
    participant_id: id,
    device_name: deviceName,
    created_at: new Date().toISOString(),
    updated_at: null,
    completed_at: null,
    section: "Introduction",
    answers: { good_use: {}, rank: [], main_concerns: [], awareness_ratings: {}, importance_ratings: {} },
    map: { selected: [], notes: "", other_benefit_text: "", other_benefit_texts: {}, saved_at: null },
    loss_map: { selected: [], notes: "", saved_at: null },
    stored: false,
  };
}

/** True once anything has been answered, so untouched new participants are not stored. */
function hasContent(r) {
  const answered = Object.values(r.answers).some(value =>
    Array.isArray(value) ? value.length > 0
      : value && typeof value === "object" ? Object.keys(value).length > 0
        : value !== null && value !== undefined && value !== "");
  return answered || r.map.selected.length > 0 || Boolean(r.map.notes) ||
    (r.loss_map?.selected.length || 0) > 0 || Boolean(r.loss_map?.notes);
}

/** Save the current participant. Writes are queued so they land in order. */
function save() {
  if (!record.stored && !hasContent(record)) return Promise.resolve();
  record.updated_at = new Date().toISOString();
  record.device_name = deviceName;
  record.stored = true;
  const snapshot = JSON.parse(JSON.stringify(record));
  setSaveIndicator("saving");
  writeChain = writeChain.catch(() => {}).then(() => putParticipant(snapshot));
  const thisWrite = writeChain;
  thisWrite.then(
    () => { if (thisWrite === writeChain) setSaveIndicator("saved"); updateDataBadge(); },
    error => setSaveIndicator("error", error),
  );
  return thisWrite;
}

function setSaveIndicator(state, error) {
  saveIndicator.className = "save-indicator " + state;
  saveIndicator.textContent = state === "saving" ? t("Saving…")
    : state === "saved" ? t("Saved on this device ✓")
      : tf("NOT SAVED — {error}", { error: error && error.message ? error.message : t("storage error") });
  if (state === "error") {
    showBanner("error", "Answers could not be saved on this device. Do not continue; " +
      "export existing data and contact the research team.", "save-error");
  }
}

function answer(key, value, { rerender = true } = {}) {
  record.answers[key] = value;
  save();
  if (rerender) render();
}

// ---------- banners ----------

function localizeMessage(message) {
  for (const prefix of ["Could not read saved data: ", "Offline mode could not be set up: ",
    "The survey could not start: ", "Could not save language preference: "]) {
    if (message.startsWith(prefix)) return tf(prefix + "{error}", { error: message.slice(prefix.length) });
  }
  return t(message);
}

function showBanner(kind, message, key, actions = [], dismissible = true) {
  if (key && banners.querySelector(`[data-key="${key}"]`)) return;
  const banner = h("div", { class: `banner ${kind}`, "data-key": key || "", "data-message": message },
    h("span", { text: localizeMessage(message) }), ...actions,
    dismissible ? h("button", { type: "button", class: "link", text: "Dismiss", onClick: () => banner.remove() }) : null);
  banners.append(banner);
}

function syncDeviceNameBanner() {
  const banner = banners.querySelector('[data-key="device-name"]');
  if (deviceName) {
    banner?.remove();
  } else if (!banner) {
    showBanner("warn", "Name this device using the format [username-location] so exported data shows where it came from.",
      "device-name", [button("Set device name", () => {
        showingData = true;
        render();
        window.scrollTo(0, 0);
      }, "primary small")], false);
  }
}

function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
}

// ---------- sections ----------

function navigate(section) {
  record.section = section;
  showingData = false;
  save();
  render();
  window.scrollTo(0, 0);
}

function renderNav() {
  document.documentElement.lang = language;
  document.title = t("Seagrass Mapping Survey");
  document.querySelector(".brand strong").textContent = t("Seagrass Mapping Survey");
  languageButton.setAttribute("aria-label", language === "en" ? "Switch to Bahasa Indonesia" : "Ganti ke bahasa Inggris");
  languageButton.replaceChildren(
    h("span", { class: language === "en" ? "active-lang" : "", text: "EN" }),
    document.createTextNode(" / "),
    h("span", { class: language === "id" ? "active-lang" : "", text: "ID" }));
  footer.textContent = t("All questions are optional. Responses are anonymous and stored only on this device until exported.");
  dataButton.textContent = t("Data & export");
  dataButton.setAttribute("aria-label", dataButton.dataset.count
    ? tf("Data and export, {count} participants not yet exported", { count: dataButton.dataset.count })
    : t("Data and export"));
  nav.setAttribute("aria-label", t("Survey sections"));
  nav.replaceChildren(...SECTIONS.map(section => h("button", {
    type: "button",
    class: "nav-btn" + (!showingData && record.section === section ? " active" : ""),
    "aria-current": !showingData && record.section === section ? "page" : null,
    disabled: !record.answers.consent_started_at && section !== "Introduction",
    text: section,
    onClick: () => navigate(section),
  })));
  headerInfo.textContent = tf("Participant {participant_id}", { participant_id: record.participant_id }) +
    (deviceName ? ` · ${deviceName}` : "");
  dataButton.classList.toggle("active", showingData);
}

function renderIntroduction() {
  const parts = [
    h("h1", { text: "Field Survey: Seagrass Areas and Community Benefit" }),
    h("p", { text: "Your knowledge of coastal areas matters. We invite you to share your perspectives on seagrass habitats through this online mapping tool. We will ask you about the benefits and uses of seagrass, the challenges these ecosystems face in Indonesia, and which areas you think are most important to protect or restore." }),
    h("p", { text: "By participating, you will contribute to projects that aim to improve coastal management, conservation and restoration. Your insights help ensure local community voices are represented alongside those of practitioners and decision-makers. Your answers are private and will only be seen by the University of Michigan research team. Any comments shared publicly will be anonymized so no one can identify you." }),
    card("Risks and Benefits", h("p", { text: "Your answers are anonymous, which means no one will know which answers belong to you. There are no known risks to taking part in this survey." })),
    card("Participants’ Rights", h("p", { text: "Taking part in this survey is completely voluntary. By starting the survey, you agree to participate. You can stop at any time. We may share the results of this study at professional meetings, in scientific papers, or with other researchers for future studies, but your answers will always stay anonymous." })),
    card("Contact Information", h("p", {}, "If you have any questions or concerns about this study, please contact Derek Van Berkel at ", h("a", { href: "mailto:dbvanber@umich.edu", text: "dbvanber@umich.edu" }), ".")),
    button("Begin survey →", () => {
      if (!record.answers.consent_started_at) record.answers.consent_started_at = new Date().toISOString();
      navigate("Initial questions");
    }, "primary"),
  ];
  return parts;
}

function renderInitialQuestions() {
  const a = record.answers;
  const parts = [h("h1", { text: "Initial questions" })];
  const needsExplanation = a.familiarity && a.familiarity !== FAMILIARITY_CHOICES[0];
  parts.push(card("1. How familiar are you with seagrass?",
    radios("familiarity", FAMILIARITY_CHOICES, a.familiarity, v => answer("familiarity", v)),
    needsExplanation ? info("Seagrass is a flowering plant rooted in shallow coastal waters. Unlike seaweed, it has roots, leaves, and flowers. Seagrass can form underwater meadows that provide habitat for fish and other marine animals.") : null,
    needsExplanation ? h("div", { class: "photos" }, PHOTOS.map(photo => h("figure", {},
      h("img", { src: photo.src, alt: photo.caption, loading: "lazy" }),
      h("figcaption", { text: photo.caption })))) : null,
    needsExplanation ? caption("These photos show seagrass examples from elsewhere in Indonesia. Replace them with verified Riau Islands seagrass plants and meadow photos before field deployment.") : null));

  parts.push(card("2. How aware were you that seagrass habitats provide the following benefits?",
    caption("Select one answer for each benefit. 1 = not at all aware; 5 = extremely aware."),
    ratingQuestion(RATED_BENEFITS, AWARENESS_SCALE, a.awareness_ratings, "awareness_ratings")));
  parts.push(card("3. How important do you believe the following benefits of seagrass habitats are for your community and environment?",
    caption("Select one answer for each benefit. 1 = not at all important; 5 = extremely important."),
    ratingQuestion(RATED_BENEFITS, IMPORTANCE_SCALE, a.importance_ratings, "importance_ratings")));
  parts.push(card("4. Do you utilize any seagrass areas or receive any benefits from them?",
    radios("benefits", ["Yes", "No"], a.benefits, v => answer("benefits", v)),
    a.benefits === "No" ? info("Section 2 (Ecosystem benefits) will be skipped. The other sections remain available.") : null));
  parts.push(button("Continue to Section 1 →", () => navigate("Sociodemographic information"), "primary"));
  return parts;
}

function renderSociodemographic() {
  const a = record.answers;
  return [
    h("h1", { text: "Section 1: Sociodemographic Information" }),
    card("1. What is your main occupation or livelihood?",
      radios("occupation", OCCUPATIONS, a.occupation, v => answer("occupation", v)),
      a.occupation === "Other" ? textInput("Other occupation (optional)", a.occupation_other,
        v => answer("occupation_other", v, { rerender: false })) : null),
    card("2. How do you define your gender?",
      radios("gender", GENDER_CHOICES, a.gender, v => answer("gender", v))),
    card("3. What is the highest level of education you have completed?",
      radios("education", EDUCATION_CHOICES, a.education, v => answer("education", v)),
      a.education === "Other" ? textInput("Other education (optional)", a.education_other,
        v => answer("education_other", v, { rerender: false })) : null),
    card("4. What is your age group?",
      radios("age", AGE_CHOICES, a.age_group, v => answer("age_group", v))),
    card("5. How long have you lived in this coastal community?",
      radios("community_years", COMMUNITY_YEARS_CHOICES, a.years_in_community,
        v => answer("years_in_community", v))),
    button(a.benefits === "No" ? "Continue to Section 3 →" : "Continue to Section 2 →",
      () => navigate(a.benefits === "No" ? "Changes in seagrass areas" : "Ecosystem benefits"), "primary"),
  ];
}

function renderBenefits() {
  const a = record.answers;
  const parts = [h("h1", { text: "Section 2: Ecosystem Benefit" })];
  if (a.benefits === "No") {
    parts.push(info("You answered No to the benefits question. Section 2 is skipped."),
      button("Continue to Section 3 →", () => navigate("Changes in seagrass areas"), "primary"));
    return parts;
  }
  parts.push(card("1. What benefits do you receive from seagrass areas, and where?",
    h("p", { text: "Choose one benefit, then click all grid cells connected to it. Your selections save automatically; choose another benefit and repeat." }),
    caption("Select multiple cells for each benefit if needed. The same cell may provide several benefits. Reuse previously selected locations when appropriate. Review or edit your selections before finishing."),
    select("Mapping participation", MAP_CHOICES, a.map_status || MAP_CHOICES[0],
      v => answer("map_status", v || MAP_CHOICES[0]), "Choose an option")));
  const mapStatus = a.map_status || MAP_CHOICES[0];
  if (mapStatus === MAP_CHOICES[0]) {
    const mapRoot = h("div", { class: "pgis-root" });
    parts.push(mapRoot, h("div", { class: "after-map" },
      button("Done mapping → Continue with questions", () => {
        render();
        requestAnimationFrame(() => document.getElementById("benefit-followup")?.scrollIntoView({ block: "start" }));
      }, "primary")));
    queueMicrotask(() => {
      activeMap = createBenefitMap(mapRoot, {
        mode: "benefits", benefitGroups: BENEFIT_GROUPS, focusAreas: FOCUS_AREAS,
        hexes, seagrassExtent, snapshot: record.map, translate: t,
        onChange: snapshot => {
          record.map = { ...snapshot, saved_at: new Date().toISOString() };
          return save();
        },
      });
    });
  } else {
    parts.push(info(tf("Mapping skipped: {status}.", { status: t(mapStatus) })));
  }
  parts.push(h("h2", { id: "benefit-followup", class: "subtitle", text: "Follow-up questions" }));
  const currentGrid = new Set(hexes.features.map(feature => feature.properties.hex_id));
  const mapped = mapStatus === MAP_CHOICES[0] &&
    record.map.selected.some(item => currentGrid.has(item.hex_id));
  const selectedBenefits = mapped ? mappedBenefits(record, currentGrid) : [];
  const selectedGoods = GOODS.filter(g => selectedBenefits.includes(g));
  if (mapped) {
    parts.push(card("2. How confident are you about the locations you marked?",
      radios("confidence", CONFIDENCE_CHOICES, a.location_confidence, v => answer("location_confidence", v))));
  }
  if (selectedGoods.length) {
    const uses = a.good_use || (a.good_use = {});
    parts.push(card("3. How do you use the goods you collect from seagrass areas?",
      caption("Answer for each item you mapped in Question 1."),
      selectedGoods.map(good => {
        const entry = uses[good] || {};
        const updateUse = (field, val, rerender) => {
          uses[good] = { ...uses[good], [field]: val };
          answer("good_use", uses, { rerender });
        };
        return h("div", { class: "subfield" },
          select(good, GOODS_USES, entry.use, v => updateUse("use", v, true)),
          entry.use === "Other" ? textInput(tf("Other use of {good} (optional)", { good: t(good).toLowerCase() }), entry.other,
            v => updateUse("other", v, false)) : null);
      })));
  }
  if (selectedBenefits.length) {
    const ranked = validRanking(record, currentGrid);
    if (JSON.stringify(ranked) !== JSON.stringify(a.rank || [])) {
      a.rank = ranked;
      save();
    }
    const setRank = (index, value) => {
      const next = ranked.slice();
      if (!value) next.splice(index);
      else {
        next[index] = value;
        for (let i = next.length - 1; i > index; i--) if (next[i] === value) next.splice(i, 1);
      }
      answer("rank", next);
    };
    const ranks = [];
    for (let i = 0; i < 3; i++) {
      const options = selectedBenefits.filter(b => !ranked.slice(0, i).includes(b));
      if (i > ranked.length || !options.length) break;
      ranks.push(select(["1st — Most important", "2nd — Next most important", "3rd — Third most important"][i],
        options, ranked[i], v => setRank(i, v)));
    }
    parts.push(card("4. Which benefits matter most to you?",
      caption("Choose up to three benefits from those you mapped in Question 1."), ranks));
  }
  parts.push(card("5. How often have you received or experienced the most frequent benefits you selected on the map?",
    radios("frequency", FREQUENCY_CHOICES, a.benefit_frequency, v => answer("benefit_frequency", v))));
  parts.push(card("6. If the seagrass areas you marked were lost or damaged, which part of your life would be most affected?",
    radios("affected", AFFECTED_CHOICES, a.affected_life, v => answer("affected_life", v)),
    a.affected_life === "Other" ? textInput("Other impact (optional)", a.affected_life_other,
      v => answer("affected_life_other", v, { rerender: false })) : null));
  parts.push(card("7. How much of your household's income comes from activities in seagrass areas?",
    radios("income_share", HOUSEHOLD_INCOME_CHOICES, a.income_share,
      v => answer("income_share", v))));
  parts.push(card("8. How much does collecting goods from seagrass areas help reduce your household expenses?",
    radios("expense_reduction", HOUSEHOLD_EXPENSE_CHOICES, a.expense_reduction,
      v => answer("expense_reduction", v))));
  parts.push(card("9. If you could no longer earn income from activities in seagrass areas, how difficult would it be to find another source of income?",
    radios("alternative_income", ALTERNATIVE_INCOME_CHOICES, a.alternative_income_difficulty,
      v => answer("alternative_income_difficulty", v))));
  const concerns = a.main_concerns || [];
  const toggleConcern = (choice, checked) => {
    let next;
    if (!checked) next = concerns.filter(c => c !== choice);
    else if (EXCLUSIVE_CONCERNS.includes(choice)) next = [choice];
    else next = [...concerns.filter(c => !EXCLUSIVE_CONCERNS.includes(c)), choice];
    answer("main_concerns", CONCERN_CHOICES.filter(c => next.includes(c)));
  };
  parts.push(card("10. Which potential impacts of seagrass decline concern you the most?",
    caption("Select all that apply. ‘No concern’ and ‘Unsure’ cannot be combined with other responses."),
    h("fieldset", { class: "choices" }, h("legend", { text: "Select all that apply (optional)" }),
      CONCERN_CHOICES.map(choice => {
        const id = uid("concern");
        return h("label", { class: "choice", for: id },
          h("input", { type: "checkbox", id, checked: concerns.includes(choice),
            onChange: e => toggleConcern(choice, e.target.checked) }),
          h("span", { text: choice }));
      })),
    concerns.includes("Other") ? textInput("Other concern (optional)", a.main_concerns_other,
      v => answer("main_concerns_other", v, { rerender: false })) : null));
  parts.push(card("11. What other potential impacts of seagrass decline concern you the most?",
    textInput("Your response (optional)", a.decline_impacts_text,
      v => answer("decline_impacts_text", v, { rerender: false }), true)));
  parts.push(card("12. Can you elaborate how seagrass areas are important to you or your community?",
    textInput("Your response (optional)", a.importance_text,
      v => answer("importance_text", v, { rerender: false }), true)));
  parts.push(card("13. How has the way people in your community use seagrass areas changed over time?",
    textInput("Your response (optional)", a.community_change_text,
      v => answer("community_change_text", v, { rerender: false }), true)));
  parts.push(button("Continue to Section 3 →", () => navigate("Changes in seagrass areas"), "primary"));
  return parts;
}

function renderChanges() {
  const a = record.answers;
  const parts = [h("h1", { text: "Section 3: Changes in Seagrass Areas" })];
  parts.push(card("1. Do you notice any areas where seagrass used to grow but is no longer present?",
    radios("loss", LOSS_STATUS_CHOICES, a.loss_observed, v => answer("loss_observed", v))));
  if (a.loss_observed === "Yes") {
    const lossStatus = a.loss_map_status || LOSS_MAP_CHOICES[0];
    parts.push(card("2. Where are these areas located?",
      h("p", { text: "Please mark the locations on the PPGIS map where you remember seagrass growing in the past but no longer see it today." }),
      caption("Select all grid cells where you believe seagrass has disappeared. You may select multiple locations, and review or change your selections."),
      select("Mapping participation", LOSS_MAP_CHOICES, lossStatus,
        v => answer("loss_map_status", v || LOSS_MAP_CHOICES[0]), "Choose an option")));
    if (lossStatus === LOSS_MAP_CHOICES[0]) {
      const mapRoot = h("div", { class: "pgis-root" });
      parts.push(mapRoot);
      queueMicrotask(() => {
        activeMap = createBenefitMap(mapRoot, {
          mode: "loss", benefitGroups: { "Seagrass loss": ["Seagrass no longer present"] },
          focusAreas: FOCUS_AREAS, hexes, seagrassExtent, snapshot: record.loss_map, translate: t,
          onChange: snapshot => {
            record.loss_map = { ...snapshot, saved_at: new Date().toISOString() };
            return save();
          },
        });
      });
    } else {
      parts.push(info(tf("Mapping skipped: {status}.", { status: t(lossStatus) })));
    }
    parts.push(card("3. Approximately when did you last see seagrass in these areas?",
      radios("loss_time", LOSS_TIME_CHOICES, a.last_seagrass_seen,
        v => answer("last_seagrass_seen", v))));
  } else if (a.loss_observed === "No" || a.loss_observed === "Not sure") {
    parts.push(info("The remaining questions in Section 3 are skipped."));
  }
  parts.push(button("Continue to Section 4 →", () => navigate("Tool accessibility"), "primary"));
  return parts;
}

function renderAccessibility() {
  const a = record.answers;
  const parts = [
    h("h1", { text: "Section 4: Tool’s Accessibility" }),
    card("1. How easy or difficult was it to use the map?",
      radios("map_ease", EASE_CHOICES, a.map_ease, v => answer("map_ease", v))),
    card("2. Did you need assistance to complete the PPGIS mapping activity?",
      radios("mapping_assistance", ASSISTANCE_CHOICES, a.mapping_assistance,
        v => answer("mapping_assistance", v))),
    card("3. Did you experience any difficulties using the map, or do you have suggestions for improving it?",
      textInput("Your response (optional)", a.mapping_feedback,
        v => answer("mapping_feedback", v, { rerender: false }), true)),
  ];
  if (record.completed_at) {
    parts.push(h("div", { class: "success", text: "Thank you. Your responses have been saved on this device." }),
      button("Start a new participant", startNewParticipant, "primary"));
  } else {
    parts.push(button("Finish survey", finishParticipant, "primary"));
  }
  return parts;
}

async function finishParticipant() {
  record.completed_at = new Date().toISOString();
  record.stored = true;
  await save();
  render();
}

async function startNewParticipant() {
  await writeChain.catch(() => {});
  record = blankRecord(newParticipantId());
  await setMeta("current_participant_id", record.participant_id);
  showingData = false;
  render();
  window.scrollTo(0, 0);
}

// ---------- data & export screen ----------

async function unexportedCount(records) {
  return records.filter(r => !lastExportAt || (r.updated_at && r.updated_at > lastExportAt)).length;
}

async function updateDataBadge() {
  try {
    const count = await unexportedCount(await listParticipants());
    dataButton.dataset.count = count ? String(count) : "";
    dataButton.setAttribute("aria-label", count
      ? tf("Data and export, {count} participants not yet exported", { count }) : t("Data and export"));
  } catch (_) { /* Badge is informational only. */ }
}

async function offlineReady() {
  if (!("caches" in window) || !navigator.serviceWorker || !navigator.serviceWorker.controller) {
    return false;
  }
  const needed = ["index.html", "js/app.js", "js/i18n.js", "js/map.js", "vendor/leaflet/leaflet.js",
    "data/hexes.geojson"];
  if (seagrassExtent) needed.push("data/seagrass_extent.geojson");
  const hits = await Promise.all(needed.map(path => caches.match(new URL(path, document.baseURI).href)));
  return hits.every(Boolean);
}

async function renderData() {
  const records = (await listParticipants())
    .sort((x, y) => (y.updated_at || "").localeCompare(x.updated_at || ""));
  const completed = records.filter(r => r.completed_at).length;
  const currentGrid = new Set(hexes.features.map(f => f.properties.hex_id));
  const archivedCells = records.reduce((count, r) => count +
    (r.map?.selected || []).filter(item => !currentGrid.has(item.hex_id)).length +
    (r.loss_map?.selected || []).filter(item => !currentGrid.has(item.hex_id)).length, 0);
  const pending = await unexportedCount(records);
  const persisted = navigator.storage && navigator.storage.persisted
    ? await navigator.storage.persisted().catch(() => false) : false;
  const ready = await offlineReady();
  const status = h("p", { class: "caption export-status", "aria-live": "polite", text: exportMessage });

  const nameField = textInput("Device name (username-location)", deviceName, async value => {
    const nextName = value.trim();
    await setMeta("device_name", nextName);
    deviceName = nextName;
    renderNav();
    syncDeviceNameBanner();
  });

  const exportBtn = button(tf("Export all data ({count} participants)", { count: records.length }), async () => {
    if (!deviceName && !window.confirm(t("This device has no name yet. Export anyway?"))) return;
    // Build files synchronously-ish so the share sheet keeps the tap's permission.
    const files = buildExportFiles(records, hexes, deviceName || "unnamed-device");
    const result = await deliverFiles(files, t("Seagrass survey export"));
    if (result === "cancelled") {
      status.textContent = t("Export cancelled. Nothing was marked as exported.");
      return;
    }
    lastExportAt = new Date().toISOString();
    await setMeta("last_export_at", lastExportAt);
    exportMessage = result === "shared"
      ? "Files shared. Check they arrived (e.g. in Files or on the laptop) before deleting anything."
      : "Downloaded one .zip file with everything. Check your Downloads folder.";
    updateDataBadge();
    renderData();
  }, "primary");
  exportBtn.disabled = records.length === 0;

  main.replaceChildren(
    h("h1", { text: "Data & export" }),
    card("This device",
      nameField,
      h("ul", { class: "facts" },
        h("li", { text: tf("{count} participants saved on this device ({completed} finished).",
          { count: records.length, completed }) }),
        h("li", { class: pending ? "warn" : "", text: pending
          ? tf("{count} participant(s) changed since the last export.", { count: pending })
          : "Everything has been exported." }),
        h("li", { text: tf("Last export: {date}", { date: lastExportAt
          ? new Date(lastExportAt).toLocaleString(language === "id" ? "id-ID" : "en-US") : t("never") }) }),
        h("li", { class: ready ? "" : "warn", text: ready
          ? "Ready for offline use ✓"
          : "Not ready for offline use yet: open this app once while online, then reload." }),
        h("li", { class: isStandalone() ? "" : "warn", text: isStandalone()
          ? "Opened from the Home Screen ✓"
          : "Opened in a browser tab. For field use, add to Home Screen and open it from there." }),
        h("li", { text: persisted ? "Storage protected from automatic clearing ✓"
          : "Storage protection not granted by the browser (data is still saved; export often)." }),
        h("li", { text: tf("App version {version}", { version: APP_VERSION }) }))),
    ...(archivedCells ? [card("Older map locations detected",
      h("p", { text: tf("{count} recorded cells use a former map grid. They cannot be displayed on the current map or exported as current GeoJSON. Their IDs remain in the raw_participants section of the combined JSON export. Keep your original exports to preserve the old coordinates.", { count: archivedCells }) }))] : []),
    card("Export",
      h("p", { text: "Exports all participants: a combined JSON bundle, five CSV tables (including seagrass-loss locations), and two GeoJSON layers. On an iPad, choose Save to Files, AirDrop, or Mail. On a computer, exports download as one ZIP." }),
      exportBtn, status,
      caption("Exporting does not delete anything from this device. Export at the end of every field day.")),
    card("Participants on this device",
      records.length
        ? h("table", { class: "records" },
          h("thead", {}, h("tr", {}, ["ID", "Started", "Last change", "Finished", "Benefit cells", "Loss cells"]
            .map(t => h("th", { text: t })))),
          h("tbody", {}, records.map(r => h("tr", {},
            h("td", { text: r.participant_id + (r.participant_id === record.participant_id ? t(" (current)") : "") }),
            h("td", { text: new Date(r.created_at).toLocaleString(language === "id" ? "id-ID" : "en-US") }),
            h("td", { text: r.updated_at ? new Date(r.updated_at).toLocaleString(language === "id" ? "id-ID" : "en-US") : "" }),
            h("td", { text: r.completed_at ? "Yes" : "No" }),
            h("td", { text: String(r.map?.selected?.length || 0) }),
            h("td", { text: String(r.loss_map?.selected?.length || 0) })))))
        : caption("No participants saved yet.")),
    button("← Back to survey", () => { showingData = false; render(); }),
  );
}

// ---------- render ----------

function render() {
  if (activeMap) { activeMap.destroy(); activeMap = null; }
  const scroll = window.scrollY;
  renderNav();
  if (showingData) {
    renderData().catch(error => showBanner("error", "Could not read saved data: " + error.message));
    return;
  }
  const builders = {
    "Introduction": renderIntroduction,
    "Initial questions": renderInitialQuestions,
    "Sociodemographic information": renderSociodemographic,
    "Ecosystem benefits": renderBenefits,
    "Changes in seagrass areas": renderChanges,
    "Tool accessibility": renderAccessibility,
  };
  main.replaceChildren(...(builders[record.section] || renderIntroduction)());
  window.scrollTo(0, scroll);
}

async function changeLanguage() {
  language = language === "en" ? "id" : "en";
  render();
  updateDataBadge();
  if (saveIndicator.classList.contains("saved")) saveIndicator.textContent = t("Saved on this device ✓");
  if (saveIndicator.classList.contains("saving")) saveIndicator.textContent = t("Saving…");
  for (const banner of banners.children) {
    banner.querySelector("span").textContent = localizeMessage(banner.dataset.message);
    for (const action of banner.querySelectorAll("[data-original-label]")) {
      action.textContent = t(action.dataset.originalLabel);
    }
    const dismissButton = banner.querySelector(".link");
    if (dismissButton) dismissButton.textContent = t("Dismiss");
  }
  try {
    await setMeta("language", language);
  } catch (error) {
    showBanner("warn", "Could not save language preference: " + error.message, "language");
  }
}

// ---------- start-up ----------

async function loadJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Could not load ${path} (${response.status})`);
  return response.json();
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.register("sw.js").catch(error =>
    showBanner("warn", "Offline mode could not be set up: " + error.message, "sw"));
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController) return; // First install, not an update.
    showBanner("info", "A new version of the survey was downloaded. Your saved answers are kept.",
      "update", [button("Reload now", () => window.location.reload(), "primary small")]);
  });
}

async function start() {
  dataButton.onclick = () => { showingData = true; exportMessage = ""; render(); window.scrollTo(0, 0); };
  languageButton.onclick = changeLanguage;
  registerServiceWorker();
  let isFirstVisit = false;
  try {
    await openDb();
    language = (await getMeta("language", "en")) === "id" ? "id" : "en";
    hexes = await loadJson("data/hexes.geojson");
    try {
      seagrassExtent = await loadJson("data/seagrass_extent.geojson");
    } catch (_) {
      seagrassExtent = null;
      showBanner("warn", "Seagrass reference layer is unavailable. You can still use the mapping grid.", "seagrass");
    }
    deviceName = await getMeta("device_name", "");
    lastExportAt = await getMeta("last_export_at", null);
    const currentId = await getMeta("current_participant_id", null);
    isFirstVisit = !currentId;
    record = (currentId && await getParticipant(currentId)) || blankRecord(currentId || newParticipantId());
    // Older saved participant documents have no disappearance layer.
    record.map ||= { selected: [], notes: "", saved_at: null };
    record.loss_map ||= { selected: [], notes: "", saved_at: null };
    record.answers ||= { good_use: {}, rank: [], main_concerns: [] };
    if (!currentId) await setMeta("current_participant_id", record.participant_id);
  } catch (error) {
    main.replaceChildren(h("div", { class: "banner error" },
      localizeMessage("The survey could not start: " + error.message)));
    return;
  }

  if (isFirstVisit && !isStandalone()) {
    showBanner("warn", "For field interviews, add this app to the Home Screen (Share → Add to Home Screen) " +
      "and always open it from there. Answers saved in a browser tab are kept separately.", "standalone");
  }
  syncDeviceNameBanner();
  requestPersistence();
  render();
  updateDataBadge();
}

start();
