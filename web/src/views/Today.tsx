// امروز: «امروز چه بپوشم؟» Weather and occasion in, three different outfits out.

import { useState } from "react";
import { MapPin, Shuffle, Undo2, ThumbsDown, SlidersHorizontal, Check, Shirt } from "lucide-react";
import { fa } from "@/lib/utils";
import { formatJalali } from "@/lib/jalali";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Toggle } from "@/components/ui/toggle";
import { EmptyState } from "@/components/ui/empty-state";
import { useToast } from "@/components/ui/toast";
import { WEATHER, OCCASIONS, outfitKey, weatherFromTemp, type Weather, type Occasion } from "../lib/scoring";
import { recommend } from "../lib/recommend";
import { store, active, todayOpts, todayISO, setContext, logWear, deleteWear, setFeedback, itemsOf, isComplete } from "../lib/store";
import { openInBuilder } from "../lib/builder";
import { dayLabel } from "../lib/labels";
import { Stage } from "../components/Stage";
import { Score, Reasons, OutfitCard, CardGrid, outfitLabel, piecesOf } from "../components/bits";

/** Outfits shown and passed over with «سه پیشنهاد دیگر»; cleared when the context changes. */
let skipped = new Set<string>();

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
      <h2 className="w-16 shrink-0 text-sm font-semibold">{label}</h2>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

