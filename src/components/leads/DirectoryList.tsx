// "Supplier directories" on the lead page: the directories proposed to us and what became of each (GET
// /api/agent/directories, staff only; roadmap WP 6.3).
//
// Rules
//   - No entry, or no Worker API: nothing is shown, so the page looks as before while the job is off.
//   - While its card is open, the card on the Approvals page decides. Afterwards a person says here what became of the
//     entry: submitted, declined, or listed with the address of our entry. Nothing here registers or submits anything.
//   - Addresses are shown as links only when they are plain http(s).
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Copy } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { DirectoryListing, StartBody } from "@/types/agent";
import { describeAgentError, useAgentApi, type AgentApiClient } from "@/utils/agentApi";
import { safeTargetUrl } from "../../../workers/shared/src/business/drafts";

const STATUS: Record<DirectoryListing["status"], string> = {
  proposed: "Waits on the Approvals page",
  submitted: "Submitted",
  declined: "Declined",
  listed: "Listed",
  expired: "Card closed without an answer",
};
const LINK: Record<string, string> = {
  linked: "entry found, with our address",
  named: "entry found; a free entry shows no address here",
  no_link: "page found, but without our address",
  gone: "page no longer there",
  not_readable: "page could not be read",
  not_allowed: "the directory does not allow automatic reading",
};
const day = (at: string) => new Date(at).toLocaleDateString("en-GB", { dateStyle: "medium" });
const LINK_CLASS = "inline-flex min-h-[44px] items-center break-all text-sm text-mh-teal hover:underline";

async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast.success("Copied");
  } catch {
    toast.error("Copying is blocked; select the text and copy it");
  }
}

type Mark = Omit<Extract<StartBody, { kind: "directory_listing" }>, "v" | "kind" | "listing_id">;

function Entry({ entry: e, client }: { entry: DirectoryListing; client: AgentApiClient }) {
  const queries = useQueryClient();
  const [address, setAddress] = useState(e.listing_url ?? "");
  const mark = useMutation({
    mutationFn: (m: Mark) => client.start({ v: 1, kind: "directory_listing", listing_id: e.id, ...m }),
    onSuccess: () => {
      toast.success("Saved");
      void queries.invalidateQueries({ queryKey: ["directories"] });
    },
    onError: (error) => toast.error(describeAgentError(error).title),
  });
  const typed = address.trim();
  const valid = /^https:\/\/[^\s/]+\.[^\s/]+/.test(typed) && typed.length <= 500;
  const register = safeTargetUrl(e.url);
  const listing = safeTargetUrl(e.listing_url);
  const lost = e.link_state === "gone" || e.link_state === "no_link";
  return (
    <li className="space-y-1 py-3" data-testid="directory">
      <p className="break-words text-sm font-semibold text-mh-graphite">{e.name}</p>
      <p className="flex flex-wrap gap-x-3 text-xs text-mh-muted">
        <span className="font-bold text-mh-slate">{STATUS[e.status]}</span>
        <span>{e.country} · {e.language.toUpperCase()}</span>
        {e.submitted_at && <span>submitted {day(e.submitted_at)}</span>}
        {e.status === "listed" && e.link_state && e.link_checked_at && (
          <span className={lost ? "font-bold text-mh-problem" : ""}>{day(e.link_checked_at)}: {LINK[e.link_state] ?? e.link_state}</span>
        )}
      </p>
      <p className="flex flex-wrap gap-x-4">
        {register && <a href={register} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>Open the directory</a>}
        {listing && <a href={listing} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>Our entry</a>}
        {e.status === "proposed" && <a href="/dashboard/approvals" className={LINK_CLASS}>Go to the card</a>}
      </p>
      {e.status !== "proposed" && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" className="h-11 px-4" onClick={() => void copy(e.text)}><Copy className="mr-2 h-4 w-4" aria-hidden="true" />Copy text</Button>
            <Button variant="outline" className="h-11 px-4" onClick={() => void copy(e.site_url)}><Copy className="mr-2 h-4 w-4" aria-hidden="true" />Copy website address</Button>
            {(e.status === "expired" || e.status === "declined") && <Button variant="outline" className="h-11 px-4" disabled={mark.isPending} onClick={() => mark.mutate({ status: "submitted" })}>Mark as submitted</Button>}
            {e.status !== "declined" && <Button variant="outline" className="h-11 px-4" disabled={mark.isPending} onClick={() => mark.mutate({ status: "declined" })}>{e.status === "expired" ? "Decline" : "Not listed"}</Button>}
          </div>
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(ev) => {
              ev.preventDefault();
              if (valid) mark.mutate({ status: "listed", listing_url: typed });
            }}
          >
            <Input type="url" value={address} onChange={(ev) => setAddress(ev.target.value)} placeholder="https:// address of our entry" aria-label={`Address of our entry in ${e.name}`} className="h-11 min-w-0 flex-1 basis-56 text-base md:text-base" />
            <Button type="submit" className="h-11 px-4" disabled={!valid || mark.isPending || (e.status === "listed" && typed === e.listing_url)}>{e.status === "listed" ? "Change address" : "Mark as listed"}</Button>
          </form>
        </div>
      )}
    </li>
  );
}

export default function DirectoryList() {
  const probe = useAgentApi();
  const client = probe.data?.available ? probe.data.client : null;
  const list = useQuery({ queryKey: ["directories"], queryFn: () => client!.directories(), enabled: client !== null, retry: 1 });

  // A server older than this page does not know the list: no message about something that is not there yet.
  if (!client || !list.data || list.data.listings.length === 0) return null;
  return (
    <Card className="rounded-[10px] border-mh-rule shadow-none">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-[15px] font-bold tracking-normal text-mh-graphite">
          <Building2 className="h-4 w-4 text-mh-teal" aria-hidden="true" />
          Supplier directories
        </CardTitle>
        <p className="text-sm text-mh-muted">You register and submit yourself. When an entry is online, paste its address here.</p>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-mh-rule">
          {list.data.listings.map((e) => <Entry key={`${e.id}:${e.status}`} entry={e} client={client} />)}
        </ul>
      </CardContent>
    </Card>
  );
}
