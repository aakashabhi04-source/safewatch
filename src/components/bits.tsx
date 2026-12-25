import { Badge } from "@/components/ui/badge";
import { highlight, type Priority } from "@/lib/engine";
import type { ReviewStatus } from "@/lib/types";

export function PriorityBadge({ p }: { p: Priority | null }) {
  if (!p) return <Badge variant="safe">Safe</Badge>;
  const v = p === "High" ? "high" : p === "Medium" ? "medium" : "low";
  return <Badge variant={v}><span className={`h-2 w-2 rounded-full ${p === "High" ? "bg-high" : p === "Medium" ? "bg-medium" : "bg-low"}`} />{p}</Badge>;
}

const REVIEW: Record<ReviewStatus, string> = {
  pending: "bg-sky-100 text-sky-800", confirmed: "bg-red-50 text-red-800 border border-red-200",
  uncertain: "bg-amber-50 text-amber-800 border border-amber-200", dismissed: "bg-slate-100 text-slate-600",
};
export function ReviewBadge({ s }: { s: ReviewStatus }) {
  const label = s === "pending" ? "Waiting for review" : s[0].toUpperCase() + s.slice(1);
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${REVIEW[s]}`}>{label}</span>;
}

export function Highlighted({ text, reasons }: { text: string; reasons: string[] }) {
  return (
    <p className="whitespace-pre-wrap break-words leading-relaxed">
      {highlight(text, reasons).map((p, i) => (p.hit ? <mark key={i} className="reason">{p.text}</mark> : <span key={i}>{p.text}</span>))}
    </p>
  );
}

export function ReasonChips({ reasons }: { reasons: string[] }) {
  if (!reasons.length) return <span className="text-sm text-muted-foreground">No strong words found.</span>;
  return (
    <div className="flex flex-wrap gap-2">
      {reasons.map((r) => <span key={r} className="rounded-md bg-amber-100 px-2 py-1 text-sm font-medium text-amber-950">{r}</span>)}
    </div>
  );
}

export function PageTitle({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="mb-5">
      <h1 className="text-2xl font-bold text-[#0f4c5c] sm:text-3xl">{title}</h1>
      {sub && <p className="mt-1 max-w-2xl text-muted-foreground">{sub}</p>}
    </div>
  );
}
