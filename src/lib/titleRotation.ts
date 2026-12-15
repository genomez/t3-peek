export function threadKey(t: { environmentId: string; threadId: string }) {
  return JSON.stringify([t.environmentId, t.threadId]);
}

// Keep the current pass and queue intact when updates reorder the snapshot.
export function rotationOrder(previous: string[], incoming: string[]) {
  const remaining = new Set(incoming);
  const next = previous.filter(key => remaining.delete(key));
  if (!remaining.size && next.length === previous.length) return previous;
  return [...next, ...remaining];
}
