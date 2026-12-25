// "Fact check" in the article editor (roadmap WP 7.1): the whole text of a generated draft in reading order, each number,
// standard or claim without a source marked at its place, and the button that puts the article online.
//
// Rules
//   - Everything goes through /functions/v1/article-review, which decides what is open and what may be published. An
//     article without an open review (written by hand, published already) shows nothing here.
//   - A mark is changed in the editor and saved, or confirmed here by the person who checked it. "I have read it all" is
//     offered only for paragraphs that no check has looked at, never for marked statements.
//   - The text is shown as text. Marks are drawn here only and never become part of the article.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { dataBaseUrl } from "@/integrations/supabase/data-url";
import {
  checkErrorText, type PointKind, type PublishAnswer, type ReviewAnswer, type ReviewPoint, type ReviewSegment, type ReviewView,
} from "../../../workers/shared/src/business/article-review";

const REFRESH_MS = 15_000;

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Sign in again to continue.");
  const res = await fetch(`${dataBaseUrl()}/functions/v1/article-review`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const answer = await res.json().catch(() => null);
  if (!res.ok || answer === null) throw new Error(answer?.error ?? "The fact check could not be reached. Try again.");
  return answer as T;
}

const KIND_WORDS: Readonly<Record<PointKind, string>> = {
  number: "Number without a source",
  standard: "Standard without a source",
  claim: "Claim without a source",
  not_checked: "Not checked",
};
const FIELD_WORDS: Readonly<Record<ReviewSegment["field"], string | null>> = {
  title: "Title", excerpt: "Excerpt", meta_title: "Search title", meta_description: "Search description", content: null,
};

/** The text with its open and confirmed places marked. Overlapping places are drawn once. */
export function marked(text: string, points: readonly ReviewPoint[]): ReactNode[] {
  const spans: Array<{ from: number; to: number; confirmed: boolean }> = [];
  for (const p of points) {
    if (p.kind === "not_checked") continue;
    for (let at = text.indexOf(p.text); at >= 0; at = text.indexOf(p.text, at + p.text.length)) {
      // "5 mm" is not a part of "15 mm".
      if (/^\d/.test(p.text) && /[\d.,]/.test(text[at - 1] ?? "")) continue;
      spans.push({ from: at, to: at + p.text.length, confirmed: p.confirmed });
    }
  }
  spans.sort((a, b) => a.from - b.from || b.to - a.to);
  const out: ReactNode[] = [];
  let done = 0;
  for (const s of spans) {
    if (s.from < done) continue;
    out.push(text.slice(done, s.from));
    out.push(
      <mark key={s.from} className={s.confirmed ? "rounded-sm bg-[#ECFDF5] text-mh-ok" : "rounded-sm bg-[#FEF3C7] font-semibold text-mh-graphite underline decoration-mh-problem decoration-2 underline-offset-2"}>
        {text.slice(s.from, s.to)}
      </mark>,
    );
    done = s.to;
  }
  out.push(text.slice(done));
  return out;
}

function summary(r: ReviewView): string {
  const places = r.open === 1 ? "1 place needs" : `${r.open} places need`;
  if (r.state === "waiting") return "The fact check is running. This usually takes a few minutes; you can leave the page.";
  if (r.state === "failed") return `The fact check did not finish: ${checkErrorText(r.error)}. ${places} your eyes.`;
  if (r.state === "off") return `This article was not checked by the second AI step. ${places} your eyes.`;
  return r.open === 0 ? "Every number, standard and claim has a source or your confirmation." : `${places} your eyes: change the text and save, or confirm what you have checked yourself.`;
}

