// ست‌ها: saved outfits, and the history of what was worn.

import { useState } from "react";
import { Bookmark, CalendarDays, Shirt, Trash2 } from "lucide-react";
import { fa } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AlertDialog } from "@/components/ui/alert-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { useToast } from "@/components/ui/toast";
import type { SavedOutfit } from "../types";
import { SLOTS, scoreOutfit } from "../lib/scoring";
import { store, itemsOf, isComplete, builderOpts, deleteOutfit, logWear, deleteWear, todayISO } from "../lib/store";
import { openInBuilder } from "../lib/builder";
import { dayLabel, wornTimes } from "../lib/labels";
import { OutfitCard, CardGrid, piecesOf } from "../components/bits";

export function Outfits() {
  const { toast } = useToast();
  const [toDelete, setToDelete] = useState<SavedOutfit | null>(null);
  const saved = store.saved.filter((o) => isComplete(o.slots));
  const wears = store.wears.filter((w) => isComplete(w.slots));
  const today = todayISO();
  const timesWorn = (o: SavedOutfit) => wears.filter((w) => SLOTS.every((s) => (w.slots[s] || null) === (o.slots[s] || null))).length;
  const days = [...new Set(wears.map((w) => w.day))];
  const fail = () => toast({ title: "انجام نشد؛ سرور روشن است؟", variant: "error" });

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl leading-tight">ست‌ها</h1>

      <Card className="flex flex-col gap-4 p-4">
        <h2 className="text-lg leading-tight">ست‌های ذخیره‌شده، {fa(saved.length)}</h2>
        {saved.length ? (
          <CardGrid>
            {saved.map((o) => (
              <OutfitCard
                key={o.id} outfit={itemsOf(o.slots)} label={o.name} note={wornTimes(timesWorn(o))}
                score={scoreOutfit(itemsOf(o.slots), builderOpts()).score} onOpen={() => openInBuilder(o.slots)}
                actions={(
                  <>
                    <Button variant="ghost" size="sm" onClick={() => logWear(o.slots).then(() => toast({ title: `امروز «${o.name}» را می‌پوشید`, variant: "success" }), fail)}>
                      <Shirt strokeWidth={1.5} aria-hidden />
                      امروز
                    </Button>
                    <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setToDelete(o)}>
                      <Trash2 strokeWidth={1.5} aria-hidden />
                      حذف
                    </Button>
                  </>
                )}
              />
            ))}
          </CardGrid>
        ) : (
          <EmptyState icon={Bookmark} title="هنوز ستی ذخیره نکرده‌اید" description="در ست‌ساز ستی بسازید و «ذخیره‌ی ست» را بزنید." />
        )}
      </Card>

      <Card className="flex flex-col gap-4 p-4">
        <h2 className="text-lg leading-tight">چه پوشیده‌اید</h2>
        {days.length ? days.map((d) => (
          <div key={d} className="flex flex-col gap-2">
            <h3 className="text-base font-semibold leading-tight">{d === today ? "امروز" : dayLabel(d)}</h3>
            <CardGrid>
              {wears.filter((w) => w.day === d).map((w) => (
                <OutfitCard
                  key={w.id} outfit={itemsOf(w.slots)} label={piecesOf(itemsOf(w.slots)).map((i) => i.category).join(" + ")}
                  onOpen={() => openInBuilder(w.slots)}
                  actions={(
                    <Button variant="ghost" size="sm" className="text-destructive" onClick={() => deleteWear(w.id).then(() => toast({ title: "از تاریخچه برداشته شد" }), fail)}>
                      <Trash2 strokeWidth={1.5} aria-hidden />
                      برداشتن
                    </Button>
                  )}
                />
              ))}
            </CardGrid>
          </div>
        )) : (
          <EmptyState icon={CalendarDays} title="هنوز چیزی ثبت نشده" description="در صفحه‌ی «امروز» دکمه‌ی «همین را می‌پوشم» را بزنید." />
        )}
      </Card>

      <AlertDialog
        open={Boolean(toDelete)} onOpenChange={(o) => { if (!o) setToDelete(null); }} destructive
        title={`«${toDelete?.name}» حذف شود؟`} description="این ست از ست‌های ذخیره‌شده پاک می‌شود. تاریخچه‌ی پوشیدن سر جایش می‌ماند."
        confirmText="حذف" cancelText="انصراف"
        onConfirm={() => { if (toDelete) deleteOutfit(toDelete.id).then(() => toast({ title: "حذف شد" }), fail); setToDelete(null); }}
      />
    </div>
  );
}
