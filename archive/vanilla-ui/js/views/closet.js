// Closet: every item, findable in seconds, with an editor for its details.

import { h, chip, toast, safeHex } from "../dom.js";
import { slotOf } from "../recommend.js";
import { store, updateItem } from "../store.js";
import { createFilter, matchesFilter, filterBar, SEASONS } from "../filters.js";
import { buildAround, useInOutfit } from "./builder.js";

const SLOT_TABS = [["all", "All"], ["top", "Tops"], ["bottom", "Bottoms"], ["dress", "Dresses"], ["outer", "Layers"]];
const SUGGESTED_TAGS = ["new", "old", "favourite fit", "needs repair", "warm", "cold"];
const SORTS = {
  category: ["Category", (a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)],
  colour: ["Colour", (a, b) => (a.colors.family || "").localeCompare(b.colors.family || "") || a.name.localeCompare(b.name)],
  most: ["Most worn", (a, b) => b.wear_count - a.wear_count],
  least: ["Least worn", (a, b) => a.wear_count - b.wear_count || (a.last_worn || "").localeCompare(b.last_worn || "")],
};

const view = { slot: "all", archived: false, sort: "category", open: null, filter: createFilter() };

function matches(it) {
  if (Boolean(it.archived) !== view.archived) return false;
  if (view.slot !== "all" && slotOf(it) !== view.slot) return false;
  return matchesFilter(it, view.filter);
}

const toggle = (set, v) => (set.has(v) ? set.delete(v) : set.add(v));

export function renderCloset(root, openId) {
  if (openId !== undefined) view.open = openId;
  const all = store.items.filter((i) => slotOf(i));
  const shown = all.filter(matches).sort(SORTS[view.sort][1]);
  const pool = all.filter((i) => Boolean(i.archived) === view.archived);
  const count = (slot) => pool.filter((i) => slot === "all" || slotOf(i) === slot).length;
  const rerender = () => renderCloset(root);

  const filters = h("section", { class: "card filters" },
    h("div", { class: "tabs", role: "tablist" }, SLOT_TABS.map(([k, label]) =>
      h("button", { type: "button", role: "tab", class: "tab" + (view.slot === k ? " on" : ""), "aria-selected": String(view.slot === k), onclick: () => { view.slot = k; rerender(); } },
        label, h("span", { class: "count" }, String(count(k)))))),
    filterBar(view.filter, pool, rerender, {
      extra: [chip(view.archived ? "Showing archived" : "Archived", view.archived, () => { view.archived = !view.archived; rerender(); })],
    }),
    h("label", { class: "sort" }, "Sort ",
      h("select", { onchange: (e) => { view.sort = e.target.value; rerender(); } },
        Object.entries(SORTS).map(([k, [label]]) => h("option", { value: k, selected: view.sort === k }, label)))),
  );

  const grid = shown.length
    ? h("div", { class: "grid" }, shown.map((it) => h("button", {
        type: "button", class: "item-card" + (view.open === it.id ? " on" : ""), onclick: () => { location.hash = `#/closet/${it.id}`; },
      },
        h("div", { class: "item-thumb" }, h("img", { src: "/" + (it.thumb || it.image), alt: "", loading: "lazy" }), it.favorite ? h("span", { class: "fav", title: "Favourite" }, "♥") : null),
        h("div", { class: "item-meta" },
          h("span", { class: "item-name" }, it.name),
          h("span", { class: "item-sub" }, h("span", { class: "dot", style: { background: safeHex(it.colors.primary?.hex) } }), `${it.category} · ${it.wear_count ? `worn ${it.wear_count}×` : "not worn yet"}`),
        ),
      )))
    : h("p", { class: "empty" }, "Nothing matches these filters.");

  const item = view.open && store.byId.get(view.open);
  root.replaceChildren(h("div", { class: "page closet" + (item ? " with-drawer" : "") },
    h("div", { class: "closet-main" },
      h("header", { class: "page-head" }, h("h1", {}, "Closet"), h("p", { class: "sub" }, `${shown.length} of ${pool.length} pieces`)),
      filters, grid),
    item ? drawer(item) : null,
  ));
}

// ---------- item editor ----------
function field(label, control) {
  return h("label", { class: "field" }, h("span", {}, label), control);
}

function scale(label, value, onPick, words) {
  return h("div", { class: "field" }, h("span", {}, label),
    h("div", { class: "scale", role: "group", "aria-label": label }, [1, 2, 3, 4, 5].map((n) =>
      h("button", { type: "button", class: "step" + (n === value ? " on" : ""), title: words[n - 1], "aria-pressed": String(n === value), onclick: () => onPick(n) }, String(n)))),
    h("small", { class: "hint" }, words[(value || 1) - 1]));
}

