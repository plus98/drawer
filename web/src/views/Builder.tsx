// ست‌ساز: put an outfit together. Every slot's options are ranked by how well
// they go with the rest of the outfit, so the best choices come first even
// with dozens of tops. The filter narrows what to match from.

import { useState } from "react";
import { Shuffle, Shirt, Lock, LockOpen, Bookmark, Check, Pencil, ArrowUpDown, Plus } from "lucide-react";
import { cn, fa } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import type { Slot } from "../types";
import { SLOTS, scoreOutfit, outfitKey } from "../lib/scoring";
import { idsOfOutfit } from "../lib/recommend";
import { store, active, itemsOf, builderOpts, saveOutfit, logWear, changed, setTucked } from "../lib/store";
import { isActive, type Filter } from "../lib/filters";
import { builderUi, candidates, choose, cycle, ensureOutfit, openInBuilder, rankFor, shuffle, suggestions, toggleLock, useInOutfit } from "../lib/builder";
import { SLOT_LABEL } from "../lib/labels";
import { Stage } from "../components/Stage";
import { FilterBar } from "../components/FilterBar";
import { Score, ScoreChip, Reasons, OutfitCard, outfitLabel, piecesOf } from "../components/bits";
import { ItemSheet } from "../components/ItemSheet";

const SHOW_FIRST = 12;
const b = store.builder;

function SlotPicker({ slot }: { slot: Slot }) {
  const ranked = rankFor(slot);
  const locked = b.locks.has(slot);
  const canLock = slot === "outer" || Boolean(b.outfit[slot]);
  const showAll = builderUi.expanded.has(slot);
  const shown = showAll ? ranked : ranked.slice(0, SHOW_FIRST);
  // Keep the current choice visible even when it isn't in the top few.
  const cur = ranked.find((r) => (r.item?.id || null) === b.outfit[slot]);
  if (cur && !shown.includes(cur)) shown.push(cur);

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h3 className="text-base font-semibold leading-tight">{SLOT_LABEL[slot]}</h3>
        <span className="text-xs text-muted-foreground">بهترین‌ها اول، {fa(ranked.length)} گزینه</span>
        <Button
          variant={locked ? "secondary" : "ghost"} size="sm" className="ms-auto" disabled={!canLock} aria-pressed={locked}
          title={locked ? "باز کردن قفل: «ترکیب تصادفی» و پیشنهادها می‌توانند عوضش کنند" : "قفل: هنگام گشتن ثابت بماند"}
          onClick={() => toggleLock(slot)}
        >
          {locked ? <Lock strokeWidth={2} aria-hidden /> : <LockOpen strokeWidth={1.5} aria-hidden />}
          {locked ? "قفل است" : "قفل"}
        </Button>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-2" style={{ scrollSnapType: "x proximity" }}>
        {shown.map((r) => {
          const id = r.item?.id || null;
          const on = id === b.outfit[slot];
          return (
            <button
              key={id || "none"} type="button" aria-pressed={on} onClick={() => choose(slot, id)}
              title={r.item ? `${r.item.name}: امتیاز ست ${fa(r.score)}` : `بدون لایه‌ی رویی: امتیاز ست ${fa(r.score)}`}
              className={cn(
                "relative size-20 shrink-0 cursor-pointer rounded-lg border-2 bg-muted p-1 transition-colors duration-(--motion)",
                on ? "border-primary" : "border-transparent hover:border-border",
              )}
              style={{ scrollSnapAlign: "start" }}
            >
              {r.item
                ? <img src={"/" + (r.item.thumb || r.item.image)} alt={r.item.name} loading="lazy" className="size-full object-contain" />
                : <span className="text-xs text-muted-foreground">هیچ</span>}
              <ScoreChip value={r.score} className="absolute end-1 bottom-1" />
            </button>
          );
        })}
        {ranked.length > SHOW_FIRST && (
          <button type="button" onClick={() => { if (showAll) builderUi.expanded.delete(slot); else builderUi.expanded.add(slot); changed(); }}
            className="size-20 shrink-0 cursor-pointer rounded-lg bg-muted text-xs text-muted-foreground hover:text-foreground">
            {showAll ? "کمتر" : `${fa(ranked.length - SHOW_FIRST)} تای دیگر`}
          </button>
        )}
      </div>
    </section>
  );
}

