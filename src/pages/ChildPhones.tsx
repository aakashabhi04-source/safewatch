import { useEffect, useState } from "react";
import { Smartphone, Trash2 } from "lucide-react";
import { backend } from "@/lib/backend";
import type { Device } from "@/lib/types";
import { formatTime } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { PageTitle } from "@/components/bits";

const APK = "https://github.com/aakashabhi04-source/safewatch/releases/latest/download/SafeWatch-Child.apk";

export default function ChildPhones() {
  const api = backend.devices;
  const [devices, setDevices] = useState<Device[]>([]);
  const [name, setName] = useState("Child phone");
  const [code, setCode] = useState<{ value: string; until: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  const [err, setErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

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
              <p className="my-2 font-mono text-5xl font-bold tracking-[0.3em] text-[#0f4c5c]">{code.value}</p>
              <p className="text-sm text-muted-foreground">Expires in {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</p>
            </div>
          ) : linkedSinceCode ? (
            <p className="rounded-lg bg-low-soft p-3 font-semibold text-green-800">Phone linked. Its alerts will now appear on your dashboard.</p>
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex flex-1 flex-col gap-1.5"><Label htmlFor="phone-name">Phone name</Label>
                <Input id="phone-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></div>
              <Button onClick={makeCode}>Make a code</Button>
            </div>
          )}
          {err && <p className="rounded-lg bg-high-soft p-3 text-sm text-red-800">{err}</p>}
          <a className="text-sm font-semibold text-primary underline-offset-2 hover:underline" href={APK} target="_blank" rel="noreferrer">Download the child app for Android</a>
        </CardContent>
      </Card>

      <Card className="mt-5">
        <CardHeader><CardTitle>Linked phones</CardTitle></CardHeader>
        <CardContent className="p-0">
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
                      <Button variant="destructive" size="sm" onClick={async () => { await api.remove(d.id); setConfirm(null); load(); }}>Remove</Button>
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
