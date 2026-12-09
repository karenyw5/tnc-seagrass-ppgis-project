/* Survey display wording and stored canonical choices. Export identifiers are
   intentionally stable, regardless of future language/localization changes. */
export const APP_VERSION = "2.3.1";
export const MAP_BOUNDS = [[0.78, 104.28], [1.04, 104.60]];
export const FOCUS_AREAS = {
  "Tanjung Pinang": { center: [0.921, 104.485] },
};
export const GOODS_OTHER = "Other (goods and livelihoods)";
export const COMMUNITY_OTHER = "Other (personal and community benefits)";
export const BENEFIT_GROUPS = {
  "Goods and livelihoods": [
    "Getting fish or other seafood",
    "Getting bait for fish",
    "Getting plants or other useful materials",
    "Getting animal feed",
    "Getting materials for traditional medicine",
    GOODS_OTHER,
  ],
  "Personal and community benefits": [
    "Enjoying natural beauty",
    "Feeling calm and relaxed",
    "Enjoying recreation, such as swimming or snorkeling",
    "Feeling connected to family, friends, or community",
    "Learning or sharing local knowledge",
    "Feeling attached to a special place",
    "Maintaining traditions or cultural identity",
    "Spiritual or religious meaning",
    COMMUNITY_OTHER,
  ],
};
export const ALL_BENEFITS = Object.values(BENEFIT_GROUPS).flat();
export const GOODS = BENEFIT_GROUPS["Goods and livelihoods"];
export const OCCUPATIONS = [
  "Fishing or seafood harvesting", "Aquaculture", "Tourism or recreation",
  "Coastal or marine conservation", "Business or trade", "Other", "Prefer not to answer",
];
export const GENDER_CHOICES = ["Woman", "Man", "Prefer not to answer"];
export const EDUCATION_CHOICES = ["No formal education", "Primary school", "Secondary school", "University degree or higher", "Other", "Prefer not to answer"];
export const AGE_CHOICES = ["18–29", "30–44", "45–59", "60 or older", "Prefer not to answer"];
export const FAMILIARITY_CHOICES = [
  "I know what seagrass is and can recognize it.",
  "I have heard of seagrass but would not recognize it.",
  "I have never heard of seagrass.", "I am not sure.",
];
export const RATED_BENEFITS = [
  "Providing nursery habitats for fish and other marine animals",
  "Supporting marine biodiversity",
  "Supporting fisheries and seafood production",
  "Providing resources used in traditional medicine",
  "Protecting coastlines from waves and erosion",
  "Storing carbon and helping mitigate climate change",
  "Improving water quality",
  "Supporting tourism and recreation",
  "Supporting local livelihoods and income",
  "Supporting cultural traditions and community identity",
];
export const AWARENESS_SCALE = [
  "Not at all aware", "Slightly aware", "Moderately aware", "Very aware", "Extremely aware",
];
export const IMPORTANCE_SCALE = [
  "Not at all important", "Slightly important", "Moderately important", "Very important", "Extremely important",
];
export const COMMUNITY_YEARS_CHOICES = [
  "Less than 1 year", "1–5 years", "6–10 years", "11–15 years",
  "More than 15 years", "I do not live in this community", "Prefer not to answer",
];
export const MAP_CHOICES = ["I want to map my benefits", "Cannot locate", "Prefer not to share", "Unsure"];
export const LOSS_MAP_CHOICES = ["I want to mark areas", "Cannot locate", "Prefer not to share", "Unsure"];
export const CONFIDENCE_CHOICES = ["Confident", "Locations are approximate", "Unsure"];
export const GOODS_USES = ["Personal or household use", "Income generation", "Both", "Other"];
export const FREQUENCY_CHOICES = ["Daily or almost daily", "Weekly", "Monthly", "A few times", "Once", "Not in the past 12 months", "Unsure"];
export const AFFECTED_CHOICES = [
  "Food for my household", "Income", "Relaxation or enjoyment",
  "Connections with family, friends, or community", "Traditions or sense of belonging", "Other", "None", "Unsure",
];
export const HOUSEHOLD_INCOME_CHOICES = [
  "None of our income", "A small part of our income", "About half of our income",
  "Most of our income", "All of our income", "Prefer not to answer",
];
export const HOUSEHOLD_EXPENSE_CHOICES = [
  "Not at all", "To a small extent", "To a moderate extent", "To a large extent", "Prefer not to answer",
];
export const ALTERNATIVE_INCOME_CHOICES = [
  "Not difficult at all", "Slightly difficult", "Moderately difficult", "Very difficult", "Prefer not to answer",
];
export const CONCERN_CHOICES = [
  "Declining fish or seafood availability", "Pollution or declining water quality",
  "Coastal development and habitat loss",
  "Physical damage to seagrass habitats (e.g., anchoring, dredging, boating)",
  "Loss of coastal protection from storms and erosion",
  "Reduced access to coastal or fishing areas",
  "Climate-related changes and associated environmental impacts",
  "Loss of tourism, recreation, or educational opportunities",
  "Other", "No concern", "Unsure",
];
export const EXCLUSIVE_CONCERNS = ["No concern", "Unsure"];
export const LOSS_STATUS_CHOICES = ["Yes", "No", "Not sure"];
export const LOSS_TIME_CHOICES = ["Within the past year", "1–5 years ago", "6–10 years ago", "More than 10 years ago", "Not sure"];
export const EASE_CHOICES = ["Very easy", "Easy", "Neither easy nor difficult", "Difficult", "Very difficult", "Prefer not to answer"];
export const ASSISTANCE_CHOICES = ["Yes", "No", "Prefer not to answer"];
export const SECTIONS = [
  "Introduction", "Initial questions", "Sociodemographic information",
  "Ecosystem benefits", "Changes in seagrass areas", "Tool accessibility",
];
export const PHOTOS = [
  { src: "photos/seagrass-wakatobi.jpg", caption: "Seagrass example: Wakatobi, Indonesia (Christian Gloor)" },
  { src: "photos/seagrass-west-java.jpg", caption: "Seagrass example: West Java, Indonesia (Ghofar Ismail Putra)" },
];
