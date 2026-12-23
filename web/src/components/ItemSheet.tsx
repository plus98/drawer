// The item editor in a drawer from the start edge (the right, in RTL): name,
// where it's worn, colour, pattern, scales, seasons, tags, notes and photos.
// Used by the closet and the outfit builder, so a piece can be fixed where it's seen.

import { useState } from "react";
import { Heart, Archive, ArchiveRestore, Sparkles, Plus, ImagePlus, Download, Trash2, WandSparkles, LoaderCircle, X, Camera } from "lucide-react";
import { cn, en, fa } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";
import { Select } from "@/components/ui/select";
import { Input, Field } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { TagsInput } from "@/components/ui/tags-input";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { AlertDialog } from "@/components/ui/alert-dialog";
import type { Item } from "../types";
import { slotOf } from "../lib/recommend";
import { store, updateItem, removePhoto, startCatalog, catalogPending, linkSet } from "../lib/store";
import { buildAround, useInOutfit } from "../lib/builder";
import {
  SEASONS, SEASON_LABEL, PATTERNS, PATTERN_LABEL, FORMALITY_WORDS, WARMTH_WORDS, SUGGESTED_TAGS,
  WEAR_ON, dayLabel, wornTimes, viewLabel,
} from "../lib/labels";
import { PhotoDialog, type PhotoTarget } from "./PhotoDialog";
import { catalogError } from "./CatalogDialog";

const tabOf = (it: Item) => slotOf(it) || "other";

/** The editor for `item` in a drawer; closed when `item` is undefined. */
export function ItemSheet({ item, onClose }: { item?: Item; onClose: () => void }) {
  return (
    <Sheet open={Boolean(item)} onOpenChange={(o) => { if (!o) onClose(); }} title={item?.name} side="start" className="max-w-md">
      {item && <ItemEditor key={item.id} it={item} />}
    </Sheet>
  );
}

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
  const making = catalogPending(it.id);
  const canMake = Boolean(store.catalog?.has_key);
  const makeCatalog = () => startCatalog({ redo: [it.id] }).then(
    () => toast({ title: "عکس کاتالوگی تا چند ثانیه‌ی دیگر آماده می‌شود" }),
    (e) => toast({ title: catalogError(e instanceof Error ? e.message : ""), variant: "error" }),
  );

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
      {shownView === 0 && (it.ai || making || canMake) && (
        <div className="flex flex-wrap items-center gap-2">
          {it.ai && (
            <SegmentedControl
              aria-label="کدام عکس نشان داده شود" value={it.showing === "real" ? "real" : "ai"}
              onChange={(v) => save({ photo_pref: v === "real" ? "real" : null })}
              options={[{ value: "ai", label: "کاتالوگی" }, { value: "real", label: "عکس واقعی" }]}
            />
          )}
          {making ? (
            <span className="flex min-h-11 items-center gap-2 text-sm text-muted-foreground" role="status">
              <LoaderCircle strokeWidth={1.5} className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
              در حال ساخت عکس کاتالوگی…
            </span>
          ) : canMake && (
            <Button variant="ghost" size="sm" className="h-11" onClick={makeCatalog}
              title={it.ai ? "هوش مصنوعی یک بار دیگر عکس کاتالوگی را می‌سازد" : "نسخه‌ای اتوکشیده و از روبه‌رو با هوش مصنوعی"}>
              <WandSparkles strokeWidth={1.5} aria-hidden />
              {it.ai ? "ساخت دوباره" : "ساخت عکس کاتالوگی"}
            </Button>
          )}
        </div>
      )}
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
      <LengthField it={it} save={save} />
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
      <SetField it={it} onPhoto={() => setPhotoTarget({ kind: "new", wearOn: slotOf(it) === "bottom" ? "outer" : "bottom", setWith: it })} />
      <Field label="یادداشت" htmlFor="f-notes">
        <Textarea id="f-notes" rows={3} defaultValue={it.user_notes || ""} placeholder="اندازه، شستشو، از کجا خریده‌اید…"
          onBlur={(e) => { if (e.target.value !== (it.user_notes || "")) save({ user_notes: e.target.value }); }} />
      </Field>
    </div>
  );
}

