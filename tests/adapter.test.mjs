import test from "node:test";
import assert from "node:assert/strict";
import { adapter } from "../src/adapter.mjs";

test('live details follow the owned lineage and reject ambiguous runtime ids', async () => {
  const { api, live } = fixture();
  live[0].status = 'working';
  const row = async () => (await api.snapshot('work')).sessions[0];
  assert.equal((await row()).runtimeId, 'runtime');
  live.push({ ...live[0], profile: 'other', session_key: 'another' });
  assert.equal((await row()).runtimeId, undefined);
});

function fixture() {
  const route = {
    connectionId: "remote",
    mode: "remote",
    profile: "work",
    targetProfile: "worker",
  };
  const routes = [
    {
      connectionId: "local",
      mode: "local",
      profile: "default",
      targetProfile: "default",
    },
    route,
  ];
  const page = {
    sessions: [
      {
        id: "tip",
        profile: "worker",
        title: "Demo",
        cwd: "/demo/sub",
        last_active: 10,
        unread: true,
        _lineage_root_id: "root",
      },
    ],
  };
  const projects = [
    { id: "p", name: "Demo", folders: [{ path: "/demo", is_primary: true }] },
  ];
  const live = [{ id: "runtime", session_key: "root", status: "waiting" }];
  const created = {
    stored_session_id: "new",
    session_id: "runtime",
    info: { profile_name: "worker", cwd: "/demo" },
  };
  const actions = [];
  const host = {
    profileRoutes: async () => routes,
    listPersistedSessions: async (owner, options) => {
      assert.deepEqual(owner, route);
      assert.deepEqual(options, { profile: "worker", limit: 500 });
      return page;
    },
    requestProfile: async (owner, method, params) => {
      assert.deepEqual(owner, route);
      assert.equal(params.profile, "worker");
      if (method === "projects.list") return { projects };
      if (method === "session.active_list") return { sessions: live };
      assert.equal(method, "session.create");
      actions.push(params);
      return created;
    },
    retainProfile: async (owner) => {
      assert.deepEqual(owner, route);
      actions.push("retain");
      return () => actions.push("release");
    },
    openSession: async (id, opts) => {
      assert.deepEqual(opts.route, route);
      assert.equal(opts.awaitHydration, true);
      actions.push(id);
    },
    newChat: async (owner) => {
      assert.deepEqual(owner, route);
      actions.push("draft");
    },
  };
  return {
    api: adapter(host),
    routes,
    page,
    projects,
    live,
    actions,
    created,
    host,
  };
}

test("service runs do not inflate Home; user and peer chats stay accessible", async () => {
  const { api, page } = fixture();
  const sources = ["cron", "oneshot", "tool", "kanban", "subagent", "local", "a2a", "gui", "cli"];
  page.sessions = sources.map((source, i) => ({ source, profile: "worker", id: `row-${i}`, message_count: i === 7 ? 0 : 1 }));
  const { sessions } = await api.snapshot("work");
  assert.deepEqual(sessions.map(s => !!s.service), [true,true,true,true,true,false,false,false,false]);
  assert.equal(sessions.length, sources.length);
  assert.ok(sessions.every(s => s.projectId === null));
});

test('fast poll matches stored lineage, rejects other owners, drops answered prompts',async()=>{
 const {api,live}=fixture(); await api.snapshot('work');
 live.push({session_key:'tip',profile:'wrong',status:'waiting'},{session_key:'hidden',status:'waiting'});
 assert.deepEqual([...await api.liveStates('work')],[['tip','waiting']]);live[0].status='working';assert.deepEqual([...await api.liveStates('work')],[['tip','busy']]);
});
test("Desktop title precedence: explicit name, preview, then untitled", async () => {
  const { api, page } = fixture();
  page.sessions = [
    { title: "  Named chat  ", preview: "not the title" },
    { title: null, preview: "  История проекта  " },
    { title: "   ", preview: "Fallback" },
    { preview: "مراجعة" },
    { title: null, preview: "  " },
    { title: {}, preview: null },
  ].map((row, i) => ({ ...row, profile: "worker", id: `session-${i}` }));
  const { sessions } = await api.snapshot("work");
  assert.deepEqual(
    sessions.map((s) => s.title),
    ["Named chat", "История проекта", "Fallback", "مراجعة", "", ""],
  );
});

