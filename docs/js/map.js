/* Leaflet hexagon benefit mapping (adapted from streamlit_app/map_component.js).
   Each cell can hold multiple benefit categories. Every change is passed to
   onChange, which saves it on the device; there is no separate Save button. */

/* global L */

function clone(value) { return JSON.parse(JSON.stringify(value)); }
function emptySelection() { return Object.create(null); }

export function createBenefitMap(root, options) {
  const { benefitGroups, focusAreas, hexes, seagrassExtent, snapshot, onChange } = options;
  const t = options.translate || (text => text);
  const tf = (text, values) => t(text).replace(/\{(\w+)\}/g, (_, key) => values[key] ?? "");
  const lossMode = options.mode === "loss";
  const hasSeagrass = Boolean(seagrassExtent?.features?.length);

  root.innerHTML = `
    <section class="pgis-panel">
      <header class="pgis-top">
        <div class="pgis-heading">
          <strong>${lossMode ? "Mark areas where seagrass has disappeared" : "Choose a benefit, then tap the map"}</strong>
          <span>${lossMode ? "Tap each remembered location; tap again to remove it." : "Tap a cell again to remove the current benefit. Cells can have multiple benefits."}</span>
        </div>
        <div class="pgis-top-buttons">
          <button type="button" data-role="locate" aria-label="Show my current location on the map">Show my location</button>
          <button type="button" data-role="undo">Undo</button>
          <button type="button" data-role="clear">Clear all</button>
        </div>
      </header>
      <div class="pgis-body">
        <aside class="pgis-benefit-panel" aria-label="Benefit selection" ${lossMode ? 'hidden' : ''}>
          <div class="pgis-benefit-tabs" data-role="benefit-tabs"></div>
          <p class="pgis-small">Choose one benefit:</p>
          <div class="pgis-benefit-list" data-role="benefit-list"></div>
          <div class="pgis-other" data-role="other-wrap" hidden>
            <label for="pgis-other-value">Other benefit (optional)</label>
            <input id="pgis-other-value" type="text" maxlength="1000" data-role="other-value"
              placeholder="Describe the benefit" />
          </div>
        </aside>
        <div class="pgis-map-panel">
          <div class="pgis-map-controls">
            <label for="pgis-basemap">Map background</label>
            <select id="pgis-basemap" data-role="basemap">
              <option value="topographic">Topographic map (online)</option>
              <option value="satellite">Satellite imagery (online)</option>
              <option value="offline">Offline plain background</option>
            </select>
            <label for="pgis-region">Study area</label>
            <select id="pgis-region" data-role="region"><option value="">Tanjung Pinang coast</option></select>
            ${hasSeagrass ? '<label class="pgis-layer-toggle"><input type="checkbox" data-role="seagrass-layer" checked /> Seagrass extent</label>' : ''}
          </div>
          <div class="pgis-map" data-role="map" aria-label="Interactive seagrass benefit mapping grid"></div>
          <div class="pgis-location-status" data-role="location-status" role="status" aria-live="polite"></div>
          <div class="pgis-legend"><span class="pgis-legend-dot active"></span> ${lossMode ? "Seagrass no longer present" : "Current benefit"}
            ${lossMode ? "" : '<span class="pgis-legend-dot other"></span> Other mapped benefits'}
            <span class="pgis-legend-dot none"></span> Not marked
            ${hasSeagrass ? '<span class="pgis-legend-dot seagrass"></span> Seagrass extent (reference)' : ''}
          </div>
        </div>
      </div>
      <div class="pgis-bottom">
        <span class="pgis-status" data-role="status" aria-live="polite"></span>
      </div>
      <div class="pgis-notes">
        <label for="pgis-notes">${lossMode ? "Additional notes about places where seagrass disappeared (optional)" : "Additional notes about the places you marked (optional)"}</label>
        <textarea id="pgis-notes" data-role="notes" maxlength="5000"
          placeholder="Anything else you want us to know?"></textarea>
      </div>
    </section>`;

  // Translate only the map's static UI; category names remain canonical in saved data.
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    node.nodeValue = node.nodeValue.replace(/^(\s*)(.*?)(\s*)$/s,
      (_, before, content, after) => before + t(content) + after);
  }
  for (const element of root.querySelectorAll("[aria-label], [placeholder]")) {
    for (const attribute of ["aria-label", "placeholder"]) {
      if (element.hasAttribute(attribute)) element.setAttribute(attribute, t(element.getAttribute(attribute)));
    }
  }

  const $ = selector => root.querySelector(selector);
  const benefitTabs = $('[data-role="benefit-tabs"]');
  const benefitList = $('[data-role="benefit-list"]');
  const status = $('[data-role="status"]');
  const notes = $('[data-role="notes"]');
  const otherWrap = $('[data-role="other-wrap"]');
  const otherValue = $('[data-role="other-value"]');
  const locateBtn = $('[data-role="locate"]');
  const locationStatus = $('[data-role="location-status"]');
  const undoBtn = $('[data-role="undo"]');
  const clearBtn = $('[data-role="clear"]');
  const basemapSelect = $('[data-role="basemap"]');
  const regionSelect = $('[data-role="region"]');
  const seagrassToggle = $('[data-role="seagrass-layer"]');

  const groups = benefitGroups;
  const groupNames = Object.keys(groups);
  const validBenefits = new Set(groupNames.flatMap(name => groups[name]));
  let selected = emptySelection();
  let legacySelections = [];
  let group = groupNames[0];
  let benefit = groups[group][0];
  let saveState = "";
  let saveSequence = 0;
  let otherTexts = {};
  const history = [];
  const layers = new Map();
  const lookup = new Map();
  for (const feature of hexes.features) lookup.set(feature.properties.hex_id, feature);

  const currentSnapshot = () => ({
    selected: [...legacySelections, ...Object.entries(selected).map(([hex_id, response]) => ({
      hex_id, categories: [...response.categories],
    }))],
    notes: notes.value,
    // Separate text entries for both "Other" benefit groups, avoiding ambiguous exports.
    other_benefit_texts: Object.fromEntries(Object.entries(otherTexts).filter(
      ([category, text]) => text && Object.values(selected).some(r => r.categories.includes(category))
    )),
    other_benefit_text: otherValue.value || "",
  });

  const restore = (saved) => {
    selected = emptySelection();
    legacySelections = [];
    if (saved && Array.isArray(saved.selected)) {
      for (const record of saved.selected) {
        if (!lookup.has(record.hex_id)) {
          legacySelections.push(clone(record));
          continue;
        }
        const categories = Array.isArray(record.categories)
          ? [...new Set(record.categories.filter(cat => validBenefits.has(cat)))] : [];
        if (categories.length) selected[record.hex_id] = { categories };
      }
    }
    notes.value = saved && saved.notes ? saved.notes : "";
    otherTexts = { ...(saved && saved.other_benefit_texts ? saved.other_benefit_texts : {}) };
    // Preserve the old "Other" note if an older participant record is opened.
    if (saved && saved.other_benefit_text && !Object.keys(otherTexts).length) {
      otherTexts["Other"] = saved.other_benefit_text;
    }
    otherValue.value = otherTexts[benefit] || "";
  };

  // Save after every change. A sequence number keeps an older, slower save
  // from overwriting the status of a newer one.
  const persist = () => {
    const sequence = ++saveSequence;
    saveState = "Saving…";
    refreshStatus();
    Promise.resolve(onChange(currentSnapshot())).then(
      () => { if (sequence === saveSequence) { saveState = "Saved on this device ✓"; refreshStatus(); } },
      error => {
        if (sequence === saveSequence) {
          saveState = "NOT SAVED: " + (error && error.message ? error.message : error);
          refreshStatus();
        }
      },
    );
  };

  // Fit the complete grid rather than a fixed bounding box so none of the
  // hexagons are cropped on initial load, including on narrow tablet screens.
  const regionBounds = L.geoJSON(hexes).getBounds();
  const fitGrid = () => map.fitBounds(regionBounds, { padding: [30, 30] });
  const map = L.map($('[data-role="map"]'), {
    preferCanvas: true,
    zoomControl: true,
    minZoom: 7,
    maxZoom: 18,
    maxBounds: L.latLngBounds([[0.70, 104.17], [1.16, 104.72]]),
    maxBoundsViscosity: 0.8,
  });
  for (const [selector, label] of [[".leaflet-control-zoom-in", "Zoom in"],
    [".leaflet-control-zoom-out", "Zoom out"]]) {
    const control = root.querySelector(selector);
    if (control) {
      control.setAttribute("title", t(label));
      control.setAttribute("aria-label", t(label));
    }
  }
  fitGrid();
  if (hasSeagrass) {
    map.createPane("seagrassReference").style.zIndex = 350;
    const seagrassLayer = L.geoJSON(seagrassExtent, {
      pane: "seagrassReference",
      interactive: false,
      style: { color: "#08783b", weight: 0.9, fillColor: "#39e75f", fillOpacity: 0.62 },
    }).addTo(map);
    seagrassToggle.onchange = () => {
      if (seagrassToggle.checked) seagrassLayer.addTo(map);
      else map.removeLayer(seagrassLayer);
    };
  }
  const tileSources = {
    topographic: L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}", {
      maxZoom: 18,
      attribution: "Tiles &copy; Esri, HERE, Garmin, FAO, NOAA, USGS, OpenStreetMap contributors, and the GIS User Community",
    }),
    satellite: L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
      maxZoom: 18,
      attribution: "Tiles &copy; Esri, Maxar, Earthstar Geographics, and the GIS User Community",
    }),
  };
  let currentTiles = null;
  const setBackground = choice => {
    if (currentTiles) map.removeLayer(currentTiles);
    currentTiles = tileSources[choice] || null;
    if (currentTiles) currentTiles.addTo(map);
    locationStatus.textContent = !navigator.onLine && choice !== "offline"
      ? t("Offline: online background unavailable. The complete hexagon grid is still visible.")
      : choice === "offline" ? t("Offline plain background: mapping grid only (no basemap tiles).") : "";
  };
  for (const tileLayer of Object.values(tileSources)) {
    tileLayer.on("tileerror", () => {
      if (currentTiles === tileLayer && !locationStatus.dataset.busy) {
        locationStatus.textContent = t("Online map tiles unavailable. The hexagon grid remains available.");
      }
    });
    tileLayer.on("load", () => {
      if (currentTiles === tileLayer && !locationStatus.dataset.busy && navigator.onLine) {
        locationStatus.textContent = "";
      }
    });
  }
  basemapSelect.onchange = () => setBackground(basemapSelect.value);
  setBackground("topographic");
  for (const [name] of Object.entries(focusAreas)) {
    const option = document.createElement("option");
    option.value = name;
    option.textContent = t(name);
    regionSelect.append(option);
  }
  regionSelect.onchange = fitGrid;

  for (const [name, info] of Object.entries(focusAreas)) {
    L.circleMarker(info.center, {
      radius: 4, color: "#1d3340", weight: 2,
      fillColor: "#1d3340", fillOpacity: 1, interactive: false,
    }).bindTooltip(t(name), { permanent: false, direction: "right", className: "pgis-place-label" })
      .addTo(map);
  }

  // Browser geolocation is optional: ask only if the participant presses the
  // button. Coordinates remain in the browser and are NOT added to responses.
  let myLocationMarker = null;
  let myAccuracyCircle = null;
  locateBtn.onclick = () => {
    if (!navigator.geolocation) {
      locationStatus.textContent = t("Location is not available in this browser.");
      return;
    }
    locateBtn.disabled = true;
    locationStatus.dataset.busy = "1";
    locationStatus.textContent = t("Finding your location…");
    const done = message => {
      locationStatus.textContent = message;
      delete locationStatus.dataset.busy;
      locateBtn.disabled = false;
    };
    navigator.geolocation.getCurrentPosition(
      position => {
        const latlng = [position.coords.latitude, position.coords.longitude];
        if (myLocationMarker) map.removeLayer(myLocationMarker);
        if (myAccuracyCircle) map.removeLayer(myAccuracyCircle);
        myLocationMarker = L.circleMarker(latlng, {
          radius: 8,
          color: "#ffffff", weight: 2.5,
          fillColor: "#1675eb", fillOpacity: 1,
          interactive: false,
        }).bindTooltip(t("Your current location")).addTo(map);
        const accuracy = position.coords.accuracy;
        if (Number.isFinite(accuracy) && accuracy > 0) {
          myAccuracyCircle = L.circle(latlng, {
            radius: accuracy,
            color: "#1675eb", weight: 1,
            fillColor: "#1675eb", fillOpacity: 0.12,
            interactive: false,
          }).addTo(map);
        }
        map.setView(latlng, Math.max(map.getZoom(), 12));
        locateBtn.textContent = t("Update my location");
        done(t("Current location shown (approximate)."));
      },
      error => {
        done(error.code === 1
          ? t("Location permission denied. You can still use the map.")
          : error.code === 2
            ? t("Location is currently unavailable (devices without GPS often cannot find it offline).")
            : t("Location request timed out. Try again."));
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    );
  };

  const currentStyle = id => {
    const response = selected[id];
    if (response && response.categories.includes(benefit)) {
      return { color: "#69299b", weight: 2, fillColor: "#a77ce8", fillOpacity: 0.78 };
    }
    if (response) {
      return { color: "#146394", weight: 1.6, fillColor: "#54b1ed", fillOpacity: 0.57 };
    }
    return { color: "#5d7480", weight: 0.8, fillColor: "#ffffff", fillOpacity: 0.07 };
  };

  const refreshStyles = () => layers.forEach((layer, id) => layer.setStyle(currentStyle(id)));
  const countAssignments = () => Object.values(selected)
    .reduce((total, response) => total + response.categories.length, 0);
  const countFor = category => Object.values(selected)
    .filter(response => response.categories.includes(category)).length;

  const updateBenefitControls = () => {
    benefitTabs.replaceChildren();
    groupNames.forEach(name => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "pgis-group-btn" + (name === group ? " active" : "");
      button.setAttribute("aria-pressed", String(name === group));
      button.textContent = t(name === "Goods and livelihoods"
        ? "Goods & livelihoods" : "Personal & community");
      button.onclick = () => {
        group = name;
        benefit = groups[name][0];
        refreshUI();
      };
      benefitTabs.appendChild(button);
    });

    const oldScroll = benefitList.scrollTop;
    benefitList.replaceChildren();
    groups[group].forEach(option => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "pgis-benefit-btn" + (option === benefit ? " active" : "");
      button.setAttribute("aria-pressed", String(option === benefit));
      const label = document.createElement("span");
      label.textContent = t(option);
      const count = document.createElement("small");
      count.className = "pgis-benefit-count";
      count.textContent = String(countFor(option));
      button.append(label, count);
      button.onclick = () => {
        benefit = option;
        refreshUI();
      };
      benefitList.appendChild(button);
    });
    benefitList.scrollTop = oldScroll;
    otherWrap.hidden = lossMode || !benefit.startsWith("Other");
    otherValue.value = otherTexts[benefit] || "";
  };

  function refreshStatus(message = "") {
    const count = Object.keys(selected).length;
    status.textContent = tf("{count} grid cells", { count }) +
      (lossMode ? t(" marked as lost seagrass")
        : ` · ${tf("{count} benefit assignments", { count: countAssignments() })}`) +
      (saveState ? ` · ${saveState.startsWith("NOT SAVED:")
        ? tf("NOT SAVED: {error}", { error: saveState.slice("NOT SAVED: ".length) }) : t(saveState)}` : "") +
      (message ? ` · ${t(message)}` : "");
    status.classList.toggle("error", saveState.startsWith("NOT SAVED"));
  }

  function refreshUI(message = "") {
    updateBenefitControls();
    refreshStatus(message);
    undoBtn.disabled = history.length === 0;
    clearBtn.disabled = Object.keys(selected).length === 0;
    refreshStyles();
  }

  function commitChange(action) {
    const backup = clone(selected);
    action();
    if (JSON.stringify(backup) !== JSON.stringify(selected)) {
      history.push(backup);
      if (history.length > 70) history.shift();
      persist();
    }
    refreshUI();
  }

  function toggleHex(id) {
    commitChange(() => {
      const record = selected[id];
      if (record && record.categories.includes(benefit)) {
        record.categories = record.categories.filter(cat => cat !== benefit);
        if (record.categories.length === 0) delete selected[id];
      } else if (record) {
        record.categories.push(benefit);
      } else {
        selected[id] = { categories: [benefit] };
      }
    });
  }

  // Render as one Leaflet canvas-backed GeoJSON layer for iPad responsiveness.
  L.geoJSON(hexes, {
    style: feature => currentStyle(feature.properties.hex_id),
    onEachFeature: (feature, cell) => {
      const id = feature.properties.hex_id;
      layers.set(id, cell);
      cell.on("click", event => {
        L.DomEvent.stopPropagation(event);
        toggleHex(id);
      });
    },
  }).addTo(map);

  restore(snapshot);
  refreshUI();

  undoBtn.onclick = () => {
    if (!history.length) return;
    selected = history.pop();
    persist();
    refreshUI("Undid last change");
  };
  clearBtn.onclick = () => {
    if (!Object.keys(selected).length) return;
    if (!window.confirm(t(lossMode ? "Clear all marked loss locations?" : "Clear all mapped benefits and selections?"))) return;
    commitChange(() => { selected = emptySelection(); });
  };
  notes.oninput = () => { persist(); refreshStatus(); };
  otherValue.oninput = () => {
    otherTexts[benefit] = otherValue.value;
    persist(); refreshStatus();
  };

  // The map container may get its final size only after layout settles.
  const resizeTimer = setTimeout(() => {
    map.invalidateSize();
    fitGrid();
  }, 20);

  return {
    destroy() { clearTimeout(resizeTimer); map.remove(); root.replaceChildren(); },
  };
}
