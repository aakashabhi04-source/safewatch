import { useEffect, useState } from "react";

/** Tiny hash router using plain #names (e.g. #check, #alert-abc123). */
export type Route = { name: string; param?: string };
const ROUTES = ["dashboard", "check", "guidance", "audit", "parent-settings", "model-info", "child-phones"];

export function parse(hash: string): Route {
  const h = hash.replace(/^#/, "");
  if (h.startsWith("alert-")) return { name: "alert", param: h.slice(6) };
  return { name: ROUTES.includes(h) ? h : "dashboard" };
}

export function useRoute(): Route {
  const [r, setR] = useState(() => parse(location.hash));
  useEffect(() => {
    const on = () => { setR(parse(location.hash)); window.scrollTo(0, 0); };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return r;
}

export const go = (name: string) => { location.hash = name; };
