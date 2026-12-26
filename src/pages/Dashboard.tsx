import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, CheckCircle2, Clock, ShieldAlert } from "lucide-react";
import { useStore } from "@/lib/store";
import { backend } from "@/lib/backend";
import { CATEGORY_GROUP, CATEGORY_LABELS } from "@/lib/engine";
import { formatTime, localDate, pct, riskText } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageTitle, PriorityBadge, ReviewBadge } from "@/components/bits";

export const GROUPS = [
  { key: "identity", label: "Identity-based", color: "#0ea5e9" },
  { key: "harassment", label: "Harassment", color: "#0d9488" },
  { key: "threat", label: "Threat", color: "#be123c" },
  { key: "self-harm", label: "Self-harm", color: "#7c3aed" },
  { key: "grooming", label: "Grooming", color: "#ea580c" },
];

export default function Dashboard() {
  const { alerts, safeCounts, loading, removeDemoAlerts } = useStore();
  const [removing, setRemoving] = useState(false);
  const [removeErr, setRemoveErr] = useState<string | null>(null);
  // Example alerts are listed below but left out of the counts and chart.
  const real = useMemo(() => alerts.filter((a) => !a.is_demo), [alerts]);
  const demoCount = alerts.length - real.length;
  const weekAgo = Date.now() - 7 * 86400e3;
  const week = real.filter((a) => new Date(a.created_at).getTime() >= weekAgo);
  const count = (p: string) => week.filter((a) => a.priority === p).length;
  const today = localDate();
  const safeToday = safeCounts.find((s) => s.date === today)?.count ?? 0;
  const pending = real.filter((a) => a.review_status === "pending").length;

  const chart = useMemo(() => {
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(); d.setDate(d.getDate() - (6 - i));
      return { date: localDate(d), day: d.toLocaleDateString(undefined, { weekday: "short" }), ...Object.fromEntries(GROUPS.map((g) => [g.key, 0])) } as Record<string, string | number>;
    });
    for (const a of real) {
      const row = days.find((d) => d.date === localDate(new Date(a.created_at)));
      const g = CATEGORY_GROUP[a.category];
      if (row && g) row[g] = (row[g] as number) + 1;
    }
    return days;
  }, [real]);

  const cards = [
    { label: "Alerts this week", value: week.length, icon: ShieldAlert, tone: "text-[#0f4c5c] bg-secondary" },
    { label: "Waiting for review", value: pending, icon: Clock, tone: "text-sky-700 bg-sky-100" },
    { label: "Safe checks today", value: safeToday, icon: CheckCircle2, tone: "text-green-700 bg-low-soft" },
  ];

  return (
    <div>
      <PageTitle title="Dashboard" sub={backend.devices
        ? "A summary of the messages you have checked and the alerts sent by linked child phones. Safe messages are never stored, only counted."
        : "A summary of the messages you have checked. Safe messages are never stored, only counted."} />
      {loading && <p className="mb-4 text-sm text-muted-foreground">Loading your data…</p>}
      {demoCount > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border bg-white p-3 text-sm">
          <span className="flex-1">Your account starts with {demoCount} example alert{demoCount === 1 ? "" : "s"}, marked <Badge variant="demo">Demo</Badge>. They are not included in the counts and chart.</span>
          <Button size="sm" variant="outline" disabled={removing} onClick={async () => {
            setRemoving(true); setRemoveErr(null);
            try { await removeDemoAlerts(); } catch (e) { setRemoveErr((e as Error)?.message || String(e)); } finally { setRemoving(false); }
          }}>{removing ? "Removing…" : "Remove example alerts"}</Button>
          {removeErr && <p className="w-full text-red-800">{removeErr}</p>}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {cards.map(({ label, value, icon: Icon, tone }) => (
          <Card key={label} className="p-4">
            <span className={`mb-2 inline-grid h-9 w-9 place-items-center rounded-lg ${tone}`}><Icon className="h-5 w-5" /></span>
            <p className="text-3xl font-bold">{value}</p><p className="text-sm text-muted-foreground">{label}</p>
          </Card>
        ))}
        {(["High", "Medium", "Low"] as const).map((p) => (
          <Card key={p} className={`border-l-4 p-4 ${p === "High" ? "border-l-high" : p === "Medium" ? "border-l-medium" : "border-l-low"}`}>
            <span className={`mb-2 inline-grid h-9 w-9 place-items-center rounded-lg ${p === "High" ? "bg-high-soft text-high" : p === "Medium" ? "bg-medium-soft text-medium" : "bg-low-soft text-low"}`}><AlertTriangle className="h-5 w-5" /></span>
            <p className="text-3xl font-bold">{count(p)}</p><p className="text-sm text-muted-foreground">{p} priority this week</p>
          </Card>
        ))}
      </div>

      <Card className="mt-5">
        <CardHeader><CardTitle>Alerts by category, last 7 days</CardTitle></CardHeader>
        <CardContent>
          <div className="h-64 w-full">
            <ResponsiveContainer>
              <BarChart data={chart} margin={{ left: -20, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="day" tickLine={false} axisLine={false} fontSize={12} />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={12} />
                <Tooltip cursor={{ fill: "#f1f5f9" }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {GROUPS.map((g) => <Bar key={g.key} dataKey={g.key} name={g.label} stackId="a" fill={g.color} maxBarSize={44} isAnimationActive={false} />)}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      <Card className="mt-5">
        <CardHeader className="flex-row items-center justify-between">
          <div><CardTitle>Recent alerts</CardTitle><CardDescription>Open an alert to review or delete it.</CardDescription></div>
          <Button onClick={() => (location.hash = "check")} size="sm">Check a message</Button>
        </CardHeader>
        <CardContent className="p-0 sm:p-0">
          {alerts.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">No alerts yet. Flagged messages you check will appear here.</p>
          ) : (
            <>
            <ul className="divide-y md:hidden">
              {alerts.slice(0, 15).map((a) => (
                <li key={a.id}>
                  <a href={`#alert-${a.id}`} className="block p-4 hover:bg-muted/40">
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <PriorityBadge p={a.priority} /><ReviewBadge s={a.review_status} />{a.is_demo && <Badge variant="demo">Demo</Badge>}
                      <span className="ml-auto text-xs text-muted-foreground">{formatTime(a.created_at)}</span>
                    </div>
                    <p className="line-clamp-2 whitespace-pre-line text-sm">{a.excerpt}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{CATEGORY_LABELS[a.category] ?? a.category} · {riskText(a.score, a.source)}{a.app ? ` · ${a.app}${a.sender ? `, ${a.sender}` : ""}` : ""}</p>
                  </a>
                </li>
              ))}
            </ul>
            <div className="hidden md:block">
            <Table>
              <THead><TR><TH>Time</TH><TH>Excerpt</TH><TH>Category</TH><TH>Risk</TH><TH>Priority</TH><TH>Review</TH><TH>Actions</TH></TR></THead>
              <TBody>
                {alerts.slice(0, 15).map((a) => (
                  <TR key={a.id}>
                    <TD className="whitespace-nowrap text-muted-foreground">{formatTime(a.created_at)}</TD>
                    <TD className="max-w-[18rem]"><span className="line-clamp-2 whitespace-pre-line">{a.excerpt}</span>{a.is_demo && <Badge variant="demo" className="mt-1">Demo</Badge>}</TD>
                    <TD>{CATEGORY_LABELS[a.category] ?? a.category}{a.app && <span className="block text-xs text-muted-foreground">{a.app}{a.sender ? `, ${a.sender}` : ""}</span>}</TD>
                    <TD className="font-semibold tabular-nums">{a.source === "rule" ? <span className="text-sm font-medium">Safety phrase</span> : pct(a.score)}</TD>
                    <TD><PriorityBadge p={a.priority} /></TD>
                    <TD><ReviewBadge s={a.review_status} /></TD>
                    <TD><a className="font-semibold text-primary underline-offset-2 hover:underline" href={`#alert-${a.id}`}>Review</a></TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
