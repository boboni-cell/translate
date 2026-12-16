import React, { useRef, useState } from "react";
import {
  ArrowDown,
  CornerUpLeft,
  ExternalLink,
  Globe,
  Layers,
  MessageSquarePlus,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Target,
  Zap,
} from "lucide-react";
import type {
  DesktopAPI,
  MeetingBrief,
  VerifyCardResult,
  VerifyDepth,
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
  depth?: VerifyDepth;
  autoTriggered?: boolean;
  speakerStatus?: string;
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
  if (tag === "弱档" || tag === "中档" || tag === "强档") return "depth-tag";
  if (tag === "自动查证") return "auto-tag";
  if (tag === "限定来源") return "scope-tag";
  return "neutral";
}

function formatClock(ts: number) {
  return new Date(ts).toLocaleTimeString("zh-CN", { hour12: false });
}

const DEPTH_OPTIONS: { id: VerifyDepth; label: string; hint: string }[] = [
  { id: "weak", label: "弱", hint: "最相关单源先出卡" },
  { id: "medium", label: "中", hint: "多源交叉核对差异" },
  { id: "strong", label: "强", hint: "深查例外、范围与生效日" },
];

export function VerifyPanel({
  api,
  cards,
  ourRole,
  depth,
  brief,
  autoVerifyStatus,
  canVerifyLatest,
  onVerifyLatest,
  onChangeDepth,
  onOpenBrief,
  onToggleAutoVerify,
  onChangeOurRole,
  onJumpToTurn,
  onFollowUp,
  onRetry,
  onWiden,
  onMarkAllSeen,
  onToggleFollowUp,
}: {
  api?: DesktopAPI;
  cards: VerifyCardItem[];
  ourRole: string;
  depth: VerifyDepth;
  brief?: MeetingBrief;
  autoVerifyStatus?: { state: "idle" | "checking" | "skipped" | "error"; text?: string };
  canVerifyLatest?: boolean;
  onVerifyLatest?: () => void;
  onChangeDepth: (depth: VerifyDepth) => void;
  onOpenBrief: () => void;
  onToggleAutoVerify: (enabled: boolean) => void;
  onChangeOurRole: (value: string) => void;
  onJumpToTurn: (turnId: string) => void;
  onFollowUp: (cardId: string, question: string, forceSearch: boolean) => Promise<void>;
  onRetry: (card: VerifyCardItem) => void;
  onWiden?: (card: VerifyCardItem) => void;
  onMarkAllSeen: () => void;
  onToggleFollowUp: (cardId: string) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const unseenCount = cards.filter((card) => card.unseen).length;
  const verifiedCount = cards.filter((c) => c.result?.status === "verified").length;
  const confirmCount = cards.filter((c) => c.pending || c.result?.status === "needs_confirm" || c.result?.status === "conflict").length;
  const unverifiedCount = cards.filter((c) => c.result?.status === "unverified").length;
  const activeDepthMeta = DEPTH_OPTIONS.find((d) => d.id === depth) ?? DEPTH_OPTIONS[1];

  function jumpToLatestCard() {
    onMarkAllSeen();
    const node = listRef.current;
    if (node) {
      node.scrollTo({ top: node.scrollHeight, behavior: "smooth" });
    }
  }

  return (
    <div className="verify-panel">
      <div className="verify-workbench-header">
        <div className="verify-brief-strip">
          <button
            type="button"
            className={`verify-brief-btn${brief?.confirmed ? " confirmed" : ""}`}
            onClick={onOpenBrief}
            title="配置项目文件夹、会议主题与我方边界"
          >
            <Target size={13} />
            <span className="verify-brief-text">
              {brief?.topic ? brief.topic : "会前简报 · 选项目文件夹"}
            </span>
          </button>

          <button
            type="button"
            className={`verify-auto-pill${brief?.autoVerify ? " on" : ""}`}
            onClick={() => onToggleAutoVerify(!brief?.autoVerify)}
            title="开启后遇到政策、价格、平台规则或专业技术事实时自动联网查证"
          >
            <Zap size={12} />
            <span>{brief?.autoVerify ? "自动查证中" : "自动查证：关"}</span>
          </button>
          {brief?.sourceMode === "brand" && (
            <button
              type="button"
              className="verify-scope-pill"
              onClick={onOpenBrief}
              title="品牌方会议：只搜小红书、Naver、天猫淘宝、品牌官网等来源。点击修改。"
            >
              <Globe size={12} />
              <span>品牌会 · 限定来源</span>
            </button>
          )}
        </div>

        {(canVerifyLatest || (autoVerifyStatus && autoVerifyStatus.state !== "idle" && autoVerifyStatus.text)) && (
          <div className="verify-controls-row" style={{ justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
            {canVerifyLatest && onVerifyLatest && (
              <button type="button" className="verify-brief-btn confirmed" onClick={onVerifyLatest}>
                <Search size={12} />
                <span>立即查证最新发言</span>
              </button>
            )}
            {autoVerifyStatus && autoVerifyStatus.state !== "idle" && autoVerifyStatus.text && (
              <span
                className="verify-depth-hint"
                style={autoVerifyStatus.state === "error" ? { color: "#b42318" } : undefined}
              >
                {autoVerifyStatus.text}
              </span>
            )}
          </div>
        )}

        <div className="verify-controls-row">
          <div className="verify-depth-bar" role="group" aria-label="查证深度档位">
            <span className="verify-depth-title">
              <Layers size={12} /> 深度
            </span>
            <div className="verify-depth-switch">
              {DEPTH_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={depth === opt.id ? "active" : ""}
                  aria-pressed={depth === opt.id}
                  title={opt.hint}
                  onClick={() => onChangeDepth(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="verify-depth-hint">{activeDepthMeta.hint}</span>
          </div>
        </div>

        <div className="verify-role-bar">
          <label htmlFor="verify-our-role">我方立场</label>
          <input
            id="verify-our-role"
            type="text"
            maxLength={240}
            placeholder="例如：中方品牌运营方，不负责韩国本地清关与认证"
            value={ourRole}
            onChange={(event) => onChangeOurRole(event.target.value)}
          />
        </div>

        {cards.length > 0 && (
          <div className="verify-mini-stats" aria-label="查证概览统计">
            <div className="v-stat-tile mint">
              <span>已核实</span>
              <strong>{verifiedCount}</strong>
            </div>
            <div className="v-stat-tile amber">
              <span>待确认</span>
              <strong>{confirmCount}</strong>
            </div>
            <div className="v-stat-tile rose">
              <span>未核实</span>
              <strong>{unverifiedCount}</strong>
            </div>
          </div>
        )}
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
            <strong>点击字幕旁的「查这句」或开启「会前简报」自动查证</strong>
            <p>
              生成中韩双语查证卡：政策仅采信政府、监管或平台官方来源，查不到标「未核实」；价格逐项核对币种、地区、规格、日期与税费条件。
            </p>
            <div className="verify-empty-pills">
              <span className="v-tag policy">政策 · 仅官方源</span>
              <span className="v-tag price">价格 · 五要素核对</span>
              <span className="v-tag verified">弱/中/强三档深度</span>
            </div>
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
              onWiden={onWiden}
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
  onWiden,
  onToggleFollowUp,
}: {
  api?: DesktopAPI;
  card: VerifyCardItem;
  onJumpToTurn: (turnId: string) => void;
  onFollowUp: (cardId: string, question: string, forceSearch: boolean) => Promise<void>;
  onRetry: (card: VerifyCardItem) => void;
  onWiden?: (card: VerifyCardItem) => void;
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

  function renderSourceList(list: VerifySource[]) {
    return (
      <ul className="verify-source-list">
        {list.map((source) => (
          <li key={source.url}>
            <button
              type="button"
              className="verify-source-link"
              onClick={() => void openSource(source)}
              title={source.url}
            >
              {source.sourceLabel ? (
                <span className={`v-source-badge ${source.sourceRole === "community" ? "community" : ""}`}>
                  {source.sourceRole !== "community" && <ShieldCheck size={11} />}
                  {source.sourceLabel}
                </span>
              ) : source.official && (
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
    );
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
            <>
              <span className="v-tag needs-confirm">查证中</span>
              {card.autoTriggered && <span className="v-tag auto-tag">自动查证</span>}
            </>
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
          <span>
            正在按{card.depth === "weak" ? "弱档（单源快查）" : card.depth === "strong" ? "强档（深查例外与时效）" : "中档（交叉核对）"}核实来源…
          </span>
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
            <p className="verify-zh" lang="zh"><span className="bilingual-pill zh">中</span>{result.conclusionZh}</p>
            <p className="verify-ko" lang="ko"><span className="bilingual-pill ko">한</span>{result.conclusionKo}</p>
          </section>

          {result.category === "price" && result.priceInfo && (
            <section className="verify-price-box" aria-label="价格核对条件">
              <div className="verify-block-label">价格五要素核对</div>
              {result.priceInfo.verbalMention && (
                <div className="verify-verbal-note">
                  会中口头估价（非核实事实）：{result.priceInfo.verbalMention}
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

          {(result.exceptionsZh || result.exceptionsKo || result.effectiveDate || result.scope) && (
            <section className="verify-strong-box" aria-label="适用范围与例外核查">
              {(result.scope || result.effectiveDate) && (
                <div className="verify-meta-pills">
                  {result.scope && <span>适用范围：{result.scope}</span>}
                  {result.effectiveDate && <span>生效/修订：{result.effectiveDate}</span>}
                </div>
              )}
              {(result.exceptionsZh || result.exceptionsKo) && (
                <div className="verify-exceptions">
                  <div className="verify-block-label">例外与限制条件 · 예외 및 제한</div>
                  {result.exceptionsZh && <p className="verify-zh" lang="zh">{result.exceptionsZh}</p>}
                  {result.exceptionsKo && <p className="verify-ko" lang="ko">{result.exceptionsKo}</p>}
                </div>
              )}
            </section>
          )}

          {(result.communityZh || result.communityKo) && (
            <section className="verify-block community" aria-label="市场口碑">
              <div className="verify-block-label">市场口碑（达人/用户说法，非核实依据）· 시장 반응</div>
              {result.communityZh && <p className="verify-zh" lang="zh">{result.communityZh}</p>}
              {result.communityKo && <p className="verify-ko" lang="ko">{result.communityKo}</p>}
            </section>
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
            {result.sourceScope ? (
              <>
                {[
                  { role: "official", label: "官方依据" },
                  { role: "community", label: "市场口碑" },
                ].map((group) => {
                  const list = result.sources.filter((source) => (source.sourceRole ?? (source.official ? "official" : "community")) === group.role);
                  if (!list.length) return null;
                  return (
                    <div key={group.role} className={`verify-source-group ${group.role}`}>
                      <div className="verify-block-label">{group.label}（{list.length}）</div>
                      {renderSourceList(list)}
                    </div>
                  );
                })}
                {(result.scopeEmpty || result.sources.length === 0) && (
                  <div className="verify-no-source scoped">
                    <ShieldAlert size={13} />
                    <span>限定来源（小红书、Naver、天猫淘宝、品牌官网等）内未查到相关内容。</span>
                    {onWiden && (
                      <button type="button" className="verify-widen-btn" onClick={() => onWiden(card)}>
                        <Globe size={12} />
                        <span>扩大到全网再查</span>
                      </button>
                    )}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="verify-block-label">
                  来源链接（{result.sources.length}）
                </div>
                {result.sources.length > 0 ? renderSourceList(result.sources) : (
                  <div className="verify-no-source">
                    <ShieldAlert size={13} />
                    <span>
                      {result.category === "policy"
                        ? "未检索到政府、监管机构或平台官方依据，已标为「未核实」（不代表不允许）。"
                        : "暂无可核实的外部链接来源，已标为「未核实」。"}
                    </span>
                  </div>
                )}
              </>
            )}
            {linkError && <p className="form-error">{linkError}</p>}
            {result.searchQueries.length > 0 && (
              <div className="verify-queries">
                脱敏检索词：{result.searchQueries.join(" · ")}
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
