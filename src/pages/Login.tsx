import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { backend } from "@/lib/backend";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";

/** Friendly text for an error Supabase put in an email link (#error=…&error_code=…). */
function linkErrorText(e: { code: string; message: string }): string {
  if (e.code === "otp_expired")
    return "That confirmation link has expired. Sign in and choose Resend confirmation email. (For a password reset link, choose Forgot password? to get a new one.)";
  return `That email link didn't work${e.message ? ` (${e.message})` : ""}. Try signing in, or ask for a new email.`;
}

export default function Login({ waiting }: { waiting?: boolean }) {
  const pin = !!backend.pinAuth;
  const [mode, setMode] = useState<"in" | "up" | "reset">(pin && backend.hasAccount && !backend.hasAccount() ? "up" : "in");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [msg, setMsg] = useState<string | null>(() => (backend.authRedirectError ? linkErrorText(backend.authRedirectError) : null));
  // Show a link error once, not again after a later sign-out.
  useEffect(() => { backend.authRedirectError = null; }, []);
  const [busy, setBusy] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);

  async function resend() {
    setBusy(true);
    try {
      await backend.resendConfirmation!(email);
      setMsg(`We've sent a new confirmation email to ${email}. Open the link in it (check Spam too), then sign in here.`);
      setUnconfirmed(false);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    } finally { setBusy(false); }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null); setUnconfirmed(false);
    try {
      if (mode === "reset") {
        await backend.resetPassword!(email);
        setMsg(`If ${email} has a SafeWatch account, we've sent it a link to set a new password. Open the link on this device (check Spam too).`);
        setMode("in");
      } else if (mode === "in") await backend.signIn(email, pw);
      else {
        if (pin && pw !== pw2) throw new Error("The two PINs don't match.");
        await backend.signUp(email, pw);
        if (!pin) { setMsg("Account created. Check your email to confirm it if asked, then sign in."); setMode("in"); }
      }
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err);
      if (/email not confirmed/i.test(text) && backend.resendConfirmation) {
        setUnconfirmed(true);
        setMsg("Please confirm your email first. Open the link in the email we sent when you signed up (check Spam too).");
      } else if (/invalid login credentials/i.test(text)) {
        setMsg("The email or password is wrong. If you haven't made an account yet, choose Sign up.");
      } else setMsg(text);
    } finally { setBusy(false); }
  }

  return (
    <div className="grid min-h-screen place-items-center bg-gradient-to-br from-sky-50 via-white to-teal-50 p-4">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <span className="mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-sky-500 to-teal-600 text-white shadow-lg"><ShieldCheck className="h-8 w-8" /></span>
          <h1 className="text-3xl font-bold text-[#0f4c5c]">SafeWatch</h1>
          <p className="mt-1 text-muted-foreground">AI parental monitoring for cyberbullying and unsafe content</p>
        </div>
        <Card>
          <CardContent className="p-6">
            {backend.passwordAuth ? (
              <form onSubmit={submit} className="flex flex-col gap-4">
                <div className="grid grid-cols-2 rounded-lg bg-muted p-1 text-sm font-semibold">
                  {(["in", "up"] as const).map((m) => (
                    <button type="button" key={m} onClick={() => setMode(m)}
                      className={`min-h-10 rounded-md ${mode === m || (m === "in" && mode === "reset") ? "bg-white shadow" : "text-muted-foreground"}`}>
                      {m === "in" ? "Sign in" : "Sign up"}
                    </button>
                  ))}
                </div>
                {(!pin || mode === "up") && (
                  <div className="flex flex-col gap-1.5"><Label htmlFor="email">{pin ? "Parent name or email" : "Email"}</Label>
                    <Input id="email" type={pin ? "text" : "email"} required autoComplete={pin ? "name" : "email"} value={email} onChange={(e) => setEmail(e.target.value)} /></div>
                )}
                {mode === "reset" ? (
                  <p className="text-sm text-muted-foreground">Enter your account email and we'll send you a link to set a new password.</p>
                ) : (
                <div className="flex flex-col gap-1.5"><Label htmlFor="password">{pin ? (mode === "up" ? "Choose a 4–8 digit PIN" : "Parent PIN") : "Password"}</Label>
                  <Input id="password" type="password" required {...(pin ? { inputMode: "numeric" as const, pattern: "[0-9]{4,8}", minLength: 4, maxLength: 8 } : { minLength: 6 })}
                    autoComplete={mode === "in" ? "current-password" : "new-password"} value={pw} onChange={(e) => setPw(e.target.value)} />
                  {mode === "in" && backend.resetPassword && (
                    <button type="button" onClick={() => { setMode("reset"); setMsg(null); setUnconfirmed(false); }}
                      className="self-end text-sm font-semibold text-primary underline-offset-2 hover:underline">Forgot password?</button>
                  )}</div>
                )}
                {pin && mode === "up" && (
                  <div className="flex flex-col gap-1.5"><Label htmlFor="password2">Repeat the PIN</Label>
                    <Input id="password2" type="password" required inputMode="numeric" pattern="[0-9]{4,8}" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
                )}
                {pin && <p className="text-xs text-muted-foreground">Your account, alerts and settings stay on this phone only. Nothing is uploaded.</p>}
                {msg && <p className="rounded-lg bg-secondary p-3 text-sm">{msg}</p>}
                {unconfirmed && (
                  <Button type="button" variant="outline" disabled={busy || !email} onClick={resend}>Resend confirmation email</Button>
                )}
                <Button disabled={busy} type="submit">{busy ? "Please wait…" : mode === "in" ? "Sign in" : mode === "up" ? "Create account" : "Send reset link"}</Button>
                {mode === "reset" && <Button type="button" variant="outline" onClick={() => setMode("in")}>Back to sign in</Button>}
              </form>
            ) : (
              <div className="flex flex-col gap-3 text-center">
                {waiting ? (
                  <p className="text-muted-foreground">Signing you in with your Claude account…</p>
                ) : (
                  <>
                    <p className="font-semibold">Please sign in to Claude to use SafeWatch.</p>
                    <p className="text-sm text-muted-foreground">Each parent's alerts, settings and audit log are stored privately under their own account. Nobody else, including the person who shared this app, can read them.</p>
                  </>
                )}
              </div>
            )}
          </CardContent>
        </Card>
        <p className="mt-4 text-center text-xs text-muted-foreground">
          {pin || !backend.devices
            ? "Messages are checked on this device. Safe messages are never stored."
            : "Alerts come from text you check here and from child phones you link. Only flagged messages are saved, as short excerpts; safe messages are never stored or uploaded."}
        </p>
      </div>
    </div>
  );
}
