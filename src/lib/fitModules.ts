export const moreWidth = 38;

// Reserve the same minimum for every title so rotation cannot evict a control.
export function fitModules(keys: string[], widths: Record<string, number>, available: number,
  gap: number, pending: boolean) {
  const titleBudget = Math.min(160, Math.max(124, available - moreWidth - gap));
  const cost = (key: string) => (key === "now" ? titleBudget : widths[key] ?? Infinity) + gap;
  // RUN carries the amber attention cue when WAIT is disabled.
  const priority = pending && !keys.includes("wait")
    ? ["run", "now"]
    : pending ? ["wait", "now", "run"] : ["now", "run"];
  const ordered = [...new Set([...priority.filter(k => keys.includes(k)), ...keys])];
  let room = available + gap;
  if (ordered.reduce((sum, k) => sum + cost(k), 0) > room) room -= moreWidth + gap;
  const inline = new Set<string>();
  for (const key of ordered) {
    if (cost(key) <= room) {
      inline.add(key);
      room -= cost(key);
    }
  }
  return inline;
}
