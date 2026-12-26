import { useState } from "react";
import { ArrowLeft, Trash2 } from "lucide-react";
import { useStore } from "@/lib/store";
import { CATEGORY_GROUP, CATEGORY_LABELS } from "@/lib/engine";
import type { ReviewStatus } from "@/lib/types";
import { formatTime, pct } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Highlighted, PriorityBadge, ReasonChips, ReviewBadge } from "@/components/bits";

export default function AlertDetail({ id }: { id: string }) {
  const { alerts, setReview, deleteAlert, loading } = useStore();
  const [confirmDel, setConfirmDel] = useState(false);
  const [busy, setBusy] = useState(false);
  const a = alerts.find((x) => x.id === id);
  if (!a) return (
    <div><a href="#dashboard" className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-primary"><ArrowLeft className="h-4 w-4" /> Dashboard</a>
      <p className="text-muted-foreground">{loading ? "Loading…" : "This alert no longer exists. It may have been deleted or passed the retention period."}</p></div>
  );
  const act = async (f: () => Promise<void>) => { setBusy(true); try { await f(); } finally { setBusy(false); } };
  const reviews: { s: ReviewStatus; label: string; cls: string }[] = [
    { s: "confirmed", label: "Confirmed", cls: "border-red-300 text-red-800 hover:bg-red-50" },
    { s: "uncertain", label: "Uncertain", cls: "border-amber-300 text-amber-800 hover:bg-amber-50" },
    { s: "dismissed", label: "Dismissed", cls: "border-slate-300 text-slate-700 hover:bg-slate-50" },
  ];
  return (
    <div className="max-w-3xl">
      <a href="#dashboard" className="mb-4 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary"><ArrowLeft className="h-4 w-4" /> Dashboard</a>
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2"><PriorityBadge p={a.priority} /><ReviewBadge s={a.review_status} />{a.is_demo && <Badge variant="demo">Demo</Badge>}
            <span className="ml-auto text-sm text-muted-foreground">{formatTime(a.created_at)}</span></div>
          <CardTitle className="pt-2 text-2xl">{CATEGORY_LABELS[a.category] ?? a.category}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <div className="rounded-lg border bg-muted/30 p-4"><p className="mb-1 text-xs font-semibold text-muted-foreground">Excerpt (max 280 characters)</p><Highlighted text={a.excerpt} reasons={a.reasons} /></div>
          <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
            <div><dt className="text-muted-foreground">{a.source === "rule" ? "Matched" : "Risk score"}</dt><dd className="text-xl font-bold">{a.source === "rule" ? "Safety phrase" : pct(a.score)}</dd>{a.source === "rule" && <dd className="text-xs text-muted-foreground">AI score {pct(a.score)}</dd>}</div>
            <div><dt className="text-muted-foreground">Priority</dt><dd className="font-semibold">{a.priority}</dd></div>
            <div><dt className="text-muted-foreground">Source</dt><dd className="font-semibold">{a.source === "rule" ? "Safety phrase rule" : "AI model"}</dd></div>
            <div><dt className="text-muted-foreground">{a.app ? "From" : "Category"}</dt><dd className="font-semibold">{a.app ? `${a.app}${a.sender ? `, ${a.sender}` : ""}` : CATEGORY_LABELS[a.category]}</dd></div>
          </dl>
          <div><p className="mb-2 text-sm font-semibold">Reason words</p><ReasonChips reasons={a.reasons} /></div>
          <div>
            <p className="mb-2 text-sm font-semibold">Your review</p>
            <div className="flex flex-wrap gap-2">
              {reviews.map((r) => (
                <Button key={r.s} variant="outline" disabled={busy} className={`${r.cls} ${a.review_status === r.s ? "ring-2 ring-offset-1 ring-current" : ""}`}
                  onClick={() => act(() => setReview(a.id, r.s))}>{r.label}</Button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t pt-4">
            <a href={CATEGORY_GROUP[a.category] ? `#guidance/${CATEGORY_GROUP[a.category]}` : "#guidance"} className="text-sm font-semibold text-primary underline-offset-2 hover:underline">Safety guidance for {(CATEGORY_GROUP[a.category] ?? "this alert").replace("-", " ")}</a>
            <div className="ml-auto flex gap-2">
              {confirmDel ? (
                <>
                  <Button variant="outline" onClick={() => setConfirmDel(false)}>Keep</Button>
                  <Button variant="destructive" disabled={busy} onClick={() => act(async () => { await deleteAlert(a.id); location.hash = "dashboard"; })}><Trash2 className="h-4 w-4" />Delete now</Button>
                </>
              ) : (
                <Button variant="outline" className="text-red-700" onClick={() => setConfirmDel(true)}><Trash2 className="h-4 w-4" />Delete</Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
