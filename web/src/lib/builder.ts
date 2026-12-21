// The outfit being built, and the actions on it. Other screens use these too
// («بساز با این»، «تنظیم»), so they live outside the Builder view.

import type { Item, OutfitIds, Slot } from "../types";
import { recommend, rankSlot, slotOf } from "./recommend";
import { outfitKey } from "./scoring";
import { createFilter, matchesFilter, type Filter } from "./filters";
import { store, active, slots, itemsOf, builderOpts, changed } from "./store";

const b = store.builder;

/** What the builder matches from; kept while moving between screens. */
export const builderUi = { filter: createFilter() as Filter, expanded: new Set<Slot>() };

export const go = (route: string) => { location.hash = `#/${route}`; };

/** The pieces to match from: the filter's results, plus whatever is already in the outfit. */
export function candidates(): Item[] {
  const inOutfit = new Set(Object.values(b.outfit).filter(Boolean));
  return active().filter((it) => inOutfit.has(it.id) || matchesFilter(it, builderUi.filter));
}

/** Open an outfit in the builder. */
export function openInBuilder(ids: Partial<OutfitIds>) {
  b.outfit = { outer: null, top: null, bottom: null, dress: null, ...ids };
  b.locks = new Set([...b.locks].filter((s) => b.outfit[s] || s === "outer"));
  go("build");
  changed();
}

/** Start from one item and fill the rest with its best matches. */
export function buildAround(itemId: string) {
  const item = store.byId.get(itemId);
  const slot = item && slotOf(item);
  if (!item || !slot) return;
  const best = recommend(active(), { locked: { [slot]: item }, opts: builderOpts(), limit: 1 })[0];
  b.locks = new Set([slot]);
  openInBuilder(best ? best.ids : { [slot]: itemId });
}

/** Swap one piece into the outfit being built. */
export function useInOutfit(itemId: string) {
  const item = store.byId.get(itemId);
  const slot = item && slotOf(item);
  if (!slot) return;
  go("build");
  choose(slot, itemId);
}

/** The piece to pair with when going from a dress back to separates. */
export function partner(other: "top" | "bottom"): Item | null {
  const id = b.memory[other];
  return (id && store.byId.get(id)) || slots()[other][0] || null;
}
const partnerOf = (s: Slot) => (s === "top" || s === "bottom" ? partner(s) : null);

export function choose(slot: Slot, id: string | null) {
  const o = b.outfit;
  if (slot === "dress") {
    if (o.top || o.bottom) b.memory = { top: o.top, bottom: o.bottom };
    Object.assign(o, { top: null, bottom: null, dress: id });
    b.locks.delete("top");
    b.locks.delete("bottom");
  } else if (slot === "top" || slot === "bottom") {
    o[slot] = id;
    const other = slot === "top" ? "bottom" : "top";
    if (!o[other]) o[other] = partner(other)?.id || null;
    o.dress = null;
    b.locks.delete("dress");
  } else {
    o.outer = id;
  }
  changed();
}

/** Ranked options for one slot of the current outfit. */
export const rankFor = (slot: Slot) => rankSlot(candidates(), itemsOf(b.outfit), slot, builderOpts(), partnerOf);

/** Tap a piece on the board: the next best match, not the next in a fixed order. */
export function cycle(slot: Slot) {
  const ranked = rankFor(slot).map((r) => r.item?.id || null);
  const i = ranked.indexOf(b.outfit[slot]);
  choose(slot, ranked[(i + 1) % ranked.length]);
}

export function lockedMap() {
  const m: Partial<Record<Slot, Item | null>> = {};
  for (const s of b.locks) m[s] = b.outfit[s] ? store.byId.get(b.outfit[s]!) ?? null : null;
  return m;
}

export function toggleLock(slot: Slot) {
  if (b.locks.has(slot)) b.locks.delete(slot);
  else b.locks.add(slot);
  changed();
}

/** Suggestions around the locked pieces, excluding what's on the board now. */
export const suggestions = (limit: number, maxRepeat: number) =>
  recommend(candidates(), { locked: lockedMap(), opts: builderOpts(), limit, maxRepeat, exclude: new Set([outfitKey(b.outfit)]) });

/** A good outfit at random from the top few. Returns false when there's nothing else. */
export function shuffle(): boolean {
  const pool = suggestions(8, 3);
  if (!pool.length) return false;
  openInBuilder(pool[Math.floor(Math.random() * pool.length)].ids);
  return true;
}

/** Make sure the builder shows something on first visit. */
export function ensureOutfit() {
  if (Object.values(b.outfit).some((id) => id && store.byId.has(id))) return;
  const best = recommend(active(), { opts: builderOpts(), limit: 1 })[0];
  if (best) b.outfit = { ...best.ids };
}
