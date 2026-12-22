// Only live, blocked turns. The 48-hour reminder queue is independent.
export const needsInput = (status) =>
  status === "waiting" || status === "needs-input";
export function requests(people) {
  return people
    .flatMap((p) =>
      p.failed
        ? []
        : p.sessions.filter((s) => needsInput(s.status)).map((s) => ({ p, s })),
    )
    .sort((a, b) => b.s.updated - a.s.updated);
}
export function nextRequest(rows, profile, focus) {
  if (!rows.length) return;
  const index = rows.findIndex(
    ({ p, s }) => p.name === profile && s.id === focus,
  );
  return rows[(index + 1) % rows.length];
}
export async function checkWaiting(api, people) {
  const active = people.filter(
    (p) =>
      !p.failed &&
      p.sessions.some((s) => s.status === "busy" || needsInput(s.status)),
  );
  const changes = await Promise.all(
    active.map(async (p) => {
      try {
        const ids = new Set(await api.waiting(p.name));
        const known = p.sessions.filter((s) => needsInput(s.status));
        return ids.size !== known.length || known.some((s) => !ids.has(s.id));
      } catch {
        return false;
      } // authoritative snapshot still retries on the slow poll
    }),
  );
  return changes.some(Boolean);
}
