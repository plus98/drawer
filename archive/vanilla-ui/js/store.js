// App state and everything that talks to the server.

import { SLOTS, outfitKey } from "./scoring.js";
import { bySlot, slotOf } from "./recommend.js";

export const store = {
  items: [],
  byId: new Map(),
  saved: [],
  wears: [],
  feedback: {},
  // Today's context, remembered between visits.
  context: JSON.parse(localStorage.getItem("context") || "null") || { weather: "mild", occasion: "casual", temp: null, tempDay: null },
  // The outfit being built, kept while moving between screens.
  builder: { outfit: { outer: null, top: null, bottom: null, dress: null }, locks: new Set(), memory: { top: null, bottom: null } },
};

const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
export const changed = () => listeners.forEach((fn) => fn());

export function todayISO(d = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function setContext(patch) {
  Object.assign(store.context, patch);
  localStorage.setItem("context", JSON.stringify(store.context));
  changed();
}

async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}`);
  return res.json();
}

function indexItems(items) {
  store.items = items;
  store.byId = new Map(items.map((i) => [i.id, i]));
}

export async function load() {
  const [items, saved, wears, feedback] = await Promise.all([
    api("GET", "/api/items"),
    api("GET", "/api/outfits"),
    api("GET", "/api/wears"),
    api("GET", "/api/feedback"),
  ]);
  indexItems(items);
  store.saved = saved;
  store.wears = wears;
  store.feedback = feedback;
}

// ---------- derived ----------
export const active = () => store.items.filter((i) => !i.archived && slotOf(i));
export const slots = () => bySlot(store.items);
export const itemsOf = (ids) => Object.fromEntries(SLOTS.map((s) => [s, (ids[s] && store.byId.get(ids[s])) || null]));
export const idsOf = (outfit) => Object.fromEntries(SLOTS.map((s) => [s, outfit[s]?.id || null]));
export const isComplete = (ids) => SLOTS.every((s) => !ids[s] || store.byId.has(ids[s]));

export function personal() {
  return { feedback: store.feedback, savedKeys: new Set(store.saved.map((o) => outfitKey(o.slots))) };
}

/** Scoring options for "today": weather, occasion, personal history. The real
 *  weather decides warmth, so season tags are left out (they'd only add noise). */
export function todayOpts() {
  return {
    weather: store.context.weather,
    occasion: store.context.occasion,
    personal: personal(),
    today: todayISO(),
  };
}

/** Scoring options for the builder: style and personal history, no weather. */
export const builderOpts = () => ({ personal: personal(), today: todayISO() });

// ---------- mutations ----------
export async function updateItem(id, changes) {
  const item = await api("PATCH", `/api/items/${encodeURIComponent(id)}`, changes);
  indexItems(store.items.map((i) => (i.id === id ? item : i)));
  changed();
  return item;
}

export async function saveOutfit(name, ids, score) {
  const o = await api("POST", "/api/outfits", { name, slots: ids, score });
  store.saved.unshift(o);
  changed();
  return o;
}

export async function deleteOutfit(id) {
  await api("DELETE", `/api/outfits/${id}`);
  store.saved = store.saved.filter((o) => o.id !== id);
  changed();
}

async function refreshItems() {
  indexItems(await api("GET", "/api/items")); // wear counts live on items
}

export async function logWear(ids, day = todayISO()) {
  const w = await api("POST", "/api/wears", { slots: ids, day });
  store.wears.unshift(w);
  await refreshItems();
  changed();
  return w;
}

export async function deleteWear(id) {
  await api("DELETE", `/api/wears/${id}`);
  store.wears = store.wears.filter((w) => w.id !== id);
  await refreshItems();
  changed();
}

export async function setFeedback(ids, verdict) {
  await api("POST", "/api/feedback", { slots: ids, verdict });
  const key = outfitKey(ids);
  if (verdict === 0) delete store.feedback[key];
  else store.feedback[key] = verdict;
  changed();
}
