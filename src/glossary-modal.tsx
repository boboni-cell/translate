import React, { useRef, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Check,
  Ear,
  FileUp,
  Languages,
  MessageCircleHeart,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type {
  AsrFixEntry,
  CustomGlossary,
  DesktopAPI,
  FixedTranslationEntry,
  SlangEntry,
} from "../electron/types";
import { parseGlossaryMarkdown } from "../electron/glossary";

const SLANG_PRESETS: Omit<SlangEntry, "id">[] = [
  {
    term: "내돈내산",
    definition: "我自己花钱买的（非品牌赞助/真实自费测评）",
    example: "이건 협찬 아니고 진짜 내돈내산 후기예요.",
  },
  {
    term: "케바케",
    definition: "Case by case，看具体情况而定，不能一概而论",
    example: "통관 기간은 품목마다 케바케예요.",
  },
  {
    term: "네고",
    definition: "议价、讲价空间（Negotiation 缩写）",
    example: "초도 물량 기준으로 단가 네고가 가능할까요?",
  },
  {
    term: "种草",
    definition: "通过内容推荐激发消费者的购买欲（심리를 자극해 구매욕을 불러일으키다）",
    example: "先在小红书和 Instagram 做达人种草。",
  },
];

export function GlossaryModal({
  api,
  glossary,
  busy,
  onClose,
  onSave,
}: {
  api?: DesktopAPI;
  glossary: CustomGlossary;
  busy: boolean;
  onClose: () => void;
  onSave: (next: CustomGlossary) => Promise<void>;
}) {
  const [tab, setTab] = useState<"asr" | "translation" | "slang">("asr");
  const [asrFixes, setAsrFixes] = useState<AsrFixEntry[]>(glossary.asrFixes);
  const [translations, setTranslations] = useState<FixedTranslationEntry[]>(glossary.translations);
  const [slangs, setSlangs] = useState<SlangEntry[]>(glossary.slangs);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Form states
  const [wrongInput, setWrongInput] = useState("");
  const [correctInput, setCorrectInput] = useState("");
  const [asrNote, setAsrNote] = useState("");

  const [trSource, setTrSource] = useState("");
  const [trTarget, setTrTarget] = useState("");
  const [trKind, setTrKind] = useState<"person" | "brand" | "term">("brand");

  const [slangTerm, setSlangTerm] = useState("");
  const [slangDef, setSlangDef] = useState("");
  const [slangEx, setSlangEx] = useState("");

  const [importStatus, setImportStatus] = useState("");
  const [importing, setImporting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function mergeParsedMarkdown(fileName: string, content: string) {
    const parsed = parseGlossaryMarkdown(content, tab);
    let addedAsr = 0;
    let addedTr = 0;
    let addedSlang = 0;

    if (parsed.asrFixes.length) {
      setAsrFixes((prev) => {
        const existing = new Set(prev.map((x) => x.correctForm.toLowerCase()));
        const fresh = parsed.asrFixes.filter((x) => !existing.has(x.correctForm.toLowerCase()));
        addedAsr = fresh.length;
        return [...fresh, ...prev];
      });
    }
    if (parsed.translations.length) {
      setTranslations((prev) => {
        const existing = new Set(prev.map((x) => x.source.toLowerCase()));
        const fresh = parsed.translations.filter((x) => !existing.has(x.source.toLowerCase()));
        addedTr = fresh.length;
        return [...fresh, ...prev];
      });
    }
    if (parsed.slangs.length) {
      setSlangs((prev) => {
        const existing = new Set(prev.map((x) => x.term.toLowerCase()));
        const fresh = parsed.slangs.filter((x) => !existing.has(x.term.toLowerCase()));
        addedSlang = fresh.length;
        return [...fresh, ...prev];
      });
    }

    const total = parsed.asrFixes.length + parsed.translations.length + parsed.slangs.length;
    if (total === 0) {
      setError(`未在「${fileName}」中识别到有效词条（支持 Markdown 表格、原词 → 译法 或 流行语：释义）。`);
      setImportStatus("");
      return;
    }
    setError("");
    const parts = [
      parsed.asrFixes.length ? `听错纠偏 ${parsed.asrFixes.length} 条` : "",
      parsed.translations.length ? `固定译法 ${parsed.translations.length} 条` : "",
      parsed.slangs.length ? `流行语 ${parsed.slangs.length} 条` : "",
    ].filter(Boolean);
    setImportStatus(`已从「${fileName}」导入：${parts.join("、")}（新增 ${addedAsr + addedTr + addedSlang} 条，点击保存词库生效）`);
  }

  async function handleImportMdClick() {
    if (busy || importing) return;
    setError("");
    if (api?.importGlossaryMarkdown) {
      setImporting(true);
      try {
        const picked = await api.importGlossaryMarkdown();
        if (picked) mergeParsedMarkdown(picked.fileName, picked.content);
      } catch (err) {
        setError(err instanceof Error ? err.message : "读取 .md 文档失败");
      } finally {
        setImporting(false);
      }
    } else {
      fileInputRef.current?.click();
    }
  }

  function addAsrFix() {
    const correctForm = correctInput.trim();
    const wrongVariants = wrongInput
      .split(/[,，、\n]/)
      .map((s) => s.trim())
      .filter((s) => s && s !== correctForm);
    if (!correctForm) return;
    setAsrFixes((prev) => [
      {
        id: crypto.randomUUID(),
        wrongVariants,
        correctForm,
        ...(asrNote.trim() ? { note: asrNote.trim() } : {}),
      },
      ...prev,
    ]);
    setWrongInput("");
    setCorrectInput("");
    setAsrNote("");
  }

  function addTranslation() {
    const source = trSource.trim();
    const target = trTarget.trim();
    if (!source || !target) return;
    setTranslations((prev) => [
      { id: crypto.randomUUID(), source, target, kind: trKind },
      ...prev,
    ]);
    setTrSource("");
    setTrTarget("");
  }

  function addSlang(preset?: Omit<SlangEntry, "id">) {
    const term = (preset?.term ?? slangTerm).trim();
    const definition = (preset?.definition ?? slangDef).trim();
    const example = (preset?.example ?? slangEx).trim();
    if (!term || !definition) return;
    if (slangs.some((s) => s.term.toLowerCase() === term.toLowerCase())) return;
    setSlangs((prev) => [
      { id: crypto.randomUUID(), term, definition, ...(example ? { example } : {}) },
      ...prev,
    ]);
    if (!preset) {
      setSlangTerm("");
      setSlangDef("");
      setSlangEx("");
    }
  }

  async function handleSave() {
    setSaving(true);
    setError("");
    try {
      await onSave({ asrFixes, translations, slangs });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存词库失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop">
      <section
        className="modal glossary-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="glossary-modal-title"
      >
        <button
          className="modal-close icon-button"
          aria-label="关闭自定义词库"
          onClick={onClose}
        >
          <X size={19} />
        </button>

        <div className="wb-modal-head">
          <div className="wb-head-badge sky">
            <BookOpen size={18} />
          </div>
          <div className="wb-modal-head-copy">
            <div className="eyebrow">CUSTOM GLOSSARY · 精细化词库</div>
            <h2 id="glossary-modal-title">自定义词库（听错纠偏 · 固定译法 · 流行语）</h2>
            <p>把「名字被听错」和「词被翻错」分开处理；支持直接导入 Markdown (<code>.md</code>) 词库文档。</p>
          </div>
          <div className="glossary-head-actions">
            <input
              ref={fileInputRef}
              type="file"
              accept=".md,.markdown,.txt"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                void file.text().then((txt) => mergeParsedMarkdown(file.name, txt));
                event.target.value = "";
              }}
            />
            <button
              type="button"
              className="tool-btn glossary-import-btn"
              disabled={busy || importing}
              title="支持 ## 听错纠偏 / ## 固定译法 / ## 流行语 分节、Markdown 表格或 原词 → 译法 列表"
              onClick={() => void handleImportMdClick()}
            >
              <FileUp size={14} />
              <span>{importing ? "正在读取…" : "导入 .md 文档"}</span>
            </button>
          </div>
        </div>

        {importStatus && (
          <div className="glossary-import-banner" role="status">
            <Check size={14} />
            <span>{importStatus}</span>
          </div>
        )}

        <div className="glossary-stat-grid" role="tablist" aria-label="词库分类">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "asr"}
            className={`wb-kpi-card mint${tab === "asr" ? " active" : ""}`}
            onClick={() => setTab("asr")}
          >
            <div className="wb-kpi-top">
              <Ear size={15} />
              <span>名字/专名听错纠偏</span>
            </div>
            <strong>{asrFixes.length}</strong>
            <small>纠正语音识别听错，不强制跨语硬翻</small>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === "translation"}
            className={`wb-kpi-card sky${tab === "translation" ? " active" : ""}`}
            onClick={() => setTab("translation")}
          >
            <div className="wb-kpi-top">
              <Languages size={15} />
              <span>固定译法（防翻错）</span>
            </div>
            <strong>{translations.length}</strong>
            <small>人名 · 品牌 · 固定术语指定对译</small>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === "slang"}
            className={`wb-kpi-card amber${tab === "slang" ? " active" : ""}`}
            onClick={() => setTab("slang")}
          >
            <div className="wb-kpi-top">
              <MessageCircleHeart size={15} />
              <span>网络流行语 / 行话</span>
            </div>
            <strong>{slangs.length}</strong>
            <small>字幕附释义与例句，不硬替换原文</small>
          </button>
        </div>

        <div className="glossary-tab-body">
          {tab === "asr" && (
            <div className="glossary-pane">
              <div className="wb-section-card">
                <div className="glossary-add-grid asr">
                  <div className="glossary-field">
                    <label className="field-label" htmlFor="asr-wrong">易听错写法（逗号隔开）</label>
                    <input
                      id="asr-wrong"
                      type="text"
                      placeholder="例如：보보니, 博博尼, 波波尼"
                      value={wrongInput}
                      disabled={busy}
                      onChange={(e) => setWrongInput(e.target.value)}
                    />
                  </div>
                  <div className="glossary-field">
                    <label className="field-label" htmlFor="asr-correct">正确人名 / 品牌写法</label>
                    <input
                      id="asr-correct"
                      type="text"
                      placeholder="例如：Boboni"
                      value={correctInput}
                      disabled={busy}
                      onChange={(e) => setCorrectInput(e.target.value)}
                    />
                  </div>
                  <div className="glossary-field">
                    <label className="field-label" htmlFor="asr-note">备注身份（可选）</label>
                    <div className="wb-add-row">
                      <input
                        id="asr-note"
                        type="text"
                        placeholder="如：我方主品牌名"
                        value={asrNote}
                        disabled={busy}
                        onChange={(e) => setAsrNote(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            addAsrFix();
                          }
                        }}
                      />
                      <button type="button" className="glossary-add-btn" disabled={busy || !correctInput.trim()} onClick={addAsrFix}>
                        <Plus size={14} />
                        <span>添加</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="glossary-entry-list">
                {asrFixes.length === 0 ? (
                  <p className="glossary-empty-hint">暂无听错纠偏词条。可手动添加，或点击右上角「导入 .md 文档」批量导入。</p>
                ) : (
                  asrFixes.map((item) => (
                    <div key={item.id} className="glossary-row-card">
                      <div className="glossary-row-main">
                        <span className="v-tag verified">识别纠偏</span>
                        {item.wrongVariants.length > 0 && (
                          <>
                            <span className="glossary-wrong">{item.wrongVariants.join(" / ")}</span>
                            <ArrowRight size={12} />
                          </>
                        )}
                        <strong>{item.correctForm}</strong>
                        {item.note && <span className="glossary-note">· {item.note}</span>}
                      </div>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`删除 ${item.correctForm}`}
                        disabled={busy}
                        onClick={() => setAsrFixes((prev) => prev.filter((x) => x.id !== item.id))}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === "translation" && (
            <div className="glossary-pane">
              <div className="wb-section-card">
                <div className="glossary-add-grid tr">
                  <div className="glossary-field">
                    <label className="field-label" htmlFor="tr-kind">类型</label>
                    <select
                      id="tr-kind"
                      value={trKind}
                      disabled={busy}
                      onChange={(e) => setTrKind(e.target.value as "person" | "brand" | "term")}
                    >
                      <option value="brand">品牌 / 平台</option>
                      <option value="person">人名 / 称谓</option>
                      <option value="term">固定专业术语</option>
                    </select>
                  </div>
                  <div className="glossary-field">
                    <label className="field-label" htmlFor="tr-source">原文词条</label>
                    <input
                      id="tr-source"
                      type="text"
                      placeholder="例如：올리브영 / 식약처"
                      value={trSource}
                      disabled={busy}
                      onChange={(e) => setTrSource(e.target.value)}
                    />
                  </div>
                  <div className="glossary-field">
                    <label className="field-label" htmlFor="tr-target">指定译法</label>
                    <div className="wb-add-row">
                      <input
                        id="tr-target"
                        type="text"
                        placeholder="例如：Olive Young / 韩国食药处"
                        value={trTarget}
                        disabled={busy}
                        onChange={(e) => setTrTarget(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            addTranslation();
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="glossary-add-btn"
                        disabled={busy || !trSource.trim() || !trTarget.trim()}
                        onClick={addTranslation}
                      >
                        <Plus size={14} />
                        <span>添加</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="glossary-entry-list">
                {translations.length === 0 ? (
                  <p className="glossary-empty-hint">暂无固定译法词条。可手动添加，或点击「导入 .md 文档」读取表格 / `原词 → 译法` 列表。</p>
                ) : (
                  translations.map((item) => (
                    <div key={item.id} className="glossary-row-card">
                      <div className="glossary-row-main">
                        <span className="v-tag policy">
                          {item.kind === "person" ? "人名" : item.kind === "brand" ? "品牌" : "术语"}
                        </span>
                        <strong>{item.source}</strong>
                        <ArrowRight size={12} />
                        <strong className="glossary-target">{item.target}</strong>
                      </div>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`删除 ${item.source}`}
                        disabled={busy}
                        onClick={() => setTranslations((prev) => prev.filter((x) => x.id !== item.id))}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === "slang" && (
            <div className="glossary-pane">
              <div className="wb-section-card">
                <div className="glossary-presets-bar">
                  <span><Sparkles size={12} /> 常用中韩会议热词一键添加：</span>
                  {SLANG_PRESETS.map((preset) => (
                    <button
                      key={preset.term}
                      type="button"
                      className="v-tag needs-confirm clickable"
                      disabled={busy || slangs.some((s) => s.term === preset.term)}
                      onClick={() => addSlang(preset)}
                    >
                      + {preset.term}
                    </button>
                  ))}
                </div>
                <div className="glossary-add-grid slang">
                  <div className="glossary-field">
                    <label className="field-label" htmlFor="slang-term">网络流行语 / 行话缩写</label>
                    <input
                      id="slang-term"
                      type="text"
                      placeholder="例如：내돈내산"
                      value={slangTerm}
                      disabled={busy}
                      onChange={(e) => setSlangTerm(e.target.value)}
                    />
                  </div>
                  <div className="glossary-field">
                    <label className="field-label" htmlFor="slang-def">真实语境释义</label>
                    <input
                      id="slang-def"
                      type="text"
                      placeholder="解释实际意思，供字幕旁提示和 AI 理解语境"
                      value={slangDef}
                      disabled={busy}
                      onChange={(e) => setSlangDef(e.target.value)}
                    />
                  </div>
                  <div className="glossary-field full">
                    <label className="field-label" htmlFor="slang-ex">例句（可选）</label>
                    <div className="wb-add-row">
                      <input
                        id="slang-ex"
                        type="text"
                        placeholder="例如：이건 협찬 아니고 진짜 내돈내산 후기예요."
                        value={slangEx}
                        disabled={busy}
                        onChange={(e) => setSlangEx(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            addSlang();
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="glossary-add-btn"
                        disabled={busy || !slangTerm.trim() || !slangDef.trim()}
                        onClick={() => addSlang()}
                      >
                        <Plus size={14} />
                        <span>添加</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="glossary-entry-list">
                {slangs.length === 0 ? (
                  <p className="glossary-empty-hint">暂无流行语词条。流行语不会生硬替换译文，而是在字幕出现该词时自动浮现释义与例句。</p>
                ) : (
                  slangs.map((item) => (
                    <div key={item.id} className="glossary-row-card slang-card">
                      <div className="glossary-slang-content">
                        <div className="glossary-row-main">
                          <span className="v-tag price">流行语</span>
                          <strong>{item.term}</strong>
                          <span>— {item.definition}</span>
                        </div>
                        {item.example && <small className="glossary-example">例句：{item.example}</small>}
                      </div>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`删除 ${item.term}`}
                        disabled={busy}
                        onClick={() => setSlangs((prev) => prev.filter((x) => x.id !== item.id))}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {busy && <p className="modal-note">正在实时收音中，请先暂停翻译后再保存词库变更。</p>}
        {error && <p role="alert" className="form-error">{error}</p>}

        <div className="modal-actions">
          <button type="button" onClick={onClose}>取消</button>
          <button type="button" className="primary" disabled={busy || saving} onClick={() => void handleSave()}>
            <Check size={15} />
            <span>{saving ? "正在保存…" : "保存词库"}</span>
          </button>
        </div>
      </section>
    </div>
  );
}
