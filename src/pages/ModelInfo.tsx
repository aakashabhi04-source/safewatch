import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageTitle } from "@/components/bits";

// Measured on the held-out test set of 6,901 tweets (prototype/model/metrics.json, system_metrics.json).
const HEADLINE = [
  { label: "Test accuracy (6 classes)", value: "84.7%" },
  { label: "Macro F1", value: "0.841" },
  { label: "Alert F1", value: "0.911" },
  { label: "False-positive rate", value: "21%" },
];
const COMPARE = [
  { label: "Recall: share of bullying caught", model: 0.874, old: 0.157 },
  { label: "Precision: alerts that were real bullying", model: 0.952, old: 0.926 },
  { label: "F1", model: 0.911, old: 0.268 },
];
const PER_CLASS = [
  ["Age", 0.962, 0.984, 0.973], ["Ethnicity", 0.977, 0.976, 0.977], ["Gender", 0.919, 0.841, 0.878],
  ["Religion", 0.95, 0.941, 0.945], ["Other bullying", 0.608, 0.671, 0.638], ["Not bullying", 0.637, 0.631, 0.634],
] as const;
const LIMITS = [
  "Trained and tested on English tweets only (Kaggle cyberbullying dataset, 46,001 tweets after removing duplicates).",
  "Not tested on Tamil, Tanglish or other Indian languages and code-mixed text.",
  "No sarcasm detection: friendly teasing can be flagged and polite-sounding bullying can be missed.",
  "The threat, self-harm and grooming phrase rules were not measured for recall: the dataset has no such examples. They fired on 0 safe test tweets; the harassment phrases fired on 1.",
  "About 1 in 5 normal messages is still flagged (21% false-positive rate), so every alert needs an adult's review.",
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
        <CardHeader><CardTitle>AI model compared with the old keyword list</CardTitle>
          <p className="text-sm text-muted-foreground">Alert = message flagged as any kind of bullying, at threshold 0.74.</p></CardHeader>
        <CardContent className="flex flex-col gap-5">
          {COMPARE.map((c) => (
            <div key={c.label}>
              <p className="mb-1.5 text-sm font-semibold">{c.label}</p>
              {[["AI model", c.model, "bg-primary"], ["Old keyword list", c.old, "bg-slate-400"]].map(([n, v, cls]) => (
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
          <CardHeader><CardTitle>Per-class results</CardTitle></CardHeader>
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
              <li><b>Short insults:</b> a message of 8 words or fewer is only given an identity label (age, ethnicity, gender, religion) if it contains identity words; otherwise it is general harassment.</li>
              <li><b>Classifier:</b> logistic regression on TF-IDF features (81,407 words and word pairs) over 6 classes.</li>
              <li><b>Risk score</b> = 1 − P(not bullying). Flag at ≥ 0.74; High ≥ 0.90, Medium ≥ 0.80, else Low.</li>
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
