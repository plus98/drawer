// The shell: navigation (top bar on wide screens, bottom bar on phones) and
// hash routes: #/today, #/closet, #/closet/<id>, #/build[/<id>], #/outfits, #/shop.

import { useEffect, useState } from "react";
import { CalendarDays, Shirt, Layers, Bookmark, ShoppingBag, ServerOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { BottomNav } from "@/components/ui/bottom-nav";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { PhoneButton } from "./components/PhoneDialog";
import { store, load, useStore } from "./lib/store";
import { Today } from "./views/Today";
import { Closet } from "./views/Closet";
import { Builder } from "./views/Builder";
import { Outfits } from "./views/Outfits";
import { Shop } from "./views/Shop";

const ROUTES = [
  { value: "today", label: "امروز", icon: CalendarDays },
  { value: "closet", label: "کمد", icon: Shirt },
  { value: "build", label: "ست‌ساز", icon: Layers },
  { value: "outfits", label: "ست‌ها", icon: Bookmark },
  { value: "shop", label: "خرید", icon: ShoppingBag },
];

function useRoute() {
  const read = () => location.hash.replace(/^#\/?/, "").split("/");
  const [parts, setParts] = useState(read);
  useEffect(() => {
    const on = () => setParts(read());
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  const name = ROUTES.some((r) => r.value === parts[0]) ? parts[0] : "today";
  return { name, arg: parts[1] ? decodeURIComponent(parts[1]) : undefined };
}

function Loading() {
  return (
    <div className="grid gap-4 md:grid-cols-3" aria-busy="true" aria-label="در حال بارگذاری">
      {[0, 1, 2].map((i) => <Skeleton key={i} className="aspect-square w-full rounded-surface" />)}
    </div>
  );
}

export default function App() {
  useStore();
  const route = useRoute();
  useEffect(() => { load(); }, []);
  // Each screen starts at the top.
  useEffect(() => { scrollTo({ top: 0 }); }, [route.name]);

  let view: React.ReactNode;
  if (store.error) view = <EmptyState icon={ServerOff} title="سرور در دسترس نیست" description={store.error} />;
  else if (!store.loaded) view = <Loading />;
  else if (route.name === "closet") view = <Closet openId={route.arg} />;
  else if (route.name === "build") view = <Builder editId={route.arg} />;
  else if (route.name === "outfits") view = <Outfits />;
  else if (route.name === "shop") view = <Shop />;
  else view = <Today />;

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-6 px-4">
          <a href="#/today" className="flex items-center gap-2 text-lg font-bold">
            <Shirt className="size-5" strokeWidth={2} aria-hidden />
            کمد من
          </a>
          <nav aria-label="بخش‌ها" className="hidden gap-1 md:flex">
            {ROUTES.map((r) => (
              <a
                key={r.value} href={`#/${r.value}`} aria-current={route.name === r.value ? "page" : undefined}
                className={cn(
                  "flex h-10 items-center gap-2 rounded-control px-4 text-sm transition-colors duration-(--motion)",
                  route.name === r.value ? "bg-secondary font-semibold text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <r.icon className="size-4" strokeWidth={route.name === r.value ? 2 : 1.5} aria-hidden />
                {r.label}
              </a>
            ))}
          </nav>
          <PhoneButton />
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 pt-6 pb-24 md:pb-12">{view}</main>
      <BottomNav className="md:hidden" items={ROUTES.map((r) => ({ ...r, href: `#/${r.value}` }))} value={route.name} />
    </div>
  );
}