test("route names and projected metadata only; waiting follows lineage", async () => {
  const { api } = fixture();
  assert.deepEqual(await api.profiles(), ["default", "work"]);
  assert.deepEqual(await api.snapshot("work"), {
    projects: [{ id: "p", name: "Demo" }],
    sessions: [
      {
        id: "tip",
        runtimeId: "runtime",
        title: "Demo",
        projectId: "p",
        status: "waiting",
        unread: true,
        updated: 10,
      },
    ],
  });
});

test("longest folder, explicit membership and detachment; recent is not busy", async () => {
  const { api, page, projects, live } = fixture();
  projects.push({
    id: "nested",
    name: "Nested",
    folders: [{ path: "/demo/sub" }],
  });
  page.sessions.push(
    {
      profile: "worker",
      id: "a",
      project_id: "",
      cwd: "/demo",
      is_active: true,
      title: "Explicit name",
      preview: "ignored",
    },
    { profile: "worker", id: "b", project_id: "p", cwd: "/demo/sub" },
    { profile: "worker", id: "c", cwd: "/demo2" },
  );
  live[0].status = "working";
  live.push(
    { session_key: "b", status: "starting" },
    { session_key: "c", status: "error" },
    { session_key: "unknown", status: "waiting" },
  );
  const { sessions } = await api.snapshot("work");
  assert.deepEqual(
    sessions.map((s) => [s.projectId, s.status]),
    [
      ["nested", "busy"],
      [null, "idle"],
      ["p", "busy"],
      [null, "error"],
    ],
  );
  assert.equal(sessions[1].unread, false);
  assert.equal(sessions[1].title, "Explicit name");
  assert.equal(Object.hasOwn(sessions[1], "preview"), false);
});

test("open validates membership, ungrouped draft uses explicit route", async () => {
  const { api, actions } = fixture();
  await assert.rejects(api.open("work", "other"));
  await api.open("work", "tip");
  await api.create("work", null);
  assert.deepEqual(actions, ["tip", "draft"]);
});

test("project draft retains the socket until hydration", async () => {
  const { api, actions } = fixture();
  await api.create("work", "p");
  assert.deepEqual(actions, [
    "retain",
    { profile: "worker", source: "desktop", cwd: "/demo", cwd_explicit: true },
    "new",
    "release",
  ]);
});

test("runtime busy is joined by session_key, wrong profile signals are ignored", async () => {
  const { api, live, host } = fixture();
  delete live[0].status;
  live.push({ profile: "default", session_key: "tip", status: "waiting" });
  host.state = { busyBySession: { get: () => ({ runtime: true }) } };
  assert.equal((await api.snapshot("work")).sessions[0].status, "busy");
  live[0].status="idle";
  assert.equal((await api.snapshot("work")).sessions[0].status,"idle");
});

test("hydration failure releases the lease without a second create", async () => {
  const { api, actions, host } = fixture();
  host.openSession = async () => {
    throw new Error("timeout");
  };
  await assert.rejects(api.create("work", "p"), /timeout/);
  assert.equal(actions.at(-1), "release");
  assert.equal(actions.length, 3);
});

test("reject missing, duplicate, reserved and replaced profile routes", async () => {
  const { api, routes, actions } = fixture();
  await api.profiles();
  routes.push({ ...routes[1], connectionId: "other" });
  await assert.rejects(api.create("work", null));
  routes.splice(1, 1);
  await assert.rejects(api.create("work", null));
  for (const name of ["", "all", "missing", " work "])
    await assert.rejects(api.create(name, null));
  assert.deepEqual(actions, []);
});

test("reject unowned or mixed persisted pages and read errors", async () => {
  const { api, page, actions } = fixture();
  for (const profile of [undefined, "default"]) {
    page.sessions[0].profile = profile;
    await assert.rejects(api.snapshot("work"));
    await assert.rejects(api.open("work", "tip"));
  }
  page.sessions[0].profile = "worker";
  page.errors = [{ profile: "worker", error: "ignored" }];
  await assert.rejects(api.open("work", "tip"));
  assert.deepEqual(actions, []);
});

