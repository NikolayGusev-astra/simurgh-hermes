import { identity, revision, decide } from "./gull.mjs";
export function supervisor({ api, prefs, save }, ctx, atom, local) {
  const state = atom({ ...ctx.storage.get("seagull"), busy: false });
  const get = () => state.get();
  function update(patch) {
    const next = { ...get(), ...patch };
    const { busy, ...stored } = next;
    ctx.storage.set("seagull", stored);
    state.set(next);
  }
  function log(item, status, job) {
    const jobs = { ...get().jobs },
      k = identity(item);
    if (job) jobs[k] = job;
    else delete jobs[k];
    const entry = {
      profile: item.profile,
      id: item.s.id,
      status,
      at: Date.now(),
    };
    update({ jobs, history: [entry, ...(get().history ?? [])].slice(0, 40) });
  }
  async function lock(fn) {
    if (get().busy || !local()) return;
    state.set({ ...get(), busy: true });
    try {
      await fn();
    } finally {
      state.set({ ...get(), busy: false });
    }
  }
  async function stop(job) {
    try {
      await api.gull.stop(job);
      log(job, "stopped");
    } catch {
      log(job, "unknown", { ...job, status: "unknown" });
    }
  }
  async function check() {
    for (const job of Object.values(get().jobs ?? {})) {
      if (!local()) break;
      try {
        const loop = await api.gull.status(job);
        if (!loop) {
          log(job, "stopped");
          continue;
        }
        if (loop.status === "done") {
          await api.gull.stop(job);
          log(job, loop.ticks_fired >= 6 ? "limit" : "ended");
          continue;
        }
        const status = loop.status === "paused" ? "paused" : "active";
        if (status !== job.status || job.ticks !== loop.ticks_fired)
          log(job, status, { ...job, status, ticks: loop.ticks_fired });
      } catch {
        if (job.status !== "unknown")
          log(job, "unknown", { ...job, status: "unknown" });
      }
    }
  }
  const timer = setInterval(() => {
    if (Object.keys(get().jobs ?? {}).length) void lock(check);
  }, 30000);
  ctx.onDispose(() => clearInterval(timer));
  return {
    state,
    check: () => lock(check),
    stop: (job) => lock(() => stop(job)),
    off: () =>
      lock(async () => {
        for (const job of Object.values(get().jobs ?? {})) await stop(job);
      }),
    undo: () =>
      lock(async () => {
        let settings = prefs.get();
        for (const item of get().undo ?? [])
          settings = decide(settings, item, "undo");
        save({ dismissed: settings.dismissed });
        update({ undo: [] });
      }),
    apply: (items) =>
      lock(async () => {
        const undo = [];
        for (const item of items) {
          if (!local()) break;
          const k = identity(item),
            { profile, s, choice, preview } = item;
          if (choice === "stay" || get().jobs?.[k]) continue;
          const minimal = { profile, s: { id: s.id, turn: s.turn } };
          try {
            const snapshot = await api.snapshot(profile);
            const current = snapshot.sessions.find((x) => x.id === s.id);
            if (
              current?.status !== "idle" ||
              !current.turn ||
              revision({ profile, s: current }) !== revision(item)
            )
              throw Error("changed");
            const mark = prefs.get().dismissed?.[k];
            if (mark?.at === s.turn.at && mark.id === s.turn.id)
              throw Error("dismissed");
            if (choice === "no") {
              const fresh = await api.gull.preview(item);
              if (fresh.reply !== preview.reply || fresh.task !== preview.task)
                throw Error("changed");
              save({ dismissed: decide(prefs.get(), item, "no").dismissed });
              undo.push(minimal);
              update({ undo });
              log(item, "dismissed");
            } else if (choice === "yes") {
              const job = {
                ...minimal,
                nonce: Array.from(
                  crypto.getRandomValues(new Uint8Array(16)),
                  (b) => b.toString(16).padStart(2, "0"),
                ).join(""),
                status: "pending",
              };
              const loop = await api.gull.start({ ...job, preview }, () =>
                log(item, "pending", job),
              );
              log(item, loop.status, {
                ...job,
                status: loop.status,
                ticks: loop.ticks_fired,
              });
            }
          } catch {
            const saved = get().jobs?.[k];
            if (saved) log(item, "unknown", { ...saved, status: "unknown" });
            else log(item, "skipped");
          }
        }
      }),
  };
}
