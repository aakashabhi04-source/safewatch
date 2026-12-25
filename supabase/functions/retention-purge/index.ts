// Optional Edge Function alternative to pg_cron: schedule it from Supabase > Edge Functions > Schedules.
import { createClient } from "npm:@supabase/supabase-js@2";

Deno.serve(async () => {
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data, error } = await sb.rpc("purge_expired_alerts");
  if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  return new Response(JSON.stringify({ deleted: data }), { headers: { "Content-Type": "application/json" } });
});
