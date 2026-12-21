// کمد: every piece, findable in seconds, with an editor for its details.

import { useState } from "react";
import { Heart, Archive, ArchiveRestore, Sparkles, Plus, Shirt, ImagePlus, Download, Trash2 } from "lucide-react";
import { cn, fa } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Toggle } from "@/components/ui/toggle";
import { Select } from "@/components/ui/select";
import { Input, Field } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { TagsInput } from "@/components/ui/tags-input";
import { Sheet } from "@/components/ui/sheet";
import { EmptyState } from "@/components/ui/empty-state";
import { useToast } from "@/components/ui/toast";
import { AlertDialog } from "@/components/ui/alert-dialog";
import type { Item, Slot } from "../types";
import { slotOf } from "../lib/recommend";
import { store, updateItem, changed, removePhoto } from "../lib/store";
import { createFilter, matchesFilter, type Filter } from "../lib/filters";
import { buildAround, useInOutfit } from "../lib/builder";
import {
  SLOT_PLURAL, SEASONS, SEASON_LABEL, PATTERNS, PATTERN_LABEL, FORMALITY_WORDS, WARMTH_WORDS, SUGGESTED_TAGS,
  WEAR_ON, dayLabel, wornTimes, viewLabel,
} from "../lib/labels";
import { FilterBar } from "../components/FilterBar";
import { PhotoDialog, type PhotoTarget } from "../components/PhotoDialog";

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
      <header className="flex items-baseline gap-4">
        <h1 className="text-2xl leading-tight">کمد</h1>
        <p className="text-sm text-muted-foreground">{fa(shown.length)} از {fa(pool.length)} تکه</p>
        <Button className="ms-auto self-center" onClick={() => setAdding({ kind: "new" })}>
          <Plus strokeWidth={2} aria-hidden />
          افزودن لباس
        </Button>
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

      <Sheet open={Boolean(open)} onOpenChange={(o) => { if (!o) location.hash = "#/closet"; }} title={open?.name} side="start" className="max-w-md">
        {open && <ItemEditor key={open.id} it={open} />}
      </Sheet>
    </div>
  );
}

// ---------- item editor ----------
function Scale({ label, value, words, onPick }: { label: string; value: number; words: string[]; onPick: (n: number) => void }) {
  return (
    <Field label={label} hint={words[(value || 1) - 1]}>
      <SegmentedControl
        fullWidth aria-label={label} value={String(value)} onChange={(v) => onPick(Number(v))}
        options={words.map((w, i) => ({ value: String(i + 1), label: fa(i + 1), "aria-label": w }))}
      />
    </Field>
  );
}

