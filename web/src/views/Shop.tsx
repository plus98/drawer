// «خرید»: three ideas per kind of garment for the next purchase: the pieces that
// would make the most good outfits with the closet as it is (lib/shop.ts).

import { fa } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { Slot } from "../types";
import { store } from "../lib/store";
import { shopPicks, type ShopPick } from "../lib/shop";
import { familyLabel } from "../lib/labels";
import { Stage } from "../components/Stage";
import { ScoreChip } from "../components/bits";

const SECTIONS: { slot: Slot; title: string }[] = [
  { slot: "top", title: "بالاتنه" },
  { slot: "bottom", title: "پایین‌تنه" },
  { slot: "dress", title: "پیراهن" },
  { slot: "outer", title: "لایه‌ی رویی" },
];

export function Shop() {
  const picks = shopPicks(store.items);
  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl leading-tight">خرید بعدی</h1>
        <p className="max-w-2xl text-muted-foreground">
          اگر قرار است لباسی بخرید، این‌ها با بیشترین تکه‌های کمد شما ست می‌شوند. عکس‌ها نمونه‌اند، نه کالای یک فروشگاه؛ برای ایده گرفتن هنگام خرید.
        </p>
      </header>
      {SECTIONS.map(({ slot, title }) => picks[slot].length > 0 && (
        <section key={slot} className="flex flex-col gap-4" aria-labelledby={`shop-${slot}`}>
          <h2 id={`shop-${slot}`} className="text-xl leading-tight">{title}</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {picks[slot].map((p, i) => <PickCard key={p.item.id} pick={p} first={i === 0} />)}
          </div>
        </section>
      ))}
    </div>
  );
}

function PickCard({ pick, first }: { pick: ShopPick; first: boolean }) {
  const { item, good, rescued, similar, best } = pick;
  const top = best[0];
  return (
    <Card className="flex flex-col gap-4 p-4">
      <div className="relative aspect-square overflow-hidden rounded-lg bg-muted p-4">
        <img src={"/" + item.image} alt={item.name} loading="lazy" className="size-full object-contain" />
        {first && <Badge className="absolute start-2 top-2">پیشنهاد اول</Badge>}
      </div>
      <div className="flex flex-col gap-1">
        <h3 className="font-medium">{item.name}</h3>
        <p className="text-sm text-muted-foreground">با {fa(good)} ترکیب خوب از کمد شما</p>
      </div>
      <ul className="flex flex-col gap-1 text-sm">
        {rescued.length > 0 && <li>{fa(rescued.length)} تکه‌ای را که الان کمتر ست می‌شوند به کار می‌اندازد</li>}
        <li>{similar === 0 ? `${familyLabel(item.colors.family)} در این دسته ندارید` : `${fa(similar)} تکه‌ی ${familyLabel(item.colors.family)} در این دسته دارید`}</li>
      </ul>
      {rescued.length > 0 && (
        <div className="flex flex-wrap gap-2" aria-label="تکه‌هایی که با این ست می‌شوند">
          {rescued.slice(0, 5).map((r) => (
            <a key={r.id} href={`#/closet/${encodeURIComponent(r.id)}`} title={r.name}
              className="size-12 rounded-md border border-border bg-muted p-1 transition-colors duration-(--motion) hover:border-ring">
              <img src={"/" + (r.thumb || r.image)} alt={r.name} loading="lazy" className="size-full object-contain" />
            </a>
          ))}
        </div>
      )}
      {top && (
        <div className="flex items-center gap-4 border-t border-border pt-4">
          <div className="w-28 shrink-0"><Stage outfit={top.outfit} small /></div>
          <div className="flex flex-col items-start gap-2 text-sm">
            <span className="text-muted-foreground">بهترین ست با لباس‌های شما</span>
            <ScoreChip value={top.score} />
          </div>
        </div>
      )}
    </Card>
  );
}
