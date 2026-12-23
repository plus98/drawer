// Catalogue images: the GapGPT key, and making an ironed, front-view picture of
// every piece (tools/catalog_image.py, run by the server in the background).

import { useEffect, useRef, useState } from "react";
import { WandSparkles, PackageOpen } from "lucide-react";
import { fa } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Input, Field } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { store, useStore, getSettings, saveGapgptKey, startCatalog, watchCatalog, importCatalogPack } from "../lib/store";

export const CATALOG_ERRORS: Record<string, string> = {
  no_key: "کلید GapGPT ذخیره نشده است.",
  key_refused: "GapGPT کلید را نپذیرفت؛ کلید را دوباره وارد کنید یا اعتبار حساب را ببینید.",
};
export const catalogError = (e: string) => CATALOG_ERRORS[e] || "ساخت عکس‌ها نیمه‌کاره ماند؛ اینترنت را بررسی و دوباره امتحان کنید.";

/** The button in the closet's header, with the job's progress on it. */
export function CatalogButton() {
  useStore();
  const [open, setOpen] = useState(false);
  const c = store.catalog;
  return (
    <>
      <Button variant="outline" className="self-center" onClick={() => setOpen(true)}>
        <WandSparkles strokeWidth={1.5} aria-hidden />
        {c?.running && c.total ? `عکس کاتالوگی ${fa(c.done + c.failed)} از ${fa(c.total)}` : "عکس کاتالوگی"}
      </Button>
      <CatalogDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function CatalogDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  useStore();
  const { toast } = useToast();
  const c = store.catalog;
  const [hint, setHint] = useState<string | null>(null);
  const [editingKey, setEditingKey] = useState(false);
  const [key, setKey] = useState("");
  const [keyError, setKeyError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    void watchCatalog();
    getSettings().then((s) => setHint(s.key_hint), () => {});
    setKey("");
    setKeyError(null);
  }, [open]);

  const hasKey = Boolean(c?.has_key);
  const askKey = !hasKey || editingKey;
  const left = c ? Math.max(0, c.items - c.with_ai) : 0;

  async function submitKey() {
    if (!key.trim()) return setKeyError("کلید را وارد کنید.");
    setBusy(true);
    setKeyError(null);
    try {
      const r = await saveGapgptKey(key.trim());
      setHint(r.key_hint);
      setEditingKey(false);
      setKey("");
      toast({ title: r.checked === null ? "کلید ذخیره شد، ولی GapGPT در دسترس نبود تا بررسی‌اش کنیم" : "کلید ذخیره شد", variant: r.checked === null ? "default" : "success" });
      void watchCatalog();
    } catch (e) {
      setKeyError(e instanceof Error && e.message === "key_refused" ? "GapGPT این کلید را نپذیرفت؛ دوباره از پنل GapGPT کپی کنید." : "ذخیره نشد؛ سرور روشن است؟");
    } finally {
      setBusy(false);
    }
  }

  async function makeAll() {
    setBusy(true);
    try {
      await startCatalog({ missing: true });
    } catch (e) {
      toast({ title: catalogError(e instanceof Error ? e.message : ""), variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  const footer = askKey ? (
    <>
      {hasKey && <Button variant="ghost" onClick={() => setEditingKey(false)}>انصراف</Button>}
      <Button onClick={submitKey} disabled={busy}>{busy ? "در حال بررسی…" : "ذخیره‌ی کلید"}</Button>
    </>
  ) : (
    <>
      <Button variant="ghost" onClick={onClose}>بستن</Button>
      <Button onClick={makeAll} disabled={busy || !c || c.running || left === 0}>
        <WandSparkles strokeWidth={2} aria-hidden />
        {left ? `ساخت برای ${fa(left)} لباس` : "همه ساخته شده‌اند"}
      </Button>
    </>
  );

  return (
    <Dialog
      open={open} onOpenChange={(o) => !o && onClose()} title="عکس کاتالوگی"
      description="هوش مصنوعی از عکس هر لباس، نسخه‌ای اتوکشیده، از روبه‌رو و روی زمینه‌ی سفید می‌سازد. عکس واقعی سر جایش می‌ماند و در صفحه‌ی هر لباس می‌شود آن را دید."
      footer={footer} className="max-h-full overflow-y-auto"
    >
      <div className="flex min-h-32 flex-col gap-4">
        {askKey ? (
          <Field
            label="کلید API از GapGPT" htmlFor="gapgpt-key"
            hint="از پنل GapGPT، بخش API، کلید را کپی کنید. فقط روی همین کامپیوتر ذخیره می‌شود."
          >
            <Input id="gapgpt-key" dir="ltr" autoComplete="off" spellCheck={false} placeholder="sk-…" value={key} error={keyError ?? undefined}
              onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void submitKey(); }} />
          </Field>
        ) : c && (
          <>
            <p>{fa(c.with_ai)} از {fa(c.items)} لباس عکس کاتالوگی دارند.</p>
            {c.running && (
              <Progress value={c.done + c.failed} max={Math.max(1, c.total)} showValue
                label={c.total ? `در حال ساخت: ${fa(c.done + c.failed)} از ${fa(c.total)}` : "در حال آماده‌شدن…"} />
            )}
            {c.failed > 0 && <p className="text-sm text-muted-foreground">{fa(c.failed)} عکس ساخته نشد؛ دوباره «ساخت» را بزنید.</p>}
            {c.error && !c.running && <p className="text-sm text-destructive">{catalogError(c.error)}</p>}
            <p className="text-sm text-muted-foreground">
              لباس‌هایی که از این به بعد اضافه می‌کنید خودکار عکس کاتالوگی می‌گیرند. اگر عکسی خوب نشد، در صفحه‌ی همان لباس «ساخت دوباره» را بزنید یا عکس واقعی را انتخاب کنید.
            </p>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <span>کلید ذخیره‌شده{hint && <> <bdi dir="ltr">…{hint}</bdi></>}</span>
              <Button variant="ghost" size="sm" className="h-11" onClick={() => setEditingKey(true)}>تغییر کلید</Button>
            </div>
          </>
        )}
        <PackImport />
      </div>
    </Dialog>
  );
}

/** A pack of catalogue images made on another computer (tools/catalog_pack.py): no key needed. */
function PackImport() {
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  async function pick(file?: File) {
    if (!file) return;
    setBusy(true);
    try {
      const r = await importCatalogPack(file);
      toast({
        title: r.imported ? `${fa(r.imported)} عکس کاتالوگی وارد شد` : "عکس تازه‌ای در این بسته نبود",
        description: r.unknown_photo ? `${fa(r.unknown_photo)} عکس مال لباس‌هایی بود که اینجا نیستند یا عکسشان عوض شده.` : undefined,
        variant: r.imported ? "success" : "default",
      });
    } catch (e) {
      toast({ title: e instanceof Error && e.message === "not_a_pack" ? "این فایل بسته‌ی عکس کاتالوگی نیست" : "بسته وارد نشد؛ سرور روشن است؟", variant: "error" });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }
  return (
    <div className="flex flex-col items-start gap-2 border-t border-border pt-4">
      <p className="text-sm text-muted-foreground">بسته‌ی عکس‌های کاتالوگی از کامپیوتر دیگری دارید؟ بدون کلید و هزینه واردش کنید؛ ممکن است چند دقیقه طول بکشد.</p>
      <input ref={input} type="file" accept=".zip,application/zip" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      <Button variant="outline" size="sm" className="h-11" disabled={busy} onClick={() => input.current?.click()}>
        <PackageOpen strokeWidth={1.5} aria-hidden />
        {busy ? "در حال وارد کردن…" : "وارد کردن بسته"}
      </Button>
    </div>
  );
}
