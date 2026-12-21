// Persian labels for the values the data uses as codes, and number/date formatting.

import { fa } from "@/lib/utils";
import { formatJalali } from "@/lib/jalali";
import type { Item, Season, Slot } from "../types";

export const SLOT_LABEL: Record<Slot, string> = { outer: "رویی", top: "بالاتنه", bottom: "پایین‌تنه", dress: "پیراهن" };
export const SLOT_PLURAL: Record<Slot | "all", string> = { all: "همه", top: "بالاتنه", bottom: "پایین‌تنه", dress: "پیراهن", outer: "رویی" };

export const SEASONS: Season[] = ["spring", "summer", "autumn", "winter"];
export const SEASON_LABEL: Record<Season, string> = { spring: "بهار", summer: "تابستان", autumn: "پاییز", winter: "زمستان" };

export const FAMILY_LABEL: Record<string, string> = {
  black: "مشکی", white: "سفید", grey: "طوسی", beige: "کرم", brown: "قهوه‌ای", red: "قرمز", pink: "صورتی",
  orange: "نارنجی", yellow: "زرد", green: "سبز", blue: "آبی", navy: "سرمه‌ای", purple: "بنفش", multi: "چندرنگ",
};
// The garments' own colours, so a swatch looks like the clothes it filters.
export const FAMILY_SWATCH: Record<string, string> = {
  black: "#1c1c1c", white: "#f6f4ef", grey: "#9a9a9a", beige: "#d8c8a8", brown: "#7a5236", red: "#c0392b",
  pink: "#e8a0a8", orange: "#e07b39", yellow: "#e8b820", green: "#5a8a4a", blue: "#6a9ad0", navy: "#2b3358",
  purple: "#7d5a9e", multi: "conic-gradient(#e07b39, #e8b820, #5a8a4a, #6a9ad0, #7d5a9e, #e07b39)",
};

export const PATTERNS = ["solid", "striped", "checked", "floral", "geometric", "animal", "graphic", "other"];
export const PATTERN_LABEL: Record<string, string> = {
  solid: "ساده", striped: "راه‌راه", checked: "چهارخانه", floral: "گل‌دار", geometric: "هندسی",
  animal: "پلنگی و حیوانی", graphic: "طرح‌دار", other: "سایر",
};

export const FORMALITY_WORDS = ["خانگی", "روزمره", "نیمه‌رسمی", "اداری", "رسمی"];
export const WARMTH_WORDS = ["خیلی سبک", "سبک", "متوسط", "گرم", "زمستانی"];
export const SUGGESTED_TAGS = ["نو", "کهنه", "اندازه‌ی عالی", "نیاز به تعمیر", "گرم", "خنک"];

export const familyLabel = (f?: string) => (f && FAMILY_LABEL[f]) || f || "";
export const patternLabel = (p?: string) => (p && PATTERN_LABEL[p]) || p || "";

/** 8.5 → «۸٫۵» */
export const faScore = (n: number) => fa(String(n)).replace(".", "٫");

/** Short name for compact labels: the first three words. */
export const shortName = (it: Item) => it.name.split(" ").slice(0, 3).join(" ");

/** "2026-12-04" → «جمعه ۱۳ آذر». The day is a local calendar day, so read it at noon. */
export const dayLabel = (iso: string, weekday = true) => formatJalali(new Date(iso + "T12:00"), { weekday });

/** Words for how many times: 0 → «هنوز نپوشیده‌اید». */
export const wornTimes = (n: number) => (n ? `${fa(n)} بار پوشیده‌اید` : "هنوز نپوشیده‌اید");

/** Text a search can match, in both the stored words and their Persian labels. */
export function searchText(it: Item): string {
  return [
    it.name, it.category, it.colors.primary?.name, it.colors.family, familyLabel(it.colors.family),
    it.pattern, patternLabel(it.pattern), ...(it.seasons || []).map((s) => SEASON_LABEL[s]),
    ...(it.tags || []), ...(it.style_tags || []),
  ].join(" ").toLowerCase();
}

/** Where a garment is worn, as offered in the editor and the add form; `patch` is what gets saved. */
export const WEAR_ON: { value: "top" | "bottom" | "dress" | "outer" | "other"; label: string; patch: Partial<Item> }[] = [
  { value: "top", label: "بالاتنه", patch: { slot: "top", layer: "base" } },
  { value: "bottom", label: "پایین‌تنه", patch: { slot: "bottom", layer: null } },
  { value: "dress", label: "پیراهن و سرهمی", patch: { slot: "full_body", layer: "base" } },
  { value: "outer", label: "رویی (کت، ژاکت، مانتو…)", patch: { slot: "top", layer: "outer" } },
  { value: "other", label: "سایر (کفش، کیف، اکسسوری)", patch: { slot: "accessory", layer: null } },
];

export const VIEW_LABEL: Record<string, string> = { front: "جلو", back: "پشت", side: "بغل", detail: "جزئیات", other: "نمای دیگر" };
export const viewLabel = (v?: string | null) => VIEW_LABEL[v || "other"] || VIEW_LABEL.other;
