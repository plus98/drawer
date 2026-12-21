// Filter controls shared by the closet and the builder. Only colours and tags
// that exist in the pool are offered.

import { Heart, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { SearchInput } from "@/components/ui/search-input";
import { Toggle } from "@/components/ui/toggle";
import { Button } from "@/components/ui/button";
import type { Item } from "../types";
import { isActive, createFilter, toggled, type Filter } from "../lib/filters";
import { FAMILY_LABEL, FAMILY_SWATCH, SEASONS, SEASON_LABEL } from "../lib/labels";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
      <span className="w-14 shrink-0 text-sm text-muted-foreground">{label}</span>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function FilterBar({ filter, onChange, pool, placeholder = "جست‌وجو: «دامن مشکی»، «نخی»، «نو»…", extra }: {
  filter: Filter;
  onChange: (f: Filter) => void;
  pool: Item[];
  placeholder?: string;
  extra?: React.ReactNode;
}) {
  const families = [...new Set(pool.map((i) => i.colors.family).filter(Boolean))].sort();
  const tags = [...new Set(pool.flatMap((i) => i.tags || []))].sort();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <SearchInput className="flex-1" value={filter.q} onChange={(q) => onChange({ ...filter, q })} placeholder={placeholder} aria-label="جست‌وجو" />
        {isActive(filter) && (
          <Button variant="ghost" size="md" onClick={() => onChange(createFilter())}>
            <X strokeWidth={1.5} aria-hidden />
            پاک کردن
          </Button>
        )}
      </div>
      {families.length > 0 && (
        <Row label="رنگ">
          {families.map((fam) => {
            const on = filter.families.has(fam);
            return (
              <button
                key={fam} type="button" title={FAMILY_LABEL[fam] || fam} aria-label={FAMILY_LABEL[fam] || fam} aria-pressed={on}
                onClick={() => onChange(toggled(filter, "families", fam))}
                className="flex size-10 cursor-pointer items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span
                  className={cn("size-8 rounded-full border border-border transition-transform duration-(--motion) ease-motion", on ? "scale-110 ring-2 ring-primary ring-offset-2 ring-offset-background" : "hover:scale-105")}
                  style={{ background: FAMILY_SWATCH[fam] || "var(--muted)" }}
                />
              </button>
            );
          })}
        </Row>
      )}
      <Row label="فصل">
        {SEASONS.map((s) => (
          <Toggle key={s} variant="outline" pressed={filter.seasons.has(s)} onPressedChange={() => onChange(toggled(filter, "seasons", s))}>
            {SEASON_LABEL[s]}
          </Toggle>
        ))}
      </Row>
      <Row label="برچسب">
        <Toggle variant="outline" pressed={filter.favorites} onPressedChange={() => onChange({ ...filter, favorites: !filter.favorites })}>
          <Heart strokeWidth={1.5} className={filter.favorites ? "fill-current text-brand" : ""} aria-hidden />
          محبوب‌ها
        </Toggle>
        {tags.map((t) => (
          <Toggle key={t} variant="outline" pressed={filter.tags.has(t)} onPressedChange={() => onChange(toggled(filter, "tags", t))}>{t}</Toggle>
        ))}
        {extra}
      </Row>
    </div>
  );
}