/** `editId` (from #/build/<id>) opens that piece's editor in a drawer, without leaving the outfit. */
export function Builder({ editId }: { editId?: string }) {
  const { toast } = useToast();
  const [name, setName] = useState("");
  ensureOutfit();
  const cur = itemsOf(b.outfit);
  const pieces = piecesOf(cur);
  // The other half of a suit that is not on yet.
  const missingSetPieces = [...new Map(pieces.flatMap((p) => (p.set_with || [])
    .filter((id) => !pieces.some((q) => q.id === id))
    .map((id) => store.byId.get(id))
    .filter((x): x is NonNullable<typeof x> => Boolean(x) && !x!.archived)
    .map((x) => [x.id, x] as const))).values()];
  const { score, reasons } = scoreOutfit(cur, builderOpts());
  const key = outfitKey(b.outfit);
  const isSaved = store.saved.some((o) => outfitKey(o.slots) === key);
  const filtering = isActive(builderUi.filter);
  const ideas = suggestions(6, 2);
  const fail = () => toast({ title: "ذخیره نشد؛ سرور روشن است؟", variant: "error" });

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pieces.length) return;
    const title = name.trim() || outfitLabel(cur);
    saveOutfit(title, idsOfOutfit(cur), score).then(() => { setName(""); toast({ title: `«${title}» ذخیره شد`, variant: "success" }); }, fail);
  };

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
      <section className="flex flex-col gap-6 lg:sticky lg:top-20">
        <Card className="flex flex-col gap-4 p-4">
          <Stage outfit={cur} onCycle={cycle} guides tucked={b.tucked} className="mx-auto max-w-md" />
          {cur.top && cur.bottom && (
            <Button
              variant="outline" size="sm" className="h-11 self-center" aria-pressed={b.tucked} onClick={() => setTucked(!b.tucked)}
              title="کدام جلو باشد: بالاتنه روی پایین‌تنه، یا داخل آن"
            >
              <ArrowUpDown strokeWidth={1.5} aria-hidden />
              {b.tucked ? "بالاتنه داخل پایین‌تنه" : "بالاتنه روی پایین‌تنه"}
            </Button>
          )}
          <p className="text-center text-xs text-muted-foreground">روی هر تکه بزنید تا گزینه‌ی خوب بعدی بیاید. برای ویرایش، روی نامش در فهرست زیر بزنید.</p>
          <ul className="flex flex-col text-sm" aria-label="تکه‌های این ست">
            {pieces.map((it) => (
              <li key={it.id}>
                <a
                  href={`#/build/${encodeURIComponent(it.id)}`} title={`ویرایش «${it.name}»`}
                  className={cn(
                    "flex min-h-11 items-center gap-2 rounded-md px-2 transition-colors duration-(--motion) hover:bg-accent",
                    editId === it.id && "bg-accent",
                  )}
                >
                  <span className="size-3 shrink-0 rounded-full border border-border" style={{ background: it.colors.primary.hex }} />
                  <span className="truncate">{it.name}</span>
                  {it.size_cm && <span className="ms-auto shrink-0 text-muted-foreground">{fa(Math.round(it.size_cm.h))} سانتی‌متر</span>}
                  <Pencil className={cn("size-4 shrink-0 text-muted-foreground", !it.size_cm && "ms-auto")} strokeWidth={1.5} aria-label="ویرایش" />
                </a>
              </li>
            ))}
          </ul>
          {missingSetPieces.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {missingSetPieces.map((m) => (
                <Button key={m.id} variant="secondary" size="sm" className="h-11" onClick={() => useInOutfit(m.id)} title="تکه‌ی دیگرِ همین ست را بگذار">
                  <Plus strokeWidth={1.5} aria-hidden />
                  ست کاملش: {m.name}
                </Button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" title="همه‌ی تکه‌های قفل‌نشده را با ترکیبی خوب عوض کن"
              onClick={() => { if (!shuffle()) toast({ title: filtering ? "با این قفل‌ها و فیلترها ترکیب دیگری نیست" : "با این قفل‌ها ترکیب دیگری نیست" }); }}>
              <Shuffle strokeWidth={1.5} aria-hidden />
              ترکیب تصادفی
            </Button>
            <Button variant="outline" disabled={!pieces.length} onClick={() => logWear(idsOfOutfit(cur)).then(() => toast({ title: "به‌عنوان ست امروز ثبت شد", variant: "success" }), fail)}>
              <Shirt strokeWidth={1.5} aria-hidden />
              امروز می‌پوشم
            </Button>
          </div>
          <form onSubmit={save} className="flex gap-2">
            <Input className="flex-1" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="اسم ست، مثلاً «مهمانی جمعه»" aria-label="اسم ست" />
            <Button type="submit" disabled={isSaved || !pieces.length}>
              {isSaved ? <Check strokeWidth={2} aria-hidden /> : <Bookmark strokeWidth={2} aria-hidden />}
              {isSaved ? "ذخیره شده" : "ذخیره‌ی ست"}
            </Button>
          </form>
        </Card>

        <Card className="flex flex-col gap-4 p-4">
          <div className="flex items-baseline justify-between">
            <h2 className="text-lg leading-tight">این ست چطور است؟</h2>
            <Score value={score} large />
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            <div className={cn("h-full rounded-full transition-all duration-(--motion)", score >= 8 ? "bg-success" : score >= 6 ? "bg-warning" : "bg-destructive")} style={{ width: `${score * 10}%` }} />
          </div>
          <Reasons reasons={reasons} />
        </Card>
      </section>

      <section className="flex flex-col gap-6">
        <Card className="flex flex-col gap-6 p-4">
          <div className="flex flex-col gap-3">
            <h2 className="text-lg leading-tight">انتخاب از میان</h2>
            <FilterBar
              filter={builderUi.filter} pool={active()} placeholder="فیلتر: «مشکی»، «نخی»، «نو»…"
              onChange={(f: Filter) => { builderUi.filter = f; changed(); }}
            />
            {filtering && <p className="text-sm text-muted-foreground">{`انتخاب از ${fa(candidates().length)} تکه از ${fa(active().length)} تکه. تکه‌های همین ست همیشه می‌مانند.`}</p>}
          </div>
          {SLOTS.map((s) => <SlotPicker key={s} slot={s} />)}
        </Card>

        <Card className="flex flex-col gap-4 p-4">
          <h2 className="text-lg leading-tight">
            {b.locks.size ? "بهترین ست‌ها با تکه‌های قفل‌شده" : "بهترین ست‌ها"}
            {filtering && " (با فیلتر)"}
          </h2>
          {ideas.length ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              {ideas.map((r) => <OutfitCard key={r.key} outfit={r.outfit} score={r.score} label={outfitLabel(r.outfit)} onOpen={() => openInBuilder(r.ids)} />)}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">با این قفل‌ها ترکیب دیگری نیست.</p>
          )}
        </Card>
      </section>
      <ItemSheet item={editId ? store.byId.get(editId) : undefined} onClose={() => { location.hash = "#/build"; }} />
    </div>
  );
}
