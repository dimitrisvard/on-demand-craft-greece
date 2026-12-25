// "Contacts from the chat" on the lead page: visitors who gave the website assistant their e-mail address and agreed to
// be contacted (GET /api/agent/contacts, staff only). The daily digest links here.
//
// Rules
//   - No contact, or no Worker API: nothing is shown, so the page looks as before while the assistant is off.
//   - A list that cannot be read is said to be missing: an unread contact must not look like no contact.
//   - The page path was sent by a stranger's browser: it is a link only when it stays on this site.
//   - The rows are deleted with the conversation after 180 days; the page keeps no copy.
import { useQuery } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { safePath } from "@/lib/safePath";
import { useAgentApi } from "@/utils/agentApi";

export default function ChatContactList() {
  const probe = useAgentApi();
  const client = probe.data?.available ? probe.data.client : null;
  const list = useQuery({ queryKey: ["chat-contacts"], queryFn: () => client!.chatContacts(), enabled: client !== null, retry: 1 });

  if (list.isError) {
    return (
      <p role="alert" className="text-sm font-semibold text-mh-problem">
        The contacts from the website chat could not be loaded. Reload the page to try again.
      </p>
    );
  }
  if (!list.data || list.data.contacts.length === 0) return null;
  const { contacts, more } = list.data;
  return (
    <Card className="rounded-[10px] border-mh-rule shadow-none">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-[15px] font-bold tracking-normal text-mh-graphite">
          <MessageCircle className="h-4 w-4 text-mh-teal" aria-hidden="true" />
          Contacts from the chat
        </CardTitle>
        <p className="text-sm text-mh-muted">
          These visitors agreed that you may answer their question by e-mail. The entries are deleted 180 days after the conversation.
        </p>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-mh-rule">
          {contacts.map((c) => (
            <li key={c.id} className="py-3">
              <div className="flex flex-wrap items-center gap-x-3">
                <a href={`mailto:${encodeURIComponent(c.email).replace("%40", "@")}`} className="inline-flex min-h-[44px] items-center break-all font-semibold text-mh-teal hover:underline">
                  {c.email}
                </a>
                <span className="font-mono text-xs text-mh-muted">
                  {new Date(c.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })} · {c.language.toUpperCase()}
                </span>
                {safePath(c.page) && (
                  <a href={safePath(c.page)!} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center break-all text-xs text-mh-slate hover:underline">
                    {c.page}
                  </a>
                )}
              </div>
              <ol className="space-y-1 text-sm text-mh-slate">
                {c.questions.map((q, i) => (
                  <li key={i} className="whitespace-pre-wrap break-words">{q}</li>
                ))}
              </ol>
            </li>
          ))}
        </ul>
        {more && <p className="mt-2 text-sm text-mh-muted">Only the newest {contacts.length} are shown.</p>}
      </CardContent>
    </Card>
  );
}
