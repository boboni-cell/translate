import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DesktopAPI, WorkAnswer } from "../electron/types";
import { microphoneError } from "./audio";

type Exchange = { id: string; question: string; answer?: WorkAnswer; error?: string; stopped?: boolean; complete?: boolean };

export function useAnswerThread(api?: DesktopAPI) {
  const [entries, setEntries] = useState<Exchange[]>([]);
  const [pending, setPending] = useState(false);
  const current = useRef<string | undefined>(undefined);
  function replace(id: string, next: Partial<Exchange>) {
    setEntries((items) => items.map((item) => item.id === id ? { ...item, ...next } : item));
  }
  useEffect(() => {
    const off = api?.onEvent((event) => {
      if (event.type === "answer-progress" && event.requestId === current.current)
        replace(event.requestId, { answer: event.answer });
    });
    return () => {
      off?.();
      if (current.current) void api?.cancelAnswer?.(current.current).catch(() => {});
      current.current = undefined;
    };
  }, [api]);

  async function ask(question: string, request: (id: string, history: string) => Promise<WorkAnswer>) {
    if (current.current) return;
    const id = crypto.randomUUID();
    const history = entries.filter((item) => item.complete && item.answer).slice(-4)
      .map((item) => `问：${item.question}\n答：${item.answer?.zh ?? item.answer?.answer}`).join("\n\n");
    current.current = id;
    setPending(true);
    setEntries((items) => [...items, { id, question }]);
    try {
      const answer = await request(id, history);
      if (current.current === id) replace(id, { answer, complete: true });
    } catch (error) {
      if (current.current === id) replace(id, { error: microphoneError(error) });
    } finally {
      if (current.current === id) {
        current.current = undefined;
        setPending(false);
      }
    }
  }
  function stop() {
    const id = current.current;
    if (!id) return;
    current.current = undefined;
    setPending(false);
    replace(id, { stopped: true });
    void api?.cancelAnswer?.(id).catch(() => {});
  }
  function clear() { stop(); setEntries([]); }
  return { entries, pending, ask, stop, clear };
}

export function AnswerEntries({ entries, pending }: { entries: Exchange[]; pending: boolean }) {
  const scroll = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const latestId = entries.at(-1)?.id;
  useLayoutEffect(() => { follow.current = true; }, [latestId]);
  useLayoutEffect(() => {
    if (follow.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [entries]);
  return <div className="answer-thread" ref={scroll} onScroll={() => {
    const node = scroll.current;
    if (node) follow.current = node.scrollHeight - node.clientHeight - node.scrollTop < 32;
  }}>
    {entries.map(({ id, question, answer, error, stopped, complete }) => (
      <article className="conversation-answer" key={id} aria-busy={pending && id === latestId}>
        <strong>{question}</strong>
        {answer?.ko && <div className="answer-language"><span>韩语</span><p lang="ko">{answer.ko}</p></div>}
        {answer?.zh && <div className="answer-language"><span>中文</span><p lang="zh">{answer.zh}</p></div>}
        {answer && !answer.ko && !answer.zh && <p>{answer.answer}</p>}
        {answer?.citation && <div className="answer-source">出处：{answer.citation}</div>}
        {answer && !answer.citation && complete && <div className="answer-source" title={answer.source}>来源：{answer.source}</div>}
        {!answer && pending && id === latestId && <p role="status">等待模型输出…</p>}
        {stopped && <p>已停止生成</p>}
        {error && <p role="alert" className="form-error">{error}</p>}
      </article>
    ))}
  </div>;
}
