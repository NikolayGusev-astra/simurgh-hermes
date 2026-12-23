// Never retain payloads, raw shell lines, results or model text.
function describe({ name, args }) {
  let tool =
    typeof name === "string" && /^[\w.-]{1,90}$/.test(name) ? name : "tool";
  const a = args ?? {};
  if (
    tool === "tool_call" &&
    typeof a.calls?.[0]?.name === "string" &&
    /^[\w.-]{1,90}$/.test(a.calls[0].name)
  )
    tool = a.calls[0].name;
  let detail = "";
  if (tool === "terminal") {
    const [bin, sub] = String(a.command ?? "")
      .trim()
      .split(/\s+/, 2);
    if (
      /^(git|pytest|npm|pnpm|yarn|node|cargo|go|python3?|docker|make|curl|rg|ls|pwd|uv|bash|sh)$/.test(
        bin,
      )
    ) {
      detail = bin;
      if (
        /^(test|run|build|status|log|diff|show|branch|check|install|compose|lint|version)$/.test(
          sub,
        ) ||
        /^(tests?|src)\/[\w./-]+\.(py|m?js|tsx?|jsx|go|rs)$/.test(sub)
      )
        detail += " " + sub;
    }
  } else if (
    ["read_file", "write_file", "patch", "search_files"].includes(tool)
  ) {
    detail = String(a.path ?? "")
      .split(/[\\/]/)
      .pop()
      .replace(/[\p{C}]/gu, "")
      .slice(0, 72);
  } else if (tool === "skill_view")
    detail = String(a.name ?? "").match(/^[\w-]{1,64}$/)?.[0] ?? "";
  else if (tool.startsWith("mcp__jira__"))
    detail =
      String(a.issue_key ?? a.calls?.[0]?.arguments?.issue_key ?? "").match(
        /^[A-Z]+-\d+$/,
      )?.[0] ?? "";
  return { tool, detail };
}
export const quiet = (entry, now) => now - entry.last >= 180000;
export const types = [
  "gateway.reconnecting",
  "gateway.ready",
  "message.start",
  "message.complete",
  "turn.completed",
  "tool.start",
  "tool.progress",
  "tool.complete",
  "message.delta",
  "reasoning.delta",
  "tool.generating",
];
export function createLog() {
  const sessions = new Map(),
    listeners = new Set();
  function notify() {
    for (const fn of listeners) fn();
  }
  function clear() {
    sessions.clear();
    notify();
  }
  function push(
    { type, session_id: runtime, profile, connectionId, replayed, payload: p },
    now = Date.now(),
  ) {
    if (replayed || (connectionId != null && connectionId !== "local")) return;
    if (type.startsWith("gateway.")) return clear();
    if (!runtime) return;
    const id = JSON.stringify([profile, runtime]);
    const prev = sessions.get(id);
    let calls = prev?.calls ?? [],
      phase = prev?.phase ?? "working";
    if (
      type === "message.complete" ||
      type === "turn.completed" ||
      type === "message.start"
    ) {
      phase = type === "message.start" ? "working" : "idle";
      calls = calls.map((c) =>
        c.state === "running" ? { ...c, state: "interrupted", end: now } : c,
      );
    } else if (type.endsWith(".delta") || type === "tool.generating") {
      const next = type === "message.delta" ? "writing" : "working";
      if (phase === next && prev && now - prev.last < 1000) return;
      phase = next;
    } else {
      if (!p?.tool_id) return;
      const i = calls.findIndex((c) => c.id === p.tool_id);
      if (i >= 0 && calls[i].state !== "running") return;
      const c =
        i < 0
          ? {
              id: p.tool_id,
              ...describe(p),
              start: type === "tool.start" ? now : null,
              state: "running",
            }
          : { ...calls[i] };
      if (type === "tool.progress" && Number.isFinite(p.percent))
        c.percent = Math.max(0, Math.min(100, p.percent));
      if (type === "tool.complete") {
        const r = p.result;
        c.state =
          r?.error ||
          r?.success === false ||
          r?.isError === true ||
          (typeof r?.exit_code === "number" && r.exit_code !== 0)
            ? "failed"
            : "done";
        c.end = now;
        if (Number.isFinite(p.duration_s) && p.duration_s >= 0)
          c.start = now - p.duration_s * 1000;
      }
      phase = "working";
      calls = calls.slice();
      if (i < 0) calls.push(c);
      else calls[i] = c;
      const history = calls.filter((c) => c.state !== "running").slice(-10);
      calls = calls
        .filter((c) => c.state === "running" || history.includes(c))
        .slice(-64);
    }
    sessions.delete(id);
    sessions.set(id, { calls, phase, last: now });
    if (sessions.size > 200) sessions.delete(sessions.keys().next().value);
    notify();
  }
  return {
    push,
    clear,
    get: (runtime, profile) =>
      sessions.get(JSON.stringify([profile, runtime])) ??
      sessions.get(JSON.stringify([null, runtime])),
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
