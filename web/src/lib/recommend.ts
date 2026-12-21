// Finding good outfits without trying every combination.
// With ~200 items there are tens of thousands of top × bottom × layer
// combinations, so we rank in stages: best bases first (top+bottom pairs, or
// dresses), then try layers only on the strongest bases.

import type { Item, Outfit, OutfitIds, Reason, Slot } from "../types";
import { SLOTS, scoreOutfit, outfitKey, type ScoreOpts } from "./scoring";

export function slotOf(item: Item): Slot | null {
  if (item.slot === "full_body") return "dress";
  if (item.slot === "top") return item.layer === "outer" ? "outer" : "top";
  if (item.slot === "bottom") return "bottom";
  return null; // shoes, accessories…: not part of outfits yet
}

export function bySlot(items: Item[]): Record<Slot, Item[]> {
  const out: Record<Slot, Item[]> = { outer: [], top: [], bottom: [], dress: [] };
  for (const it of items) {
    const s = slotOf(it);
    if (s && !it.archived) out[s].push(it);
  }
  return out;
}

export const emptyOutfit = (): Outfit => ({ outer: null, top: null, bottom: null, dress: null });
export const idsOfOutfit = (o: Partial<Outfit>): OutfitIds =>
  Object.fromEntries(SLOTS.map((s) => [s, o[s]?.id || null])) as OutfitIds;

export interface Ranked {
  outfit: Outfit;
  ids: OutfitIds;
  key: string;
  score: number;
  reasons: Reason[];
}

export interface RecommendOpts {
  /** Slots that must stay as given (null = must be empty). */
  locked?: Partial<Record<Slot, Item | null>>;
  opts?: ScoreOpts;
  limit?: number;
  /** How often one item may appear in the results (diversity). */
  maxRepeat?: number;
  /** Outfit keys to leave out. */
  exclude?: Set<string>;
  pairPool?: number;
  dressPool?: number;
}

/** The best complete outfits. */
export function recommend(items: Item[], { locked = {}, opts = {}, limit = 6, maxRepeat = 2, exclude = new Set(), pairPool = 60, dressPool = 25 }: RecommendOpts = {}): Ranked[] {
  const by = bySlot(items);
  const pick = (slot: Slot): (Item | null)[] => (slot in locked ? [locked[slot] ?? null] : by[slot]);
  const baseOpts = { ...opts, weather: undefined }; // layers decide most of the weather fit

  const wantDress = locked.dress != null;
  const wantSeparates = locked.top != null || locked.bottom != null;
  let bases: { top: Item | null; bottom: Item | null; dress: Item | null; s: number }[] = [];
  if (!wantDress) {
    for (const top of pick("top")) for (const bottom of pick("bottom")) {
      if (top && bottom) bases.push({ top, bottom, dress: null, s: scoreOutfit({ top, bottom }, baseOpts).score });
    }
    bases = bases.sort((a, b) => b.s - a.s).slice(0, pairPool);
  }
  if (!wantSeparates) {
    const dresses = pick("dress").filter((d): d is Item => Boolean(d))
      .map((dress) => ({ top: null, bottom: null, dress, s: scoreOutfit({ dress }, baseOpts).score }))
      .sort((a, b) => b.s - a.s).slice(0, dressPool);
    bases = bases.concat(dresses);
  }

  const outers = "outer" in locked ? [locked.outer ?? null] : [null, ...by.outer];
  const ranked: Ranked[] = [];
  for (const base of bases) for (const outer of outers) {
    const outfit: Outfit = { outer, top: base.top, bottom: base.bottom, dress: base.dress };
    const ids = idsOfOutfit(outfit);
    const key = outfitKey(ids);
    if (exclude.has(key)) continue;
    ranked.push({ outfit, ids, key, ...scoreOutfit(outfit, opts) });
  }
  ranked.sort((a, b) => b.score - a.score || (a.key < b.key ? -1 : 1));
  return diversify(ranked, limit, maxRepeat);
}

/** Take the best outfits, but no item more than maxRepeat times. Relaxes if it must. */
export function diversify(ranked: Ranked[], limit: number, maxRepeat: number): Ranked[] {
  for (let cap = maxRepeat; cap <= limit; cap++) {
    const used = new Map<string, number>();
    const picked: Ranked[] = [];
    for (const r of ranked) {
      const its = SLOTS.map((s) => r.ids[s]).filter((id): id is string => Boolean(id));
      if (its.some((id) => (used.get(id) || 0) >= cap)) continue;
      its.forEach((id) => used.set(id, (used.get(id) || 0) + 1));
      picked.push(r);
      if (picked.length === limit) return picked;
    }
    if (picked.length === limit || cap === limit) return picked;
  }
  return ranked.slice(0, limit);
}

export interface SlotOption {
  item: Item | null;
  outfit: Outfit;
  score: number;
  reasons: Reason[];
}

/**
 * Every option for one slot, ranked by how the whole outfit scores with it.
 *   current: the outfit being built
 *   partner(slot): the item to pair with when switching between a dress and separates
 */
export function rankSlot(items: Item[], current: Outfit, slot: Slot, opts: ScoreOpts = {}, partner: (s: Slot) => Item | null = () => null): SlotOption[] {
  const by = bySlot(items);
  const options: (Item | null)[] = slot === "outer" ? [null, ...by.outer] : by[slot];
  return options
    .map((item) => {
      const o: Outfit = { ...current, [slot]: item };
      if (slot === "dress") { o.top = null; o.bottom = null; }
      if (slot === "top" || slot === "bottom") {
        o.dress = null;
        const other = slot === "top" ? "bottom" : "top";
        if (!o[other]) o[other] = partner(other);
      }
      return { item, outfit: o, ...scoreOutfit(o, opts) };
    })
    .sort((a, b) => b.score - a.score);
}
