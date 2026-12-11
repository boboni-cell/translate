export type MeetingTurn = { id: string; original: string; timestamp: number; final: boolean; translation?: string; sourceLanguage?: string; targetLanguage?: string; speaker?: string; asrFixed?: string[] };

export function isQuestion(text: string) {
  const latest = text.trim().split(/[。！!\n]+/).filter((part) => part.trim()).at(-1)?.trim() ?? "";
  if (/^(?:你好|您好|喂|在吗|好吗|对吗|可以吗|好不好|안녕하세요|안녕하십니까|들리시나요|맞죠|그렇죠|okay|ok|right|hello|hi|can you hear me)[?？.。\s]*$/i.test(latest))
    return false;
  return /[?？]$|(?:吗|呢)[。.]?$|^(?:请问|能否|可否|是否|为什么|怎么|如何|请.{0,15}(?:说明|解释))|(?:是怎么|是如何|是什么|有多少|可以.{0,20}(?:吗|么))[。.]?$|(?:까요|나요|인가요|습니까|니)[.。]?$|(?:설명해|말씀해)\s*(?:주세요|줘)[.。]?$|^(?:(?:and|so)\s+)?(?:who|what|when|where|why|how|could you|can you|would you|please explain)\b/i.test(latest);
}

export function turnText(turn: MeetingTurn) {
  const time = new Date(turn.timestamp).toLocaleTimeString("zh-CN", { hour12: false });
  return `[${time}]${turn.final ? "" : " [未定稿]"} ${turn.original}${turn.translation ? `\n译文：${turn.translation}` : ""}`;
}
