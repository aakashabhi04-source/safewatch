import { backend } from "@/lib/backend";
import { useState } from "react";
import { CheckCircle2, Loader2, ShieldAlert } from "lucide-react";
import { useStore } from "@/lib/store";
import type { AnalysisResult } from "@/lib/engine";
import type { Alert } from "@/lib/types";
import { pct } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox, Label, Textarea } from "@/components/ui/input";
import { Highlighted, PageTitle, PriorityBadge, ReasonChips } from "@/components/bits";

const EXAMPLES = [
  "see you at practice tomorrow, don't forget your boots",
  "u r such a l0s3r, nobody even likes you, just leave the group",
  "i know where you live. watch your back",
];

export default function Check() {
  const { check, settings } = useStore();
  const [text, setText] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<{ result: AnalysisResult; alert: Alert | null; queued?: boolean; text: string } | null>(null);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || !consent) return;
    setBusy(true); setErr(null);
    try {
      const out = await check(text);
      setRes({ ...out, text });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  }

  const r = res?.result;
  return (
    <div>
      <PageTitle title="Check a message" sub="Paste a message your child received or sent. The check runs on this device. Safe messages are never stored or uploaded; if a message is flagged, only a short excerpt is saved to your private account for review." />
      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardContent className="p-5">
            <form onSubmit={run} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="msg">Message</Label>
                <Textarea id="msg" value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the message here…" maxLength={5000} />
                <div className="flex flex-wrap gap-2 pt-1 text-xs">
                  <span className="text-muted-foreground">Try an example:</span>
                  {EXAMPLES.map((x, i) => (
                    <button type="button" key={i} onClick={() => setText(x)} className="rounded-full bg-secondary px-2.5 py-1 font-medium text-secondary-foreground hover:bg-secondary/70">
                      {["Normal", "Bullying", "Threat"][i]}
                    </button>
                  ))}
                </div>
              </div>
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border bg-muted/40 p-3">
                <Checkbox id="consent" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5" />
                <span className="text-sm font-medium">I confirm I am allowed to check this message.</span>
              </label>
              {err && <p className="rounded-lg bg-high-soft p-3 text-sm text-red-800">{err}</p>}
              <Button type="submit" size="lg" disabled={!text.trim() || !consent || busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />} Analyse
              </Button>
              <p className="text-xs text-muted-foreground">
                Alert threshold {settings.threshold.toFixed(2)}. Safe messages are not saved, only counted. Flagged messages are saved as an excerpt of up to 280 characters and deleted after {settings.retention_days} days.
              </p>
            </form>
          </CardContent>
        </Card>

        {r ? (
          <Card className={`overflow-hidden ${r.flagged ? "border-red-200" : "border-green-200"}`}>
            <div className={`flex items-center gap-3 p-5 ${r.flagged ? "bg-high-soft" : "bg-low-soft"}`}>
              {r.flagged ? <ShieldAlert className="h-8 w-8 text-high" /> : <CheckCircle2 className="h-8 w-8 text-low" />}
              <div>
                <p className={`text-2xl font-bold ${r.flagged ? "text-red-800" : "text-green-800"}`}>{r.flagged ? "Flagged" : "Safe"}</p>
                <p className="text-sm">{res!.queued
                  ? (r.flagged ? "You're offline. This alert will be saved for review as soon as you're back online." : "Not stored. Today's safe count will update when you're back online.")
                  : r.flagged ? (res!.alert ? "Saved as an alert for review." : "") : "Not stored. Today's safe count went up by one."}</p>
              </div>
              <div className="ml-auto"><PriorityBadge p={r.priority} /></div>
            </div>
            <CardContent className="flex flex-col gap-4 p-5">
              <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                <div><dt className="text-muted-foreground">Category</dt><dd className="font-semibold">{r.categoryLabel}</dd></div>
                <div><dt className="text-muted-foreground">{r.source === "rule" ? "Matched" : "Risk score"}</dt><dd className="text-xl font-bold tabular-nums">{r.source === "rule" ? "Safety phrase" : pct(r.score)}</dd>{r.source === "rule" && <dd className="text-xs text-muted-foreground">AI score {pct(r.score)}</dd>}</div>
                <div><dt className="text-muted-foreground">Decided by</dt><dd className="font-semibold">{r.source === "rule" ? "Safety phrase rule" : r.engine === "model" ? "AI model" : "Keyword fallback"}</dd></div>
              </dl>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div className={`h-full ${r.priority === "High" ? "bg-high" : r.priority === "Medium" ? "bg-medium" : "bg-low"}`} style={{ width: r.source === "rule" ? (r.priority === "High" ? "100%" : "85%") : pct(r.score) }} />
              </div>
              <div>
                <p className="mb-2 text-sm font-semibold">Why: the words that most drove this decision</p>
                <ReasonChips reasons={r.reasons} />
              </div>
              <div className="rounded-lg border bg-muted/30 p-3 text-sm"><Highlighted text={res!.text} reasons={r.reasons} /></div>
              {r.source === "rule" && <p className="text-xs text-muted-foreground">A safety phrase for {r.categoryLabel.toLowerCase()} matched. {r.category === "harassment" ? "Harassment phrases are Medium priority, or High when the model's score is also high." : r.category === "threat" ? "Threat phrases are High priority, or Medium when the message reads as a joke (for example \"lol\" or \"jk\")." : "Self-harm and grooming phrases are always High priority."} The level comes from the phrase; the AI score is shown for reference only.</p>}
              {res!.alert && (
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => (location.hash = "alert-" + res!.alert!.id)}>Review this alert</Button>
                  <Button variant="outline" onClick={() => (location.hash = "guidance")}>What should I do?</Button>
                </div>
              )}
            </CardContent>
          </Card>
        ) : (
          <Card className="grid place-items-center border-dashed p-8 text-center text-muted-foreground">
            <div><ShieldAlert className="mx-auto mb-2 h-10 w-10 text-sky-300" />The result will appear here.</div>
          </Card>
        )}
      </div>
    </div>
  );
}