function useLocalWeather() {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const run = () => {
    if (!navigator.geolocation) return toast({ title: "این مرورگر موقعیت را نمی‌دهد؛ هوا را خودتان انتخاب کنید.", variant: "error" });
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        try {
          const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords.latitude.toFixed(2)}&longitude=${coords.longitude.toFixed(2)}&current=apparent_temperature`;
          const data = await (await fetch(url)).json();
          const temp = Math.round(data.current.apparent_temperature);
          skipped = new Set();
          setContext({ temp, tempDay: todayISO(), weather: weatherFromTemp(temp) });
          toast({ title: `دمای حس‌شده‌ی محل شما ${fa(temp)} درجه است`, variant: "success" });
        } catch {
          toast({ title: "هوا را نتوانستم بگیرم؛ خودتان انتخاب کنید.", variant: "error" });
        } finally {
          setBusy(false);
        }
      },
      () => {
        setBusy(false);
        toast({ title: "موقعیت به اشتراک گذاشته نشد؛ هوا را خودتان انتخاب کنید." });
      },
      { timeout: 10000, maximumAge: 3600000 },
    );
  };
  return { busy, run };
}

export function Today() {
  const { toast } = useToast();
  const [, setRound] = useState(0);
  const weather = useLocalWeather();
  const ctx = store.context;
  const today = todayISO();
  const wornToday = store.wears.filter((w) => w.day === today && isComplete(w.slots));
  const picks = recommend(active(), { opts: todayOpts(), limit: 3, maxRepeat: 1, exclude: skipped });
  const recent = store.wears.filter((w) => w.day !== today && isComplete(w.slots)).slice(0, 6);
  const fail = () => toast({ title: "ذخیره نشد؛ سرور روشن است؟", variant: "error" });

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-2xl leading-tight">{formatJalali(new Date(), { weekday: true })}</h1>
        <p className="text-muted-foreground">بگویید امروز هوا و برنامه چطور است تا سه ست پیشنهاد بدهم.</p>
      </header>

      <Card className="flex flex-col gap-4 p-4">
        <Row label="هوا">
          {(Object.entries(WEATHER) as [Weather, (typeof WEATHER)[Weather]][]).map(([k, v]) => (
            <Toggle key={k} variant="outline" title={v.hint} pressed={ctx.weather === k} onPressedChange={() => { skipped = new Set(); setContext({ weather: k }); }}>
              {v.label}
            </Toggle>
          ))}
          <Button variant="ghost" onClick={weather.run} disabled={weather.busy}>
            <MapPin strokeWidth={1.5} aria-hidden />
            {weather.busy ? "در حال گرفتن هوا…" : ctx.temp != null && ctx.tempDay === today ? `${fa(ctx.temp)} درجه، دوباره بگیر` : "هوای محل من"}
          </Button>
        </Row>
        <Row label="برنامه">
          {(Object.entries(OCCASIONS) as [Occasion, (typeof OCCASIONS)[Occasion]][]).map(([k, v]) => (
            <Toggle key={k} variant="outline" pressed={ctx.occasion === k} onPressedChange={() => { skipped = new Set(); setContext({ occasion: k }); }}>
              {v.label}
            </Toggle>
          ))}
        </Row>
      </Card>

      {wornToday.length > 0 && (
        <Card className="flex flex-col gap-4 p-4">
          <h2 className="text-lg leading-tight">امروز پوشیده‌اید</h2>
          {wornToday.map((w) => {
            const o = itemsOf(w.slots);
            return (
              <div key={w.id} className="grid grid-cols-3 items-center gap-4 sm:grid-cols-6">
                <Stage outfit={o} small />
                <div className="col-span-2 flex flex-col items-start gap-2 sm:col-span-5">
                  <p>{outfitLabel(o)}</p>
                  <Button variant="outline" onClick={() => deleteWear(w.id).then(() => toast({ title: "از امروز برداشته شد" }), fail)}>
                    <Undo2 strokeWidth={1.5} aria-hidden />
                    برگرداندن
                  </Button>
                </div>
              </div>
            );
          })}
        </Card>
      )}

      {picks.length ? (
        <section className="grid gap-4 md:grid-cols-3" aria-label="پیشنهادهای امروز">
          {picks.map((r) => {
            const already = wornToday.some((w) => outfitKey(w.slots) === r.key);
            return (
              <Card key={r.key} className="flex flex-col gap-4 p-4">
                <button type="button" title="باز کردن در ست‌ساز" onClick={() => openInBuilder(r.ids)} className="cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Stage outfit={r.outfit} small />
                </button>
                <Score value={r.score} large />
                <p className="text-sm">{piecesOf(r.outfit).map((i) => i.name).join("، ")}</p>
                <Reasons reasons={r.reasons} compact />
                <div className="mt-auto flex flex-wrap gap-2">
                  <Button disabled={already} onClick={() => logWear(r.ids).then(() => toast({ title: "به‌عنوان ست امروز ثبت شد", variant: "success" }), fail)}>
                    {already ? <Check strokeWidth={2} aria-hidden /> : <Shirt strokeWidth={2} aria-hidden />}
                    {already ? "پوشیده‌اید" : "همین را می‌پوشم"}
                  </Button>
                  <Button variant="outline" onClick={() => openInBuilder(r.ids)}>
                    <SlidersHorizontal strokeWidth={1.5} aria-hidden />
                    تغییر
                  </Button>
                  <Button variant="ghost" title="این ترکیب دیگر پیشنهاد نشود" onClick={() => setFeedback(r.ids, -1).then(() => toast({ title: "باشد، دیگر این را پیشنهاد نمی‌دهم" }), fail)}>
                    <ThumbsDown strokeWidth={1.5} aria-hidden />
                    به من نمی‌آید
                  </Button>
                </div>
              </Card>
            );
          })}
        </section>
      ) : (
        <EmptyState icon={Shirt} title="هنوز ستی برای پیشنهاد نیست" description="در کمد چند بالاتنه و پایین‌تنه، یا یک پیراهن داشته باشید." />
      )}

      {picks.length > 0 && (
        <div className="flex justify-center">
          <Button variant="outline" onClick={() => { picks.forEach((p) => skipped.add(p.key)); setRound((n) => n + 1); }}>
            <Shuffle strokeWidth={1.5} aria-hidden />
            سه پیشنهاد دیگر
          </Button>
        </div>
      )}

      {recent.length > 0 && (
        <Card className="flex flex-col gap-4 p-4">
          <h2 className="text-lg leading-tight">اخیراً پوشیده‌اید</h2>
          <CardGrid>
            {recent.map((w) => (
              <OutfitCard key={w.id} outfit={itemsOf(w.slots)} label={dayLabel(w.day)} onOpen={() => openInBuilder(w.slots)} />
            ))}
          </CardGrid>
        </Card>
      )}
    </div>
  );
}
