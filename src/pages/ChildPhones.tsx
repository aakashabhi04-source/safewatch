import { useEffect, useState } from "react";
import { Smartphone, Trash2 } from "lucide-react";
import { backend } from "@/lib/backend";
import type { Device } from "@/lib/types";
import { formatTime } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { PageTitle } from "@/components/bits";
import { QrCode } from "@/components/QrCode";

const APK = "https://github.com/aakashabhi04-source/safewatch/releases/latest/download/SafeWatch-Child.apk";
const APK_SHORT = "github.com/aakashabhi04-source/safewatch/releases";

/** Pairing codes come without a dash: show ABCD2345 as ABCD-2345. */
const formatCode = (c: string) => (c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c);

export default function ChildPhones() {
  const api = backend.devices;
  const [devices, setDevices] = useState<Device[]>([]);
  const [name, setName] = useState("Child phone");
  const [code, setCode] = useState<{ value: string; until: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  const [err, setErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeErr, setRemoveErr] = useState<string | null>(null);

  const load = () => api?.list().then(setDevices).catch((e) => setErr(String(e.message ?? e)));
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (!code) return;
    const t = setInterval(() => { setNow(Date.now()); load(); }, 5000);
    return () => clearInterval(t);
  }, [code]);

  if (!api) return (
    <div><PageTitle title="Child phones" />
      <p className="text-muted-foreground">Linking a child phone needs the online version of SafeWatch.</p></div>
  );

  async function makeCode() {
    setErr(null);
    try { setCode({ value: await api!.createPairingCode(name), until: Date.now() + 10 * 60_000 }); setNow(Date.now()); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  }

  async function remove(id: string) {
    setRemoveErr(null); setRemoving(true);
    try { await api!.remove(id); setConfirm(null); await load(); }
    catch (e) { setRemoveErr("Could not remove the phone: " + (e instanceof Error ? e.message : String(e))); }
    finally { setRemoving(false); }
  }

  const left = code ? Math.max(0, Math.round((code.until - now) / 1000)) : 0;
  const linkedSinceCode = code && devices.some((d) => d.paired_at && new Date(d.paired_at).getTime() > code.until - 10 * 60_000);

  return (
    <div className="max-w-3xl">
      <PageTitle title="Child phones" sub="Link your child's Android phone so its alerts appear here as well as by text message." />

      <Card>
        <CardHeader><CardTitle>Link a phone</CardTitle>
          <CardDescription>1. Install the SafeWatch child app on the Android phone. 2. Make a code here. 3. In the child app, tap <b>Link with code</b> and type it.</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-4">
          {code && left > 0 && !linkedSinceCode ? (
            <div className="rounded-xl bg-secondary p-5 text-center">
              <p className="text-sm text-muted-foreground">Type this code in the child app</p>
              <p className="my-2 whitespace-nowrap font-mono text-4xl font-bold tracking-[0.15em] text-[#0f4c5c] sm:text-5xl sm:tracking-[0.2em]">{formatCode(code.value)}</p>
              <p className="text-sm text-muted-foreground">Expires in {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</p>
            </div>
          ) : linkedSinceCode ? (
            <div className="flex flex-wrap items-center gap-3 rounded-lg bg-low-soft p-3">
              <p className="flex-1 font-semibold text-green-800">Phone linked. Its alerts will now appear on your dashboard.</p>
              <Button variant="outline" size="sm" onClick={() => { setCode(null); setName("Child phone"); }}>Link another phone</Button>
            </div>
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex flex-1 flex-col gap-1.5"><Label htmlFor="phone-name">Phone name</Label>
                <Input id="phone-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></div>
              <Button onClick={makeCode}>Make a code</Button>
            </div>
          )}
          {err && <p className="rounded-lg bg-high-soft p-3 text-sm text-red-800">{err}</p>}
          <div className="flex flex-col items-start gap-4 border-t pt-4 sm:flex-row sm:items-center">
            <QrCode value={APK} size={144} label="QR code linking to the SafeWatch child app download" />
            <div className="flex flex-col gap-1 text-sm">
              <p className="font-semibold">Get the child app</p>
              <p className="text-muted-foreground">Scan this code with the camera on the child's Android phone, or open:</p>
              <a className="break-all font-semibold text-primary underline-offset-2 hover:underline" href={APK} target="_blank" rel="noreferrer">{APK_SHORT}</a>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="mt-5">
        <CardHeader><CardTitle>Linked phones</CardTitle>
          <CardDescription>The child's phone notices the removal next time the SafeWatch app is opened or sends an alert.</CardDescription></CardHeader>
        <CardContent className="p-0">
          {removeErr && <p className="mx-5 mb-3 rounded-lg bg-high-soft p-3 text-sm text-red-800">{removeErr}</p>}
          {devices.length === 0 ? <p className="p-5 text-sm text-muted-foreground">No phones linked yet.</p> : (
            <ul className="divide-y">
              {devices.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center gap-3 p-4">
                  <span className="grid h-10 w-10 place-items-center rounded-lg bg-secondary text-[#0f4c5c]"><Smartphone className="h-5 w-5" /></span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{d.name}</p>
                    <p className="text-xs text-muted-foreground">Linked {d.paired_at ? formatTime(d.paired_at) : "—"} · last alert or check {d.last_seen_at ? formatTime(d.last_seen_at) : "—"}</p>
                  </div>
                  {confirm === d.id ? (
                    <div className="flex gap-2">
                      <Button variant="outline" size="sm" onClick={() => setConfirm(null)}>Keep</Button>
                      <Button variant="destructive" size="sm" disabled={removing} onClick={() => remove(d.id)}>Remove</Button>
                    </div>
                  ) : (
                    <Button variant="outline" size="sm" className="text-red-700" onClick={() => setConfirm(d.id)}><Trash2 className="h-4 w-4" />Remove</Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
