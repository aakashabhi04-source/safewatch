import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { useStore } from "@/lib/store";
import { backend } from "@/lib/backend";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { PageTitle } from "@/components/bits";

export default function Settings() {
  const { settings, saveSettings, deleteAll } = useStore();
  const [days, setDays] = useState(String(settings.retention_days));
  const [thr, setThr] = useState(String(settings.threshold));
  const [msg, setMsg] = useState<string | null>(null);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setDays(String(settings.retention_days)); setThr(String(settings.threshold)); }, [settings]);

  const d = Number(days), t = Number(thr);
  const valid = Number.isInteger(d) && d >= 1 && d <= 365 && t >= 0.5 && t <= 0.99;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setBusy(true); setMsg(null);
    try { await saveSettings({ retention_days: d, threshold: t }); setMsg("Saved. Alerts older than the retention period were deleted."); }
    catch (err) { setMsg(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  }

  async function wipe() {
    setBusy(true); setMsg(null);
    try { await deleteAll(); setConfirm(""); setMsg(backend.devices ? "All your alerts, safe counts and audit history were deleted, and your linked phones were removed." : "All your alerts, safe counts and audit history were deleted."); }
    catch (err) { setMsg(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  }

  return (
    <div className="max-w-2xl">
      <PageTitle title="Settings" />
      <Card>
        <CardHeader><CardTitle>Detection and retention</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={save} className="flex flex-col gap-5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="retention">Keep flagged alerts for (days)</Label>
              <Input id="retention" type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} className="max-w-40" />
              <p className="text-sm text-muted-foreground">Alerts older than this are deleted automatically. Default 30.</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="threshold">Alert threshold</Label>
              <div className="flex items-center gap-3">
                <input type="range" min={0.5} max={0.99} step={0.01} value={thr} onChange={(e) => setThr(e.target.value)} className="w-full accent-[hsl(var(--primary))]" aria-label="Alert threshold slider" />
                <Input id="threshold" type="number" min={0.5} max={0.99} step={0.01} value={thr} onChange={(e) => setThr(e.target.value)} className="max-w-28" />
              </div>
              <p className="text-sm text-muted-foreground">A message is flagged when its risk score is at or above this. Default 0.74, chosen on validation data for the best F1 with at most 20% false alarms. Lower catches more bullying but raises more false alarms.</p>
            </div>
            {backend.devices && <p className="text-sm text-muted-foreground">Linked child phones pick up these settings when the SafeWatch app is opened or sends an alert.</p>}
            {msg && <p className="rounded-lg bg-secondary p-3 text-sm">{msg}</p>}
            <div className="flex gap-2">
              <Button type="submit" disabled={!valid || busy}>Save settings</Button>
              <Button type="button" variant="outline" onClick={() => { setDays("30"); setThr("0.74"); }}>Reset to defaults</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="mt-5 border-teal-200">
        <CardHeader><CardTitle>Child's phone app (Android)</CardTitle>
          <CardDescription>Checks new WhatsApp, Instagram and SMS messages on your child's Android phone and texts you only when one is flagged. Safe messages are ignored and never saved.</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <ol className="list-decimal space-y-1.5 pl-5">
            <li>On the child's phone, open the download link below and download <b>SafeWatch-Child.apk</b>.</li>
            <li>Open it and allow installing from this source when Android asks.</li>
            <li>Open SafeWatch, enter your mobile number and a parent PIN, and tick the consent box.</li>
            <li>Tap <b>Allow</b> on each step: notification access, sending texts, and the status notification.</li>
            <li>Tap <b>Send test SMS</b> and check that it arrives on your phone.</li>
          </ol>
          <a className="inline-flex min-h-11 items-center justify-center self-start rounded-lg bg-primary px-4 font-semibold text-primary-foreground"
            href="https://github.com/aakashabhi04-source/safewatch/releases/latest/download/SafeWatch-Child.apk" target="_blank" rel="noreferrer">Download for Android</a>
          <p className="break-all text-xs text-muted-foreground">github.com/aakashabhi04-source/safewatch/releases/latest</p>
        </CardContent>
      </Card>

      <Card className="mt-5 border-red-200">
        <CardHeader><CardTitle className="text-red-800">Delete all my data</CardTitle>
          <CardDescription>Permanently deletes every alert, safe-check count and audit entry in your account{backend.devices ? ", and removes every linked child phone (link it again with a new code to keep using it)" : ""}. This cannot be undone.</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-3">
          <Label htmlFor="confirm-delete">Type DELETE to confirm</Label>
          <Input id="confirm-delete" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="max-w-48" autoComplete="off" />
          <Button variant="destructive" className="self-start" disabled={confirm !== "DELETE" || busy} onClick={wipe}><Trash2 className="h-4 w-4" />Delete all my data</Button>
        </CardContent>
      </Card>
    </div>
  );
}
