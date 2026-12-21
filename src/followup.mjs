const ttl = 48 * 60 * 60 * 1000;
function time(value) {
  const n = Number(value);
  return Number.isFinite(n) ? (n < 1e12 ? n * 1000 : n) : 0;
}
// Queue membership is separate from live status. A read receipt is never an answer.
export function queue(s, now = Date.now()) {
  if (s.status !== "idle") return s.status;
  if (!s.turn || s.turn.at <= now - ttl || s.turn.at > now) return "idle";
  return s.turn.role === "assistant" ? "waiting" : "busy";
}
function classify(rows) {
  // The latest page is still in chronological order. Ignore system bookkeeping.
  for (let i = rows.length - 1; i >= 0; i--) {
    const m = rows[i];
    if (!m || m.role === "system" || m.row_kind === "handoff") continue;
    if (
      !["assistant", "user"].includes(m.role) ||
      m.display_kind === "failed_turn" ||
      m.tool_calls?.length ||
      m.tool_call_id
    )
      return null;
    if (
      m.role === "assistant" &&
      !(typeof m.text === "string" && m.text.trim())
    )
      return null;
    const at = time(m.timestamp);
    return at ? { role: m.role, at } : null;
  }
  return null;
}
export function tracker() {
  const caches = new Map();
  return async function attach(
    profile,
    rows,
    sessions,
    read,
    now = Date.now(),
  ) {
    const previous = caches.get(profile),
      next = new Map();
    caches.set(profile, next);
    let cursor = 0;
    async function worker() {
      while (cursor < rows.length) {
        const i = cursor++,
          row = rows[i],
          s = sessions[i];
        if (
          s.status !== "idle" ||
          !["local", "desktop", "web", "cli", "tui"].includes(row.source) ||
          time(row.last_active || row.started_at) <= now - ttl
        )
          continue;
        const revision = JSON.stringify([
          row.last_active,
          row.transcript_revision,
          row.message_count,
          row.rewind_count,
        ]);
        let entry = previous?.get(row.id);
        if (!entry || entry.revision !== revision) {
          try {
            const page = await read(row.id);
            if (page?.session_id !== row.id || !Array.isArray(page.rows))
              continue;
            entry = { revision, turn: classify(page.rows) };
          } catch {
            continue;
          }
        }
        next.set(row.id, entry);
        if (entry.turn) s.turn = entry.turn;
      }
    }
    await Promise.all([worker(), worker()]);
  };
}
