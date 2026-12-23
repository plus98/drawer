// App state and everything that talks to the server. One plain object, with a
// version number React subscribes to: any change re-renders the screen.

import { useSyncExternalStore } from "react";
import type { CatalogStatus, Item, OutfitIds, SavedOutfit, Slot, Wear } from "../types";
import { SLOTS, outfitKey, type Occasion, type Weather, type ScoreOpts, type Personal } from "./scoring";
import { bySlot, slotOf } from "./recommend";

export interface Context {
  weather: Weather;
  occasion: Occasion;
  temp: number | null;
  tempDay: string | null;
}

export const store = {
  loaded: false,
  error: null as string | null,
  items: [] as Item[],
  byId: new Map<string, Item>(),
  saved: [] as SavedOutfit[],
  wears: [] as Wear[],
  feedback: {} as Record<string, number>,
  /** Catalogue images: the background job and whether a key is saved. */
  catalog: null as CatalogStatus | null,
  // Today's context, remembered between visits.
  context: (JSON.parse(localStorage.getItem("context") || "null") as Context | null) ?? { weather: "mild", occasion: "casual", temp: null, tempDay: null },
  // The outfit being built, kept while moving between screens.
  builder: {
    outfit: { outer: null, top: null, bottom: null, dress: null } as OutfitIds,
    locks: new Set<Slot>(),
    memory: { top: null as string | null, bottom: null as string | null },
    /** Top drawn behind the bottom (tucked in), remembered between visits. */
    tucked: localStorage.getItem("tucked") === "1",
  },
};

let version = 0;
const listeners = new Set<() => void>();
export function changed() {
  version++;
  listeners.forEach((fn) => fn());
}
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
/** Re-render on every store change. Returns the store's version. */
export const useStore = () => useSyncExternalStore(subscribe, () => version);

export function todayISO(d = new Date()) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function setTucked(tucked: boolean) {
  store.builder.tucked = tucked;
  localStorage.setItem("tucked", tucked ? "1" : "0");
  changed();
}

export function setContext(patch: Partial<Context>) {
  Object.assign(store.context, patch);
  localStorage.setItem("context", JSON.stringify(store.context));
  changed();
}

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}`);
  return res.json() as Promise<T>;
}

function indexItems(items: Item[]) {
  store.items = items;
  store.byId = new Map(items.map((i) => [i.id, i]));
}

export async function load() {
  try {
    const [items, saved, wears, feedback] = await Promise.all([
      api<Item[]>("GET", "/api/items"),
      api<SavedOutfit[]>("GET", "/api/outfits"),
      api<Wear[]>("GET", "/api/wears"),
      api<Record<string, number>>("GET", "/api/feedback"),
    ]);
    indexItems(items);
    Object.assign(store, { saved, wears, feedback, loaded: true, error: null });
    void watchCatalog();
  } catch {
    store.error = "به سرور وصل نشد. «python3 app/server.py» را اجرا کنید و صفحه را دوباره باز کنید.";
  }
  changed();
}

// ---------- derived ----------
export const active = () => store.items.filter((i) => !i.archived && slotOf(i));
export const slots = () => bySlot(store.items);
export const itemsOf = (ids: Partial<OutfitIds>) =>
  Object.fromEntries(SLOTS.map((s) => [s, (ids[s] && store.byId.get(ids[s]!)) || null])) as Record<Slot, Item | null>;
export const isComplete = (ids: Partial<OutfitIds>) => SLOTS.every((s) => !ids[s] || store.byId.has(ids[s]!));

export function personal(): Personal {
  return { feedback: store.feedback, savedKeys: new Set(store.saved.map((o) => outfitKey(o.slots))) };
}

/** Scoring for «امروز»: weather, occasion and personal history. */
export const todayOpts = (): ScoreOpts => ({
  weather: store.context.weather,
  occasion: store.context.occasion,
  personal: personal(),
  today: todayISO(),
});

/** Scoring for the builder: style and personal history, no weather. */
export const builderOpts = (): ScoreOpts => ({ personal: personal(), today: todayISO() });

// ---------- mutations ----------
export async function updateItem(id: string, changes: Partial<Item>) {
  const item = await api<Item>("PATCH", `/api/items/${encodeURIComponent(id)}`, changes);
  indexItems(store.items.map((i) => (i.id === id ? item : i)));
  changed();
  return item;
}

/** Make two pieces one set (a suit), or take them apart again. Saved on both, so
 *  either side can undo it. */
export async function linkSet(a: string, b: string, on: boolean) {
  const next = (id: string, other: string) => {
    const cur = store.byId.get(id)?.set_with || [];
    return on ? [...new Set([...cur, other])] : cur.filter((x) => x !== other);
  };
  const [na, nb] = [next(a, b), next(b, a)];
  await updateItem(a, { set_with: na });
  await updateItem(b, { set_with: nb });
  await refreshItems(); // the server shows links on both sides
  changed();
}

export async function saveOutfit(name: string, ids: OutfitIds, score: number) {
  const o = await api<SavedOutfit>("POST", "/api/outfits", { name, slots: ids, score });
  store.saved = [o, ...store.saved];
  changed();
  return o;
}

export async function deleteOutfit(id: string) {
  await api("DELETE", `/api/outfits/${id}`);
  store.saved = store.saved.filter((o) => o.id !== id);
  changed();
}

export interface PhotoUpload {
  action: "new" | "view" | "replace";
  /** Item id (view) or photo id (replace). */
  target?: string;
  mode: "process" | "asis";
  view?: string;
  slot?: string;
  layer?: string | null;
  name?: string;
  category?: string;
  lengthCm?: number | null;
}

interface PhotoResult { photo: string; item: string; items: Item[] }

async function photoRequest(method: string, path: string, body?: File): Promise<PhotoResult> {
  const res = await fetch(path, { method, body, headers: body ? { "Content-Type": body.type || "application/octet-stream" } : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${res.status}`);
  indexItems(data.items);
  changed();
  void watchCatalog(); // a new photo gets its catalogue image in the background
  return data;
}

