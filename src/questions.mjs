// Retain identifiers only. A question may arrive before the next active_list snapshot.
export function questions(ctx, atom, host) {
  const pending = atom([]);
  function clear() {
    pending.set([]);
  }
  function handle({
    type,
    session_id: id,
    payload: p,
    profile,
    connectionId,
    replayed,
  }) {
    if (
      replayed ||
      host.state.connectionId.get() !== "local" ||
      (connectionId && connectionId !== "local") ||
      !id
    )
      return;
    const tool = type.startsWith("tool.");
    if (tool && p?.name !== "clarify") return;
    const kind = tool ? "clarify" : type.split(".")[0];
    const token = tool ? p.tool_id : (p?.prompt_id ?? p?.request_id);
    const same = (q) =>
      q.id === id && (!q.profile || !profile || q.profile === profile);
    let next = pending.get();
    if (type.endsWith(".request") || type === "tool.start") {
      next = next.filter(
        (q) =>
          !(
            same(q) &&
            q.kind === kind &&
            (q.token === token || q.tool !== tool)
          ),
      );
      next = [...next, { id, profile, kind, token, tool }];
    } else if (type === "turn.completed" || type === "message.complete")
      next = next.filter((q) => !same(q));
    else
      next = next.filter(
        (q) =>
          !same(q) ||
          q.kind !== kind ||
          (!tool && !q.tool && token && q.token && token !== q.token),
      );
    if (
      next.length !== pending.get().length ||
      next.at(-1) !== pending.get().at(-1)
    )
      pending.set(next);
  }
  for (const name of [
    "clarify.request",
    "clarify.settled",
    "clarify.resolved",
    "approval.request",
    "approval.settled",
    "approval.resolved",
    "tool.start",
    "tool.complete",
    "message.complete",
    "turn.completed",
  ])
    ctx.onEvent(name, handle);
  ctx.onEvent("gateway.reconnecting", clear);
  ctx.onDispose(host.state.connectionId.listen(clear));
  return pending;
}
export function asked(events, name, s, focus) {
  return events.some(
    (q) =>
      (!q.profile || q.profile === name) &&
      (s.runtimeId === q.id ||
        (!s.runtimeId && q.profile === name && s.id === q.id) ||
        (!s.runtimeId &&
          q.id === focus.runtime &&
          name === focus.profile &&
          s.id === focus.id)),
  );
}
