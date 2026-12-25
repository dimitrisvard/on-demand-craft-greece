// "Asked on the website" on the Auto-Blog page: what visitors asked the website assistant, as input for new article
// titles (GET /api/agent/chat-questions, staff only; roadmap WP 3.3, read by WP 7.1).
//
// Rules
//   - No question, or no Worker API: nothing is shown, so the page looks as before while the assistant is off.
//   - Questions the pages do not answer come first: they are the topics that are missing. A technical failure is not one
//     of them (workers/shared/src/business/chat-outcome.ts).
//   - The page path was sent by a stranger's browser: it is a link only when it stays on this site.
//   - The server has removed e-mail addresses and telephone numbers. The text is shown as text.
import { useQuery } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { safePath } from "@/lib/safePath";
import type { ChatQuestion } from "@/types/agent";
import { useAgentApi } from "@/utils/agentApi";
import { missingTopic, outcomeKnown } from "../../../workers/shared/src/business/chat-outcome";

const open = (q: ChatQuestion) => missingTopic(q.outcome);

function outcomeLabel(q: ChatQuestion): string {
  if (open(q)) return "No answer on the website";
  if (q.outcome === "answered") return "Answered";
  return outcomeKnown(q.outcome) ? "Declined by the assistant" : "Could not be answered (technical error)";
}

export default function ChatQuestionList() {
  const probe = useAgentApi();
  const client = probe.data?.available ? probe.data.client : null;
  const list = useQuery({ queryKey: ["chat-questions"], queryFn: () => client!.chatQuestions(), enabled: client !== null, retry: 1 });

  if (list.isError) {
    return (
      <p role="alert" className="text-sm font-semibold text-mh-problem">
        The questions from the website chat could not be loaded. Reload the page to try again.
      </p>
    );
  }
  if (!list.data || list.data.questions.length === 0) return null;
  const { questions, more } = list.data;
  const sorted = [...questions.filter(open), ...questions.filter((q) => !open(q))];
  return (
    <Card className="rounded-[10px] border-mh-rule shadow-none">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-[15px] font-bold tracking-normal text-mh-graphite">
          <MessageCircle className="h-4 w-4 text-mh-teal" aria-hidden="true" />
          Asked on the website
        </CardTitle>
        <p className="text-sm text-mh-muted">
          Questions visitors put to the website assistant in the last 180 days. Those without an answer on the website come first: they can become articles.
        </p>
      </CardHeader>
      <CardContent>
        <ul className="max-h-[480px] divide-y divide-mh-rule overflow-y-auto" tabIndex={0} aria-label="Questions from the website chat">
          {sorted.map((q, i) => (
            <li key={i} className="py-3">
              <p className="whitespace-pre-wrap break-words text-sm font-semibold text-mh-graphite">{q.text}</p>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-mh-muted">
                <span className={open(q) ? "font-bold text-mh-problem" : ""}>{outcomeLabel(q)}</span>
                <span>asked {q.count === 1 ? "once" : `${q.count} times`}</span>
                <span className="font-mono">{new Date(q.last_at).toLocaleDateString("en-GB", { dateStyle: "medium" })} · {q.language.toUpperCase()}</span>
                {q.suggested && <span>our suggested question</span>}
                {safePath(q.page) && (
                  <a href={safePath(q.page)!} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center break-all text-mh-slate hover:underline">{q.page}</a>
                )}
              </p>
            </li>
          ))}
        </ul>
        {more && <p className="mt-2 text-sm text-mh-muted">Only the newest {questions.length} are shown.</p>}
      </CardContent>
    </Card>
  );
}
