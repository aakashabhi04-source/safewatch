import { useEffect } from "react";
import { Phone, Globe } from "lucide-react";
import { useRoute } from "@/lib/router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageTitle } from "@/components/bits";
import { GROUPS } from "./Dashboard";

const HELPLINES = [
  { name: "National Cyber Crime Helpline", value: "1930", note: "Report online harassment, threats, sextortion or fraud. 24×7.", tel: "1930" },
  { name: "National Cyber Crime Reporting Portal", value: "cybercrime.gov.in", note: "File a complaint online, including anonymously for crimes against children.", url: "https://cybercrime.gov.in" },
  { name: "Childline", value: "1098", note: "Free, 24×7 help for children in distress or danger.", tel: "1098" },
  { name: "Tele-MANAS", value: "14416", note: "Free 24×7 mental health support in many Indian languages. Also 1-800-891-4416.", tel: "14416" },
  { name: "Emergency", value: "112", note: "If a child is in immediate danger.", tel: "112" },
];

const COMMON = {
  evidence: "Take screenshots that show the message, the sender's username or number, and the date and time. Save links to posts. Do not delete the conversation, and do not forward explicit images, even as evidence.",
  report: "Use the app's Report and Block options (Instagram, WhatsApp, Snapchat, YouTube, games). Most platforms act faster when you report the specific message or profile.",
};

const SECTIONS: Record<string, { intro: string; talk: string[]; evidence?: string; report: string[]; urgent?: string }> = {
  identity: {
    intro: "Insults about your child's age, race, caste, religion, gender or body. These attack who they are, which can hurt self-esteem deeply.",
    talk: ["Tell them clearly that the problem is the bully's behaviour, not who they are.", "Ask open questions: how long has this been happening, who is involved, is it also happening at school?", "Avoid taking their phone away as a punishment; children then stop telling you."],
    report: ["Report the messages to the platform as hate speech or harassment.", "If classmates are involved, share the evidence with the school's class teacher or anti-bullying committee.", "Hate speech that threatens or targets a community can be reported at cybercrime.gov.in."],
  },
  harassment: {
    intro: "Name-calling, exclusion, humiliation and repeated insults. One message may be a joke between friends; a pattern is bullying.",
    talk: ["Stay calm and thank them for telling you.", "Find out whether it is a one-off or repeated, and whether it is from someone they know.", "Agree together on next steps: blocking, telling the school, or changing privacy settings."],
    report: ["Block and report the account on the platform.", "Inform the school if the sender is a fellow student.", "If it continues or includes private images, call 1930 or file a complaint at cybercrime.gov.in."],
  },
  threat: {
    intro: "Messages threatening to hurt, kill or find your child, or that show the sender knows where they live or study.",
    urgent: "Take every threat seriously. If your child may be in immediate danger, call 112 now.",
    talk: ["Reassure them they did the right thing by telling you and that they are not in trouble.", "Ask whether they know the sender and whether the threat has been repeated in person.", "Plan safe routes and make sure a trusted adult knows where they are."],
    report: ["Save evidence before blocking, so it is not lost.", "Report to the National Cyber Crime Helpline 1930 or cybercrime.gov.in, or visit your local police station.", "Inform the school so staff can watch out for your child."],
  },
  "self-harm": {
    intro: "Messages where your child talks about wanting to die or hurt themselves, or where someone tells them to (for example 'kys').",
    urgent: "If your child talks about ending their life or you think they are unsafe, stay with them and call 112 or Tele-MANAS 14416 now.",
    talk: ["Ask directly and gently: 'Are you thinking about hurting yourself?' Asking does not put the idea in their head.", "Listen without judging, arguing or panicking. Let them know you love them and will get help together.", "Remove access to things they could use to hurt themselves, and keep checking in."],
    report: ["Contact Tele-MANAS 14416 (free, 24×7) or a doctor or counsellor for professional support.", "If someone is encouraging your child to self-harm, report the account to the platform and to 1930.", "Let the school counsellor know, with your child's agreement where possible."],
  },
  grooming: {
    intro: "An adult or older person building a secret relationship: flattery, gifts, asking for photos, asking if they are alone, or telling them to keep it secret or delete chats.",
    urgent: "Do not confront the sender or warn them. Keep the evidence and report it.",
    talk: ["Tell your child they are not in trouble and that the adult is responsible, never the child.", "Ask what has been shared and whether they have been asked to meet.", "Explain that safe adults never ask children to keep secrets from their parents."],
    evidence: "Screenshot the profile and messages with dates. Do not delete the chat. Never save, copy or forward any sexual image of a child, even as evidence: report it instead.",
    report: ["Report immediately at cybercrime.gov.in (there is a section for crimes against women and children; it can be anonymous) or call 1930.", "Call Childline 1098 for support for your child.", "Report and block the account on the platform after you have saved evidence."],
  },
};

