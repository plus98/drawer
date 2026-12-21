// Small pieces used on several screens.

import { Check, AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Item, Outfit, Reason } from "../types";
import { SLOTS } from "../lib/scoring";
import { faScore, shortName } from "../lib/labels";
import { Stage } from "./Stage";

/** The pieces of an outfit, front to back. */
export const piecesOf = (o: Partial<Outfit>) => SLOTS.map((s) => o[s]).filter((p): p is Item => Boolean(p));
export const outfitLabel = (o: Partial<Outfit>) => piecesOf(o).map(shortName).join(" + ");

/** «۸٫۵ از ۱۰» */
export function Score({ value, large = false }: { value: number; large?: boolean }) {
  return (
    <span className="inline-flex items-baseline gap-1">
      <strong className={cn("font-semibold leading-tight", large ? "text-2xl" : "text-xl")}>{faScore(value)}</strong>
      <span className="text-sm text-muted-foreground">از ۱۰</span>
    </span>
  );
}

/** A small score chip for tiles and cards. */
export function ScoreChip({ value, solid = false, className }: { value: number; solid?: boolean; className?: string }) {
  return (
    <span className={cn(
      "inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 text-xs font-semibold leading-none",
      solid ? "bg-primary text-primary-foreground"
        : value >= 8 ? "bg-success text-primary-foreground" : value < 6 ? "bg-card text-warning" : "bg-card text-foreground",
      className,
    )}>
      {faScore(value)}
    </span>
  );
}

export function Reasons({ reasons, compact = false }: { reasons: Reason[]; compact?: boolean }) {
  let shown = reasons;
  if (compact) {
    // Lead with the strongest positives, then the strongest warning.
    const warn = reasons.filter((r) => !r.ok).sort((a, b) => a.weight - b.weight)[0];
    const good = reasons.filter((r) => r.ok).sort((a, b) => b.weight - a.weight).slice(0, warn ? 1 : 2);
    shown = warn ? [...good, warn] : good;
  }
  return (
    <ul className={cn("flex flex-col", compact ? "gap-1 text-sm" : "gap-2")}>
      {shown.map((r) => (
        <li key={r.text} className="flex items-start gap-2">
          {r.ok
            ? <Check className="mt-1 size-4 shrink-0 text-success" strokeWidth={2} aria-label="خوب" />
            : <AlertCircle className="mt-1 size-4 shrink-0 text-warning" strokeWidth={2} aria-label="توجه" />}
          <span>{r.text}</span>
        </li>
      ))}
    </ul>
  );
}

/** A compact outfit: board, optional score, label and actions. */
export function OutfitCard({ outfit, score, label, note, onOpen, actions }: {
  outfit: Partial<Outfit>;
  score?: number;
  label: string;
  note?: string;
  onOpen: () => void;
  actions?: React.ReactNode;
}) {
  return (
    <article className="flex min-w-0 flex-col gap-2">
      <button type="button" onClick={onOpen} title="باز کردن در ست‌ساز" className="cursor-pointer rounded-lg transition-transform duration-(--motion) ease-motion hover:scale-101 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <Stage outfit={outfit} small />
      </button>
      <div className="flex min-w-0 items-center gap-2">
        {score != null && <ScoreChip value={score} solid />}
        <span className="truncate text-sm">{label}</span>
      </div>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      {actions && <div className="flex flex-wrap gap-1">{actions}</div>}
    </article>
  );
}

/** A grid of outfit cards. */
export function CardGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{children}</div>;
}