test("no default fallback for unavailable projects or wrong create receipt", async () => {
  const { api, actions, created, projects } = fixture();
  projects.push({ id: "empty", name: "Empty", folders: [] });
  await assert.rejects(api.create("work", "empty"));
  await assert.rejects(api.create("work", "missing"));
  assert.deepEqual(actions, []);
  created.info.profile_name = "default";
  await assert.rejects(api.create("work", "p"));
  assert.equal(actions.at(-1), "release");
  assert.ok(!actions.includes("new"));
});

for (const visibility of [{}, { archived: true }, { hidden: true }]) {
  test(`shared gateway: lineage collision ${JSON.stringify(visibility)} is not a prompt`, async () => {
    const { api, routes, host, page, live } = fixture();
    routes[0].connectionId = "remote";
    routes[0].mode = "remote";
    const other = { profile: "default", id: "second", _lineage_ids: ["root"], ...visibility };
    let reads = 0;
    host.listPersistedSessions = async (route) => {
      reads++;
      return route.profile === "work" ? page : { sessions: [other] };
    };
    host.requestProfile = async (_, method) =>
      method === "session.active_list" ? { sessions: live } : { projects: [] };
    page.sessions.push({ profile: "worker", id: "unique" });
    live.push({ session_key: "unique", status: "needs-input" });
    const batch = new Map();
    const work = await api.snapshot("work", batch);
    const otherPage = await api.snapshot("default", batch);
    assert.deepEqual(work.sessions.map(s => s.status), ["idle", "waiting"]);
    assert.deepEqual(otherPage.sessions.map(s => s.status), visibility.archived || visibility.hidden ? [] : ["idle"]);
    assert.deepEqual([...await api.liveStates("work")], [["unique", "waiting"]]);
    assert.deepEqual([...await api.liveStates("default")], []);
    assert.equal(reads, 2);
    live[0].profile = "worker";
    assert.equal((await api.liveStates("work")).get("tip"), "waiting");
    assert.equal((await api.liveStates("default")).size, 0);
    assert.equal((await api.snapshot("work")).sessions[0].status, "waiting");
  });
}

test("duplicate runtimes or multiple local lineage owners cannot steal attention", async () => {
  const { api, live, page } = fixture();
  live.push({ id: "other", session_key: "root", status: "working" });
  assert.equal((await api.snapshot("work")).sessions[0].status, "idle");
  assert.equal((await api.liveStates("work")).size, 0);
  live.pop();
  page.sessions.push({ profile: "worker", id: "other", _lineage_ids: ["root"] });
  assert.deepEqual((await api.snapshot("work")).sessions.map(s => s.status), ["idle", "idle"]);
  assert.equal((await api.liveStates("work")).size, 0);
});
test("same ID in an archived peer blocks bare activity but not a scoped clarify", async () => {
  const { api, page, host, routes, live } = fixture();
  routes.push({ ...routes[1], profile: "peer", targetProfile: "peer" });
  host.listPersistedSessions = async (route) => route.profile === "peer"
    ? { sessions: [{ id: "tip", profile: "peer", archived: true }] } : page;
  live[0] = { session_key: "tip", status: "working" };
  assert.equal((await api.snapshot("work")).sessions[0].status, "idle");
  live[0].status = "needs-input";
  assert.equal((await api.liveStates("work")).size, 0);
  live[0].profile = "worker";
  assert.equal((await api.liveStates("work")).get("tip"), "waiting");
  assert.equal((await api.snapshot("work")).sessions[0].status, "waiting");
});

test("a newly added or unreadable peer invalidates bare ownership", async () => {
  const { api, routes, host, live, page } = fixture();
  assert.equal((await api.snapshot("work")).sessions[0].status, "waiting");
  routes.push({ ...routes[1], profile: "peer", targetProfile: "peer" });
  assert.equal((await api.liveStates("work")).size, 0);
  host.listPersistedSessions = async route => route.profile === "peer" ? { errors: ["offline"] } : page;
  assert.equal((await api.snapshot("work")).sessions[0].status, "idle");
  live[0].profile = "worker";
  assert.equal((await api.liveStates("work")).get("tip"), "waiting");
});
