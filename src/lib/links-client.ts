export function extractUrls(text: string): string[] {
  const m = text.match(/(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi) || [];
  return [...new Set(m.map((s) => s.replace(/[.,;!?]+$/, '')))];
}
