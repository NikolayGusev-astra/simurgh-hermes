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
import { queue } from "./followup.mjs";
export const monitor = (s) => queue(s) === "busy" || needsInput(s.status);
export async function checkWaiting(api, people) {
  const active = people.filter((p) => !p.failed && p.sessions.some(monitor));
  const changes = await Promise.all(
    active.map(async (p) => {
      try {
        const states = await api.liveStates(p.name);
        // A worker can become idle without an intermediate input request.
        // Scheduler-owned jobs need not appear in the interactive live list.
        return p.sessions.some((s) => {
          const actual = states.get(s.id);
          if (actual) return actual !== s.status;
          return needsInput(s.status) || (queue(s) === "busy" && !s.service);
        });
      } catch {
        return false;
      } // authoritative snapshot still retries on the slow poll
    }),
  );
  return changes.some(Boolean);
}
