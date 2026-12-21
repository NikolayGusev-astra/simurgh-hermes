export const key = (...parts) => JSON.stringify(parts);
export const rank = { waiting: 4, error: 3, busy: 2, idle: 1 };
export function destination(data, previous) {
  const items = data?.sessions || [];
  return items.find((s) => s.id === previous) || items[0];
}
export function activity(items) {
  return items.reduce(
    (x, s) => (rank[s.status] > rank[x] ? s.status : x),
    "idle",
  );
}
// SDK timestamps describe message activity, not the last click in the sidebar.
function stamp(row) {
  const n = Number(row?.updated);
  return Number.isFinite(n) && n > 0 ? n : 0;
}
export function recentProfiles(rows) {
  return rows
    .map((p, slot) => ({
      ...p,
      slot,
      sessions: [...p.sessions].sort((a, b) => stamp(b) - stamp(a)),
    }))
    .sort((a, b) => stamp(b.sessions[0]) - stamp(a.sessions[0]));
}
export function recentSessions(people) {
  return people
    .flatMap((p) => p.sessions.map((s) => ({ p, s })))
    .sort((a, b) => stamp(b.s) - stamp(a.s));
}
export function buckets(data, none, service = "Service sessions") {
  const all = new Map(
    data.projects.map((p) => [String(p.id), { ...p, items: [] }]),
  );
  all.set(null, { id: null, name: none, items: [] });
  for (const row of data.sessions) {
    if (row.service) {
      const serviceId = ":simurgh:tool";
      if (!all.has(serviceId)) all.set(serviceId, { id: serviceId, name: service, unknown: true, items: [] });
      all.get(serviceId).items.push(row);
      continue;
    }
    const id = row.projectId == null ? null : String(row.projectId);
    if (!all.has(id)) all.set(id, { id, name: id, items: [], unknown: true });
    all.get(id).items.push(row);
  }
  return [...all.values()].sort(
    (a, b) => stamp(b.items[0]) - stamp(a.items[0]),
  );
}
export function locale(choice, hermes, system) {
  for (const v of [choice, hermes, system]) {
    const k = String(v).split(/[-_]/)[0].toLowerCase();
    if (["ru", "en", "ar", "fa"].includes(k)) return k;
  }
  return "en";
}
export const feathers = [
  "M186 146 12 28 72 117 164 161Z",
  "M161 165 66 125 112 177 155 180Z",
  "M150 185 103 181 131 203 161 191Z",
  "M176 145 82 44 175 96 195 140Z",
  "M184 99 135 40 202 86 205 128Z",
  "M191 148 169 169 211 205 218 175Z",
  "M165 172 149 224 188 195Z",
  "M169 219 187 198 201 213 157 256Z",
  "M205 211 178 252 211 233 218 218Z",
  "M216 169 188 134 216 110Z",
  "M218 185 195 198 216 222Z",
  "M217 226 185 260 215 250Z",
  "M216 255 189 277 218 315Z",
  "M217 100 201 72 218 45Z",
  "M215 79 183 48 198 81Z",
];
