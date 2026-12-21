// Routing between the four screens. Routes live in the URL hash:
//   #/today   #/closet   #/closet/<item id>   #/build   #/outfits

import { h, $ } from "./dom.js";
import { load, onChange } from "./store.js";
import { renderToday } from "./views/today.js";
import { renderCloset } from "./views/closet.js";
import { renderBuilder } from "./views/builder.js";
import { renderOutfits } from "./views/outfits.js";

const ROUTES = {
  today: { label: "Today", render: renderToday },
  closet: { label: "Closet", render: renderCloset },
  build: { label: "Builder", render: renderBuilder },
  outfits: { label: "Outfits", render: renderOutfits },
};

function parse() {
  const [, name = "today", arg] = location.hash.split("/");
  return { name: ROUTES[name] ? name : "today", arg: arg ? decodeURIComponent(arg) : undefined };
}

let lastRoute = "";

function render() {
  const { name, arg } = parse();
  const root = $("#view");
  // Keep the scroll position when re-rendering the same screen after an edit.
  const sameScreen = lastRoute === name;
  const y = window.scrollY;
  if (name === "closet") ROUTES.closet.render(root, arg ?? null);
  else ROUTES[name].render(root);
  if (sameScreen) window.scrollTo(0, y);
  else window.scrollTo(0, 0);
  lastRoute = name;
  for (const a of document.querySelectorAll(".nav a")) {
    const on = a.dataset.route === name;
    a.classList.toggle("on", on);
    if (on) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
}

function rerenderUnlessTyping() {
  // Don't rebuild the page under someone's cursor.
  const el = document.activeElement;
  if (el && el.matches("input[type=text], textarea") && !el.closest(".save")) return;
  render();
}

async function start() {
  $("#nav").replaceChildren(...Object.entries(ROUTES).map(([k, r]) => h("a", { href: `#/${k}`, "data-route": k }, r.label)));
  try {
    await load();
  } catch (err) {
    console.error(err);
    $("#view").replaceChildren(h("p", { class: "empty" }, "Couldn't reach the wardrobe server. Start it with: python3 app/server.py"));
    return;
  }
  onChange(rerenderUnlessTyping);
  window.addEventListener("hashchange", render);
  render();
}

start();
