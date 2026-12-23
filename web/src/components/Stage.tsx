// The outfit board: a body frame in centimetres, so every piece is drawn at its
// real size (measured against the 40 cm hanger in each photo). Tops, dresses
// and layers hang from the shoulder line (y = 0); bottoms from the waist.
// Horizontal positions are logical (inline-start), so the layer sits on the
// reading-start side in RTL.

import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Item, Outfit, Slot } from "../types";
import { SLOT_LABEL } from "../lib/labels";
import { slotOf } from "../lib/recommend";
import { store } from "../lib/store";

export const WAIST_CM = 40; // shoulder to waist; average adult
const VIEW = { x0: 0, x1: 132, y0: -6, y1: 160 };
const CENTER = { outer: 32, main: 100 };
const FALLBACK_CANVAS: Record<Slot, number> = { outer: 100, top: 75, bottom: 120, dress: 115 }; // items without a measured size
const OUTER_GUESS = { w: 58, h: 96 }; // until the closet has measured layers

// The empty layer slot is drawn at the size of a typical layer in the closet
// (median width and length), so it reads on the same scale as the pieces.
let typical: { items: Item[]; size: { w: number; h: number } } | null = null;
function typicalOuter() {
  if (typical?.items === store.items) return typical.size;
  const sizes = store.items.filter((i) => slotOf(i) === "outer" && !i.archived && i.size_cm).map((i) => i.size_cm!);
  const median = (v: number[]) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)];
  const size = sizes.length ? { w: median(sizes.map((z) => z.w)), h: median(sizes.map((z) => z.h)) } : OUTER_GUESS;
  typical = { items: store.items, size };
  return size;
}

const W = VIEW.x1 - VIEW.x0;
const H = VIEW.y1 - VIEW.y0;
const pct = (v: number, span: number) => `${(v / span) * 100}%`;
const ORDER: Slot[] = ["bottom", "top", "dress", "outer"]; // back to front
const Z: Record<Slot, string> = { bottom: "z-10", top: "z-20", dress: "z-20", outer: "z-30" };
const Z_TUCKED: Record<Slot, string> = { ...Z, top: "z-10", bottom: "z-20" }; // top tucked into the bottom

function Piece({ slot, item, onCycle, centered, tucked }: { slot: Slot; item: Item; onCycle?: (s: Slot) => void; centered: boolean; tucked: boolean }) {
  const canvas = item.canvas_cm || FALLBACK_CANVAS[slot];
  const size = item.size_cm || { w: canvas * 0.5, h: canvas * 0.88 };
  const cx = slot === "outer" ? CENTER.outer : centered ? W / 2 : CENTER.main;
  const top = slot === "bottom" ? WAIST_CM : 0;
  // The element is the garment's own box; the square PNG around it overflows invisibly.
  const box = {
    insetInlineStart: pct(cx - size.w / 2 - VIEW.x0, W), top: pct(top - VIEW.y0, H),
    width: pct(size.w, W), height: pct(size.h, H),
  };
  const art = (
    <img
      src={"/" + item.image} alt={item.name} draggable={false} loading="lazy"
      className="pointer-events-none absolute max-w-none"
      style={{
        insetInlineStart: pct(-(canvas - size.w) / 2, size.w), top: pct(-(canvas - size.h) / 2, size.h),
        width: pct(canvas, size.w), height: pct(canvas, size.h),
      }}
    />
  );
  const cls = cn("absolute block", (tucked ? Z_TUCKED : Z)[slot]);
  if (!onCycle) return <div className={cls} style={box}>{art}</div>;
  return (
    <button
      type="button" className={cn(cls, "cursor-pointer transition-transform duration-(--motion) ease-motion hover:scale-101")} style={box}
      title={`${item.name}: بزنید تا ${SLOT_LABEL[slot]} بعدی بیاید`} aria-label={`${item.name}، ${SLOT_LABEL[slot]} بعدی`}
      onClick={() => onCycle(slot)}
    >
      {art}
    </button>
  );
}

export function Stage({ outfit, onCycle, guides = false, small = false, tucked = false, className }: {
  outfit: Partial<Outfit>;
  onCycle?: (slot: Slot) => void;
  guides?: boolean;
  small?: boolean;
  /** The top is drawn behind the bottom (tucked in) instead of over it. */
  tucked?: boolean;
  className?: string;
}) {
  // Cards without a layer centre the outfit; the builder keeps room for one.
  const centered = small && !outfit.outer;
  const layer = typicalOuter();
  return (
    <div className={cn("relative w-full overflow-hidden rounded-lg bg-muted", className)} style={{ aspectRatio: `${W} / ${H}` }}>
      {guides && ([[0, "شانه"], [WAIST_CM, "کمر"]] as const).map(([y, label]) => (
        <div key={label} className="absolute inset-x-0 border-t border-dashed border-border" style={{ top: pct(y - VIEW.y0, H) }}>
          <span className="absolute end-2 top-0 text-xs text-muted-foreground">{label}</span>
        </div>
      ))}
      {ORDER.map((s) => outfit[s] && <Piece key={s} slot={s} item={outfit[s]!} onCycle={onCycle} centered={centered} tucked={tucked} />)}
      {!outfit.outer && onCycle && (
        <button
          type="button" onClick={() => onCycle("outer")}
          className="absolute z-30 flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-input text-sm text-muted-foreground transition-colors duration-(--motion) hover:border-ring hover:text-foreground"
          style={{ insetInlineStart: pct(CENTER.outer - layer.w / 2 - VIEW.x0, W), top: pct(-VIEW.y0, H), width: pct(layer.w, W), height: pct(layer.h, H) }}
        >
          <Plus className="size-4" strokeWidth={1.5} aria-hidden />
          لایه‌ی رویی
        </button>
      )}
    </div>
  );
}
