import { gullApi } from "./gull.mjs";
import { tracker } from "./followup.mjs";
import { needsInput } from "./attention.mjs";
import { rank } from "./model.mjs";
export function adapter(host) {
  const owners = new Map();
  const visible = (row) => !row.archived && !row.hidden;
  const attachTurns = tracker();
  // A string cannot disambiguate equal profile names on different connections.
  // Never retarget an existing selection if the registry changes underneath it.
  const pinned = new Map();
  const valid = (value) =>
    typeof value === "string" && value.trim() === value && value.length > 0;
  const usable = (name) => valid(name) && name !== "all";
  async function inventory() {
    const routes = new Map();
    for (const route of await host.profileRoutes()) {
      const { connectionId, profile, targetProfile, mode } = route;
      if (!usable(profile)) continue;
      const identity = JSON.stringify([connectionId, targetProfile, mode]);
      if (
        routes.has(profile) ||
        !valid(connectionId) ||
        !usable(targetProfile) ||
        !["local", "remote"].includes(mode) ||
        (pinned.has(profile) && pinned.get(profile) !== identity)
      ) {
        routes.set(profile, null);
      } else {
        routes.set(profile, { ...route });
      }
    }
    for (const [name, route] of routes) {
      if (!route) routes.delete(name);
      else
        pinned.set(
          name,
          JSON.stringify([route.connectionId, route.targetProfile, route.mode]),
        );
    }
    return routes;
  }

  async function resolve(profile, routes) {
    const route = (routes ?? await inventory()).get(profile);
    if (!route) throw new Error("Missing, changed or ambiguous profile route");
    return route;
  }

  async function persisted(route) {
    const profile = route.targetProfile;
    const page = await host.listPersistedSessions(route, {
      profile,
      limit: 500,
    });
    if (
      page.errors?.length ||
      !Array.isArray(page.sessions) ||
      page.sessions.some((row) => row.profile !== profile || !valid(row.id))
    ) {
      throw new Error("Cannot verify session ownership");
    }
    return page.sessions;
  }

  function rpc(route, method, params = {}) {
    return host.requestProfile(route, method, {
      ...params,
      profile: route.targetProfile,
    });
  }

  async function catalog(route) {
    const { projects } = await rpc(route, "projects.list");
    return projects.filter(
      (p) => !p.archived && valid(p.id) && typeof p.name === "string",
    );
  }

  function segments(path) {
    if (!valid(path)) return [];
    const normalized = path.normalize("NFC").replaceAll("\\", "/");
    return (
      /^(?:[a-z]:\/|\/\/)/i.test(normalized)
        ? normalized.toLowerCase()
        : normalized
    )
      .split("/")
      .filter(Boolean);
  }

  // Mirror project_tree: explicit detach, explicit project, then deepest folder.
  function membership(projects) {
    const ids = new Set(projects.map((p) => p.id));
    const roots = projects.flatMap((p) =>
      (p.folders ?? []).map((f) => ({ id: p.id, parts: segments(f.path) })),
    );
    return (row) => {
      if (row.project_id === "") return null;
      if (ids.has(row.project_id)) return row.project_id;
      let depth = 0,
        owner = null;
      for (const path of [row.cwd, row.git_repo_root]) {
        const parts = segments(path);
        for (const root of roots) {
          if (
            root.parts.length > depth &&
            root.parts.every((part, i) => parts[i] === part)
          ) {
            depth = root.parts.length;
            owner = root.id;
          }
        }
      }
      return owner;
    };
  }

  // A route selects a socket, not necessarily a private runtime registry.
  // Index every returned row before filtering visibility. A key may repeat
  // inside one lineage but must never resolve to two different sessions.
  async function indexPages(routes) {
    const pages = new Map(), claimed = new Set(), shared = new Set();
    const pending = routes.values();
    let complete = true;
    async function worker() {
      for (const route of pending) {
        let rows;
        try {
          rows = await persisted(route);
        } catch (error) {
          complete = false;
          pages.set(route.profile, { error });
          continue;
        }
        const stored = new Map();
        for (const row of rows) {
          const keys = new Set([row.id, row._lineage_root_id, ...(row._lineage_ids ?? [])]);
          for (const key of keys) {
            if (!valid(key)) continue;
            if (claimed.has(key)) shared.add(key);
            claimed.add(key);
            stored.set(key, visible(row) && !stored.has(key) ? row.id : null);
          }
        }
        pages.set(route.profile, { rows: rows.filter(visible), stored });
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    return { pages, shared, complete };
  }

  function scope(routes, route) {
    const peers = [...routes.values()].filter(r => r.connectionId === route.connectionId);
    const signature = JSON.stringify([route.connectionId, peers.map(r => r.profile).sort()]);
    return { peers, signature };
  }

  function activity(route, live, index, runtime) {
    const ids = new Set(), collisions = new Set();
    for (const { id } of live.sessions) {
      if (ids.has(id)) collisions.add(id);
      ids.add(id);
    }
    const { stored, shared, complete } = index;
    const busy = host.state?.busyBySession?.get() ?? {};
    const seen = new Set(), duplicate = new Set();
    for (const { session_key } of live.sessions) {
      if (seen.has(session_key)) duplicate.add(session_key);
      seen.add(session_key);
    }
    const result = new Map();
    for (const item of live.sessions) {
      const key = item.session_key, id = stored.get(key);
      if (!id) continue;
      if (item.profile != null ? item.profile !== route.targetProfile
        : !complete || shared.has(key) || duplicate.has(key)) continue;
      if (runtime) runtime.set(id, runtime.has(id) || collisions.has(item.id) ? null : item.id);
      let status = "idle";
      if (needsInput(item.status)) status = "waiting";
      else if (item.status === "error") status = "error";
      else if (item.status === "working" || item.status === "starting" ||
        (item.status == null && busy[item.id] === true)) status = "busy";
      if (rank[status] > rank[result.get(id) ?? "idle"]) result.set(id, status);
    }
    return result;
  }

  async function snapshot(profile, batch = new Map()) {
    const routes = await inventory();
    const route = await resolve(profile, routes);
    const { peers, signature } = scope(routes, route);
    if (!batch.has(signature)) batch.set(signature, indexPages(peers));
    const [projects, { pages, shared, complete }, live] = await Promise.all([
      catalog(route), batch.get(signature), rpc(route, "session.active_list"),
    ]);
    const page = pages.get(profile);
    if ("error" in page) throw page.error;
    const { rows, stored } = page;
    const index = { stored, shared, complete, signature };
    const runtime = new Map();
    const statuses = activity(route, live, index, runtime);
    const projectOf = membership(projects);
    const snapshotData = {
      projects: projects.map(({ id, name }) => ({ id, name })),
      sessions: rows.map((row) => {
        const status = statuses.get(row.id) ?? (row.scheduler_owned ? "busy" : "idle");
        return {
          id: row.id,
          ...(runtime.get(row.id) ? { runtimeId: runtime.get(row.id) } : {}),
          // Match Desktop sessionTitle. Leave the final placeholder to the locale.
          title:
            (typeof row.title === "string" && row.title.trim()) ||
            (typeof row.preview === "string" && row.preview.trim()) ||
            "",
          ...(["tool", "cron", "oneshot", "kanban", "subagent"].includes(row.source)
            ? { service: true }
            : {}),
          projectId: projectOf(row),
          status:
            status === "idle" && row.end_reason === "error"
              ? "error"
              : status,
          unread: row.unread === true,
          updated: row.last_active || row.started_at || 0,
        };
      }),
    };
    await attachTurns(profile, rows, snapshotData.sessions, (session_id) =>
      rpc(route, "session.transcript", {
        session_id,
        limit: 4,
        order: "latest",
        inline_images: false,
      }),
    );
    owners.set(profile, index);
    return snapshotData;
  }

  async function open(profile, id) {
    const route = await resolve(profile);
    if (!(await persisted(route)).some((row) => visible(row) && row.id === id))
      throw new Error("Session not found in profile");
    await host.openSession(id, { route, awaitHydration: true });
  }

  async function create(profile, projectId) {
    const route = await resolve(profile);
    if (projectId === null) return host.newChat(route);
    // newChat has no project option. A project draft inherits its workspace
    // through session.create; local drafts persist only on the first prompt.
    const projects = await catalog(route);
    const project = projects.find((p) => p.id === projectId);
    const folders = project?.folders ?? [];
    const cwd =
      project?.primary_path ||
      folders.find((f) => f.is_primary)?.path ||
      folders[0]?.path;
    if (!valid(cwd) || membership(projects)({ cwd }) !== projectId)
      throw new Error("No unambiguous project workspace");
    const release = await host.retainProfile(route, {
      spawnPriority: "foreground",
    });
    try {
      const result = await rpc(route, "session.create", {
        source: "desktop",
        cwd,
        cwd_explicit: true,
      });
      if (
        !valid(result.stored_session_id) ||
        result.info?.profile_name !== route.targetProfile ||
        result.info.cwd !== cwd
      ) {
        throw new Error("Cannot verify created session owner or workspace");
      }
      await host.openSession(result.stored_session_id, {
        route,
        awaitHydration: true,
      });
    } finally {
      release();
    }
  }

  return {
    gull: gullApi({ resolve, persisted, rpc }),
    profiles: async () => [...(await inventory()).keys()],
    snapshot,
    async liveStates(profile) {
      const routes = await inventory();
      const route = await resolve(profile, routes);
      const index = owners.get(profile);
      if (!index || scope(routes, route).signature !== index.signature) return new Map();
      const live = await rpc(route, "session.active_list");
      const result = new Map();
      for (const [id, status] of activity(route, live, index)) {
        if (status !== "error") result.set(id, status);
      }
      return result;
    },
    open,
    create,
  };
}