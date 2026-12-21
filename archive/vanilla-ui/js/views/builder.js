// Builder: put an outfit together. Every slot's options are ranked by how well
// they go with the rest of the outfit, so the best choices come first even
// with dozens of tops.

import { h, toast, shortName } from "../dom.js";
import { SLOTS, scoreOutfit, outfitKey } from "../scoring.js";
import { recommend, rankSlot } from "../recommend.js";
import { store, active, slots, itemsOf, idsOf, builderOpts, saveOutfit, logWear, changed } from "../store.js";
import { stage, outfitCard } from "../stage.js";
import { createFilter, matchesFilter, filterBar, isActive } from "../filters.js";

const LABELS = { outer: "Layer", top: "Top", bottom: "Bottom", dress: "Dress" };
const SHOW_FIRST = 12;
const ui = { filter: createFilter(), expanded: new Set() };
const b = store.builder;

/** Open an outfit (ids) in the builder. */
export function openInBuilder(ids) {
  b.outfit = { outer: null, top: null, bottom: null, dress: null, ...ids };
  b.locks = new Set([...b.locks].filter((s) => b.outfit[s] || s === "outer"));
  location.hash = "#/build";
  changed();
}

/** Start from one item and fill the rest with its best matches. */
export function buildAround(itemId) {
  const item = store.byId.get(itemId);
  if (!item) return;
  const slot = { full_body: "dress" }[item.slot] || (item.layer === "outer" ? "outer" : item.slot);
  const best = recommend(active(), { locked: { [slot]: item }, opts: builderOpts(), limit: 1 })[0];
  b.locks = new Set([slot]);
  openInBuilder(best ? best.ids : { [slot]: itemId });
}

function current() {
  return itemsOf(b.outfit);
}

/** The pieces to match from: the filter's results, plus whatever is already in the outfit. */
function candidates() {
  const inOutfit = new Set(Object.values(b.outfit).filter(Boolean));
  return active().filter((it) => inOutfit.has(it.id) || matchesFilter(it, ui.filter));
}

/** From the closet: swap one piece into the outfit being built. */
export function useInOutfit(itemId) {
  const item = store.byId.get(itemId);
  if (!item) return;
  const slot = { full_body: "dress" }[item.slot] || (item.layer === "outer" ? "outer" : item.slot);
  location.hash = "#/build";
  choose(slot, itemId);
}

function partner(other) {
  const id = b.memory[other];
  return (id && store.byId.get(id)) || slots()[other][0] || null;
}

