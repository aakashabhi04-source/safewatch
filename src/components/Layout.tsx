import { type ReactNode, useState } from "react";
import { BookOpen, Cpu, Smartphone, LayoutDashboard, LogOut, Menu, MessageSquareText, ScrollText, Settings2, ShieldCheck, TriangleAlert, X } from "lucide-react";

const TABS = [
  { id: "dashboard", label: "Home", icon: LayoutDashboard },
  { id: "check", label: "Check", icon: MessageSquareText },
  { id: "guidance", label: "Help", icon: BookOpen },
  { id: "parent-settings", label: "Settings", icon: Settings2 },
];
import { useStore } from "@/lib/store";
import { SetPassword } from "@/components/SetPassword";
import { backend } from "@/lib/backend";
import { cn } from "@/lib/utils";

const NAV = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "check", label: "Check a message", icon: MessageSquareText },
  { id: "guidance", label: "Safety guidance", icon: BookOpen },
  ...(backend.devices ? [{ id: "child-phones", label: "Child phones", icon: Smartphone }] : []),
  { id: "audit", label: "Audit log", icon: ScrollText },
  { id: "parent-settings", label: "Settings", icon: Settings2 },
  { id: "model-info", label: "Model info", icon: Cpu },
];

export function Layout({ route, engine, children }: { route: string; engine: string; children: ReactNode }) {
  const { user, signOut, offline, recovery } = useStore();
  const [open, setOpen] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const active = route === "alert" || route === "auth" ? "dashboard" : route;
  const doSignOut = () => {
    setSignOutError(null);
    signOut().catch((e) => setSignOutError("Could not sign out: " + ((e as Error)?.message || String(e))));
  };
  const nav = (
    <nav className="flex flex-col gap-1">
      {NAV.map(({ id, label, icon: Icon }) => (
        <a key={id} href={`#${id}`} onClick={() => setOpen(false)}
          className={cn("flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors",
            active === id ? "bg-primary text-primary-foreground" : "text-slate-700 hover:bg-accent")}>
          <Icon className="h-4 w-4" />{label}
        </a>
      ))}
    </nav>
  );
  return (
    <div className="min-h-screen pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:pb-0">
      <header className="sticky top-0 z-30 border-b bg-white/90 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex h-14 sm:h-16 max-w-[1240px] items-center gap-3 px-4">
          <button className="rounded-lg p-2 hover:bg-accent lg:hidden" aria-label="Menu" onClick={() => setOpen(!open)}>
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          <a href="#dashboard" className="flex items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-sky-500 to-teal-600 text-white"><ShieldCheck className="h-5 w-5" /></span>
            <span className="font-display text-lg font-bold text-[#0f4c5c]">SafeWatch</span>
          </a>
          <span className="ml-auto hidden text-xs text-muted-foreground sm:block">
            {engine === "model" ? "AI model loaded · runs on this device" : engine === "lexicon" ? "Keyword fallback active" : "Loading AI model…"}
          </span>
          <span className="ml-auto truncate text-sm text-slate-600 sm:ml-3">{user?.email || user?.name || "Parent"}</span>
          {backend.passwordAuth && (
            <button onClick={doSignOut} className="rounded-lg p-2 hover:bg-accent" aria-label="Sign out" title="Sign out"><LogOut className="h-5 w-5" /></button>
          )}
        </div>
        <div className="border-t border-amber-200 bg-amber-50">
          <p className="mx-auto flex max-w-[1240px] items-center gap-2 px-4 py-1.5 text-xs font-medium text-amber-900 sm:py-2 sm:text-sm">
            <TriangleAlert className="h-4 w-4 shrink-0" /> AI can be wrong. Every alert must be reviewed by an adult.
          </p>
        </div>
        {signOutError && (
          <div className="border-t bg-high-soft">
            <p className="mx-auto max-w-[1240px] px-4 py-1.5 text-xs text-red-800 sm:text-sm">{signOutError}</p>
          </div>
        )}
        {offline && (
          <div className="border-t bg-slate-100">
            <p className="mx-auto max-w-[1240px] px-4 py-1.5 text-xs text-slate-700 sm:text-sm">
              You're offline. Showing alerts saved on this device; new alerts appear when you're back online.
            </p>
          </div>
        )}
      </header>
      <div className="mx-auto flex max-w-[1240px] gap-6 px-4 py-6">
        <aside className="hidden w-56 shrink-0 lg:block"><div className="sticky top-32">{nav}</div></aside>
        {open && <div className="fixed inset-0 z-40 bg-black/30 lg:hidden" onClick={() => setOpen(false)}>
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-white p-4 pt-[calc(1rem+env(safe-area-inset-top))] shadow-xl" onClick={(e) => e.stopPropagation()}>{nav}</div></div>}
        <main className="min-w-0 flex-1">{recovery ? <SetPassword /> : children}</main>
      </div>
      <footer className="border-t bg-white py-5 text-center text-xs text-muted-foreground">
        {backend.devices
          ? "Alerts come from messages you check here and from child phones you link. Safe messages are never stored or uploaded; flagged ones are kept as short excerpts for review."
          : "Messages are checked on this device. Safe messages are never stored."}
      </footer>
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t bg-white pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Main">
        {TABS.map(({ id, label, icon: Icon }) => (
          <a key={id} href={`#${id}`} className={cn("flex min-h-[4.25rem] flex-col items-center justify-center gap-1 text-xs font-semibold",
            active === id ? "text-primary" : "text-slate-500")}>
            <span className={cn("grid h-8 w-14 place-items-center rounded-full", active === id && "bg-accent")}><Icon className="h-5 w-5" /></span>{label}
          </a>
        ))}
      </nav>
    </div>
  );
}
