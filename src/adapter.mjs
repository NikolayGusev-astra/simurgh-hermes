import { tracker } from "./followup.mjs";
import {needsInput} from "./attention.mjs";
export function adapter(host) {
  const owners=new Map();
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

  async function resolve(profile) {
    const route = (await inventory()).get(profile);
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
    return page.sessions.filter((row) => !row.archived && !row.hidden);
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

  async function snapshot(profile) {
    const route = await resolve(profile);
    const [projects, rows, live] = await Promise.all([
      catalog(route),
      persisted(route),
      rpc(route, "session.active_list"),
    ]);
    const projectOf = membership(projects);
    // active_list is process-wide. Only join stored keys from the verified
    // page, never surface live-only rows, runtime ids, prompts or previews.
    const activity = new Map();
    const states = ["idle", "busy", "error", "waiting"];
    function priority(item) {
      if (needsInput(item.status)) return 3;
      if (item.status === "error") return 2;
      if (
        item.status === "working" ||
        item.status === "starting" ||
        // An explicit gateway idle state beats a stale Desktop busy flag.
        (item.status == null && busy[item.id] === true)
      )
        return 1;
      return 0;
    }
    const busy = host.state?.busyBySession?.get() ?? {};
    for (const item of live.sessions) {
      if (
        !valid(item.session_key) ||
        (item.profile != null && item.profile !== route.targetProfile)
      )
        continue;
      const rank = priority(item);
      activity.set(
        item.session_key,
        Math.max(rank, activity.get(item.session_key) ?? 0),
      );
    }
    const stored=new Map();
    const snapshotData = {
      projects: projects.map(({ id, name }) => ({ id, name })),
      sessions: rows.map((row) => {
        const keys = [
          row.id,
          row._lineage_root_id,
          ...(row._lineage_ids ?? []),
        ];
        for(const k of keys)if(valid(k))stored.set(k,row.id);
        const rank = keys.reduce(
          (best, key) => Math.max(best, activity.get(key) ?? 0),
          row.scheduler_owned ? 1 : 0,
        );
        return {
          id: row.id,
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
            states[rank] === "idle" && row.end_reason === "error"
              ? "error"
              : states[rank],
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
    owners.set(profile,stored);
    return snapshotData;
  }

  async function open(profile, id) {
    const route = await resolve(profile);
    if (!(await persisted(route)).some((row) => row.id === id))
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
    profiles: async () => [...(await inventory()).keys()],
    snapshot,
    async liveStates(profile){
      const route=await resolve(profile),stored=owners.get(profile);
      const states=new Map();
      if(!stored)return states;
      const live=await rpc(route,'session.active_list');
      for(const row of live.sessions){
        if(row.profile!=null&&row.profile!==route.targetProfile)continue;
        const id=stored.get(row.session_key);
        if(!id)continue;
        if(needsInput(row.status))states.set(id,'waiting');
        else if((row.status==='working'||row.status==='starting')&&!states.has(id))states.set(id,'busy');
      }
      return states;
    },
    open,
    create,
  };
}