function choose(slot, id) {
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

function cycle(slot) {
  // "Next" means the next best match, not the next in some fixed order.
  const ranked = rankSlot(candidates(), current(), slot, builderOpts(), partner).map((r) => r.item?.id || null);
  const i = ranked.indexOf(b.outfit[slot]);
  choose(slot, ranked[(i + 1) % ranked.length]);
}

function lockedMap() {
  const m = {};
  for (const s of b.locks) m[s] = b.outfit[s] ? store.byId.get(b.outfit[s]) : null;
  return m;
}

function shuffle() {
  const pool = recommend(candidates(), { locked: lockedMap(), opts: builderOpts(), limit: 8, maxRepeat: 3, exclude: new Set([outfitKey(b.outfit)]) });
  if (!pool.length) return toast(isActive(ui.filter) ? "No other outfits with these locks and filters" : "No other outfits with these locks");
  openInBuilder(pool[Math.floor(Math.random() * pool.length)].ids);
}

function slotPicker(slot, cur) {
  const locked = b.locks.has(slot);
  const canLock = slot === "outer" || Boolean(b.outfit[slot]);
  const ranked = rankSlot(candidates(), cur, slot, builderOpts(), partner);
  const total = ranked.length;
  const showAll = ui.expanded.has(slot);
  const shown = showAll ? ranked : ranked.slice(0, SHOW_FIRST);
  // Keep the current choice visible even when it isn't in the top few.
  const curRow = ranked.find((r) => (r.item?.id || null) === b.outfit[slot]);
  if (curRow && !shown.includes(curRow)) shown.push(curRow);

  return h("section", { class: "picker" },
    h("div", { class: "picker-head" },
      h("h3", {}, LABELS[slot]),
      h("span", { class: "picker-count" }, `best first · ${total}`),
      h("button", {
        type: "button", class: "lock" + (locked ? " on" : ""), disabled: !canLock, "aria-pressed": String(locked),
        title: locked ? "Unlock: shuffle and suggestions may change this" : "Lock: keep this while exploring",
        onclick: () => { locked ? b.locks.delete(slot) : b.locks.add(slot); changed(); },
      }, locked ? "Locked" : "Lock"),
    ),
    h("div", { class: "strip" },
      shown.map((r) => {
        const id = r.item?.id || null;
        const on = id === b.outfit[slot];
        return h("button", {
          type: "button", class: "tile" + (on ? " on" : "") + (r.item ? "" : " none"), "aria-pressed": String(on),
          title: r.item ? `${r.item.name}: outfit would score ${r.score}` : `No layer: outfit would score ${r.score}`,
          onclick: () => choose(slot, id),
        },
          r.item ? h("img", { src: "/" + (r.item.thumb || r.item.image), alt: r.item.name, loading: "lazy" }) : "None",
          h("span", { class: "tile-score" + (r.score >= 8 ? " high" : r.score < 6 ? " low" : "") }, String(r.score)),
        );
      }),
      total > SHOW_FIRST ? h("button", { type: "button", class: "tile more-tile", onclick: () => { showAll ? ui.expanded.delete(slot) : ui.expanded.add(slot); changed(); } },
        showAll ? "Show fewer" : `+${total - SHOW_FIRST} more`) : null,
    ),
  );
}

export function renderBuilder(root) {
  if (!SLOTS.some((s) => b.outfit[s] && store.byId.has(b.outfit[s]))) {
    const best = recommend(active(), { opts: builderOpts(), limit: 1 })[0];
    if (best) b.outfit = { ...best.ids };
  }
  const cur = current();
  const pieces = SLOTS.map((s) => cur[s]).filter(Boolean);
  const { score, reasons } = scoreOutfit(cur, builderOpts());
  const nameInput = h("input", { type: "text", maxlength: 80, placeholder: "Name this outfit", "aria-label": "Outfit name" });
  const key = outfitKey(b.outfit);
  const isSaved = store.saved.some((o) => outfitKey(o.slots) === key);

  const suggestions = recommend(candidates(), { locked: lockedMap(), opts: builderOpts(), limit: 6, maxRepeat: 2, exclude: new Set([key]) });
  const filtering = isActive(ui.filter);

  root.replaceChildren(h("div", { class: "page builder" },
    h("section", { class: "builder-main" },
      h("div", { class: "card stage-card" },
        stage(cur, { onCycle: cycle, guides: true }),
        h("ul", { class: "wearing" }, pieces.map((it) => h("li", {},
          h("span", { class: "dot", style: { background: it.colors.primary.hex } }), h("span", {}, it.name),
          it.size_cm ? h("span", { class: "len" }, `${Math.round(it.size_cm.h)} cm`) : null))),
        h("div", { class: "actions" },
          h("button", { type: "button", class: "btn", onclick: shuffle, title: "Swap every unlocked piece for a good match" }, "Shuffle"),
          h("button", { type: "button", class: "btn", disabled: !pieces.length, onclick: () => logWear(idsOf(cur)).then(() => toast("Logged as today's outfit")) }, "Wear today"),
          h("form", {
            class: "save",
            onsubmit: (e) => {
              e.preventDefault();
              if (!pieces.length) return;
              const name = nameInput.value.trim() || pieces.map(shortName).join(" + ");
              saveOutfit(name, idsOf(cur), score).then(() => toast(`Saved “${name}”`)).catch(() => toast("Couldn't save; is the server running?"));
            },
          }, nameInput, h("button", { type: "submit", class: "btn primary", disabled: isSaved }, isSaved ? "Saved" : "Save outfit")),
        ),
      ),
      h("div", { class: "card score-card" },
        h("div", { class: "score-head" }, h("h2", {}, "How it works together"), h("div", { class: "score" }, h("strong", {}, String(score)), h("span", {}, "/10"))),
        h("div", { class: "meter" }, h("div", { style: { width: `${score * 10}%` }, "data-level": score >= 8 ? "high" : score >= 6 ? "mid" : "low" })),
        h("ul", { class: "reasons" }, reasons.map((r) => h("li", { class: r.ok ? "ok" : "warn" }, h("span", { class: "mark", "aria-hidden": "true" }, r.ok ? "✓" : "!"), r.text))),
      ),
    ),
    h("section", { class: "builder-side" },
      h("div", { class: "card pickers" },
        h("h2", {}, "Match from"),
        filterBar(ui.filter, active(), changed, { placeholder: "Filter: “black”, “linen”, “new”…" }),
        filtering ? h("p", { class: "hint" }, `Matching from ${candidates().length} of ${active().length} pieces. Pieces already in the outfit always stay.`) : null,
        SLOTS.map((s) => slotPicker(s, cur))),
      h("div", { class: "card" },
        h("h2", {}, (b.locks.size ? "Best matches for your locked pieces" : "Best matches") + (filtering ? " (filtered)" : "")),
        suggestions.length
          ? h("div", { class: "cards" }, suggestions.map((r) => outfitCard(r.outfit, { score: r.score, label: SLOTS.map((s) => r.outfit[s]).filter(Boolean).map(shortName).join(" + "), onOpen: () => openInBuilder(r.ids) })))
          : h("p", { class: "empty" }, "No other combinations with these locks."),
      ),
    ),
  ));
}
