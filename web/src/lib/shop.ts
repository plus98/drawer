// «خرید»: which new piece would go with the most of the closet. The candidates are
// a fixed pool of basics (data/shop-pool.json) with catalogue images made once by
// tools/make_shop_images.py; they are ranked here against the closet as it is now,
// with the same outfit scoring as everywhere else.

import pool from "../data/shop-pool.json";
import sizes from "../data/shop-images.json";
import type { Item, Outfit, Slot } from "../types";
import { scoreOutfit } from "./scoring";
import { bySlot, slotOf } from "./recommend";

/** An outfit at least this good counts as one the new piece makes possible. */
export const GOOD = 7.5;
/** A piece with fewer good partners than this is "lonely": hard to wear today. */
const LONELY = 3;

export interface ShopPick {
  item: Item;
  slot: Slot;
  /** Good outfits it makes with the closet. */
  good: number;
  /** Closet pieces with few good partners today that it goes with. */
  rescued: Item[];
  /** Pieces of the same type and colour family already in the closet. */
  similar: number;
  /** Its best outfits, best first. */
  best: { outfit: Outfit; score: number }[];
}

type PoolEntry = (typeof pool)[number];
const SIZES = sizes as Record<string, { size_cm: { w: number; h: number }; canvas_cm: number }>;

const asItem = (g: PoolEntry): Item => ({
  ...(g as unknown as Item),
  id: `shop:${g.id}`,
  layer: g.layer as Item["layer"],
  slot: g.slot as Item["slot"],
  image: `shop/${g.id}.webp`,
  thumb: `shop/${g.id}.webp`,
  tags: [], favorite: false, archived: false, wear_count: 0, last_worn: null,
  size_cm: SIZES[g.id]?.size_cm, canvas_cm: SIZES[g.id]?.canvas_cm,
});
export const SHOP_ITEMS: Item[] = pool.filter((g) => SIZES[g.id]).map(asItem);

const empty = (): Outfit => ({ outer: null, top: null, bottom: null, dress: null });
const score = (o: Partial<Outfit>) => scoreOutfit({ ...empty(), ...o }).score;

let cache: { items: Item[]; picks: Record<Slot, ShopPick[]> } | null = null;

/** The best `n` new pieces per slot for this closet (recomputed when the closet changes). */
export function shopPicks(closet: Item[], n = 3): Record<Slot, ShopPick[]> {
  if (cache?.items === closet) return cache.picks;
  const mine = bySlot(closet.filter((i) => !i.archived));

  // What the closet can already do: every top with every bottom, and the dresses.
  const goodCount = new Map<string, number>();
  const bump = (it: Item) => goodCount.set(it.id, (goodCount.get(it.id) || 0) + 1);
  const bases: { outfit: Partial<Outfit>; score: number }[] = [];
  for (const t of mine.top) for (const b of mine.bottom) {
    const s = score({ top: t, bottom: b });
    if (s >= GOOD) { bump(t); bump(b); }
    bases.push({ outfit: { top: t, bottom: b }, score: s });
  }
  for (const d of mine.dress) bases.push({ outfit: { dress: d }, score: score({ dress: d }) });
  // Layers are judged over the closet's best few hundred base outfits: wide enough
  // that a layer which goes with everything stands out from one that goes with some.
  const topBases = [...bases].sort((a, b) => b.score - a.score).slice(0, 250);
  for (const o of mine.outer) for (const base of topBases) if (score({ ...base.outfit, outer: o }) >= GOOD) bump(o);

  const lonely = (it: Item) => (goodCount.get(it.id) || 0) < LONELY;

  function rank(c: Item, slot: Slot): ShopPick {
    const tried: { outfit: Outfit; score: number }[] = [];
    const partners: Item[] = [];
    const tryOutfit = (o: Partial<Outfit>, partner?: Item) => {
      const s = score(o);
      tried.push({ outfit: { ...empty(), ...o }, score: s });
      if (s >= GOOD && partner) partners.push(partner);
    };
    if (slot === "top") mine.bottom.forEach((b) => tryOutfit({ top: c, bottom: b }, b));
    else if (slot === "bottom") mine.top.forEach((t) => tryOutfit({ top: t, bottom: c }, t));
    else if (slot === "dress") {
      tryOutfit({ dress: c });
      mine.outer.forEach((o) => tryOutfit({ dress: c, outer: o }, o));
    } else topBases.forEach((base) => tryOutfit({ ...base.outfit, outer: c }));
    const good = tried.filter((t) => t.score >= GOOD).length;
    const rescued = partners.filter(lonely);
    const similar = mine[slot].filter((x) => x.colors.family === c.colors.family).length;
    tried.sort((a, b) => b.score - a.score);
    return { item: c, slot, good, rescued, similar, best: tried.slice(0, 3) };
  }

  // Worth = outfits it makes, with lonely pieces counting double, less what the
  // closet already has in that colour.
  const worth = (p: ShopPick) => (p.good + p.rescued.length) / (1 + 0.3 * p.similar);
  const picks = {} as Record<Slot, ShopPick[]>;
  for (const slot of ["top", "bottom", "dress", "outer"] as Slot[]) {
    const ranked = SHOP_ITEMS.filter((c) => slotOf(c) === slot).map((c) => rank(c, slot)).sort((a, b) => worth(b) - worth(a));
    const chosen: ShopPick[] = [];
    for (const p of ranked) {  // three different colours
      if (chosen.length < n && !chosen.some((q) => q.item.colors.family === p.item.colors.family)) chosen.push(p);
    }
    picks[slot] = chosen;
  }
  cache = { items: closet, picks };
  return picks;
}
