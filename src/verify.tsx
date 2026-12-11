import React, { useRef, useState } from "react";
import {
  ArrowDown,
  CornerUpLeft,
  ExternalLink,
  MessageSquarePlus,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type {
  DesktopAPI,
  VerifyCardResult,
  VerifyFollowUpEntry,
  VerifySource,
} from "../electron/types";
import { microphoneError } from "./audio";

export interface VerifyFollowUpItem extends VerifyFollowUpEntry {
  id: string;
  searchedAgain?: boolean;
  addedCount?: number;
  pending?: boolean;
  error?: string;
}

export interface VerifyCardItem {
  id: string;
  turnId: string;
  timestamp: number;
  triggerOriginal: string;
  triggerTranslation?: string;
  pending?: boolean;
  error?: string;
  result?: VerifyCardResult;
  followUps: VerifyFollowUpItem[];
  followUpOpen?: boolean;
  unseen?: boolean;
}

function tagClass(tag: string) {
  if (tag === "政策") return "policy";
  if (tag === "价格") return "price";
  if (tag === "知识" || tag === "查证") return "knowledge";
  if (tag === "官方已核实" || tag === "已核实") return "verified";
  if (tag === "待确认") return "needs-confirm";
  if (tag === "未核实" || tag === "口头估价") return "unverified";
  if (tag === "存在差异") return "conflict";
  return "neutral";
}

function formatClock(ts: number) {
  return new Date(ts).toLocaleTimeString("zh-CN", { hour12: false });
}

export function VerifyPanel({
  api,
  cards,
  ourRole,
  onChangeOurRole,
  onJumpToTurn,
  onFollowUp,
  onRetry,
  onMarkAllSeen,
  onToggleFollowUp,
}: {
  api?: DesktopAPI;
  cards: VerifyCardItem[];
  ourRole: string;
  onChangeOurRole: (value: string) => void;
  onJumpToTurn: (turnId: string) => void;
  onFollowUp: (cardId: string, question: string, forceSearch: boolean) => Promise<void>;
  onRetry: (card: VerifyCardItem) => void;
  onMarkAllSeen: () => void;
  onToggleFollowUp: (cardId: string) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const unseenCount = cards.filter((card) => card.unseen).length;

  function jumpToLatestCard() {
    onMarkAllSeen();
    const node = listRef.current;
    if (node) {
      node.scrollTo({ top: node.scrollHeight, behavior: "smooth" });
    }
  }

  return (
    <div className="verify-panel">
      <div className="verify-role-bar">
        <label htmlFor="verify-our-role">我方角色 / 边界</label>
        <input
          id="verify-our-role"
          type="text"
          maxLength={200}
          placeholder="例如：中方品牌运营方，不负责韩国本地清关与认证"
          value={ourRole}
          onChange={(event) => onChangeOurRole(event.target.value)}
        />
      </div>

      <div
        className="verify-list"
        ref={listRef}
        aria-label="查证卡片列表"
        onScroll={() => {
          const node = listRef.current;
          if (node && unseenCount > 0 && node.scrollHeight - node.clientHeight - node.scrollTop < 24) {
            onMarkAllSeen();
          }
        }}
      >
        {cards.length === 0 ? (
          <div className="verify-empty">
            <div className="verify-empty-icon" aria-hidden="true">
              <Search size={20} />
            </div>
            <strong>点击字幕旁的「查这句」开始查证</strong>
            <p>
              生成中韩双语查证卡：政策仅采信政府、监管或平台官方来源，查不到会标「未核实」；价格会核对币种、地区、规格、日期与税费条件。
            </p>
          </div>
        ) : (
          cards.map((card) => (
            <VerifyCard
              key={card.id}
              api={api}
              card={card}
              onJumpToTurn={onJumpToTurn}
              onFollowUp={onFollowUp}
              onRetry={onRetry}
              onToggleFollowUp={onToggleFollowUp}
            />
          ))
        )}
      </div>

      {unseenCount > 0 && (
        <div className="verify-new-banner">
          <button type="button" onClick={jumpToLatestCard}>
            <ArrowDown size={13} />
            <span>有 {unseenCount} 条新查证卡 · 点击查看</span>
          </button>
        </div>
      )}
    </div>
  );
}

function VerifyCard({
  api,
  card,
  onJumpToTurn,
  onFollowUp,
  onRetry,
  onToggleFollowUp,
}: {
  api?: DesktopAPI;
  card: VerifyCardItem;
  onJumpToTurn: (turnId: string) => void;
  onFollowUp: (cardId: string, question: string, forceSearch: boolean) => Promise<void>;
  onRetry: (card: VerifyCardItem) => void;
  onToggleFollowUp: (cardId: string) => void;
}) {
  const [question, setQuestion] = useState("");
  const [forceSearch, setForceSearch] = useState(false);
  const [sending, setSending] = useState(false);
  const [linkError, setLinkError] = useState("");
  const result = card.result;

  async function openSource(source: VerifySource) {
    setLinkError("");
    try {
      if (api?.openExternalUrl) await api.openExternalUrl(source.url);
      else window.open(source.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      setLinkError(microphoneError(err));
    }
  }

  async function submitFollowUp(event: React.FormEvent) {
    event.preventDefault();
    const text = question.trim();
    if (!text || sending || !result) return;
    setSending(true);
    setQuestion("");
    try {
      await onFollowUp(card.id, text, forceSearch);
      setForceSearch(false);
    } finally {
      setSending(false);
    }
  }

  return (
    <article className={`verify-card${card.unseen ? " is-unseen" : ""}`} data-card-id={card.id}>
      <header className="verify-card-head">
        <div className="verify-tags">
          {card.pending ? (
            <span className="v-tag needs-confirm">查证中</span>
          ) : result ? (
            result.tags.map((tag) => (
              <span key={tag} className={`v-tag ${tagClass(tag)}`}>
                {tag}
              </span>
            ))
          ) : (
            <span className="v-tag unverified">查证失败</span>
          )}
        </div>
        <button
          type="button"
          className="verify-time-btn"
          title="点击回到字幕原句"
          onClick={() => onJumpToTurn(card.turnId)}
        >
          <CornerUpLeft size={11} />
          <time>{formatClock(card.timestamp)}</time>
        </button>
      </header>

      <blockquote className="verify-trigger">
        <p>{card.triggerOriginal}</p>
        {card.triggerTranslation && <small>{card.triggerTranslation}</small>}
      </blockquote>

      {card.pending && (
        <div className="verify-loading" role="status">
          <Sparkles size={14} />
          <span>正在提炼关键词并核对来源…</span>
        </div>
      )}

      {card.error && (
        <div className="verify-error">
          <p role="alert">{card.error}</p>
          <button type="button" onClick={() => onRetry(card)}>
            重新查证
          </button>
        </div>
      )}

      {result && (
        <div className="verify-body">
          <section className="verify-block">
            <div className="verify-block-label">结论 · 결론</div>
            <p className="verify-zh" lang="zh">{result.conclusionZh}</p>
            <p className="verify-ko" lang="ko">{result.conclusionKo}</p>
          </section>

          {result.category === "price" && result.priceInfo && (
            <section className="verify-price-box" aria-label="价格核对条件">
              <div className="verify-block-label">价格条件核对</div>
              {result.priceInfo.verbalMention && (
                <div className="verify-verbal-note">
                  会中口头提及（非核实价）：{result.priceInfo.verbalMention}
                </div>
              )}
              <dl className="verify-price-grid">
                <div>
                  <dt>金额 / 币种</dt>
                  <dd className={result.priceInfo.amount && result.priceInfo.currency ? "" : "missing"}>
                    {result.priceInfo.amount || result.priceInfo.currency
                      ? `${result.priceInfo.amount ?? "未注明"} ${result.priceInfo.currency ?? "（缺币种）"}`
                      : "未核实"}
                  </dd>
                </div>
                <div>
                  <dt>地区</dt>
                  <dd className={result.priceInfo.region ? "" : "missing"}>{result.priceInfo.region ?? "待确认"}</dd>
                </div>
                <div>
                  <dt>规格</dt>
                  <dd className={result.priceInfo.spec ? "" : "missing"}>{result.priceInfo.spec ?? "待确认"}</dd>
                </div>
                <div>
                  <dt>日期</dt>
                  <dd className={result.priceInfo.date ? "" : "missing"}>{result.priceInfo.date ?? "待确认"}</dd>
                </div>
                <div className="full">
                  <dt>税费条件</dt>
                  <dd className={result.priceInfo.taxCondition ? "" : "missing"}>
                    {result.priceInfo.taxCondition ?? "未注明含税/未税及其他费用条件"}
                  </dd>
                </div>
              </dl>
            </section>
          )}

          {(result.effectiveDate || result.scope) && (
            <div className="verify-meta-pills">
              {result.scope && <span>适用范围：{result.scope}</span>}
              {result.effectiveDate && <span>生效/更新：{result.effectiveDate}</span>}
            </div>
          )}

          <section className="verify-block">
            <div className="verify-block-label">对我方影响 · 당사 영향</div>
            <p className="verify-zh" lang="zh">{result.impactZh}</p>
            <p className="verify-ko" lang="ko">{result.impactKo}</p>
          </section>

          <section className="verify-block advice">
            <div className="verify-block-label">建议应对 · 대응 제안</div>
            <p className="verify-zh" lang="zh">{result.adviceZh}</p>
            <p className="verify-ko" lang="ko">{result.adviceKo}</p>
          </section>

          <section className="verify-sources">
            <div className="verify-block-label">
              来源链接（{result.sources.length}）
            </div>
            {result.sources.length > 0 ? (
              <ul className="verify-source-list">
                {result.sources.map((source) => (
                  <li key={source.url}>
                    <button
                      type="button"
                      className="verify-source-link"
                      onClick={() => void openSource(source)}
                      title={source.url}
                    >
                      {source.official && (
                        <span className="v-source-badge">
                          <ShieldCheck size={11} />
                          官方
                        </span>
                      )}
                      <span className="v-source-title">{source.title}</span>
                      <span className="v-source-domain">{source.domain}</span>
                      <ExternalLink size={11} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="verify-no-source">
                <ShieldAlert size={13} />
                <span>
                  {result.category === "policy"
                    ? "未检索到政府、监管机构或平台官方依据，已标为「未核实」（不代表不允许）。"
                    : "暂无可核实的外部链接来源，已标为「未核实」。"}
                </span>
              </div>
            )}
            {linkError && <p className="form-error">{linkError}</p>}
            {result.searchQueries.length > 0 && (
              <div className="verify-queries">
                联网检索词：{result.searchQueries.join(" · ")}
              </div>
            )}
          </section>

          <footer className="verify-card-foot">
            <button
              type="button"
              className={`verify-ask-btn${card.followUpOpen ? " active" : ""}`}
              onClick={() => onToggleFollowUp(card.id)}
            >
              <MessageSquarePlus size={13} />
              <span>
                问这条{card.followUps.length ? `（${card.followUps.length}）` : ""}
              </span>
            </button>
            <span className="verify-model-meta">{result.model}</span>
          </footer>

          {card.followUpOpen && (
            <div className="verify-followup-box">
              {card.followUps.length > 0 && (
                <div className="verify-followup-list">
                  {card.followUps.map((item) => (
                    <div key={item.id} className="verify-followup-item">
                      <div className="verify-followup-q">
                        <strong>问：</strong>
                        <span>{item.question}</span>
                        {!item.pending && !item.error && (
                          <span className={`v-tag mini ${item.searchedAgain ? "policy" : "knowledge"}`}>
                            {item.searchedAgain
                              ? item.addedCount
                                ? `已补查 +${item.addedCount} 来源`
                                : "已补查"
                              : "复用已有依据"}
                          </span>
                        )}
                      </div>
                      {item.pending && <p className="verify-followup-status">正在结合原句、来源与我方角色分析…</p>}
                      {item.error && <p className="form-error">{item.error}</p>}
                      {item.answerZh && <p className="verify-zh" lang="zh">{item.answerZh}</p>}
                      {item.answerKo && <p className="verify-ko" lang="ko">{item.answerKo}</p>}
                    </div>
                  ))}
                </div>
              )}
              <form className="verify-followup-form" onSubmit={(e) => void submitFollowUp(e)}>
                <textarea
                  rows={2}
                  maxLength={2000}
                  placeholder="围绕这条继续追问（自动带原句、来源和我方角色）…"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      e.currentTarget.form?.requestSubmit();
                    }
                  }}
                />
                <div className="verify-followup-controls">
                  <label className="verify-recheck-toggle">
                    <input
                      type="checkbox"
                      checked={forceSearch}
                      onChange={(e) => setForceSearch(e.target.checked)}
                    />
                    <span>联网补查新来源</span>
                  </label>
                  <button
                    type="submit"
                    className="primary"
                    disabled={sending || !question.trim()}
                  >
                    <Send size={12} />
                    <span>{sending ? "追问中…" : "发送"}</span>
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
