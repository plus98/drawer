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
  size_cm?: { w: number; h: number } | null;
  canvas_cm?: number | null;
  /** The catalogue image (ironed, front view, made by an image model), if any.
   *  image/thumb/size_cm/canvas_cm above are whichever picture is shown. */
  ai?: (Picture & { created?: string }) | null;
  /** The real photo's cut-out, always. */
  real?: Picture;
  showing?: "ai" | "real";
  /** "real": show the real photo even though a catalogue image exists. */
  photo_pref?: "real" | null;
  /** A length the person typed (cm); every picture is drawn to it. */
  length_cm?: number | null;
  /** Other pieces of the same set (a suit's jacket and trousers), both ways. */
  set_with?: string[];
}

export interface Picture {
  image: string;
  thumb?: string;
  size_cm?: { w: number; h: number } | null;
  canvas_cm?: number | null;
}

/** GET /api/catalog: the catalogue-image job (app/server.py, CatalogJobs). */
export interface CatalogStatus {
  running: boolean;
  total: number;
  done: number;
  failed: number;
  /** Item ids still to be made in this run or the next. */
  queue: string[];
  missing_queued: boolean;
  error: string | null;
  has_key: boolean;
  with_ai: number;
  items: number;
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
