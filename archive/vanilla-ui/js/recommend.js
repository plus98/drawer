// Finding good outfits without trying every combination.
// With ~200 items there are tens of thousands of top × bottom × layer
// combinations, so we rank in stages: best bases first (top+bottom pairs, or
// dresses), then try layers only on the strongest bases.

import { SLOTS, scoreOutfit, outfitKey } from "./scoring.js";

export function slotOf(item) {
  if (item.slot === "full_body") return "dress";
  if (item.slot === "top") return item.layer === "outer" ? "outer" : "top";
  if (item.slot === "bottom") return "bottom";
  return null; // shoes, accessories…: not part of outfits yet
}

export function bySlot(items) {
  const out = { outer: [], top: [], bottom: [], dress: [] };
  for (const it of items) {
    const s = slotOf(it);
    if (s && !it.archived) out[s].push(it);
  }
  return out;
}

const ids = (o) => Object.fromEntries(SLOTS.map((s) => [s, o[s]?.id || null]));

/**
 * Best complete outfits.
 *   locked: {slot: item|null} — slots that must stay as given (null = must be empty)
 *   opts:   scoring options (weather, occasion, season, personal, today)
 *   limit:  how many to return
 *   maxRepeat: how often one item may appear in the results (diversity)
 *   exclude: outfit keys to leave out
 */
export function recommend(items, { locked = {}, opts = {}, limit = 6, maxRepeat = 2, exclude = new Set(), pairPool = 60, dressPool = 25 } = {}) {
  const by = bySlot(items);
  const pick = (slot) => (slot in locked ? [locked[slot]] : by[slot]);
  const baseOpts = { ...opts, weather: undefined }; // layers decide most of the weather fit

  const wantDress = locked.dress != null;
  const wantSeparates = locked.top != null || locked.bottom != null;
  let bases = [];
  if (!wantDress) {
    for (const top of pick("top")) for (const bottom of pick("bottom")) {
      if (top && bottom) bases.push({ top, bottom, dress: null, s: scoreOutfit({ top, bottom }, baseOpts).score });
    }
    bases = bases.sort((a, b) => b.s - a.s).slice(0, pairPool);
  }
  if (!wantSeparates) {
    const dresses = pick("dress").filter(Boolean)
      .map((dress) => ({ top: null, bottom: null, dress, s: scoreOutfit({ dress }, baseOpts).score }))
      .sort((a, b) => b.s - a.s).slice(0, dressPool);
    bases = bases.concat(dresses);
  }

  const outers = "outer" in locked ? [locked.outer] : [null, ...by.outer];
  const ranked = [];
  for (const base of bases) for (const outer of outers) {
    const outfit = { outer, top: base.top, bottom: base.bottom, dress: base.dress };
    const key = outfitKey(ids(outfit));
    if (exclude.has(key)) continue;
    ranked.push({ outfit, ids: ids(outfit), key, ...scoreOutfit(outfit, opts) });
  }
  ranked.sort((a, b) => b.score - a.score || (a.key < b.key ? -1 : 1));
  return diversify(ranked, limit, maxRepeat);
}

/** Take the best outfits, but no item more than maxRepeat times. Relaxes if it must. */
export function diversify(ranked, limit, maxRepeat) {
  for (let cap = maxRepeat; cap <= limit; cap++) {
    const used = new Map();
    const picked = [];
    for (const r of ranked) {
      const its = SLOTS.map((s) => r.ids[s]).filter(Boolean);
      if (its.some((id) => (used.get(id) || 0) >= cap)) continue;
      its.forEach((id) => used.set(id, (used.get(id) || 0) + 1));
      picked.push(r);
      if (picked.length === limit) return picked;
    }
    if (picked.length === limit || cap === limit) return picked;
  }
  return ranked.slice(0, limit);
}

/**
 * Every option for one slot, ranked by how the whole outfit scores with it.
 *   current: {outer, top, bottom, dress} items of the outfit being built
 *   partner: function(slot) → item to pair with when switching between a dress and separates
 */
export function rankSlot(items, current, slot, opts = {}, partner = () => null) {
  const by = bySlot(items);
  const options = slot === "outer" ? [null, ...by.outer] : by[slot];
  return options
    .map((item) => {
      const o = { ...current, [slot]: item };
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
