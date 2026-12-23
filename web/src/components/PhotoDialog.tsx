// Adding photos from the app: a new garment, another view of one, or a new
// image for a photo (for example the cut-out, downloaded, cleaned up in an
// editor and sent back). The server runs tools/add_photo.py; with «دوربُری
// خودکار» that is the same pipeline the first photos went through.

import { useEffect, useState } from "react";
import { en, fa } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { FileUpload } from "@/components/ui/file-upload";
import { RadioGroup } from "@/components/ui/radio-group";
import { Progress } from "@/components/ui/progress";
import { Select } from "@/components/ui/select";
import { Input, Field } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import type { Item } from "../types";
import { VIEW_LABEL, WEAR_ON } from "../lib/labels";
import { uploadPhoto, linkSet, type PhotoUpload } from "../lib/store";

export type PhotoTarget =
  /** `setWith`: the new piece is the other half of this item's set (a suit). */
  | { kind: "new"; wearOn?: (typeof WEAR_ON)[number]["value"]; setWith?: Item }
  /** `photo` is the photo shown in the editor: the item's own, or one of its views. */
  | { kind: "item"; item: Item; photo: string };

type Mode = PhotoUpload["mode"];
const MODES: { value: Mode; label: string; description: string }[] = [
  { value: "process", label: "دوربُری خودکار", description: "پس‌زمینه، چوب‌لباسی و پایه‌ی بخارگیر برداشته می‌شود و اندازه از چوب‌لباسی ۴۰ سانتی حساب می‌شود. حدود یک دقیقه طول می‌کشد." },
  { value: "asis", label: "همان‌طور که هست", description: "برای عکسی که خودتان دوربُری یا ویرایش کرده‌اید (PNG شفاف). فقط در قاب استاندارد گذاشته می‌شود." },
];
const SECONDS: Record<Mode, number> = { process: 70, asis: 8 }; // rough, for the progress bar
const VIEWS = ["back", "side", "detail", "other"].map((v) => ({ value: v, label: VIEW_LABEL[v] }));
const ACCEPT = "image/*,.heic,.heif";

/** A transparent PNG was most likely cut out already; anything else goes through the pipeline. */
const modeFor = (f: File): Mode => (f.type === "image/png" || /\.png$/i.test(f.name) ? "asis" : "process");

