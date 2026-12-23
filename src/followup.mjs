const ttl = 48 * 60 * 60 * 1000;
function time(value) {
  const n = Number(value);
  return Number.isFinite(n) ? (n < 1e12 ? n * 1000 : n) : 0;
}
// Queue membership is separate from live status. A read receipt is never an answer.
export function queue(s, now = Date.now()) {
  if (s.status !== "idle") return s.status;
  if (!s.turn || dueAt(s) <= now || s.turn.at > now) return "idle";
  return s.turn.role === "assistant" ? "waiting" : "busy";
}
// Bridge the gap before the live worker takes a sent prompt. A user message
// alone is not evidence that an agent is still running hours later.
export function dueAt(s) {
  return s.turn && s.status === "idle"
    ? s.turn.at + (s.turn.role === "user" ? 60000 : ttl)
    : Infinity;
}
const markerKey = (profile, s) => JSON.stringify([profile, s.id]);
const same = (mark, turn) =>
  !!mark && mark.at === turn?.at && mark.id === turn?.id;
export function markReply(marks, profile, s, now = Date.now(), undo = false) {
  const next = Object.fromEntries(
    Object.entries(marks).filter(([, v]) => v?.at > now - ttl),
  );
  const k = markerKey(profile, s);
  if (undo) {
    if (same(next[k], s.turn)) delete next[k];
  } else if (s.status === "idle" && queue(s, now) === "waiting")
    next[k] = { at: s.turn.at, id: s.turn.id };
  return next;
}
export function projectQueue(s, profile, marks, now = Date.now()) {
  const state = queue(s, now);
  const dismissed =
    s.status === "idle" &&
    state === "waiting" &&
    same(marks[markerKey(profile, s)], s.turn);
  return {
    ...s,
    queue: dismissed ? "idle" : state,
    dismissed,
    unread: !dismissed && s.unread,
  };
}
export function classify(rows) {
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
    return at
      ? {
          role: m.role,
          at,
          id: m.row_id == null ? undefined : String(m.row_id),
        }
      : null;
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
          row.runtime_generation,
        ]);
        let entry = previous?.get(row.id);
        if (!entry || entry.revision !== revision || now >= entry.expires) {
          try {
            const page = await read(row.id);
            if (page?.session_id !== row.id || !Array.isArray(page.rows))
              continue;
            const turn = classify(page.rows);
            // The list and transcript come from different reads. Never pin an
            // older reply (possibly dismissed) to a newer list revision forever.
            const stale = !turn || time(row.last_active) > turn.at + 1;
            const retry =
              entry?.revision === revision ? (entry.retry || 0) + 1 : 0;
            const expires = stale
              ? now + Math.min(300000, 3000 * 2 ** Math.min(7, retry))
              : Infinity;
            entry = { revision, turn, expires, retry };
          } catch {
            continue;
          }
        }
        next.set(row.id, entry);
        if (
          entry.turn &&
          !(entry.turn.role === "user" && (row.ended_at || row.end_reason))
        )
          s.turn = entry.turn;
      }
    }
    await Promise.all([worker(), worker()]);
  };
}
