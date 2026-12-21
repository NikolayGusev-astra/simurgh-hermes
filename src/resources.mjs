// SDK profile-request.ts: a display name alone cannot identify a registry owner.
export function resources(host) {
  const valid = (value) =>
    typeof value === "string" && value.length > 0 && value.trim() === value;
  const text = (value) => (typeof value === "string" ? value : "");
  function check(ok, message) {
    if (!ok) throw new Error(message);
  }

  async function resolve(profile) {
    check(
      typeof host?.profileRoutes === "function" &&
        typeof host.requestProfile === "function",
      "Profile routing unavailable",
    );
    const named = typeof profile === "string";
    const name = named ? profile : profile?.profile;
    check(valid(name), "Missing profile");
    const routes = await host.profileRoutes();
    const matches = routes.filter(
      (r) =>
        r.profile === name &&
        (named || r.connectionId === profile.connectionId),
    );
    const r = matches[0];
    check(
      matches.length === 1 &&
        valid(r.connectionId) &&
        valid(r.targetProfile) &&
        ["local", "remote"].includes(r.mode) &&
        (named ||
          (r.targetProfile === profile.targetProfile &&
            r.mode === profile.mode)),
      "Missing, changed or ambiguous profile route",
    );
    return { ...r };
  }

  async function rpc(route, method, params) {
    const result = await host.requestProfile(route, method, {
      ...params,
      profile: route.targetProfile,
    });
    check(
      result && !result.error && result.success !== false,
      `${method} failed`,
    );
    return result;
  }

  function cronItem(job) {
    check(valid(job?.job_id) && job.job_id !== "unknown", "Missing cron ID");
    const item = {
      id: job.job_id,
      title: text(job.name) || job.job_id,
      detail: [job.schedule, job.state, job.next_run_at]
        .map(text)
        .filter(Boolean)
        .join(" · "),
    };
    // cron/jobs.py: completed/error are terminal, not resumable pauses.
    if (job.state === "paused" && job.enabled === false) item.paused = true;
    if (job.state === "scheduled" && job.enabled === true) item.paused = false;
    return item;
  }

  async function jobs(route) {
    const result = await rpc(route, "cron.manage", {
      action: "list",
      include_disabled: true,
    });
    check(
      result.success === true &&
        result.scoped === route.targetProfile &&
        Array.isArray(result.jobs) &&
        result.count === result.jobs.length,
      "Unverified cron scope or incomplete list",
    );
    return result.jobs.map(cronItem);
  }

  function unique(rows, id) {
    const matches = rows.filter((row) => row.id === id);
    check(matches.length === 1, "Missing or ambiguous resource");
    return matches[0];
  }

  // paused is the desired state. cron.manage calls its ID argument `name`
  // and resolve_job_ref also accepts names. Never submit an unlisted ID.
  async function toggle(profile, id, paused) {
    check(valid(id) && typeof paused === "boolean", "Invalid cron target");
    const route = await resolve(profile);
    const before = await jobs(route);
    const item = unique(before, id);
    check(typeof item.paused === "boolean", "Unsupported cron state");
    if (item.paused === paused) return item;
    check(
      !before.some(
        (j) => j.id !== id && j.title.toLowerCase() === id.toLowerCase(),
      ),
      "Ambiguous cron reference",
    );
    const receipt = await rpc(await resolve(route), "cron.manage", {
      action: paused ? "pause" : "resume",
      name: id,
    });
    const after = unique(await jobs(await resolve(route)), id);
    check(
      receipt.success === true &&
        receipt.job?.job_id === id &&
        cronItem(receipt.job).paused === paused &&
        after.paused === paused,
      "Cron change not verified",
    );
    return after;
  }

  async function inbox(route) {
    const { items } = await rpc(route, "inbox.list", { limit: 200 });
    check(Array.isArray(items), "Invalid Inbox list");
    return items.map((row) => {
      const id = row?.session_id;
      check(valid(id), "Missing Inbox session");
      return {
        id,
        sessionId: id,
        title: text(row.job_name) || id,
        preview: text(row.preview),
        detail: row.running ? "Running" : row.unread ? "Unread" : "Read",
      };
    });
  }

  // The SDK artifact registry is memory-only and lacks owner stamps. Use
  // session_stored_reads.py (no resume) for explicit media deliveries only.
  // Bounded recent window, not a full Desktop Library or file existence check.
  async function deliveries(route, sessionId) {
    check(valid(sessionId), "Missing artifact session");
    const page = await rpc(route, "session.transcript", {
      session_id: sessionId,
      order: "latest",
      limit: 80,
      inline_images: false,
    });
    check(
      // No cursor is supplied. A reset is a fresh first page, not an ownership mismatch.
      page.session_id === sessionId && Array.isArray(page.rows),
      "Unverified transcript",
    );
    const found = new Map();
    for (const row of page.rows) {
      if (row.truncated || !["assistant", "tool"].includes(row.role)) continue;
      const tags = /^[ \t]*MEDIA:[ \t]*([^\r\n]+)|\]\(#media:([^\s)]+)\)/gm;
      for (const [, raw, encoded] of text(row.text).matchAll(tags)) {
        let path;
        try {
          path = raw ? raw.trim() : decodeURIComponent(encoded);
        } catch {
          continue;
        }
        if (!valid(path) || /[\x00-\x1f]/.test(path)) continue;
        const id = JSON.stringify([sessionId, path]);
        found.set(id, {
          id,
          sessionId,
          title: path.split(/[\\/]/).pop() || path,
          detail: path,
        });
      }
    }
    return [...found.values()];
  }

  async function list(profile, kind) {
    check(
      ["inbox", "artifacts", "cron"].includes(kind),
      "Unsupported resource",
    );
    const route = await resolve(profile);
    if (kind === "cron") return jobs(route);
    if (kind === "inbox") return inbox(route);
    const page = await rpc(route, "session.list", {
      scope: "stored",
      limit: 20,
    });
    check(
      page.scope === "stored" && Array.isArray(page.sessions),
      "Stored sessions unavailable",
    );
    const items = [];
    for (let i = 0; i < Math.min(20, page.sessions.length); i += 4) {
      const batch = page.sessions.slice(i, i + 4);
      items.push(
        ...(
          await Promise.all(batch.map((s) => deliveries(route, s.session_id)))
        ).flat(),
      );
    }
    return items;
  }

  // Never open transcript-supplied paths/URLs or navigate to an unscoped cron page.
  async function reveal(profile, kind, item) {
    check(
      ["inbox", "artifacts"].includes(kind) &&
        typeof host?.openSession === "function",
      "Scoped reveal unsupported",
    );
    check(valid(item?.id) && valid(item.sessionId), "Invalid reveal target");
    const route = await resolve(profile);
    const rows =
      kind === "inbox"
        ? await inbox(route)
        : await deliveries(route, item.sessionId);
    const target = unique(rows, item.id);
    check(target.sessionId === item.sessionId, "Session mismatch");
    await host.openSession(target.sessionId, { route: await resolve(route) });
  }

  return { list, toggle, reveal };
}
