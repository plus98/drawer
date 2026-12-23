// کمد: every piece, findable in seconds, with an editor for its details.

import { useState } from "react";
import { Heart, Archive, Plus, Shirt } from "lucide-react";
import { cn, fa } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Toggle } from "@/components/ui/toggle";
import { Select } from "@/components/ui/select";
import { EmptyState } from "@/components/ui/empty-state";
import type { Item, Slot } from "../types";
import { slotOf } from "../lib/recommend";
import { store, changed } from "../lib/store";
import { createFilter, matchesFilter, type Filter } from "../lib/filters";
import { SLOT_PLURAL, wornTimes } from "../lib/labels";
import { FilterBar } from "../components/FilterBar";
import { PhotoDialog, type PhotoTarget } from "../components/PhotoDialog";
import { ItemSheet } from "../components/ItemSheet";
import { CatalogButton } from "../components/CatalogDialog";

// «سایر»: shoes, bags, accessories. Kept in the closet, not used in outfits yet.
type Tab = Slot | "all" | "other";
const SLOT_TABS: Tab[] = ["all", "top", "bottom", "dress", "outer", "other"];
const tabOf = (it: Item): Tab => slotOf(it) || "other";
type Sort = "category" | "colour" | "most" | "least";
const SORTS: Record<Sort, [string, (a: Item, b: Item) => number]> = {
  category: ["دسته", (a, b) => a.category.localeCompare(b.category, "fa") || a.name.localeCompare(b.name, "fa")],
  colour: ["رنگ", (a, b) => (a.colors.family || "").localeCompare(b.colors.family || "") || a.name.localeCompare(b.name, "fa")],
  most: ["بیشترین پوشیدن", (a, b) => b.wear_count - a.wear_count],
  least: ["کمترین پوشیدن", (a, b) => a.wear_count - b.wear_count || (a.last_worn || "").localeCompare(b.last_worn || "")],
};

/** Kept while moving between screens. */
const ui = { slot: "all" as Tab, archived: false, sort: "category" as Sort, filter: createFilter() };
const set = (patch: Partial<typeof ui>) => { Object.assign(ui, patch); changed(); };

export function Closet({ openId }: { openId?: string }) {
  const pool = store.items.filter((i) => Boolean(i.archived) === ui.archived);
  const shown = pool.filter((i) => (ui.slot === "all" || tabOf(i) === ui.slot) && matchesFilter(i, ui.filter)).sort(SORTS[ui.sort][1]);
  const count = (s: Tab) => pool.filter((i) => s === "all" || tabOf(i) === s).length;
  const tabs = SLOT_TABS.filter((s) => s !== "other" || count(s) > 0);
  const open = openId ? store.byId.get(openId) : undefined;
  const [adding, setAdding] = useState<PhotoTarget | null>(null);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
        <h1 className="text-2xl leading-tight">کمد</h1>
        <p className="text-sm text-muted-foreground">{fa(shown.length)} از {fa(pool.length)} تکه</p>
        <div className="ms-auto flex flex-wrap gap-2 self-center">
          <CatalogButton />
          <Button onClick={() => setAdding({ kind: "new" })}>
            <Plus strokeWidth={2} aria-hidden />
            افزودن لباس
          </Button>
        </div>
      </header>
      <PhotoDialog target={adding} onClose={() => setAdding(null)} onDone={(id) => { location.hash = `#/closet/${encodeURIComponent(id)}`; }} />

      <Card className="flex flex-col gap-4 p-4">
        <Tabs value={ui.slot} defaultValue="all" onValueChange={(v) => set({ slot: v as Tab })}>
          <TabsList className="max-w-full overflow-x-auto">
            {tabs.map((s) => (
              <TabsTrigger key={s} value={s}>
                {s === "other" ? "سایر" : SLOT_PLURAL[s]} <span className="text-xs text-muted-foreground">{fa(count(s))}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <FilterBar
          filter={ui.filter} pool={pool} onChange={(filter: Filter) => set({ filter })}
          extra={(
            <Toggle variant="outline" pressed={ui.archived} onPressedChange={(archived) => set({ archived })}>
              <Archive strokeWidth={1.5} aria-hidden />
              بایگانی
            </Toggle>
          )}
        />
        <div className="flex items-center justify-end gap-2">
          <label htmlFor="closet-sort" className="text-sm text-muted-foreground">مرتب‌سازی</label>
          <Select id="closet-sort" className="w-44" value={ui.sort} onChange={(e) => set({ sort: e.target.value as Sort })}
            options={Object.entries(SORTS).map(([value, [label]]) => ({ value, label }))} />
        </div>
      </Card>

      {shown.length ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {shown.map((it) => (
            <a
              key={it.id} href={`#/closet/${encodeURIComponent(it.id)}`}
              className={cn(
                "group flex min-w-0 flex-col gap-2 rounded-surface border border-border bg-card p-2 transition-colors duration-(--motion) hover:border-ring",
                open?.id === it.id && "border-primary",
              )}
            >
              <div className="relative aspect-square overflow-hidden rounded-lg bg-muted p-2">
                <img src={"/" + (it.thumb || it.image)} alt="" loading="lazy" className="size-full object-contain transition-transform duration-(--motion) ease-motion group-hover:scale-105" />
                {it.favorite && <Heart className="absolute end-2 top-2 size-4 fill-current text-brand" strokeWidth={2} aria-label="محبوب" />}
              </div>
              <div className="flex min-w-0 flex-col px-1">
                <span className="truncate text-sm font-medium">{it.name}</span>
                <span className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                  <span className="size-2 shrink-0 rounded-full border border-border" style={{ background: it.colors.primary?.hex }} />
                  {it.category}، {wornTimes(it.wear_count)}
                </span>
              </div>
            </a>
          ))}
        </div>
      ) : (
        <EmptyState icon={Shirt} title="چیزی با این فیلترها پیدا نشد" action={<Button variant="outline" onClick={() => set({ filter: createFilter(), slot: "all" })}>پاک کردن فیلترها</Button>} />
      )}

      <ItemSheet item={open} onClose={() => { location.hash = "#/closet"; }} />
    </div>
  );
}