/** Send one photo through tools/add_photo.py; the catalogue comes back updated. */
export function uploadPhoto(file: File, o: PhotoUpload) {
  const q = new URLSearchParams({ action: o.action, mode: o.mode, filename: file.name });
  const opt = { target: o.target, view: o.view, slot: o.slot, layer: o.layer, name: o.name, category: o.category, length_cm: o.lengthCm };
  for (const [k, v] of Object.entries(opt)) if (v != null && v !== "") q.set(k, String(v));
  return photoRequest("POST", `/api/photos?${q}`, file);
}

/** Take an extra view (back, detail…) away from its item. */
export const removePhoto = (photoId: string) => photoRequest("DELETE", `/api/photos/${encodeURIComponent(photoId)}`);

const refreshItems = async () => indexItems(await api<Item[]>("GET", "/api/items")); // wear counts live on items

export async function logWear(ids: OutfitIds, day = todayISO()) {
  const w = await api<Wear>("POST", "/api/wears", { slots: ids, day });
  store.wears = [w, ...store.wears];
  await refreshItems();
  changed();
  return w;
}

export async function deleteWear(id: string) {
  await api("DELETE", `/api/wears/${id}`);
  store.wears = store.wears.filter((w) => w.id !== id);
  await refreshItems();
  changed();
}

export async function setFeedback(ids: OutfitIds, verdict: -1 | 0 | 1) {
  await api("POST", "/api/feedback", { slots: ids, verdict });
  const key = outfitKey(ids);
  if (verdict === 0) delete store.feedback[key];
  else store.feedback[key] = verdict;
  changed();
}

// ---------- catalogue images ----------
let watching = false;

/** Follow the catalogue-image job until it stops; finished items show up as they're made. */
export async function watchCatalog() {
  if (watching) return;
  watching = true;
  try {
    let seen = -1;
    for (;;) {
      const st = await api<CatalogStatus>("GET", "/api/catalog");
      const progress = st.done + st.failed;
      // The server rebuilds the catalogue every few seconds; fetch it when something finished.
      if (seen >= 0 && (progress !== seen || !st.running)) await refreshItems();
      seen = progress;
      store.catalog = st;
      changed();
      if (!st.running) break;
      await new Promise((r) => setTimeout(r, 2500));
    }
  } catch {
    /* the server is gone; the next load starts watching again */
  } finally {
    watching = false;
  }
}

/** Make catalogue images: every item without one, or a new try for some. */
export async function startCatalog(what: { missing?: boolean; redo?: string[] }) {
  const res = await fetch("/api/catalog", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(what) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `${res.status}`);
  await new Promise((r) => setTimeout(r, 300));
  void watchCatalog();
}

/** Catalogue images made on another copy of this wardrobe (tools/catalog_pack.py). */
export async function importCatalogPack(file: File) {
  const res = await fetch("/api/catalog-pack", { method: "POST", body: file, headers: { "Content-Type": "application/zip" } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${res.status}`);
  indexItems(data.items);
  changed();
  void watchCatalog(); // refreshes the counts
  return data as { imported: number; unknown_photo: number; kept_newer: number };
}

/** Save the GapGPT key ("" removes it). Throws "key_refused" if GapGPT refuses it. */
export async function saveGapgptKey(key: string) {
  const res = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ gapgpt_api_key: key }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${res.status}`);
  if (store.catalog) store.catalog = { ...store.catalog, has_key: Boolean(data.gapgpt_key) };
  changed();
  return data as { gapgpt_key: boolean; key_hint: string | null; checked: boolean | null };
}

export const getSettings = () => api<{ gapgpt_key: boolean; key_hint: string | null }>("GET", "/api/settings");

/** Whether this item's catalogue image is being made (or waiting to be). */
export const catalogPending = (id: string) => {
  const c = store.catalog;
  return Boolean(c && c.running && (c.queue.includes(id) || (c.missing_queued && !store.byId.get(id)?.ai)));
};
