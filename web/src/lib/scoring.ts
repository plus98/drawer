// Outfit scoring: simple, explainable styling rules.
// Every rule adds or removes points and leaves a reason in Persian, so a
// suggestion can always say *why* it works. The score is 0–10.
//
// Three layers, each optional:
//   style    – colour harmony, pattern, dress code, season, light/dark balance
//   context  – today's weather and the occasion
//   personal – favourites, what was worn recently, likes / «به من نمی‌آید»

import { fa } from "@/lib/utils";
import type { Item, Outfit, OutfitIds, Reason, Season, Slot } from "../types";
import { SEASON_LABEL, patternLabel } from "./labels";

export const SLOTS: Slot[] = ["outer", "top", "bottom", "dress"];

// ---------- colour ----------
export function hexToHsl(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: h * 60, s, l };
}

export function isNeutral(item: Item) {
  if (item.colors.is_neutral) return true;
  const { s, l } = hexToHsl(item.colors.primary.hex);
  return s < 0.18 || l < 0.15 || l > 0.9;
}

const hueGap = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};
const colorName = (item: Item) => item.colors.primary.name;
const and = (words: string[]) => words.join(" و ");

// ---------- context presets ----------
export type Weather = "hot" | "warm" | "mild" | "cool" | "cold";
export const WEATHER: Record<Weather, { label: string; hint: string }> = {
  hot: { label: "داغ", hint: "۲۶ درجه و بالاتر" },
  warm: { label: "گرم", hint: "۱۹ تا ۲۵ درجه" },
  mild: { label: "معتدل", hint: "۱۳ تا ۱۸ درجه" },
  cool: { label: "خنک", hint: "۶ تا ۱۲ درجه" },
  cold: { label: "سرد", hint: "۵ درجه و پایین‌تر" },
};
export function weatherFromTemp(c: number): Weather {
  if (c >= 26) return "hot";
  if (c >= 19) return "warm";
  if (c >= 13) return "mild";
  if (c >= 6) return "cool";
  return "cold";
}

// Occasions map to a band of the 1–5 formality scale the items are tagged with.
export type Occasion = "home" | "casual" | "work" | "evening" | "formal";
export const OCCASIONS: Record<Occasion, { label: string; range: [number, number] }> = {
  home: { label: "خانه", range: [1, 2] },
  casual: { label: "بیرون، روزمره", range: [2, 3] },
  work: { label: "کار", range: [3, 4] },
  evening: { label: "مهمانی شب", range: [3, 5] },
  formal: { label: "مراسم رسمی", range: [4, 5] },
};

export const seasonOf = (d = new Date()): Season =>
  (["winter", "winter", "spring", "spring", "spring", "summer", "summer", "summer", "autumn", "autumn", "autumn", "winter"] as Season[])[d.getMonth()];

export const outfitKey = (o: Partial<OutfitIds>) => SLOTS.map((k) => `${k}=${o[k] || ""}`).join("|");

type Add = (points: number, ok: boolean, text: string) => void;

