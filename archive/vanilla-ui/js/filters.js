// One filter model and filter bar, shared by the closet and the builder:
// search text, colour family, season, your tags, favourites.

import { h, chip, debounce } from "./dom.js";

export const SEASONS = ["spring", "summer", "autumn", "winter"];
export const FAMILY_SWATCH = {
  black: "#1c1c1c", white: "#f6f4ef", grey: "#9a9a9a", beige: "#d8c8a8", brown: "#7a5236", red: "#c0392b",
  pink: "#e8a0a8", orange: "#e07b39", yellow: "#e8b820", green: "#5a8a4a", blue: "#6a9ad0", navy: "#2b3358",
  purple: "#7d5a9e", multi: "conic-gradient(#e07b39, #e8b820, #5a8a4a, #6a9ad0, #7d5a9e, #e07b39)",
};

export const createFilter = () => ({ q: "", families: new Set(), seasons: new Set(), tags: new Set(), favorites: false });

export const isActive = (f) => Boolean(f.q || f.families.size || f.seasons.size || f.tags.size || f.favorites);

export function clearFilter(f) {
  f.q = "";
  f.families.clear();
  f.seasons.clear();
  f.tags.clear();
  f.favorites = false;
}

export function matchesFilter(it, f) {
  if (f.families.size && !f.families.has(it.colors.family)) return false;
  if (f.seasons.size && ![...f.seasons].some((s) => (it.seasons || []).includes(s))) return false;
  if (f.tags.size && ![...f.tags].every((t) => (it.tags || []).includes(t))) return false;
  if (f.favorites && !it.favorite) return false;
  if (f.q) {
    const hay = [it.name, it.category, it.colors.primary?.name, it.colors.family, it.pattern, it.material_guess, ...(it.tags || []), ...(it.style_tags || [])]
      .join(" ").toLowerCase();
    if (!f.q.toLowerCase().split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  return true;
}

const toggle = (set, v) => (set.has(v) ? set.delete(v) : set.add(v));

/**
 * The filter controls. pool: the items the options are drawn from (only colours
 * and tags that exist are offered). onChange: re-render. extra: more chips.
 */
export function filterBar(f, pool, onChange, { placeholder = "Search: “black skirt”, “linen”, “new”…", extra = [] } = {}) {
  const families = [...new Set(pool.map((i) => i.colors.family).filter(Boolean))].sort();
  const tags = [...new Set(pool.flatMap((i) => i.tags || []))].sort();
  const search = h("input", {
    type: "search", class: "search", placeholder, value: f.q, "aria-label": "Search",
    oninput: debounce((e) => {
      f.q = e.target.value;
      onChange();
      // The bar is rebuilt on change: put the cursor back where it was.
      const s = document.querySelector(".filterbar .search");
      if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
    }, 200),
  });
  return h("div", { class: "filterbar" },
    h("div", { class: "filter-top" }, search,
      isActive(f) ? h("button", { type: "button", class: "link", onclick: () => { clearFilter(f); onChange(); } }, "Clear filters") : null),
    h("div", { class: "filter-rows" },
      families.length ? h("div", { class: "frow" }, h("span", { class: "flabel" }, "Colour"),
        h("div", { class: "chips" }, families.map((fam) => h("button", {
          type: "button", class: "swatch-chip" + (f.families.has(fam) ? " on" : ""), title: fam, "aria-label": fam, "aria-pressed": String(f.families.has(fam)),
          style: { background: FAMILY_SWATCH[fam] || "#ccc" }, onclick: () => { toggle(f.families, fam); onChange(); },
        })))) : null,
      h("div", { class: "frow" }, h("span", { class: "flabel" }, "Season"),
        h("div", { class: "chips" }, SEASONS.map((s) => chip(s, f.seasons.has(s), () => { toggle(f.seasons, s); onChange(); })))),
      h("div", { class: "frow" }, h("span", { class: "flabel" }, "Tags"),
        h("div", { class: "chips" },
          chip("♥ favourites", f.favorites, () => { f.favorites = !f.favorites; onChange(); }),
          tags.map((t) => chip(t, f.tags.has(t), () => { toggle(f.tags, t); onChange(); })),
          extra,
        )),
    ),
  );
}
