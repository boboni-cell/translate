export type SkinId = "mint-workbench" | "paper" | "retro-plain" | "cupid" | "lab-log" | "zine-doodle" | "y2k-light";

export type SkinDefinition = {
  id: SkinId;
  name: string;
  subtitle: string;
  swatch: [string, string, string];
  appearance: "light" | "dark";
};

export const skins: SkinDefinition[] = [
  {
    id: "mint-workbench",
    name: "清爽工作台",
    subtitle: "薄荷雾白卡片 · 柔和圆角标签与双语高可读排版",
    swatch: ["#eef6f2", "#ffffff", "#17795b"],
    appearance: "light",
  },
  {
    id: "paper",
    name: "纸墨极简",
    subtitle: "圆角温润纸感 · 现代极简阅读",
    swatch: ["#f4f3ef", "#ffffff", "#1c1b18"],
    appearance: "light",
  },
  {
    id: "retro-plain",
    name: "复古素雅",
    subtitle: "经典窗格 · 亮色素墨配色",
    swatch: ["#ecebe6", "#ffffff", "#2c2c2a"],
    appearance: "light",
  },
  {
    id: "cupid",
    name: "丘比特粉",
    subtitle: "草莓奶昔像素窗格 · 蝴蝶结与爱心",
    swatch: ["#f8dce3", "#fff8fa", "#6b3b4e"],
    appearance: "light",
  },
  {
    id: "lab-log",
    name: "研究手账",
    subtitle: "抹茶绿夹板手账 · 便签纸与红印章",
    swatch: ["#a7cf6a", "#fffef9", "#e95f56"],
    appearance: "light",
  },
  {
    id: "zine-doodle",
    name: "手绘小怪",
    subtitle: "粗黑描边纸媒窗格 · 暖灰与朱红",
    swatch: ["#c4c0b6", "#faf5ea", "#df3b24"],
    appearance: "light",
  },
  {
    id: "y2k-light",
    name: "复古亮彩",
    subtitle: "亮色千禧像素窗格 · 粉蓝撞色",
    swatch: ["#f3f0fc", "#6772e5", "#ff5ca8"],
    appearance: "light",
  },
];

const skinStorageKey = "translate.skin";

export function readSkin(): SkinId {
  try {
    const saved = localStorage.getItem(skinStorageKey);
    if (skins.some((item) => item.id === saved)) return saved as SkinId;
  } catch {
    /* Fall back to the default skin when storage is unavailable. */
  }
  return "mint-workbench";
}

export function saveSkin(id: SkinId) {
  try {
    localStorage.setItem(skinStorageKey, id);
  } catch {
    /* Keep the active skin for the current session. */
  }
}

export function applySkin(id: SkinId) {
  const skin = skins.find((item) => item.id === id) ?? skins[0];
  document.documentElement.dataset.skin = skin.id;
  document.documentElement.dataset.appearance = skin.appearance;
}
