// Local display names only; route, storage and session references use the ID.
const names = new Map([
  ["reviewer", "Разработка"],
  ["infra", "Инфраструктура"],
  ["writer", "Редакция"],
]);
export const profileLabel = (id) => names.get(id) ?? id;

// Use the stored ID, never the transient runtime or lineage ID.
export function sessionText(profile, id, link = false) {
  if (!link) return id;
  const value = `${profile}/${id}`;
  if (/[\s,.;:!?)\]}]$|\s/u.test(value)) {
    const quote = ['"', "'", "`"].find((q) => !value.includes(q));
    if (!quote || /[\r\n]/.test(value))
      throw new Error("Unsupported reference");
    return `@session:${quote}${value}${quote}`;
  }
  return `@session:${value}`;
}
export function matchesSession(profile, s, folder, query) {
  const q = query.trim();
  if (q.startsWith("@session:")) {
    let ref = q.slice(9);
    if (['"', "'", "`"].includes(ref[0]) && ref.at(-1) === ref[0])
      ref = ref.slice(1, -1);
    return ref === `${profile}/${s.id}` || ref === s.id;
  }
  return [profile, s.title, folder, s.id, profileLabel(profile)]
    .join(" ")
    .toLowerCase()
    .includes(q.toLowerCase());
}