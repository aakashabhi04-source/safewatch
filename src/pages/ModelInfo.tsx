import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageTitle } from "@/components/bits";

// Whole detector (phrase rules + model) on 15,135 held-out messages from 9 public sources, old and new
// on the same rows (training/compare.mjs). Model-only figures are in training/metrics.json.
const HEADLINE = [
  { label: "Right category, 15,135 held-out messages", value: "85.4%" },
  { label: "Harmful messages caught", value: "82.1%" },
  { label: "False alarms, all safe messages", value: "6.4%" },
  { label: "False alarms on everyday SMS", value: "1.6%" },
];
const COMPARE = [
  { label: "Right category", model: 0.854, old: 0.761 },
  { label: "Harmful messages caught", model: 0.821, old: 0.807 },
  { label: "Self-harm put under Self-harm", model: 0.822, old: 0.346 },
  { label: "Grooming put under Grooming", model: 0.78, old: 0.023 },
  { label: "Threats put under Threat (36 examples)", model: 0.5, old: 0.194 },
  { label: "Safe messages left alone", model: 0.936, old: 0.773 },
];
const PER_CLASS = [
  ["Age", 0.956, 0.955, 0.955], ["Ethnicity", 0.965, 0.942, 0.953], ["Gender", 0.862, 0.815, 0.838],
  ["Religion", 0.935, 0.927, 0.931], ["Harassment", 0.681, 0.425, 0.523], ["Threat", 0.444, 0.444, 0.444],
  ["Self-harm", 0.763, 0.775, 0.769], ["Grooming", 0.75, 0.773, 0.761], ["Safe", 0.859, 0.94, 0.898],
] as const;
const LIMITS = [
  "On the original 6,901 cyberbullying tweets alone, six-class accuracy is 81.2%; the first model scored 84.7% there. The new model gives up some of that to handle everyday chat, threats, self-harm and grooming.",
  "On 75 new hand-written phone messages it caught 71% of the harmful ones (the first version caught 29%), so some dangerous messages are still missed.",
  "Hinglish and Tanglish are only partly covered, in English letters only: it caught 20% of the Hinglish and 51% of the Tanglish abusive comments. Tamil and Hindi script is not read.",
  "Public data has few real threats (36 in the test), so the threat figure is uncertain; the phrase rules back it up.",
  "No sarcasm detection: friendly teasing can be flagged and polite-sounding bullying can be missed. Every alert needs an adult's review.",
];

export default function ModelInfo() {
  return (
    <div>
      <PageTitle title="Model info" sub="How the detector was measured, and where it falls short." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {HEADLINE.map((h) => (
          <Card key={h.label} className="p-5"><p className="text-3xl font-bold text-[#0f4c5c]">{h.value}</p><p className="text-sm text-muted-foreground">{h.label}</p></Card>
        ))}
      </div>

      <Card className="mt-5">
        <CardHeader><CardTitle>New detector compared with the first version</CardTitle>
          <p className="text-sm text-muted-foreground">Both versions checked the same held-out messages, at threshold 0.74.</p></CardHeader>
        <CardContent className="flex flex-col gap-5">
          {COMPARE.map((c) => (
            <div key={c.label}>
              <p className="mb-1.5 text-sm font-semibold">{c.label}</p>
              {[["New detector", c.model, "bg-primary"], ["First version", c.old, "bg-slate-400"]].map(([n, v, cls]) => (
                <div key={n as string} className="mb-1 flex items-center gap-3 text-sm">
                  <span className="w-32 shrink-0 text-muted-foreground">{n}</span>
                  <div className="h-5 flex-1 overflow-hidden rounded bg-muted"><div className={`h-full ${cls}`} style={{ width: `${(v as number) * 100}%` }} /></div>
                  <span className="w-12 text-right font-semibold tabular-nums">{(v as number).toFixed(3)}</span>
                </div>
              ))}
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Per-category results (model only)</CardTitle></CardHeader>
          <CardContent>
            <table className="w-full text-sm">
              <thead><tr className="border-b text-left text-muted-foreground"><th className="py-2">Class</th><th>Precision</th><th>Recall</th><th>F1</th></tr></thead>
              <tbody>{PER_CLASS.map(([n, p, r, f]) => <tr key={n} className="border-b last:border-0"><td className="py-2 font-medium">{n}</td><td>{p.toFixed(3)}</td><td>{r.toFixed(3)}</td><td>{f.toFixed(3)}</td></tr>)}</tbody>
            </table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>How it works</CardTitle></CardHeader>
          <CardContent>
            <ol className="list-decimal space-y-2 pl-5 text-sm">
              <li><b>Text cleaning:</b> lowercase, URLs and @mentions replaced, leetspeak normalised (3→e, 1→i, 0→o, @→a, $→s), repeated letters squashed, slang expanded.</li>
              <li><b>Safety phrase rules:</b> multi-word phrases for self-harm and grooming (always High priority), threats (High, or Medium when the message reads as a joke, such as "lol" or "jk"), and common insults such as "everyone hates you" (Medium, or High if the model agrees).</li>
              <li><b>Identity labels:</b> age, ethnicity, gender and religion are only used when the message contains words about them. In short messages, a topic word alone ("school", "black") does not raise an alert.</li>
              <li><b>Classifier:</b> logistic regression on TF-IDF features (87,398 words and word pairs) over 9 categories: age, ethnicity, gender, religion, harassment, threat, self-harm, grooming and safe.</li>
              <li><b>Risk score</b> = 1 − P(not bullying). Flag at ≥ 0.74; High ≥ 0.90, Medium ≥ 0.80, else Low. Threat, self-harm and grooming are never shown as Low.</li>
              <li>Every check runs on the device, in the browser or in the child app. Safe messages are never sent anywhere; only flagged excerpts are saved to the parent's private account.</li>
            </ol>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-5 border-amber-200">
        <CardHeader><CardTitle>Known limits</CardTitle></CardHeader>
        <CardContent><ul className="list-disc space-y-2 pl-5 text-sm">{LIMITS.map((l) => <li key={l}>{l}</li>)}</ul></CardContent>
      </Card>
    </div>
  );
}
