// Instant notifications on this phone (Web Push). On iPhone this needs iOS 16.4+ and SafeWatch
// opened from the Home Screen; the permission prompt only appears after a tap.
import { backend } from "./backend";

export type PushStatus =
  | "unsupported" // this browser has no Web Push
  | "needs-install" // iPhone/iPad in Safari: add to Home Screen first
  | "no-key" // VITE_VAPID_PUBLIC_KEY not set in this build
  | "denied" // the parent blocked notifications
  | "off"
  | "on";

// The public key comes from the build (VITE_VAPID_PUBLIC_KEY) or, normally, from the server.
// It is fetched in status() so that enable() can ask for permission straight away on a tap.
let serverKey = "";
const vapidKey = () => ((import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) ?? "").trim() || serverKey;

async function loadKey(): Promise<string> {
  if (vapidKey() || !backend.push) return vapidKey();
  try { serverKey = (await backend.push.publicKey()).trim(); } catch { /* offline: try again later */ }
  return vapidKey();
}

export const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

export function isStandalone(): boolean {
  return window.matchMedia?.("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function isSupported(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** The service worker registration, waiting at most a few seconds (it is missing in `vite dev`). */
async function registration(): Promise<ServiceWorkerRegistration> {
  const reg = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((r) => setTimeout(() => r(null), 8000)),
  ]);
  if (!reg) throw new Error("The app is still starting. Close SafeWatch, open it again from the Home Screen and try once more.");
  return reg;
}

export async function status(): Promise<PushStatus> {
  if (!isSupported()) return isIOS() && !isStandalone() ? "needs-install" : "unsupported";
  if (isIOS() && !isStandalone()) return "needs-install";
  if (!(await loadKey())) return "no-key";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") return "off";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub ? "on" : "off";
}

/** Asks for permission and subscribes this phone. Call it straight from a tap. */
export async function enable(): Promise<void> {
  if (!backend.push) throw new Error("Notifications need an online account.");
  const key = vapidKey();
  if (!key) throw new Error("Notifications aren't set up on the server yet.");
  // Ask first, before any await, so iOS still sees the tap that started this.
  const permission = await Notification.requestPermission();
  if (permission !== "granted")
    throw new Error(permission === "denied" ? "Notifications are blocked for SafeWatch." : "Notifications were not allowed.");
  const reg = await registration();
  const appKey = urlBase64ToUint8Array(key);
  let sub = await reg.pushManager.getSubscription();
  // A subscription made with a different server key can't receive our notifications: replace it.
  if (sub?.options.applicationServerKey) {
    const old = new Uint8Array(sub.options.applicationServerKey);
    if (old.length !== appKey.length || old.some((b, i) => b !== appKey[i])) { await sub.unsubscribe(); sub = null; }
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: appKey });
  const j = sub.toJSON();
  if (!j.endpoint || !j.keys?.p256dh || !j.keys?.auth) throw new Error("This phone returned an incomplete subscription. Try again.");
  try {
    await backend.push.save({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, userAgent: navigator.userAgent.slice(0, 300) });
  } catch (e) {
    await sub.unsubscribe().catch(() => {});
    throw e;
  }
}

/** Unsubscribes this phone and removes it from the account. */
export async function disable(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  const endpoint = sub.endpoint;
  await sub.unsubscribe();
  await backend.push?.remove(endpoint);
}

/** Shows a notification on this phone without the server, to check that permission works. */
export async function showTest(): Promise<void> {
  const reg = await registration();
  await reg.showNotification("SafeWatch: test", {
    body: "Notifications work on this phone. Real alerts show the category, app and sender, never the message.",
    tag: "safewatch-test",
    icon: "icons/icon-192.png",
    badge: "icons/favicon.png",
    data: { url: "#parent-settings" },
  });
}