// ---------- the rules ----------
function styleRules(pieces: Item[], add: Add) {
  // 1. Colour: neutrals go with anything; accents need a relationship.
  const accents = pieces.filter((p) => !isNeutral(p));
  if (accents.length === 0) {
    add(1, true, "همه‌اش رنگ خنثی است: ترکیبی ساده و مرتب");
  } else if (accents.length === 1) {
    add(1.5, true, `یک رنگ شاخص (${colorName(accents[0])}) کنار رنگ‌های خنثی`);
  } else if (accents.length === 2) {
    const [a, b] = accents;
    const d = hueGap(hexToHsl(a.colors.primary.hex).h, hexToHsl(b.colors.primary.hex).h);
    const pair = `${colorName(a)} و ${colorName(b)}`;
    if (d < 35) add(1.5, true, `${pair} روی چرخه‌ی رنگ همسایه‌اند`);
    else if (d >= 150) add(1, true, `${pair} مکمل هم‌اند: تضادی جسورانه`);
    else if (d >= 90) add(0, true, `${pair} تضاد پررنگی می‌سازند؛ بقیه را خنثی نگه دارید`);
    else add(-1.5, false, `${pair} شاید با هم نخوانند: نه نزدیک‌اند، نه مکمل`);
  } else {
    add(-2, false, `${fa(accents.length)} رنگ شاخص با هم رقابت می‌کنند؛ یکی را با رنگی خنثی عوض کنید`);
  }

  // 2. Pattern: one print is a focal point, two fight for attention.
  const patterned = pieces.filter((p) => p.pattern && p.pattern !== "solid");
  if (patterned.length >= 2) add(-1.5, false, `دو طرح (${and(patterned.map((p) => patternLabel(p.pattern)))}) با هم رقابت می‌کنند`);
  else if (patterned.length === 1 && pieces.length > 1) add(0.5, true, `${patterned[0].category} ${patternLabel(patterned[0].pattern)} نقطه‌ی تمرکز است`);

  // 3. Dress code: pieces should sit at a similar formality.
  if (pieces.length > 1) {
    const f = pieces.map((p) => p.formality);
    const spread = Math.max(...f) - Math.min(...f);
    if (spread === 0) add(1, true, "همه‌ی تکه‌ها هم‌سطح رسمی‌اند");
    else if (spread === 1) add(0.5, true, "میزان رسمی بودن تکه‌ها به هم نزدیک است");
    else {
      const lo = pieces.find((p) => p.formality === Math.min(...f))!;
      const hi = pieces.find((p) => p.formality === Math.max(...f))!;
      add(-1.5, false, `${lo.category} خودمانی کنار ${hi.category} رسمی`);
    }
  }

  // 4. Pieces made to be worn together (a suit).
  const set = pieces.find((p) => pieces.some((q) => q !== p && (p.set_with || []).includes(q.id)));
  if (set) add(1.5, true, "تکه‌های یک ست‌اند");

  // 5. Light/dark balance between upper and lower half.
  const upper = pieces.find((p) => p.slot === "top" && p.layer !== "outer");
  const lower = pieces.find((p) => p.slot === "bottom");
  if (upper && lower) {
    const dl = Math.abs(hexToHsl(upper.colors.primary.hex).l - hexToHsl(lower.colors.primary.hex).l);
    if (dl > 0.3) add(0.5, true, "تضاد روشن و تیره‌ی خوبی بین بالا و پایین");
  }
}

function seasonRule(pieces: Item[], add: Add, season?: Season) {
  const all: Season[] = ["spring", "summer", "autumn", "winter"];
  const shared = pieces.reduce((acc, p) => acc.filter((s) => (p.seasons || []).includes(s)), all);
  if (season) {
    const off = pieces.filter((p) => !(p.seasons || []).includes(season));
    if (off.length === 0) add(0.5, true, `همه‌ی تکه‌ها برای ${SEASON_LABEL[season]} مناسب‌اند`);
    else add(-0.5 * off.length, false, `${and(off.map((p) => p.category))} برای ${SEASON_LABEL[season]} علامت نخورده`);
  } else if (shared.length === 0) {
    add(-1, false, "فصلی نیست که همه‌ی تکه‌ها به آن بخورند");
  } else {
    add(0.5, true, `مناسب ${and(shared.map((s) => SEASON_LABEL[s]))}`);
  }
}

