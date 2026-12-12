export const agent = {
  id: "translate",
  name: "听译 · Translate",
  dir: "~/.config/translate-magpie",
  config: "~/.config/translate-magpie/connection.json",
  format: "json",
  model: "model",
  ua: ["translate-desktop", "magpie-translate"],
  notice: "在此为「听译 · Translate」选择现场建议与联网查证所用的语言模型或路由组（如 group/...）；断开连接后应用将自动恢复原模型设置。",
};

export function connect({ gateway, model }) {
  if (!model || !gateway?.v1) {
    throw new Error("缺少 Magpie 模型或本地网关地址。");
  }
  return {
    model,
    connection: {
      version: 1,
      baseURL: gateway.v1,
      apiKey: gateway.key ?? "",
    },
  };
}
