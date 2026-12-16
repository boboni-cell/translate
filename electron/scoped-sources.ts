import type { ScopedSourceEntry } from "./types.js";

/**
 * 品牌方会议模式的默认来源列表（用户可在会前简报里增删，保存在设置中）。
 * 匹配时取最长（最具体）的域名，所以 pgy.xiaohongshu.com 会算「蒲公英 · 官方依据」，
 * 而普通 xiaohongshu.com 笔记算「小红书 · 市场口碑」。
 */
export const DEFAULT_SCOPED_SOURCES: ScopedSourceEntry[] = [
  { label: "小红书", domain: "xiaohongshu.com", role: "community" },
  { label: "小红书", domain: "xhslink.com", role: "community" },
  { label: "蒲公英", domain: "pgy.xiaohongshu.com", role: "official" },
  { label: "聚光", domain: "ad.xiaohongshu.com", role: "official" },
  { label: "小红书规则", domain: "creator.xiaohongshu.com", role: "official" },
  { label: "小红书规则", domain: "ark.xiaohongshu.com", role: "official" },
  { label: "Naver", domain: "naver.com", role: "official" },
  { label: "Naver 博客", domain: "blog.naver.com", role: "community" },
  { label: "Naver 博客", domain: "post.naver.com", role: "community" },
  { label: "Naver 社区", domain: "cafe.naver.com", role: "community" },
  { label: "Naver 知识iN", domain: "kin.naver.com", role: "community" },
  { label: "天猫", domain: "tmall.com", role: "official" },
  { label: "天猫", domain: "tmall.hk", role: "official" },
  { label: "淘宝", domain: "taobao.com", role: "official" },
  { label: "灰豚", domain: "huitun.com", role: "official" },
  { label: "抖音", domain: "douyin.com", role: "community" },
  { label: "抖音规则", domain: "open.douyin.com", role: "official" },
  { label: "抖店规则", domain: "jinritemai.com", role: "official" },
  { label: "巨量引擎", domain: "oceanengine.com", role: "official" },
  { label: "TikTok", domain: "tiktok.com", role: "community" },
  { label: "TikTok 官方", domain: "support.tiktok.com", role: "official" },
  { label: "TikTok 官方", domain: "ads.tiktok.com", role: "official" },
  { label: "TikTok 官方", domain: "newsroom.tiktok.com", role: "official" },
  { label: "TikTok 官方", domain: "seller.tiktok.com", role: "official" },
];
