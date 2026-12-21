// Outfit scoring: simple, explainable styling rules.
// Every rule adds or removes points and leaves a human-readable reason, so a
// suggestion can always say *why* it works. The score is 0–10.
//
// Three layers, each optional:
//   style    – colour harmony, pattern, dress code, season, light/dark balance
//   context  – today's temperature and the occasion
//   personal – favourites, what was worn recently, likes / "not for me"

export const SLOTS = ["outer", "top", "bottom", "dress"];

// ---------- colour ----------
export function hexToHsl(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: h * 60, s, l };
}

export function isNeutral(item) {
  if (item.colors.is_neutral) return true;
  const { s, l } = hexToHsl(item.colors.primary.hex);
  return s < 0.18 || l < 0.15 || l > 0.9;
}

const hueGap = (a, b) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};
const colorName = (item) => item.colors.primary.name;

// ---------- context presets ----------
export const WEATHER = {
  hot: { label: "Hot", hint: "26°C and up" },
  warm: { label: "Warm", hint: "19–25°C" },
  mild: { label: "Mild", hint: "13–18°C" },
  cool: { label: "Cool", hint: "6–12°C" },
  cold: { label: "Cold", hint: "5°C and below" },
};
export function weatherFromTemp(c) {
  if (c >= 26) return "hot";
  if (c >= 19) return "warm";
  if (c >= 13) return "mild";
  if (c >= 6) return "cool";
  return "cold";
}

// Occasions map to a band of the 1–5 formality scale the items are tagged with.
export const OCCASIONS = {
  home: { label: "At home", range: [1, 2] },
  casual: { label: "Casual", range: [2, 3] },
  work: { label: "Work", range: [3, 4] },
  evening: { label: "Evening out", range: [3, 5] },
  formal: { label: "Formal", range: [4, 5] },
};

export const seasonOf = (d = new Date()) =>
  ["winter", "winter", "spring", "spring", "spring", "summer", "summer", "summer", "autumn", "autumn", "autumn", "winter"][d.getMonth()];

export const outfitKey = (o) => SLOTS.map((k) => `${k}=${o[k] || ""}`).join("|");

// ---------- the rules ----------
function styleRules(pieces, add) {
  // 1. Colour: neutrals go with anything; accents need a relationship.
  const accents = pieces.filter((p) => !isNeutral(p));
  if (accents.length === 0) {
    add(1, true, "All neutrals: an easy, polished palette");
  } else if (accents.length === 1) {
    add(1.5, true, `One accent colour (${colorName(accents[0])}), grounded by neutrals`);
  } else if (accents.length === 2) {
    const [a, b] = accents;
    const d = hueGap(hexToHsl(a.colors.primary.hex).h, hexToHsl(b.colors.primary.hex).h);
    if (d < 35) add(1.5, true, `${colorName(a)} and ${colorName(b)} are neighbours on the colour wheel`);
    else if (d >= 150) add(1, true, `${colorName(a)} and ${colorName(b)} are opposites: a confident contrast`);
    else if (d >= 90) add(0, true, `${colorName(a)} and ${colorName(b)} make a bold contrast; keep the rest neutral`);
    else add(-1.5, false, `${colorName(a)} and ${colorName(b)} may clash: neither close nor opposite`);
  } else {
    add(-2, false, `${accents.length} accent colours compete; swap one for a neutral`);
  }

  // 2. Pattern: one print is a focal point, two fight for attention.
  const patterned = pieces.filter((p) => p.pattern && p.pattern !== "solid");
  if (patterned.length >= 2) add(-1.5, false, `Two patterns (${patterned.map((p) => p.pattern).join(" + ")}) compete`);
  else if (patterned.length === 1 && pieces.length > 1) add(0.5, true, `The ${patterned[0].pattern} piece is the focal point`);

  // 3. Dress code: pieces should sit at a similar formality.
  if (pieces.length > 1) {
    const f = pieces.map((p) => p.formality);
    const spread = Math.max(...f) - Math.min(...f);
    if (spread === 0) add(1, true, "Every piece sits at the same dress code");
    else if (spread === 1) add(0.5, true, "Dress codes are close enough to mix");
    else {
      const lo = pieces.find((p) => p.formality === Math.min(...f));
      const hi = pieces.find((p) => p.formality === Math.max(...f));
      add(-1.5, false, `Mixes a casual ${lo.category} with a dressy ${hi.category}`);
    }
  }

  // 4. Light/dark balance between upper and lower half.
  const upper = pieces.find((p) => p.slot === "top" && p.layer !== "outer");
  const lower = pieces.find((p) => p.slot === "bottom");
  if (upper && lower) {
    const dl = Math.abs(hexToHsl(upper.colors.primary.hex).l - hexToHsl(lower.colors.primary.hex).l);
    if (dl > 0.3) add(0.5, true, "Clear light/dark contrast between top and bottom");
  }
}

