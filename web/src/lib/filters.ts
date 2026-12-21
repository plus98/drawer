// One filter model, shared by the closet and the builder:
// search text, colour family, season, your tags, favourites.

import { en } from "@/lib/utils";
import type { Item, Season } from "../types";
import { searchText } from "./labels";

export interface Filter {
  q: string;
  families: Set<string>;
  seasons: Set<Season>;
  tags: Set<string>;
  favorites: boolean;
}

export const createFilter = (): Filter => ({ q: "", families: new Set(), seasons: new Set(), tags: new Set(), favorites: false });

export const isActive = (f: Filter) => Boolean(f.q || f.families.size || f.seasons.size || f.tags.size || f.favorites);

export function matchesFilter(it: Item, f: Filter) {
  if (f.families.size && !f.families.has(it.colors.family)) return false;
  if (f.seasons.size && ![...f.seasons].some((s) => (it.seasons || []).includes(s))) return false;
  if (f.tags.size && ![...f.tags].every((t) => (it.tags || []).includes(t))) return false;
  if (f.favorites && !it.favorite) return false;
  if (f.q.trim()) {
    const hay = searchText(it);
    if (!en(f.q).toLowerCase().trim().split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  return true;
}

/** A copy with one value toggled in one of the sets (filters are replaced, never mutated). */
export function toggled<K extends "families" | "seasons" | "tags">(f: Filter, key: K, value: Filter[K] extends Set<infer V> ? V : never): Filter {
  const next = new Set(f[key] as Set<unknown>);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return { ...f, [key]: next };
}
