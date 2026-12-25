import { useStore } from "@/lib/store";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { PageTitle } from "@/components/bits";

export default function Audit() {
  const { audit } = useStore();
  return (
    <div>
      <PageTitle title="Audit log" sub="Every action taken in your account. It records actions only, never message text." />
      <Card>
        <CardContent className="p-0">
          {audit.length === 0 ? <p className="p-5 text-sm text-muted-foreground">No actions yet.</p> : (
            <Table>
              <THead><TR><TH>Time</TH><TH>Action</TH><TH>Alert</TH></TR></THead>
              <TBody>
                {audit.map((e) => (
                  <TR key={e.id}>
                    <TD className="whitespace-nowrap">{new Date(e.created_at).toLocaleString()}</TD>
                    <TD className="font-medium capitalize">{e.action}</TD>
                    <TD className="font-mono text-xs text-muted-foreground">{e.alert_id ? e.alert_id.slice(0, 10) : "—"}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