function seasonRule(pieces, add, season) {
  const all = ["spring", "summer", "autumn", "winter"];
  const shared = pieces.reduce((acc, p) => acc.filter((s) => (p.seasons || []).includes(s)), all);
  if (season) {
    const off = pieces.filter((p) => !(p.seasons || []).includes(season));
    if (off.length === 0) add(0.5, true, `Every piece is a ${season} piece`);
    else add(-0.5 * off.length, false, `${off.map((p) => p.category).join(" and ")} ${off.length > 1 ? "aren't" : "isn't"} tagged for ${season}`);
  } else if (shared.length === 0) {
    add(-1, false, "No season where every piece fits");
  } else {
    add(0.5, true, `Works in ${shared.join(", ")}`);
  }
}

function weatherRule(outfit, pieces, add, weather) {
  const outer = outfit.outer;
  const base = pieces.filter((p) => p !== outer);
  const baseWarmth = Math.max(...base.map((p) => p.warmth || 2));
  const w = WEATHER[weather].label.toLowerCase();
  if (weather === "hot") {
    if (outer) add(-1.5, false, `A ${outer.category} is too much in hot weather`);
    else if (baseWarmth >= 3) add(-1, false, "A bit heavy for a hot day");
    else add(0.5, true, "Light enough for a hot day");
  } else if (weather === "warm") {
    if (outer && (outer.warmth || 1) >= 3) add(-1, false, `The ${outer.category} will be too warm today`);
    else add(0.5, true, "Comfortable for a warm day");
  } else if (weather === "mild") {
    if (outer) add(0.5, true, `The ${outer.category} is a good layer for a mild day`);
    else add(-0.5, false, "You may want a light layer today");
  } else if (weather === "cool") {
    if (!outer) add(-1.5, false, "Needs a layer for cool weather");
    else if ((outer.warmth || 1) < 3) add(-0.5, false, `The ${outer.category} is light for cool weather`);
    else add(1, true, `The ${outer.category} suits cool weather`);
  } else {
    if (!outer) add(-2.5, false, "Too light for cold weather: add a coat");
    else if ((outer.warmth || 1) < 4) add(-1, false, `Even the ${outer.category} is light for ${w} weather`);
    else add(1, true, `The ${outer.category} keeps you warm`);
  }
}

function occasionRule(pieces, add, occasion) {
  const { label, range } = OCCASIONS[occasion];
  const off = pieces.filter((p) => p.formality < range[0] || p.formality > range[1]);
  if (off.length === 0) add(0.5, true, `Right dress code for ${label.toLowerCase()}`);
  else {
    const tooDressy = off.filter((p) => p.formality > range[1]);
    const what = off.map((p) => p.category).join(" and ");
    add(-0.75 * off.length, false, `${what} ${off.length > 1 ? "are" : "is"} ${tooDressy.length ? "dressy" : "casual"} for ${label.toLowerCase()}`);
  }
}

function personalRules(outfit, ids, add, personal, today) {
  const verdict = personal.feedback?.[outfitKey(ids)];
  if (verdict === -1) add(-3, false, "You marked this one “not for me”");
  if (verdict === 1) add(0.5, true, "You liked this combination");
  if (personal.savedKeys?.has(outfitKey(ids))) add(0.5, true, "One of your saved outfits");
  for (const p of Object.values(outfit)) {
    if (!p) continue;
    if (p.favorite) add(0.3, true, `Your favourite ${p.category}`);
    if (p.last_worn && today) {
      const days = Math.round((Date.parse(today) - Date.parse(p.last_worn)) / 864e5);
      if (days >= 0 && days <= 2) add(-1, false, `You wore the ${p.category} ${days === 0 ? "today" : days === 1 ? "yesterday" : "2 days ago"}`);
    }
  }
}

/**
 * outfit: {outer, top, bottom, dress} of item objects (or null).
 * opts: {weather, occasion, season, personal: {feedback, savedKeys}, today: "YYYY-MM-DD"}
 */
export function scoreOutfit(outfit, opts = {}) {
  const pieces = SLOTS.map((s) => outfit[s]).filter(Boolean);
  const reasons = [];
  let pts = 0;
  const add = (p, ok, text) => {
    pts += p;
    reasons.push({ ok, text, weight: p });
  };
  if (!pieces.length) return { score: 0, reasons };
  styleRules(pieces, add);
  if (!opts.weather) seasonRule(pieces, add, opts.season);
  if (opts.weather) weatherRule(outfit, pieces, add, opts.weather);
  if (opts.occasion) occasionRule(pieces, add, opts.occasion);
  if (opts.personal) {
    const ids = Object.fromEntries(SLOTS.map((s) => [s, outfit[s]?.id || null]));
    personalRules(outfit, ids, add, opts.personal, opts.today);
  }
  const score = Math.max(0, Math.min(10, Math.round((5 + pts) * 2) / 2));
  return { score, reasons };
}