export default function FactCheckPanel({ articleId, savedCount, onPublished }: { articleId: string; savedCount: number; onPublished: (a: PublishAnswer) => void }) {
  const [answer, setAnswer] = useState<ReviewAnswer | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState<"publish" | "other" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  /** Answers that come back after a newer question, or for another article, are not used. */
  const turn = useRef(0);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const a = await call<ReviewAnswer>({ op: "get", article_id: articleId });
      if (turn.current !== mine) return;
      setAnswer(a);
      setLoadFailed(false);
    } catch {
      if (turn.current === mine) setLoadFailed(true);
    }
  }, [articleId]);

  useEffect(() => {
    void load();
    return () => { turn.current++; };
  }, [load, savedCount]);

  const busyRef = useRef(busy);
  busyRef.current = busy;
  const waiting = answer?.review?.state === "waiting";
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => { if (busyRef.current === null) void load(); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [waiting, load]);
  const run = async (kind: "publish" | "other", fn: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try {
      await fn();
    } catch (e) {
      await load();
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const act = (body: Record<string, unknown>) => run("other", async () => {
    turn.current++;
    setAnswer(await call<ReviewAnswer>({ ...body, article_id: articleId }));
  });
  const publish = () => run("publish", async () => onPublished(await call<PublishAnswer>({ op: "publish", article_id: articleId })));

  const review = answer?.review ?? null;
  const shown = useMemo(() => (review?.segments ?? []).filter((s) => all || s.points.some((p) => !p.confirmed)), [review, all]);

  if (loadFailed && !answer) {
    return <p role="alert" className="text-sm font-semibold text-mh-problem">The fact check of this article could not be loaded. Reload the page to try again.</p>;
  }
  if (!review || !answer) return null;
  const unread = review.segments.some((s) => s.points.some((p) => p.kind === "not_checked" && !p.confirmed));

  return (
    <Card className="min-w-0 rounded-[10px] border-mh-rule shadow-none" data-fact-check="">
      <CardHeader className="border-b border-mh-rule px-5 py-3.5">
        <CardTitle className="text-[15px] font-bold tracking-normal text-mh-graphite">Fact check</CardTitle>
        <p role="status" className="text-sm text-mh-slate">{summary(review)}</p>
      </CardHeader>
      <CardContent className="space-y-4 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" disabled={busy !== null || review.open > 0} onClick={() => void publish()} className="h-11 rounded-lg bg-mh-teal px-5 font-bold text-white hover:bg-[#075985]">
            {busy === "publish" && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
            Publish article
          </Button>
          {answer.can_check && (
            <Button type="button" variant="outline" disabled={busy !== null || waiting} onClick={() => void act({ op: "check" })} className="h-11 rounded-lg border-mh-rule-strong bg-white font-bold text-mh-graphite">
              <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />
              Check again
            </Button>
          )}
          {answer.can_read_all && unread && (
            <Button type="button" variant="outline" disabled={busy !== null} className="h-auto min-h-11 whitespace-normal rounded-lg border-mh-rule-strong bg-white text-left font-bold text-mh-graphite"
              onClick={() => { if (window.confirm("Confirm that you have read every paragraph that was not checked, and that its numbers, standards and claims are right?")) void act({ op: "confirm", read_all: true }); }}>
              I have read and checked the rest myself
            </Button>
          )}
        </div>
        <p className="text-xs text-mh-muted">Save your changes before you publish. Only the saved text is checked and shown here.</p>
        {error && <p role="alert" className="text-sm font-semibold text-mh-problem">{error}</p>}

        <div className="flex items-center gap-2">
          <input id="fact-check-all" type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} className="h-5 w-5 accent-[#0369A1]" />
          <label htmlFor="fact-check-all" className="flex min-h-11 items-center text-sm text-mh-slate">Show the whole text, not only the open places</label>
        </div>

        <ol className="divide-y divide-mh-rule" aria-label="Text of the article">
          {shown.map((s, i) => {
            const open = s.points.filter((p) => !p.confirmed);
            return (
              <li key={i} className="py-3">
                {FIELD_WORDS[s.field] && <p className="text-xs font-bold text-mh-muted">{FIELD_WORDS[s.field]}</p>}
                <p className={`break-words text-sm text-mh-graphite ${s.heading ? "font-bold" : ""}`}>{marked(s.text, s.points)}</p>
                {open.map((p) => (
                  <div key={p.id} className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-mh-desk px-3 py-2">
                    <p className="min-w-0 flex-1 basis-48 break-words text-sm text-mh-slate">
                      <span className="font-bold text-mh-problem">{KIND_WORDS[p.kind]}</span>
                      {p.kind !== "not_checked" && <>: {p.text}</>}
                    </p>
                    <Button type="button" variant="outline" disabled={busy !== null} onClick={() => void act({ op: "confirm", ids: [p.id] })} className="h-11 rounded-lg border-mh-rule-strong bg-white font-bold text-mh-graphite"
                      aria-label={`I have checked this: ${p.text.slice(0, 80)}`}>
                      <Check className="mr-1.5 h-4 w-4" aria-hidden="true" />
                      I have checked this
                    </Button>
                  </div>
                ))}
                {all && s.proven.length > 0 && (
                  <ul className="mt-1.5 space-y-0.5 text-xs text-mh-muted">
                    {s.proven.map((p, n) => <li key={n} className="break-words">Source for "{p.text}": {p.source}</li>)}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
      </CardContent>
    </Card>
  );
}