function ItemEditor({ it }: { it: Item }) {
  const { toast } = useToast();
  const save = (changes: Partial<Item>, msg?: string) =>
    updateItem(it.id, changes).then(() => msg && toast({ title: msg, variant: "success" }), () => toast({ title: "ذخیره نشد؛ سرور روشن است؟", variant: "error" }));
  const savedIn = store.saved.filter((o) => Object.values(o.slots).includes(it.id)).length;
  const tags = it.tags || [];
  const views = [{ id: it.id, view: "front", image: it.image, thumb: it.thumb || it.image, original: it.original }, ...(it.views || [])];
  const [shownIndex, setShownView] = useState(0);
  const shownView = Math.min(shownIndex, views.length - 1); // a view may have just been removed
  const shown = views[shownView];
  const [photoTarget, setPhotoTarget] = useState<PhotoTarget | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const fileName = (ext: string) => `${it.name}${shownView ? `، ${viewLabel(shown.view)}` : ""}.${ext}`;

  return (
    <div className="flex flex-col gap-4">
      <div className="relative aspect-square overflow-hidden rounded-lg bg-muted p-2">
        <img src={"/" + shown.image} alt={it.name} className="size-full object-contain" />
        <Button
          variant="secondary" size="icon" className="absolute end-2 top-2 size-11"
          aria-pressed={it.favorite} aria-label={it.favorite ? "برداشتن از محبوب‌ها" : "افزودن به محبوب‌ها"}
          onClick={() => save({ favorite: !it.favorite })}
        >
          <Heart strokeWidth={2} className={it.favorite ? "fill-current text-brand" : ""} />
        </Button>
      </div>
      {views.length > 1 && (
        <div className="flex gap-2" role="group" aria-label="عکس‌های دیگر همین لباس">
          {views.map((v, i) => (
            <button
              key={v.id} type="button" aria-pressed={i === shownView} onClick={() => setShownView(i)}
              title={viewLabel(v.view)}
              className={cn("size-14 cursor-pointer rounded-md border-2 bg-muted p-1", i === shownView ? "border-primary" : "border-transparent")}
            >
              <img src={"/" + v.thumb} alt={viewLabel(v.view)} className="size-full object-contain" />
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2" role="group" aria-label="عکس">
        <Button variant="outline" size="sm" className="h-11" onClick={() => setPhotoTarget({ kind: "item", item: it, photo: shown.id })}>
          <ImagePlus strokeWidth={1.5} aria-hidden />
          عکس تازه
        </Button>
        <Button variant="ghost" size="sm" className="h-11" onClick={() => download("/" + shown.image, fileName("png"))} title="فایل PNG شفاف؛ پس از ویرایش، با «عکس تازه» برگردانید">
          <Download strokeWidth={1.5} aria-hidden />
          دانلود دوربُری
        </Button>
        {shown.original && (
          <Button variant="ghost" size="sm" className="h-11" onClick={() => download("/" + shown.original, fileName("jpg"))}>
            <Download strokeWidth={1.5} aria-hidden />
            عکس اصلی
          </Button>
        )}
        {shownView > 0 && (
          <Button variant="ghost" size="sm" className="h-11" onClick={() => setConfirmRemove(true)}>
            <Trash2 strokeWidth={1.5} aria-hidden />
            حذف این عکس
          </Button>
        )}
      </div>
      <PhotoDialog target={photoTarget} onClose={() => setPhotoTarget(null)} />
      <AlertDialog
        open={confirmRemove} onOpenChange={setConfirmRemove} destructive
        title="این عکس حذف شود؟" description={`عکس «${viewLabel(shown.view)}» از این لباس برداشته می‌شود. خود لباس و عکس اصلی‌اش می‌مانند.`}
        confirmText="حذف عکس" cancelText="انصراف"
        onConfirm={async () => { await removePhoto(shown.id).then(() => { setShownView(0); toast({ title: "عکس حذف شد", variant: "success" }); }, () => toast({ title: "حذف نشد؛ سرور روشن است؟", variant: "error" })); }}
      />
      {it.needs_tagging && (
        <div className="flex flex-col items-start gap-2 rounded-lg bg-muted p-3 text-sm">
          <p>این لباس تازه اضافه شده. رنگ، دسته، فصل و رسمی‌بودن حدسی پر شده‌اند؛ نگاهی بیندازید.</p>
          <Button variant="outline" size="sm" className="h-11" onClick={() => save({ needs_tagging: false }, "علامت «تازه» برداشته شد")}>بررسی کردم</Button>
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        {it.size_cm && `${fa(Math.round(it.size_cm.w))} × ${fa(Math.round(it.size_cm.h))} سانتی‌متر، `}
        {it.wear_count ? `${wornTimes(it.wear_count)}، آخرین بار ${dayLabel(it.last_worn!, false)}` : wornTimes(0)}
        {`، در ${fa(savedIn)} ست ذخیره‌شده`}
      </p>
      <div className="flex flex-wrap gap-2">
        {slotOf(it) && <>
        <Button onClick={() => buildAround(it.id)} title="ستی تازه با محوریت این تکه">
          <Sparkles strokeWidth={2} aria-hidden />
          بساز با این
        </Button>
        <Button variant="outline" onClick={() => useInOutfit(it.id)} title="این تکه را در ستی که می‌سازید بگذار">
          <Plus strokeWidth={1.5} aria-hidden />
          بگذار در ست
        </Button>
        </>}
        <Button variant="ghost" onClick={() => save({ archived: !it.archived }, it.archived ? "به کمد برگشت" : "بایگانی شد و دیگر پیشنهاد نمی‌شود")}>
          {it.archived ? <ArchiveRestore strokeWidth={1.5} aria-hidden /> : <Archive strokeWidth={1.5} aria-hidden />}
          {it.archived ? "برگرداندن" : "بایگانی"}
        </Button>
      </div>

      <Field label="نام" htmlFor="f-name">
        <Input id="f-name" defaultValue={it.name} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== it.name) save({ name: v }); }} />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="جای پوشیدن" htmlFor="f-slot">
          <Select id="f-slot" value={tabOf(it)} options={WEAR_ON} onChange={(e) => save(WEAR_ON.find((w) => w.value === e.target.value)!.patch, "جابه‌جا شد")} />
        </Field>
        <Field label="دسته" htmlFor="f-cat">
          <Input id="f-cat" defaultValue={it.category} placeholder="مثلاً بلوز" onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== it.category) save({ category: v }); }} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Field label="رنگ" htmlFor="f-colour">
          <div className="flex gap-2">
            <input
              type="color" aria-label="رنگ اصلی" defaultValue={it.colors.primary?.hex}
              className="h-10 w-12 shrink-0 cursor-pointer rounded-field border border-input bg-field p-1"
              onChange={(e) => save({ colors: { ...it.colors, primary: { ...it.colors.primary, hex: e.target.value } } })}
            />
            <Input id="f-colour" defaultValue={it.colors.primary?.name} onBlur={(e) => { const v = e.target.value.trim(); if (v !== it.colors.primary?.name) save({ colors: { ...it.colors, primary: { ...it.colors.primary, name: v } } }); }} />
          </div>
        </Field>
        <Field label="نقش رنگ">
          <SegmentedControl
            fullWidth aria-label="نقش رنگ" value={it.colors.is_neutral ? "neutral" : "accent"}
            onChange={(v) => save({ colors: { ...it.colors, is_neutral: v === "neutral" } })}
            options={[{ value: "neutral", label: "خنثی" }, { value: "accent", label: "شاخص" }]}
          />
        </Field>
      </div>
      <Field label="طرح" htmlFor="f-pattern">
        <Select id="f-pattern" value={it.pattern} onChange={(e) => save({ pattern: e.target.value })} options={PATTERNS.map((p) => ({ value: p, label: PATTERN_LABEL[p] }))} />
      </Field>
      <Scale label="رسمی بودن" value={it.formality} words={FORMALITY_WORDS} onPick={(n) => save({ formality: n })} />
      <Scale label="گرما" value={it.warmth} words={WARMTH_WORDS} onPick={(n) => save({ warmth: n })} />
      <Field label="فصل‌ها">
        <div className="flex flex-wrap gap-2">
          {SEASONS.map((s) => {
            const on = (it.seasons || []).includes(s);
            return (
              <Toggle key={s} variant="outline" pressed={on} onPressedChange={() => save({ seasons: SEASONS.filter((x) => (x === s ? !on : (it.seasons || []).includes(x))) })}>
                {SEASON_LABEL[s]}
              </Toggle>
            );
          })}
        </div>
      </Field>
      <Field label="برچسب‌های شما" hint="برچسب بنویسید و Enter بزنید؛ با برچسب‌ها می‌توانید در کمد و ست‌ساز فیلتر کنید.">
        <TagsInput value={tags} onChange={(next) => save({ tags: next })} placeholder="مثلاً هدیه" />
        <div className="flex flex-wrap gap-2">
          {SUGGESTED_TAGS.filter((t) => !tags.includes(t)).map((t) => (
            <Button key={t} variant="ghost" size="sm" onClick={() => save({ tags: [...tags, t] })}>
              <Plus strokeWidth={1.5} aria-hidden />
              {t}
            </Button>
          ))}
        </div>
      </Field>
      <Field label="یادداشت" htmlFor="f-notes">
        <Textarea id="f-notes" rows={3} defaultValue={it.user_notes || ""} placeholder="اندازه، شستشو، از کجا خریده‌اید…"
          onBlur={(e) => { if (e.target.value !== (it.user_notes || "")) save({ user_notes: e.target.value }); }} />
      </Field>
    </div>
  );
}

/** Save a file from the server under a readable name. */
function download(url: string, name: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name.replace(/[\\/:*?"<>|]/g, "-");
  a.click();
}