function drawer(it) {
  const save = (changes, msg) => updateItem(it.id, changes).then(() => msg && toast(msg)).catch(() => toast("Couldn't save; is the server running?"));
  const tagInput = h("input", {
    type: "text", placeholder: "Add a tag and press Enter", "aria-label": "Add a tag",
    onkeydown: (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      const t = e.target.value.trim().toLowerCase();
      if (t && !(it.tags || []).includes(t)) save({ tags: [...(it.tags || []), t] });
    },
  });
  const slotValue = slotOf(it);
  const close = () => { location.hash = "#/closet"; };

  return h("aside", { class: "drawer card", "aria-label": `Details for ${it.name}` },
    h("div", { class: "drawer-head" },
      h("button", { type: "button", class: "icon-btn", title: "Close", "aria-label": "Close", onclick: close }, "✕"),
      h("button", { type: "button", class: "icon-btn" + (it.favorite ? " on" : ""), title: it.favorite ? "Remove from favourites" : "Add to favourites", "aria-pressed": String(Boolean(it.favorite)), onclick: () => save({ favorite: !it.favorite }) }, it.favorite ? "♥" : "♡"),
    ),
    h("div", { class: "drawer-img" }, h("img", { src: "/" + it.image, alt: it.name })),
    h("p", { class: "drawer-stats" },
      it.size_cm ? `${Math.round(it.size_cm.w)} × ${Math.round(it.size_cm.h)} cm · ` : "",
      it.wear_count ? `worn ${it.wear_count}×, last on ${new Date(it.last_worn + "T12:00").toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : "not worn yet",
      ` · in ${store.saved.filter((o) => Object.values(o.slots).includes(it.id)).length} saved outfits`,
    ),
    h("div", { class: "drawer-actions" },
      h("button", { type: "button", class: "btn primary", onclick: () => buildAround(it.id), title: "Start a new outfit from this piece" }, "Build around this"),
      h("button", { type: "button", class: "btn", onclick: () => useInOutfit(it.id), title: "Swap it into the outfit you're building" }, "Put in outfit"),
      h("button", { type: "button", class: "btn", onclick: () => save({ archived: !it.archived }, it.archived ? "Back in your closet" : "Archived: it won't be suggested") }, it.archived ? "Unarchive" : "Archive"),
    ),
    h("div", { class: "form" },
      field("Name", h("input", { type: "text", value: it.name, onchange: (e) => e.target.value.trim() && save({ name: e.target.value.trim() }) })),
      h("div", { class: "two" },
        field("Wear on", h("select", {
          onchange: (e) => {
            const v = e.target.value;
            const map = { top: { slot: "top", layer: "base" }, outer: { slot: "top", layer: "outer" }, bottom: { slot: "bottom", layer: null }, dress: { slot: "full_body", layer: "base" } };
            save(map[v], "Moved");
          },
        }, [["top", "Top"], ["bottom", "Bottom"], ["dress", "Dress / one-piece"], ["outer", "Layer (jacket, cardigan…)"]].map(([v, l]) => h("option", { value: v, selected: slotValue === v }, l)))),
        field("Category", h("input", { type: "text", value: it.category, onchange: (e) => e.target.value.trim() && save({ category: e.target.value.trim().toLowerCase() }) })),
      ),
      h("div", { class: "two" },
        field("Colour", h("div", { class: "color-field" },
          h("input", { type: "color", value: safeHex(it.colors.primary?.hex), "aria-label": "Main colour", onchange: (e) => save({ colors: { primary: { ...it.colors.primary, hex: e.target.value } } }) }),
          h("input", { type: "text", value: it.colors.primary?.name || "", "aria-label": "Colour name", onchange: (e) => save({ colors: { primary: { ...it.colors.primary, name: e.target.value.trim() } } }) }),
        )),
        field("Neutral?", h("div", { class: "chips" },
          chip("Neutral", it.colors.is_neutral, () => save({ colors: { is_neutral: true } })),
          chip("Accent", !it.colors.is_neutral, () => save({ colors: { is_neutral: false } })),
        )),
      ),
      field("Pattern", h("select", { onchange: (e) => save({ pattern: e.target.value }) },
        ["solid", "striped", "checked", "floral", "geometric", "animal", "graphic", "other"].map((p) => h("option", { value: p, selected: it.pattern === p }, p)))),
      scale("Formality", it.formality, (n) => save({ formality: n }), ["lounge", "casual", "smart-casual", "business", "formal"]),
      scale("Warmth", it.warmth, (n) => save({ warmth: n }), ["very light", "light", "medium", "warm", "heavy winter"]),
      h("div", { class: "field" }, h("span", {}, "Seasons"),
        h("div", { class: "chips" }, SEASONS.map((s) => chip(s, (it.seasons || []).includes(s), () => {
          const cur = new Set(it.seasons || []);
          toggle(cur, s);
          save({ seasons: SEASONS.filter((x) => cur.has(x)) });
        })))),
      h("div", { class: "field" }, h("span", {}, "Your tags"),
        h("div", { class: "chips" },
          (it.tags || []).map((t) => h("button", { type: "button", class: "chip on removable", title: `Remove “${t}”`, onclick: () => save({ tags: it.tags.filter((x) => x !== t) }) }, t, " ✕")),
          SUGGESTED_TAGS.filter((t) => !(it.tags || []).includes(t)).map((t) => chip("+ " + t, false, () => save({ tags: [...(it.tags || []), t] }))),
        ),
        tagInput),
      field("Notes", h("textarea", { rows: 2, placeholder: "Fit, care, where it's from…", onchange: (e) => save({ notes: e.target.value }) }, it.notes || "")),
    ),
  );
}
