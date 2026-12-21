// Today: "what do I wear?" — context in, three different outfits out.

import { h, chip, toast, shortName } from "../dom.js";
import { WEATHER, OCCASIONS, SLOTS, outfitKey, seasonOf, weatherFromTemp } from "../scoring.js";
import { recommend } from "../recommend.js";
import { store, active, todayOpts, todayISO, setContext, logWear, deleteWear, setFeedback, itemsOf, isComplete } from "../store.js";
import { stage, outfitCard } from "../stage.js";
import { openInBuilder } from "./builder.js";

let skipped = new Set(); // outfits shown and passed over with "show others"

async function useLocalWeather(btn) {
  if (!navigator.geolocation) return toast("This browser can't share a location");
  btn.disabled = true;
  btn.textContent = "Checking the weather…";
  navigator.geolocation.getCurrentPosition(
    async ({ coords }) => {
      try {
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords.latitude.toFixed(2)}&longitude=${coords.longitude.toFixed(2)}&current=apparent_temperature`;
        const data = await (await fetch(url)).json();
        const temp = Math.round(data.current.apparent_temperature);
        setContext({ temp, tempDay: todayISO(), weather: weatherFromTemp(temp) });
        toast(`Feels like ${temp}°C where you are`);
      } catch {
        toast("Couldn't get the weather; pick it by hand");
        btn.disabled = false;
      }
    },
    () => {
      toast("Location not shared; pick the weather by hand");
      btn.disabled = false;
      btn.textContent = "Use my local weather";
    },
    { timeout: 10000, maximumAge: 3600000 },
  );
}

function reasonsSummary(reasons) {
  // Lead with the strongest warning if there is one, then the strongest positives.
  const warn = reasons.filter((r) => !r.ok).sort((a, b) => a.weight - b.weight)[0];
  const good = reasons.filter((r) => r.ok).sort((a, b) => b.weight - a.weight).slice(0, warn ? 1 : 2);
  return h("ul", { class: "reasons compact" },
    good.map((r) => h("li", { class: "ok" }, h("span", { class: "mark", "aria-hidden": "true" }, "✓"), r.text)),
    warn ? h("li", { class: "warn" }, h("span", { class: "mark", "aria-hidden": "true" }, "!"), warn.text) : null,
  );
}

export function renderToday(root) {
  const ctx = store.context;
  const today = todayISO();
  const wornToday = store.wears.filter((w) => w.day === today && isComplete(w.slots));
  const items = active();

  const header = h("section", { class: "today-head" },
    h("div", {},
      h("h1", {}, new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })),
      h("p", { class: "sub" }, `It's ${seasonOf()}. Tell me about your day and I'll pick three outfits.`),
    ),
  );

  const weatherBtn = h("button", { type: "button", class: "link-btn", onclick: (e) => useLocalWeather(e.currentTarget) },
    ctx.temp != null && ctx.tempDay === today ? `Feels like ${ctx.temp}°C here · refresh` : "Use my local weather");
  const context = h("section", { class: "card context" },
    h("div", { class: "ctx-row" },
      h("h3", {}, "Weather"),
      h("div", { class: "chips" }, Object.entries(WEATHER).map(([k, v]) =>
        chip(v.label, ctx.weather === k, () => { skipped = new Set(); setContext({ weather: k }); }, { title: v.hint }))),
      weatherBtn,
    ),
    h("div", { class: "ctx-row" },
      h("h3", {}, "Occasion"),
      h("div", { class: "chips" }, Object.entries(OCCASIONS).map(([k, v]) =>
        chip(v.label, ctx.occasion === k, () => { skipped = new Set(); setContext({ occasion: k }); }))),
    ),
  );

  const worn = wornToday.length
    ? h("section", { class: "card worn-today" },
        h("h2", {}, "You're wearing"),
        h("div", { class: "worn-list" }, wornToday.map((w) => {
          const o = itemsOf(w.slots);
          return h("div", { class: "worn-item" },
            stage(o, { small: true }),
            h("div", {},
              h("p", {}, SLOTS.map((s) => o[s]).filter(Boolean).map(shortName).join(" + ")),
              h("button", { type: "button", class: "link", onclick: () => deleteWear(w.id).then(() => toast("Removed from today")) }, "Undo"),
            ));
        })),
      )
    : null;

  const picks = recommend(items, { opts: todayOpts(), limit: 3, maxRepeat: 1, exclude: skipped });
  const cards = picks.length
    ? picks.map((r) => {
        const already = wornToday.some((w) => outfitKey(w.slots) === r.key);
        return h("article", { class: "card pick" },
          h("button", { type: "button", class: "pick-stage", title: "Open in the builder", onclick: () => openInBuilder(r.ids) }, stage(r.outfit, { small: true })),
          h("div", { class: "pick-body" },
            h("div", { class: "pick-score" }, h("strong", {}, String(r.score)), h("span", {}, "/10")),
            h("p", { class: "pick-names" }, SLOTS.map((s) => r.outfit[s]).filter(Boolean).map((i) => i.name).join(" · ")),
            reasonsSummary(r.reasons),
            h("div", { class: "pick-actions" },
              h("button", { type: "button", class: "btn primary", disabled: already, onclick: () => logWear(r.ids).then(() => toast("Logged as today's outfit")) }, already ? "Wearing it" : "Wear this"),
              h("button", { type: "button", class: "btn", onclick: () => openInBuilder(r.ids) }, "Adjust"),
              h("button", { type: "button", class: "btn ghost", title: "Don't suggest this combination again", onclick: () => setFeedback(r.ids, -1).then(() => toast("Got it, I won't suggest that one")) }, "Not for me"),
            ),
          ));
      })
    : [h("p", { class: "empty" }, "No outfits to suggest yet. Add tops and bottoms, or a dress, in your closet.")];

  const more = picks.length
    ? h("div", { class: "more" }, h("button", { type: "button", class: "btn", onclick: () => { picks.forEach((p) => skipped.add(p.key)); renderToday(root); } }, "Show three others"))
    : null;

  // The last week, so it's easy to avoid repeating yourself.
  const recent = store.wears.filter((w) => w.day !== today && isComplete(w.slots)).slice(0, 6);
  const history = recent.length
    ? h("section", { class: "card" },
        h("h2", {}, "Recently worn"),
        h("div", { class: "cards" }, recent.map((w) => outfitCard(itemsOf(w.slots), {
          label: new Date(w.day + "T12:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }),
          onOpen: () => openInBuilder(w.slots),
        }))),
      )
    : null;

  root.replaceChildren(h("div", { class: "page today" }, header, context, worn, h("section", { class: "picks" }, cards), more, history));
}
