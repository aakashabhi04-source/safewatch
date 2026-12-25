import type { Backend } from "../types";
// "@backend" points at ./supabase.ts by default, or ./claude.ts in `vite build --mode claude`
// (see vite.config.ts), so only one backend ends up in the bundle.
import { createBackend } from "@backend";

export const backend: Backend = createBackend();
