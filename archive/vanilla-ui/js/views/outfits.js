// Outfits: saved sets, and the history of what was worn.

import { h, toast } from "../dom.js";
import { SLOTS, scoreOutfit } from "../scoring.js";
import { store, itemsOf, isComplete, builderOpts, deleteOutfit, logWear, deleteWear, todayISO } from "../store.js";
import { outfitCard } from "../stage.js";
import { openInBuilder } from "./builder.js";

const fmtDay = (d) => new Date(d + "T12:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

export function renderOutfits(root) {
  const saved = store.saved.filter((o) => isComplete(o.slots));
  const wears = store.wears.filter((w) => isComplete(w.slots));
  const today = todayISO();
  const timesWorn = (o) => wears.filter((w) => SLOTS.every((s) => (w.slots[s] || null) === (o.slots[s] || null))).length;

  const savedSection = h("section", { class: "card" },
    h("h2", {}, `Saved outfits · ${saved.length}`),
    saved.length
      ? h("div", { class: "cards" }, saved.map((o) => {
          const n = timesWorn(o);
          return outfitCard(itemsOf(o.slots), {
            score: scoreOutfit(itemsOf(o.slots), builderOpts()).score,
            label: o.name,
            note: n ? `worn ${n}×` : "not worn yet",
            onOpen: () => openInBuilder(o.slots),
            actions: [
              h("button", { type: "button", class: "link", onclick: () => logWear(o.slots).then(() => toast(`Wearing “${o.name}” today`)) }, "Wear today"),
              h("button", { type: "button", class: "link danger", onclick: () => { if (confirm(`Delete “${o.name}”?`)) deleteOutfit(o.id).then(() => toast("Deleted")); } }, "Delete"),
            ],
          });
        }))
      : h("p", { class: "empty" }, "Nothing saved yet. Build an outfit and press “Save outfit”."),
  );

  // History, grouped by day.
  const days = [...new Set(wears.map((w) => w.day))];
  const historySection = h("section", { class: "card" },
    h("h2", {}, "What you wore"),
    days.length
      ? days.map((d) => h("div", { class: "day" },
          h("h3", {}, d === today ? "Today" : fmtDay(d)),
          h("div", { class: "cards" }, wears.filter((w) => w.day === d).map((w) => outfitCard(itemsOf(w.slots), {
            label: SLOTS.map((s) => itemsOf(w.slots)[s]).filter(Boolean).map((i) => i.category).join(" + "),
            onOpen: () => openInBuilder(w.slots),
            actions: [h("button", { type: "button", class: "link danger", onclick: () => deleteWear(w.id).then(() => toast("Removed")) }, "Remove")],
          }))),
        ))
      : h("p", { class: "empty" }, "Nothing logged yet. Press “Wear this” on the Today screen."),
  );

  root.replaceChildren(h("div", { class: "page outfits" },
    h("header", { class: "page-head" }, h("h1", {}, "Outfits")),
    savedSection, historySection));
}