function weatherRule(outfit: Partial<Outfit>, pieces: Item[], add: Add, weather: Weather) {
  const outer = outfit.outer;
  const base = pieces.filter((p) => p !== outer);
  const baseWarmth = Math.max(...base.map((p) => p.warmth || 2));
  if (weather === "hot") {
    if (outer) add(-1.5, false, `${outer.category} برای هوای داغ زیادی است`);
    else if (baseWarmth >= 3) add(-1, false, "برای روز داغ کمی سنگین است");
    else add(0.5, true, "برای روز داغ به‌اندازه سبک است");
  } else if (weather === "warm") {
    if (outer && (outer.warmth || 1) >= 3) add(-1, false, `${outer.category} امروز گرمتان می‌کند`);
    else add(0.5, true, "برای روز گرم راحت است");
  } else if (weather === "mild") {
    if (outer) add(0.5, true, `${outer.category} برای هوای معتدل لایه‌ی خوبی است`);
    else add(-0.5, false, "شاید امروز یک لایه‌ی سبک بخواهید");
  } else if (weather === "cool") {
    if (!outer) add(-1.5, false, "برای هوای خنک یک لایه‌ی رویی لازم است");
    else if ((outer.warmth || 1) < 3) add(-0.5, false, `${outer.category} برای هوای خنک سبک است`);
    else add(1, true, `${outer.category} به هوای خنک می‌خورد`);
  } else {
    if (!outer) add(-2.5, false, "برای هوای سرد کم است: یک پالتو اضافه کنید");
    else if ((outer.warmth || 1) < 4) add(-1, false, `حتی ${outer.category} هم برای هوای سرد سبک است`);
    else add(1, true, `${outer.category} گرمتان نگه می‌دارد`);
  }
}

function occasionRule(pieces: Item[], add: Add, occasion: Occasion) {
  const { label, range } = OCCASIONS[occasion];
  const off = pieces.filter((p) => p.formality < range[0] || p.formality > range[1]);
  if (off.length === 0) add(0.5, true, `برای ${label} مناسب است`);
  else {
    const tooDressy = off.some((p) => p.formality > range[1]);
    add(-0.75 * off.length, false, `${and(off.map((p) => p.category))} برای ${label} ${tooDressy ? "زیادی رسمی" : "زیادی خودمانی"} است`);
  }
}

export interface Personal {
  feedback?: Record<string, number>;
  savedKeys?: Set<string>;
}

function personalRules(outfit: Partial<Outfit>, ids: OutfitIds, add: Add, personal: Personal, today?: string) {
  const verdict = personal.feedback?.[outfitKey(ids)];
  if (verdict === -1) add(-3, false, "این ترکیب را «به من نمی‌آید» زده‌اید");
  if (verdict === 1) add(0.5, true, "این ترکیب را پسندیده‌اید");
  if (personal.savedKeys?.has(outfitKey(ids))) add(0.5, true, "از ست‌های ذخیره‌شده‌ی شماست");
  for (const p of Object.values(outfit)) {
    if (!p) continue;
    if (p.favorite) add(0.3, true, `${p.category} محبوب شما`);
    if (p.last_worn && today) {
      const days = Math.round((Date.parse(today) - Date.parse(p.last_worn)) / 864e5);
      if (days >= 0 && days <= 2) add(-1, false, `${p.category} را ${["امروز", "دیروز", "پریروز"][days]} پوشیده‌اید`);
    }
  }
}

export interface ScoreOpts {
  weather?: Weather;
  occasion?: Occasion;
  season?: Season;
  personal?: Personal;
  today?: string; // YYYY-MM-DD
}

/** outfit: {outer, top, bottom, dress} of items (or null). */
export function scoreOutfit(outfit: Partial<Outfit>, opts: ScoreOpts = {}): { score: number; reasons: Reason[] } {
  const pieces = SLOTS.map((s) => outfit[s]).filter((p): p is Item => Boolean(p));
  const reasons: Reason[] = [];
  let pts = 0;
  const add: Add = (p, ok, text) => {
    pts += p;
    reasons.push({ ok, text, weight: p });
  };
  if (!pieces.length) return { score: 0, reasons };
  styleRules(pieces, add);
  // With real weather, warmth comes from the weather rule; season tags would only add noise.
  if (opts.weather) weatherRule(outfit, pieces, add, opts.weather);
  else seasonRule(pieces, add, opts.season);
  if (opts.occasion) occasionRule(pieces, add, opts.occasion);
  if (opts.personal) {
    const ids = Object.fromEntries(SLOTS.map((s) => [s, outfit[s]?.id || null])) as OutfitIds;
    personalRules(outfit, ids, add, opts.personal, opts.today);
  }
  const score = Math.max(0, Math.min(10, Math.round((5 + pts) * 2) / 2));
  return { score, reasons };
}
