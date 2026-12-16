import React, { useState } from "react";
import {
  BookMarked,
  Check,
  FolderOpen,
  Globe,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Target,
  X,
} from "lucide-react";
import type {
  DesktopAPI,
  MeetingBrief,
  ScopedSourceEntry,
  SettingsStatus,
  WorkIndexStatus,
} from "../electron/types";
import { microphoneError } from "./audio";
import { DEFAULT_SCOPED_SOURCES } from "../electron/scoped-sources";

function splitDomains(text: string): string[] {
  return [...new Set(text.split(/[\s,，、;；]+/).map((item) => item.trim()).filter(Boolean))].slice(0, 5);
}

export function MeetingBriefModal({
  api,
  brief,
  folder,
  workIndex,
  scopedSources,
  onClose,
  onSaveBrief,
  onSettingsUpdated,
  onImportTermsToGlossary,
}: {
  api?: DesktopAPI;
  brief: MeetingBrief;
  folder?: string;
  workIndex?: WorkIndexStatus;
  scopedSources?: ScopedSourceEntry[];
  onClose: () => void;
  onSaveBrief: (next: MeetingBrief) => Promise<void>;
  onSettingsUpdated: (next: SettingsStatus) => void;
  onImportTermsToGlossary: (terms: string[]) => Promise<void>;
}) {
  const [topic, setTopic] = useState(brief.topic);
  const [focusPoints, setFocusPoints] = useState<string[]>(brief.focusPoints);
  const [newFocus, setNewFocus] = useState("");
  const [extractedTerms, setExtractedTerms] = useState<string[]>(brief.extractedTerms);
  const [ourEntity, setOurEntity] = useState(brief.ourEntity);
  const [ourBoundary, setOurBoundary] = useState(brief.ourBoundary);
  const [autoVerify, setAutoVerify] = useState(brief.autoVerify);
  const [brandMode, setBrandMode] = useState(brief.sourceMode === "brand");
  const [brandName, setBrandName] = useState(brief.brandName ?? "");
  const [brandDomainsText, setBrandDomainsText] = useState((brief.brandDomains ?? []).join(", "));
  const [findingSite, setFindingSite] = useState(false);
  const [siteNote, setSiteNote] = useState("");
  const [sources, setSources] = useState<ScopedSourceEntry[]>(() => (scopedSources?.length ? scopedSources : DEFAULT_SCOPED_SOURCES).map((entry) => ({ ...entry })));
  const [sourcesDirty, setSourcesDirty] = useState(false);
  const [selectingFolder, setSelectingFolder] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [importedTerms, setImportedTerms] = useState(false);
  const [error, setError] = useState("");

  const activeFolder = folder || brief.folder;
  const indexReady = !!activeFolder && (!workIndex || workIndex.state === "ready");

  async function chooseProjectFolder() {
    if (!api || selectingFolder) return;
    setSelectingFolder(true);
    setError("");
    try {
      const nextSettings = await api.chooseWorkSource();
      onSettingsUpdated(nextSettings);
    } catch (err) {
      setError(microphoneError(err));
    } finally {
      setSelectingFolder(false);
    }
  }

  async function prefillFromFolder() {
    if (!api?.extractMeetingBrief || extracting) return;
    setExtracting(true);
    setError("");
    try {
      const extracted = await api.extractMeetingBrief();
      setTopic(extracted.topic);
      setFocusPoints(extracted.focusPoints);
      setExtractedTerms(extracted.extractedTerms);
      if (extracted.ourEntity && !ourEntity.trim()) setOurEntity(extracted.ourEntity);
      if (extracted.ourBoundary && !ourBoundary.trim()) setOurBoundary(extracted.ourBoundary);
      if (extracted.brandName && !brandName.trim()) setBrandName(extracted.brandName);
      if (extracted.brandDomains?.length && !brandDomainsText.trim()) setBrandDomainsText(extracted.brandDomains.join(", "));
      setAutoVerify(true);
      setImportedTerms(false);
    } catch (err) {
      setError(microphoneError(err));
    } finally {
      setExtracting(false);
    }
  }

  function addFocusPoint() {
    const val = newFocus.trim();
    if (!val || focusPoints.includes(val)) return;
    setFocusPoints((prev) => [...prev, val].slice(0, 10));
    setNewFocus("");
  }

  async function findOfficialSite() {
    if (!api?.findBrandOfficialSites || !brandName.trim() || findingSite) return;
    setFindingSite(true);
    setSiteNote("");
    try {
      const found = await api.findBrandOfficialSites(brandName.trim());
      if (found.length) {
        setBrandDomainsText(found.join(", "));
        setSiteNote("已按品牌名搜索并结合项目文件夹找到官网，请确认是否正确。");
      } else {
        setSiteNote("没找到能确定的官网，请手动填写。");
      }
    } catch (err) {
      setSiteNote(microphoneError(err));
    } finally {
      setFindingSite(false);
    }
  }

  function updateSource(index: number, patch: Partial<ScopedSourceEntry>) {
    setSources((prev) => prev.map((entry, i) => i === index ? { ...entry, ...patch } : entry));
    setSourcesDirty(true);
  }

  async function handleConfirm(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      if (sourcesDirty && api?.saveScopedSources) {
        const cleaned = sources.filter((entry) => entry.domain.trim());
        onSettingsUpdated(await api.saveScopedSources(cleaned));
        setSourcesDirty(false);
      }
      await onSaveBrief({
        folder: activeFolder,
        topic: topic.trim(),
        focusPoints,
        extractedTerms,
        ourEntity: ourEntity.trim(),
        ourBoundary: ourBoundary.trim(),
        confirmed: true,
        autoVerify,
        sourceMode: brandMode ? "brand" : "open",
        brandName: brandName.trim(),
        brandDomains: splitDomains(brandDomainsText),
        updatedAt: Date.now(),
      });
      onClose();
    } catch (err) {
      setError(microphoneError(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop">
      <section
        className="modal brief-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="brief-modal-title"
      >
        <button
          className="modal-close icon-button"
          aria-label="关闭会前简报"
          onClick={onClose}
        >
          <X size={19} />
        </button>

        <div className="wb-modal-head">
          <div className="wb-head-badge mint">
            <Target size={18} />
          </div>
          <div>
            <div className="eyebrow">PRE-MEETING BRIEF · 会前准备</div>
            <h2 id="brief-modal-title">项目文件夹与自动查证简报</h2>
            <p>从项目资料预填本场会议主题、重点与术语，并确认我方职责边界，精准控制自动联网查证。</p>
          </div>
        </div>

        <form className="brief-form" onSubmit={(e) => void handleConfirm(e)}>
          <div className="wb-section-card">
            <div className="wb-section-top">
              <div>
                <strong>1. 关联项目文件夹</strong>
                <span>
                  {!activeFolder
                    ? "选择本场会议对应的资料夹，自动提炼议题与术语"
                    : workIndex?.state === "indexing"
                      ? `正在建立本地资料索引 (${workIndex.done}/${workIndex.total})…`
                      : `已连接：${activeFolder}`}
                </span>
              </div>
              <div className="wb-inline-actions">
                <button
                  type="button"
                  className="tool-btn"
                  disabled={!api || selectingFolder}
                  onClick={() => void chooseProjectFolder()}
                >
                  <FolderOpen size={13} />
                  <span>{activeFolder ? "更换文件夹" : "选择项目文件夹"}</span>
                </button>
                <button
                  type="button"
                  className="ai-assist-button"
                  disabled={!api?.extractMeetingBrief || !indexReady || extracting}
                  onClick={() => void prefillFromFolder()}
                >
                  <Sparkles size={13} />
                  <span>{extracting ? "正在提炼…" : "从资料预填简报"}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="wb-section-card">
            <label className="field-label" htmlFor="brief-topic">
              2. 本场会议主题
            </label>
            <input
              id="brief-topic"
              type="text"
              maxLength={160}
              placeholder="例如：韩国美妆跨境入驻、食药处通关与首单报价对齐"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
            />

            <label className="field-label" htmlFor="brief-focus-input">
              关注重点（自动查证仅针对与主题/重点相关的新问题）
            </label>
            <div className="wb-chip-list">
              {focusPoints.map((point) => (
                <span key={point} className="wb-editable-chip">
                  <span>{point}</span>
                  <button
                    type="button"
                    aria-label={`移除重点 ${point}`}
                    onClick={() => setFocusPoints((prev) => prev.filter((p) => p !== point))}
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
              {focusPoints.length === 0 && (
                <span className="wb-chip-empty">暂未添加重点，可从项目文件夹提取或手动添加</span>
              )}
            </div>
            <div className="wb-add-row">
              <input
                id="brief-focus-input"
                type="text"
                maxLength={80}
                placeholder="输入关注点（如：KC认证周期、阶梯批发价含税条件）按回车添加"
                value={newFocus}
                onChange={(e) => setNewFocus(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    addFocusPoint();
                  }
                }}
              />
              <button type="button" className="tool-btn" onClick={addFocusPoint} disabled={!newFocus.trim()}>
                <Plus size={13} />
                <span>添加</span>
              </button>
            </div>

            {extractedTerms.length > 0 && (
              <div className="wb-extracted-terms">
                <div className="wb-extracted-head">
                  <span>
                    <BookMarked size={13} /> 从文件夹识别到 {extractedTerms.length} 个术语
                  </span>
                  <button
                    type="button"
                    className="tool-btn"
                    disabled={importedTerms}
                    onClick={async () => {
                      await onImportTermsToGlossary(extractedTerms);
                      setImportedTerms(true);
                    }}
                  >
                    {importedTerms ? <><Check size={12} /> 已并入词库</> : "一键并入词库"}
                  </button>
                </div>
                <div className="wb-chip-list">
                  {extractedTerms.map((term) => (
                    <span key={term} className="v-tag knowledge">{term}</span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="wb-section-card stance-card">
            <div className="wb-stance-title">
              <ShieldCheck size={16} />
              <strong>3. 确认我方身份与职责边界（查证建议立场锚点）</strong>
            </div>
            <div className="wb-two-col">
              <div>
                <label className="field-label" htmlFor="brief-our-entity">
                  我方是谁
                </label>
                <input
                  id="brief-our-entity"
                  type="text"
                  maxLength={120}
                  placeholder="例如：中方品牌方 / 国内供应链团队"
                  value={ourEntity}
                  onChange={(e) => setOurEntity(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="brief-our-boundary">
                  我方职责边界（负责什么 / 不承担什么）
                </label>
                <input
                  id="brief-our-boundary"
                  type="text"
                  maxLength={240}
                  placeholder="例如：负责FOB供货与素材，不承担韩国进口清关与本地税务"
                  value={ourBoundary}
                  onChange={(e) => setOurBoundary(e.target.value)}
                />
              </div>
            </div>
            <p className="wb-subtle-note">
              声纹不确定发言人时，字幕归属会标为「未确认」，不会盲猜是谁说的，但卡片的「对我方影响与建议」仍严格按此处确认的我方立场生成。
            </p>
          </div>

          <div className="wb-section-card brief-scope-card">
            <label className="wb-toggle-card">
              <input
                type="checkbox"
                checked={brandMode}
                onChange={(e) => setBrandMode(e.target.checked)}
              />
              <div className="wb-toggle-copy">
                <strong>4. 品牌方会议：查证只搜指定来源</strong>
                <span>
                  勾上后，查证只搜下方列表里的平台和品牌官网。政策法规问题另外放行政府网站；达人和用户内容只算「市场口碑」，不作为核实依据；查不到时卡片上可以一键扩大到全网。
                </span>
              </div>
            </label>

            {brandMode && (
              <div className="brief-scope-body">
                <div className="brief-scope-grid">
                  <div>
                    <label className="field-label" htmlFor="brief-brand-name">品牌名（中/韩文名 + 英文名更准）</label>
                    <div className="wb-add-row">
                      <input
                        id="brief-brand-name"
                        type="text"
                        maxLength={60}
                        placeholder="例如：메디킹덤 MEDIKINGDOM"
                        value={brandName}
                        onChange={(e) => setBrandName(e.target.value)}
                      />
                      <button
                        type="button"
                        className="ai-assist-button"
                        disabled={!api?.findBrandOfficialSites || !brandName.trim() || findingSite}
                        onClick={() => void findOfficialSite()}
                      >
                        <Globe size={13} />
                        <span>{findingSite ? "查找中…" : "自动找官网"}</span>
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="field-label" htmlFor="brief-brand-domains">品牌官网（可填多个，用逗号分开）</label>
                    <input
                      id="brief-brand-domains"
                      type="text"
                      maxLength={300}
                      placeholder="例如：medikingdom.co.kr"
                      value={brandDomainsText}
                      onChange={(e) => setBrandDomainsText(e.target.value)}
                    />
                  </div>
                </div>
                {siteNote && <p className="wb-subtle-note">{siteNote}</p>}

                <details className="brief-source-editor">
                  <summary>可搜索的平台（{sources.length}）· 可增删，所有品牌会共用</summary>
                  <p className="wb-subtle-note">
                    域名包含它的所有子域名；同一网站下更具体的域名优先，例如 pgy.xiaohongshu.com 算「蒲公英 · 官方依据」，其余小红书笔记算「市场口碑」。
                  </p>
                  <div className="brief-source-rows">
                    {sources.map((entry, index) => (
                      <div key={index} className="brief-source-row">
                        <input
                          type="text"
                          aria-label="来源名称"
                          maxLength={24}
                          placeholder="名称"
                          value={entry.label}
                          onChange={(e) => updateSource(index, { label: e.target.value })}
                        />
                        <input
                          type="text"
                          aria-label="域名"
                          maxLength={120}
                          placeholder="域名，例如 xiaohongshu.com"
                          value={entry.domain}
                          onChange={(e) => updateSource(index, { domain: e.target.value })}
                        />
                        <select
                          aria-label="来源类别"
                          value={entry.role}
                          onChange={(e) => updateSource(index, { role: e.target.value === "official" ? "official" : "community" })}
                        >
                          <option value="official">官方依据</option>
                          <option value="community">市场口碑</option>
                        </select>
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={`移除 ${entry.label || entry.domain}`}
                          onClick={() => {
                            setSources((prev) => prev.filter((_, i) => i !== index));
                            setSourcesDirty(true);
                          }}
                        >
                          <X size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="wb-inline-actions">
                    <button
                      type="button"
                      className="tool-btn"
                      onClick={() => {
                        setSources((prev) => [...prev, { label: "", domain: "", role: "community" }]);
                        setSourcesDirty(true);
                      }}
                    >
                      <Plus size={13} />
                      <span>添加平台</span>
                    </button>
                    <button
                      type="button"
                      className="tool-btn"
                      onClick={() => {
                        setSources(DEFAULT_SCOPED_SOURCES.map((entry) => ({ ...entry })));
                        setSourcesDirty(true);
                      }}
                    >
                      <RotateCcw size={13} />
                      <span>恢复默认</span>
                    </button>
                  </div>
                </details>
              </div>
            )}
          </div>

          <label className="wb-toggle-card">
            <input
              type="checkbox"
              checked={autoVerify}
              onChange={(e) => setAutoVerify(e.target.checked)}
            />
            <div className="wb-toggle-copy">
              <strong>开启轻闸门自动查证（非阻塞后台运行）</strong>
              <span>
                只自动核查与上述会议主题有关的新政策、新报价与关键知识；闲聊客套、内部排期与本场重复问题一律不查。联网仅发送脱敏短关键词，绝不发送文件夹原文或整场对话。
              </span>
            </div>
          </label>

          {error && <p role="alert" className="form-error">{error}</p>}

          <div className="modal-actions">
            <button type="button" onClick={onClose}>稍后再说</button>
            <button type="submit" className="primary" disabled={saving}>
              <Check size={15} />
              <span>{saving ? "保存中…" : "确认简报并应用"}</span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
