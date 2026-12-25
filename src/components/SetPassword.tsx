import { useState } from "react";
import { useStore } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";

/** Shown after the parent opens a password reset link. */
export function SetPassword() {
  const { updatePassword, endRecovery } = useStore();
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pw !== pw2) { setMsg("The two passwords don't match."); return; }
    setBusy(true); setMsg(null);
    try { await updatePassword(pw); }
    catch (err) { setMsg((err as Error)?.message || String(err)); }
    finally { setBusy(false); }
  }

  return (
    <Card className="mx-auto max-w-md">
      <CardHeader><CardTitle>Set a new password</CardTitle>
        <CardDescription>You opened a password reset link. Choose a new password for your SafeWatch account.</CardDescription></CardHeader>
      <CardContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5"><Label htmlFor="new-password">New password</Label>
            <Input id="new-password" type="password" required minLength={6} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
          <div className="flex flex-col gap-1.5"><Label htmlFor="new-password2">Repeat the new password</Label>
            <Input id="new-password2" type="password" required minLength={6} autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
          {msg && <p className="rounded-lg bg-secondary p-3 text-sm">{msg}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>{busy ? "Please wait…" : "Save new password"}</Button>
            <Button type="button" variant="outline" onClick={endRecovery}>Not now</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
