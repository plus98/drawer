// «روی گوشی»: how to open the wardrobe on a phone or iPad on the same Wi-Fi. The
// server reports this computer's address on the home network (app/server.py,
// /api/network); a QR code saves typing it. Shown only on the computer itself.

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import { Smartphone } from "lucide-react";
import { fa } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";

interface Network { urls: string[]; local_only: boolean }

/** True when the page is open on the computer running the server. */
export const onThisComputer = () => ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);

export function PhoneButton() {
  const [open, setOpen] = useState(false);
  if (!onThisComputer()) return null;
  return (
    <>
      <Button variant="ghost" className="ms-auto hidden h-11 md:inline-flex" onClick={() => setOpen(true)}>
        <Smartphone strokeWidth={1.5} aria-hidden />
        روی گوشی
      </Button>
      {/* Outside the header: its backdrop blur would otherwise confine the overlay to the header. */}
      {createPortal(<PhoneDialog open={open} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function PhoneDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [net, setNet] = useState<Network | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFailed(false);
    fetch("/api/network")
      .then((r) => r.json() as Promise<Network>)
      .then(async (n) => {
        setNet(n);
        // The library's default black on white: it scans best.
        setQr(n.urls[0] ? await QRCode.toDataURL(n.urls[0], { margin: 1, width: 480 }) : null);
      })
      .catch(() => setFailed(true));
  }, [open]);

  const url = net?.urls[0];
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="کمد روی گوشی یا آیپد" className="max-h-full overflow-y-auto">
      {failed || (net && !url) ? (
        <p className="min-h-40 text-sm">
          {net?.local_only
            ? "کمد فقط روی همین رایانه باز است. آن را با «Start.bat» باز کنید تا روی گوشی هم در دسترس باشد."
            : "این رایانه به وای‌فای یا شبکه‌ی خانه وصل نیست. بعد از وصل شدن، دوباره این پنجره را باز کنید."}
        </p>
      ) : !net ? (
        <Skeleton className="mx-auto aspect-square w-48 rounded-lg" />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col items-center gap-2">
            {qr && <img src={qr} alt={`کد QR نشانی ${url}`} className="aspect-square w-48 rounded-lg border border-border" />}
            <p dir="ltr" className="text-lg font-semibold select-all">{url}</p>
          </div>
          <ol className="flex flex-col gap-2 text-sm">
            <li>{fa(1)}. گوشی یا آیپد به همان وای‌فای این رایانه وصل باشد.</li>
            <li>{fa(2)}. دوربین گوشی را روی این کد بگیرید و روی نشانی‌ای که بالا می‌آید بزنید؛ یا نشانی را در سافاری بنویسید.</li>
            <li>{fa(3)}. در سافاری دکمه‌ی اشتراک‌گذاری (مربع با پیکان رو به بالا) و بعد «افزودن به صفحه‌ی اصلی» را بزنید. از این به بعد، کمد مثل یک برنامه روی صفحه‌ی گوشی است.</li>
          </ol>
          <p className="text-sm text-muted-foreground">
            تا وقتی کمد روی این رایانه باز است، روی گوشی هم کار می‌کند؛ لباس‌ها و ست‌ها یکی هستند. هر کسی که به همین وای‌فای وصل باشد می‌تواند این نشانی را باز کند.
          </p>
          <p className="text-sm text-muted-foreground">
            اگر روی گوشی باز نشد: در ویندوز، اگر پیامی درباره‌ی دسترسی شبکه آمده بود، «Allow access» را بزنید. یا در تنظیمات وای‌فای ویندوز، نوع شبکه را «Private» کنید.
          </p>
          {net.urls.length > 1 && (
            <p className="text-sm text-muted-foreground">
              اگر باز نشد، این‌ها را هم امتحان کنید: <span dir="ltr">{net.urls.slice(1).join("  ")}</span>
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}