export function PhotoDialog({ target, onClose, onDone }: {
  target: PhotoTarget | null;
  onClose: () => void;
  /** Called with the item the photo ended up on. */
  onDone?: (itemId: string) => void;
}) {
  const { toast } = useToast();
  const isNew = target?.kind === "new";
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<Mode>("process");
  const [modeTouched, setModeTouched] = useState(false);
  const [action, setAction] = useState<"replace" | "view">("replace");
  const [view, setView] = useState("back");
  const [wearOn, setWearOn] = useState<(typeof WEAR_ON)[number]["value"]>("top");
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [length, setLength] = useState("");
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  // A fresh form each time the dialog opens.
  useEffect(() => {
    if (!target) return;
    setFile(null); setMode("process"); setModeTouched(false); setAction("replace"); setView("back");
    setWearOn(target.kind === "new" && target.wearOn ? target.wearOn : "top"); setName(""); setCategory(""); setLength(""); setElapsed(0);
  }, [target]);

  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);

  const lengthCm = Number(en(length).replace("٫", ".")) || null;
  const lengthError = length.trim() && !(lengthCm && lengthCm >= 5 && lengthCm <= 250) ? "طول را به سانتی‌متر بنویسید، مثلاً ۷۰." : undefined;

  async function submit() {
    if (!target || !file || lengthError) return;
    const o: PhotoUpload = { action: "new", mode, lengthCm };
    if (target.kind === "new") {
      const patch = WEAR_ON.find((w) => w.value === wearOn)!.patch;
      Object.assign(o, { slot: patch.slot, layer: patch.layer, name: name.trim(), category: category.trim() });
    } else if (action === "replace") {
      Object.assign(o, { action: "replace", target: target.photo });
    } else {
      Object.assign(o, { action: "view", target: target.item.id, view });
    }
    setBusy(true); setElapsed(0);
    try {
      const res = await uploadPhoto(file, o);
      if (target.kind === "new" && target.setWith) await linkSet(res.item, target.setWith.id, true);
      toast({
        title: isNew ? "لباس اضافه شد" : action === "replace" ? "عکس عوض شد" : "عکس اضافه شد",
        description: isNew ? "رنگ، دسته و برچسب‌ها را در کمد بررسی کنید." : undefined,
        variant: "success",
      });
      onClose();
      onDone?.(res.item);
    } catch (e) {
      toast({ title: "عکس ثبت نشد", description: errorText(e), variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  const footer = (
    <>
      <Button onClick={submit} disabled={!file || busy || Boolean(lengthError)}>
        {busy ? "در حال کار…" : isNew ? "افزودن به کمد" : "ثبت عکس"}
      </Button>
      <Button variant="ghost" onClick={onClose} disabled={busy}>انصراف</Button>
    </>
  );

  return (
    <Dialog
      open={Boolean(target)} onOpenChange={(o) => !o && !busy && onClose()}
      title={isNew ? "افزودن لباس" : "عکس تازه"}
      description={isNew
        ? target?.kind === "new" && target.setWith
          ? `تکه‌ی دیگرِ ست «${target.setWith.name}»، تنها روی همان چوب‌لباسی همیشگی.`
          : "یک عکس از لباس، ترجیحاً روی همان چوب‌لباسی همیشگی."
        : target?.kind === "item" ? target.item.name : undefined}
      footer={footer} className="max-h-full overflow-y-auto"
    >
      {busy ? (
        <div className="flex min-h-40 flex-col justify-center gap-4" aria-live="polite">
          <Progress
            value={Math.min(95, (elapsed / SECONDS[mode]) * 100)}
            label={mode === "process" ? "در حال دوربُری و اندازه‌گیری…" : "در حال آماده‌سازی عکس…"}
          />
          <p className="text-sm text-muted-foreground">{fa(elapsed)} ثانیه. این پنجره را باز بگذارید.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {target?.kind === "item" && (
            <Field label="این عکس">
              <RadioGroup
                variant="cards" value={action} onChange={(v) => setAction(v as "replace" | "view")}
                options={[
                  { value: "replace", label: "جایگزین عکس فعلی", description: "عکس تازه یا نسخه‌ی ویرایش‌شده‌ی همین عکس به جای آن می‌نشیند. عکس قبلی پاک نمی‌شود." },
                  { value: "view", label: "عکس دیگری از همین لباس", description: "مثلاً پشت لباس یا نمای نزدیک." },
                ]}
              />
            </Field>
          )}
          {target?.kind === "item" && action === "view" && (
            <Field label="کدام نما" htmlFor="p-view">
              <Select id="p-view" value={view} options={VIEWS} onChange={(e) => setView(e.target.value)} />
            </Field>
          )}

          <FileUpload
            accept={ACCEPT} multiple={false} maxSize={40 * 1024 * 1024} hint="JPEG، PNG یا HEIC، تا ۴۰ مگابایت"
            onFiles={(fs) => { const f = fs[0] || null; setFile(f); if (f && !modeTouched) setMode(modeFor(f)); }}
          />

          <Field label="پردازش">
            <RadioGroup variant="cards" value={mode} onChange={(v) => { setMode(v as Mode); setModeTouched(true); }} options={MODES} />
          </Field>

          {isNew && (
            <>
              <Field label="نام" htmlFor="p-name" hint="اختیاری؛ بعداً هم می‌شود عوضش کرد.">
                <Input id="p-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="مثلاً بلوز ساتن صورتی" />
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label="جای پوشیدن" htmlFor="p-slot">
                  <Select id="p-slot" value={wearOn} options={WEAR_ON} onChange={(e) => setWearOn(e.target.value as typeof wearOn)} />
                </Field>
                <Field label="دسته" htmlFor="p-cat">
                  <Input id="p-cat" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="مثلاً بلوز" />
                </Field>
              </div>
            </>
          )}

          <Field label="طول لباس" htmlFor="p-length" hint={lengthError ? undefined : "اختیاری. خالی بماند، از چوب‌لباسی یا عکس قبلی حساب می‌شود."}>
            <Input
              id="p-length" inputMode="decimal" value={length} onChange={(e) => setLength(e.target.value)}
              placeholder="مثلاً ۷۰" endAddon="سانتی‌متر" error={lengthError}
            />
          </Field>
        </div>
      )}
    </Dialog>
  );
}

function errorText(e: unknown) {
  const msg = e instanceof Error ? e.message : "";
  if (/empty mask|fully transparent/.test(msg)) return "لباسی در عکس پیدا نشد. «همان‌طور که هست» را امتحان کنید.";
  if (/413|40 MB/.test(msg)) return "عکس بیش از ۴۰ مگابایت است.";
  if (/venv/.test(msg)) return "محیط پردازش عکس (‎.venv‎) پیدا نشد.";
  if (/Failed to fetch|NetworkError/.test(msg)) return "به سرور وصل نشد.";
  return "دوباره امتحان کنید؛ اگر باز نشد، «همان‌طور که هست» را بزنید.";
}
