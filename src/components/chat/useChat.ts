// State of one conversation with the website assistant (roadmap WP 3.3).
//
// Rules
//   - One question at a time. The session token is kept in memory only: a reload starts a new conversation.
//   - A conversation the server no longer knows (session_expired) is started again once, with the same question.
//   - A question that got no answer goes back into the field (onReturn), so nobody types it twice.
//   - page_not_covered and 404 mean that the assistant does not stand here: `closed`, no field any more.
import { useCallback, useEffect, useRef, useState } from 'react';
import { askQuestion, type AskResult, type ChatSource } from './chatApi';

export type ChatProblem = 'network' | 'interrupted' | 'robot' | 'busy' | 'rate' | 'unavailable' | 'invalid';

export interface ChatEntry {
  id: number;
  question: string;
  running: boolean;
  sentences: string[];
  sources: ChatSource[];
  closing: { text: string; url: string | null } | null;
  /** Words of the server for a refusal (a limit, a cap). */
  notice: { text: string; url: string | null } | null;
  problem: ChatProblem | null;
}

export interface Chat {
  entries: ChatEntry[];
  busy: boolean;
  closed: boolean;
  /** The visitor typed an e-mail address into a question: the contact step may be offered. */
  contactAsked: boolean;
  session: string | null;
  ask(question: string): void;
}

function problemOf(r: Extract<AskResult, { kind: 'refused' }>): ChatProblem {
  if (r.status === 0) return 'network';
  if (r.error === 'turnstile_failed' || r.error === 'turnstile_unavailable' || r.error === 'verification_required') return 'robot';
  if (r.error === 'busy') return 'busy';
  if (r.status === 429) return 'rate';
  if (r.status === 400 || r.status === 413) return 'invalid';
  return 'unavailable';
}

export function useChat(o: { lang: string; page: string; getToken: () => Promise<string | null>; onTokenUsed: () => void; onReturn: (question: string) => void }): Chat {
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [closed, setClosed] = useState(false);
  const [contactAsked, setContactAsked] = useState(false);
  const [session, setSession] = useState<string | null>(null);
  const token = useRef<string | null>(null);
  const running = useRef<AbortController | null>(null);
  const nextId = useRef(1);
  const latest = useRef(o);
  latest.current = o;

  useEffect(() => () => running.current?.abort(), []);
  // Another page may be covered again.
  useEffect(() => setClosed(false), [o.page]);

  const ask = useCallback((question: string): void => {
    if (running.current) return;
    const abort = new AbortController();
    running.current = abort;
    const id = nextId.current++;
    const { lang, page } = latest.current;
    const patch = (change: (e: ChatEntry) => Partial<ChatEntry>): void => setEntries((all) => all.map((e) => (e.id === id ? { ...e, ...change(e) } : e)));
    setEntries((all) => [...all, { id, question, running: true, sentences: [], sources: [], closing: null, notice: null, problem: null }]);

    const attempt = async (): Promise<AskResult> => {
      const first = token.current === null;
      const r = await askQuestion({ message: question, lang, page, session: token.current }, {
        getToken: () => latest.current.getToken(),
        signal: abort.signal,
        onEvent: (e) => {
          if (e.event === 'start') {
            token.current = e.session;
            setSession(e.session);
          } else if (e.event === 'text') patch((x) => ({ sentences: [...x.sentences, e.text] }));
          else if (e.event === 'sources') patch(() => ({ sources: e.sources }));
          else if (e.event === 'closing') patch(() => ({ closing: { text: e.text, url: e.url } }));
          else if (e.event === 'contact') setContactAsked(true);
        },
      });
      if (first) latest.current.onTokenUsed();
      return r;
    };

    void (async () => {
      let r = await attempt();
      if (r.kind === 'refused' && r.error === 'session_expired' && token.current !== null) {
        token.current = null;
        setSession(null);
        r = await attempt();
      }
      if (abort.signal.aborted) return;
      running.current = null;
      if (r.kind === 'done') return patch(() => ({ running: false }));
      if (r.kind === 'interrupted') {
        patch(() => ({ running: false, problem: 'interrupted' }));
        return latest.current.onReturn(question);
      }
      const { text, url, error, status } = r;
      if (error === 'page_not_covered' || status === 404) setClosed(true);
      else if (error !== 'session_limit') latest.current.onReturn(question);
      patch(() => ({ running: false, ...(text ? { notice: { text, url } } : { problem: problemOf(r as Extract<AskResult, { kind: 'refused' }>) }) }));
    })();
  }, []);

  return { entries, busy: entries.some((e) => e.running), closed, contactAsked, session, ask };
}
