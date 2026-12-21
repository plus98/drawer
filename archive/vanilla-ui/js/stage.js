// The outfit board: a body frame in centimetres, so every piece is drawn at its
// real size (measured against the 40 cm hanger in each photo). Tops, dresses
// and layers hang from the shoulder line (y = 0); bottoms from the waist.

import { h } from "./dom.js";

export const WAIST_CM = 40; // shoulder to waist; average adult
const VIEW = { x0: 0, x1: 132, y0: -6, y1: 160 };
const CENTER = { outer: 32, main: 100 };
const FALLBACK_CANVAS = { outer: 100, top: 75, bottom: 120, dress: 115 }; // items without a measured size
const W = VIEW.x1 - VIEW.x0;
const H = VIEW.y1 - VIEW.y0;
const pct = (v, span) => `${(v / span) * 100}%`;
const LABELS = { outer: "layer", top: "top", bottom: "bottom", dress: "dress" };

function piece(slot, item, onCycle, centered) {
  const canvas = item.canvas_cm || FALLBACK_CANVAS[slot];
  const size = item.size_cm || { w: canvas * 0.5, h: canvas * 0.88 };
  const cx = slot === "outer" ? CENTER.outer : centered ? (VIEW.x0 + VIEW.x1) / 2 : CENTER.main;
  const top = slot === "bottom" ? WAIST_CM : 0;
  // The element is the garment's own box; the square PNG around it overflows invisibly.
  const box = {
    left: pct(cx - size.w / 2 - VIEW.x0, W), top: pct(top - VIEW.y0, H),
    width: pct(size.w, W), height: pct(size.h, H),
  };
  const art = h("img", {
    src: "/" + item.image, alt: item.name, draggable: "false", loading: "lazy",
    style: {
      left: pct(-(canvas - size.w) / 2, size.w), top: pct(-(canvas - size.h) / 2, size.h),
      width: pct(canvas, size.w), height: pct(canvas, size.h),
    },
  });
  if (!onCycle) return h("div", { class: `piece ${slot}`, style: box }, art);
  return h("button", {
    type: "button", class: `piece ${slot}`, style: box,
    title: `${item.name}: click for the next ${LABELS[slot]}`, onclick: () => onCycle(slot),
  }, art);
}

/** outfit: {outer, top, bottom, dress} items. onCycle(slot) makes pieces clickable. */
export function stage(outfit, { onCycle = null, guides = false, small = false } = {}) {
  const els = [];
  if (guides) {
    for (const [y, label] of [[0, "shoulders"], [WAIST_CM, "waist"]]) {
      els.push(h("div", { class: "guide", style: { top: pct(y - VIEW.y0, H) } }, h("span", {}, label)));
    }
  }
  // Cards without a layer centre the outfit; the builder keeps room for one.
  const centered = small && !outfit.outer;
  for (const slot of ["bottom", "top", "dress", "outer"]) {
    if (outfit[slot]) els.push(piece(slot, outfit[slot], onCycle, centered));
  }
  if (!outfit.outer && onCycle) {
    els.push(h("button", {
      type: "button", class: "placeholder", onclick: () => onCycle("outer"),
      style: { left: pct(CENTER.outer - 22 - VIEW.x0, W), top: pct(-VIEW.y0, H), width: pct(44, W), height: pct(60, H) },
    }, "+ Add a layer"));
  }
  return h("div", { class: "stage" + (small ? " small" : "") }, els);
}

/** A compact outfit card: board, score badge, label, and optional actions. */
export function outfitCard(outfit, { score, label, onOpen, actions = [], note } = {}) {
  return h("article", { class: "ocard" },
    h("button", { type: "button", class: "ocard-stage", title: "Open in the builder", onclick: onOpen }, stage(outfit, { small: true })),
    h("div", { class: "ocard-body" },
      h("div", { class: "ocard-title" },
        score != null ? h("span", { class: "badge" }, String(score)) : null,
        h("span", { class: "ocard-label" }, label),
      ),
      note ? h("p", { class: "ocard-note" }, note) : null,
      actions.length ? h("div", { class: "ocard-actions" }, actions) : null,
    ),
  );
}
