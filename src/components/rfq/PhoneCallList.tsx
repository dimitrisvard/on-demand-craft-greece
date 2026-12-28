// "Phone calls" in the RFQ inbox: what callers told the phone assistant (GET /api/agent/calls, staff only; roadmap
// WP 5.1). The Telegram message about a call links here.
//
// Rules
//   - No call, or no Worker API: nothing is shown, so the page looks as before while the assistant is off.
//   - A list that cannot be read is said to be missing: an unread call must not look like no call.
//   - What a caller said renders as text. Nothing of it was checked, except that the caller confirmed the e-mail address.
//   - The recording is deleted after 30 days, everything else after 180; the page keeps no copy.
import { useQuery } from "@tanstack/react-query";
import { FileText, Phone, Play } from "lucide-react";
import { toast } from "@/lib/toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { pill } from "@/components/dashboard/orders/opsStyles";
import type { PhoneCallItem } from "@/types/agent";
import { useAgentApi, type AgentApiClient } from "@/utils/agentApi";

const POLL_MS = 60_000;
const LANGUAGES: Record<string, string> = { en: "English", de: "German", it: "Italian", el: "Greek" };
const LINK = "inline-flex min-h-[44px] items-center break-all font-semibold text-mh-teal hover:underline";

function PhoneCallRow({ call, client }: { call: PhoneCallItem; client: AgentApiClient }) {
  const open = async (key: string, name: string) => {
    if (!(await client.openFile(key, name).catch(() => false))) toast.error("The file could not be opened. It may have been deleted already.");
  };
  const facts = [["Name", call.name], ["Company", call.company], ["Part", call.part], ["Quantity", call.quantity]].filter(([, v]) => v);
  const minutes = call.seconds === null ? null : `${Math.max(1, Math.round(call.seconds / 60))} min`;
  return (
    <li className="py-3" data-testid="phone-call">
      <div className="flex flex-wrap items-center gap-x-3">
        <Badge className={pill(call.state === "missed" ? "red" : call.state === "done" ? "green" : "blue")}>{call.state === "missed" ? "Missed" : call.state === "done" ? "Answered" : "Not finished"}</Badge>
        {call.caller && /^\+\d+$/.test(call.caller) ? <a href={`tel:${call.caller}`} className={LINK}>{call.caller}</a> : <span className="inline-flex min-h-[44px] items-center text-sm text-mh-slate">{call.caller === "website" ? "Browser call from the website" : "Hidden number"}</span>}
        <span className="font-mono text-xs text-mh-muted">
          {[new Date(call.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }), LANGUAGES[call.language] ?? call.language, minutes].filter(Boolean).join(" · ")}
        </span>
      </div>
      {facts.length > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          {facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-mh-muted">{label}</dt>
              <dd className="text-mh-graphite [overflow-wrap:anywhere]">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {call.email && (
        <div className="flex flex-wrap items-center gap-x-3 text-sm">
          <a href={`mailto:${encodeURIComponent(call.email).replace("%40", "@")}`} className={LINK}>{call.email}</a>
          <span className="text-mh-slate">{call.link === "sent" ? "Upload link sent" : "Upload link not sent"}</span>
        </div>
      )}
      {call.summary && <p className="mt-1 whitespace-pre-wrap text-sm text-mh-slate [overflow-wrap:anywhere]">{call.summary}</p>}
      {(call.recording || call.notes) && (
        <div className="mt-2 flex flex-wrap gap-2">
          {call.recording && (
            <Button variant="outline" className="h-11" onClick={() => void open(call.recording!, "call.mp3")}>
              <Play className="mr-2 h-4 w-4" aria-hidden="true" />
              Listen
            </Button>
          )}
          {call.notes && (
            <Button variant="outline" className="h-11" onClick={() => void open(call.notes!, "call.txt")}>
              <FileText className="mr-2 h-4 w-4" aria-hidden="true" />
              Read the notes
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

export default function PhoneCallList() {
  const probe = useAgentApi();
  const client = probe.data?.available ? probe.data.client : null;
  const list = useQuery({ queryKey: ["phone-calls"], queryFn: () => client!.phoneCalls(), enabled: client !== null, retry: 1, refetchInterval: (q) => (q.state.data?.calls.length ? POLL_MS : false) });

  if (list.isError && !list.data) {
    return (
      <p role="alert" className="text-sm font-semibold text-mh-problem">
        The phone calls could not be loaded. Reload the page to try again.
      </p>
    );
  }
  if (!client || !list.data || list.data.calls.length === 0) return null;
  const { calls, more } = list.data;
  return (
    <Card className="rounded-[10px] border-mh-rule shadow-none">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-[15px] font-bold tracking-normal text-mh-graphite">
          <Phone className="h-4 w-4 text-mh-teal" aria-hidden="true" />
          Phone calls
        </CardTitle>
        <p className="text-sm text-mh-muted">
          What callers told the phone assistant, as the computer understood it. Recordings are deleted after 30 days, everything else after 180.
        </p>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-mh-rule">
          {calls.map((c) => <PhoneCallRow key={c.id} call={c} client={client} />)}
        </ul>
        {more && <p className="mt-2 text-sm text-mh-muted">Only the newest {calls.length} are shown.</p>}
      </CardContent>
    </Card>
  );
}