/** The real length, typed when the measured one is wrong; the width follows. */
function LengthField({ it, save }: { it: Item; save: (c: Partial<Item>, msg?: string) => Promise<unknown> }) {
  const [error, setError] = useState<string>();
  const shown = it.size_cm ? Math.round(it.size_cm.h) : "";
  return (
    <Field label="طول" htmlFor="f-length" hint={it.length_cm ? "طولی که نوشته‌اید؛ برای برگشتن به اندازه‌ی خودکار، خالی‌اش کنید." : "اگر اندازه‌ی کشیده‌شده درست نیست، طول واقعی را از یقه یا کمر تا پایین بنویسید."}>
      <Input
        id="f-length" inputMode="decimal" endAddon="سانتی‌متر" error={error}
        key={`${it.id}-${it.length_cm ?? ""}`} defaultValue={it.length_cm ? fa(it.length_cm) : shown === "" ? "" : fa(shown)}
        onBlur={(e) => {
          const raw = en(e.target.value).replace("٫", ".").trim();
          if (!raw) { setError(undefined); if (it.length_cm) save({ length_cm: null }, "اندازه‌ی خودکار برگشت"); return; }
          const n = Number(raw);
          if (!(n >= 5 && n <= 250)) return setError("طول را به سانتی‌متر بنویسید، مثلاً ۷۰.");
          setError(undefined);
          const changed = it.length_cm ? n !== it.length_cm : Math.round(n) !== shown; // untouched: don't pin it
          if (changed) save({ length_cm: n }, "اندازه ذخیره شد");
        }}
      />
    </Field>
  );
}

/** Pieces of the same set (a suit): linked both ways, so the builder offers them together. */
function SetField({ it, onPhoto }: { it: Item; onPhoto: () => void }) {
  const { toast } = useToast();
  const partners = (it.set_with || []).map((id) => store.byId.get(id)).filter((x): x is Item => Boolean(x));
  const mine = slotOf(it);
  const fits = (x: Item) => {
    const s = slotOf(x);
    if (!s || x.id === it.id || x.archived || partners.includes(x)) return false;
    return mine === "bottom" ? s === "top" || s === "outer" : mine === "dress" ? s === "outer" : s === "bottom";
  };
  const options = store.items.filter(fits).sort((a, b) => a.name.localeCompare(b.name, "fa")).map((x) => ({ value: x.id, label: x.name }));
  const link = (id: string, on: boolean) =>
    linkSet(it.id, id, on).then(() => toast({ title: on ? "به ست اضافه شد" : "از ست جدا شد", variant: "success" }), () => toast({ title: "ذخیره نشد؛ سرور روشن است؟", variant: "error" }));
  if (!mine) return null;
  return (
    <Field label="ست با" hint="مثل کت و شلوار: در ست‌ساز با هم پیشنهاد می‌شوند، ولی هر کدام با لباس‌های دیگر هم جور می‌شود.">
      {partners.length > 0 && (
        <ul className="flex flex-col gap-2">
          {partners.map((p) => (
            <li key={p.id} className="flex items-center gap-2">
              <a href={`#/closet/${encodeURIComponent(p.id)}`} className="flex min-w-0 flex-1 items-center gap-2 rounded-md hover:bg-accent">
                <img src={"/" + (p.thumb || p.image)} alt="" className="size-11 shrink-0 rounded-md bg-muted object-contain p-1" />
                <span className="truncate text-sm">{p.name}</span>
              </a>
              <Button variant="ghost" size="icon" className="size-11" aria-label={`جدا کردن «${p.name}» از ست`} onClick={() => link(p.id, false)}>
                <X strokeWidth={1.5} />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Select aria-label="افزودن تکه به ست" value="" placeholder="افزودن تکه‌ای از کمد به این ست…" options={options} onChange={(e) => e.target.value && link(e.target.value, true)} />
      <Button variant="ghost" size="sm" className="h-11 self-start" onClick={onPhoto}>
        <Camera strokeWidth={1.5} aria-hidden />
        عکس تکه‌ی دیگرِ این ست
      </Button>
    </Field>
  );
}

/** Save a file from the server under a readable name. */
function download(url: string, name: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name.replace(/[\\/:*?"<>|]/g, "-");
  a.click();
}
