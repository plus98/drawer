// The shapes the server sends (see app/server.py and tools/build_catalog.py).

export type Slot = "outer" | "top" | "bottom" | "dress";
export type Season = "spring" | "summer" | "autumn" | "winter";

export interface Color {
  name: string;
  hex: string;
}

export interface Item {
  id: string;
  name: string;
  category: string;
  slot: "head" | "top" | "bottom" | "full_body" | "feet" | "accessory";
  layer: "base" | "mid" | "outer" | null;
  colors: { primary: Color; secondary?: Color[]; family: string; is_neutral: boolean; tone?: string };
  pattern: string;
  material_guess?: string;
  formality: number;
  warmth: number;
  seasons: Season[];
  occasions?: string[];
  style_tags?: string[];
  tags: string[];
  favorite: boolean;
  archived: boolean;
  user_notes?: string;
  wear_count: number;
  last_worn: string | null;
  image: string;
  thumb?: string;
  /** The photo the cut-out was made from (JPEG), for downloading. */
  original?: string;
  /** Other photos of the same garment (back, detail…). */
  views?: { id: string; view: string | null; image: string; thumb: string; original?: string }[];
  /** Added from the app and not yet tagged in detail. */
  needs_tagging?: boolean;
  size_cm?: { w: number; h: number };
  canvas_cm?: number;
}

/** An outfit as item ids, as stored by the server. */
export type OutfitIds = Record<Slot, string | null>;
/** An outfit as items, for scoring and drawing. */
export type Outfit = Record<Slot, Item | null>;

export interface SavedOutfit {
  id: string;
  name: string;
  slots: OutfitIds;
  score: number | null;
  created: string;
}

export interface Wear {
  id: string;
  day: string; // YYYY-MM-DD
  slots: OutfitIds;
  created: string;
}

export interface Reason {
  ok: boolean;
  text: string;
  weight: number;
}