export default function Guidance() {
  // #guidance/<key> opens the page at that section's card
  const section = useRoute().param;
  useEffect(() => {
    if (!section) return;
    const t = requestAnimationFrame(() => document.getElementById("g-" + section)?.scrollIntoView());
    return () => cancelAnimationFrame(t);
  }, [section]);
  return (
    <div>
      <PageTitle title="Safety guidance" sub="Practical steps for parents for each kind of alert. Every alert should be reviewed by an adult before acting." />
      <Card className="mb-5 border-teal-200 bg-gradient-to-br from-teal-50 to-sky-50">
        <CardHeader><CardTitle>Helplines in India</CardTitle></CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {HELPLINES.map((h) => (
            <div key={h.name} className="rounded-xl bg-white p-4 shadow-sm">
              <p className="text-sm text-muted-foreground">{h.name}</p>
              {h.tel ? (
                <a href={`tel:${h.tel}`} className="mt-1 flex items-center gap-2 text-2xl font-bold text-[#0f4c5c]"><Phone className="h-5 w-5" />{h.value}</a>
              ) : (
                <a href={h.url} target="_blank" rel="noreferrer" className="mt-1 flex items-center gap-2 text-xl font-bold text-[#0f4c5c] underline-offset-2 hover:underline"><Globe className="h-5 w-5" />{h.value}</a>
              )}
              <p className="mt-1 text-sm">{h.note}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="mb-4 flex flex-wrap gap-2">
        {GROUPS.map((g) => (
          <button key={g.key} onClick={() => document.getElementById("g-" + g.key)?.scrollIntoView({ behavior: "smooth" })}
            className="min-h-9 rounded-full border bg-white px-3 text-sm font-medium hover:bg-accent">{g.label}</button>
        ))}
      </div>

      <div className="flex flex-col gap-5">
        {GROUPS.map((g) => {
          const s = SECTIONS[g.key];
          return (
            <Card key={g.key} id={"g-" + g.key} className="scroll-mt-32 overflow-hidden">
              <div className="h-1.5" style={{ background: g.color }} />
              <CardHeader>
                <CardTitle className="text-xl">{g.key === "identity" ? "Identity-based bullying" : g.key === "harassment" ? "General harassment" : g.label === "Threat" ? "Threats" : g.label}</CardTitle>
                <p className="text-muted-foreground">{s.intro}</p>
                {s.urgent && <p className="mt-2 rounded-lg bg-high-soft p-3 text-sm font-semibold text-red-800">{s.urgent}</p>}
              </CardHeader>
              <CardContent className="grid gap-5 md:grid-cols-3">
                <div><h4 className="mb-2 font-semibold">Talk to your child</h4><ul className="list-disc space-y-1.5 pl-5 text-sm">{s.talk.map((t) => <li key={t}>{t}</li>)}</ul></div>
                <div><h4 className="mb-2 font-semibold">Save evidence</h4><p className="text-sm">{s.evidence ?? COMMON.evidence}</p></div>
                <div><h4 className="mb-2 font-semibold">Report it</h4><ul className="list-disc space-y-1.5 pl-5 text-sm"><li>{COMMON.report}</li>{s.report.map((t) => <li key={t}>{t}</li>)}</ul></div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
