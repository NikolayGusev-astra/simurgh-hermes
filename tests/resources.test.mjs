import test from "node:test";
import assert from "node:assert/strict";
import { resources } from "../src/resources.mjs";

const route = {
  connectionId: "remote-a",
  mode: "remote",
  profile: "work",
  targetProfile: "ops",
};
const job = {
  job_id: "123abc",
  name: "Daily",
  schedule: "daily",
  enabled: true,
  state: "scheduled",
};
const inbox = {
  session_id: "s1",
  job_name: "Daily",
  preview: "report",
  unread: true,
  running: false,
};
function fixture() {
  const state = {
    routes: [route],
    jobs: [job],
    calls: [],
    opened: [],
    items: [inbox],
    scoped: "ops",
  };
  const host = {
    profileRoutes: async () => state.routes,
    openSession: async (...args) => state.opened.push(args),
    async requestProfile(owner, method, params) {
      assert.deepEqual(owner, route);
      assert.equal(params.profile, "ops");
      state.calls.push(params.action ?? method);
      if (method === "inbox.list") return { items: state.items };
      if (method === "session.list") {
        assert.equal(params.scope, "stored");
        return {
          scope: "stored",
          sessions: [{ session_id: "s2", title: "Chat" }],
        };
      }
      if (method === "session.transcript") {
        assert.equal(params.session_id, "s2");
        return {
          session_id: state.sid ?? "s2",
          reset: true,
          rows: [
            { role: "user", text: "MEDIA:/ignore.pdf" },
            {
              role: "assistant",
              text: "MEDIA:/reports/today.pdf\nMEDIA:/reports/today.pdf\n[image](#media:%2Fpic.png)",
            },
          ],
        };
      }
      assert.equal(method, "cron.manage");
      if (params.action === "list") {
        assert.equal(params.include_disabled, true);
        return {
          success: true,
          scoped: state.scoped,
          jobs: state.jobs,
          count: state.jobs.length,
        };
      }
      assert.equal(params.name, job.job_id);
      const paused = params.action === "pause";
      const updated = {
        ...job,
        enabled: !paused,
        state: paused ? "paused" : "scheduled",
      };
      if (!state.stale) state.jobs = [updated];
      return state.response ?? { success: true, job: updated };
    },
  };
  return Object.assign(state, resources(host));
}

test("Inbox uses the owning route, opens only a current run, never marks read", async () => {
  const f = fixture();
  const [item] = await f.list("work", "inbox");
  assert.equal(item.preview, "report");
  await f.reveal("work", "inbox", item);
  assert.deepEqual(f.opened, [["s1", { route }]]);
  f.items = [];
  await assert.rejects(f.reveal("work", "inbox", item));
  assert.equal(f.opened.length, 1);
  assert.ok(f.calls.every((c) => c === "inbox.list"));
});

test("Artifacts deduplicate explicit deliveries and reveal only their source chat", async () => {
  const f = fixture();
  const rows = await f.list(route, "artifacts");
  assert.deepEqual(
    rows.map((r) => r.title),
    ["today.pdf", "pic.png"],
  );
  await f.reveal(route, "artifacts", rows[0]);
  assert.deepEqual(f.opened, [["s2", { route }]]);
  f.sid = "other";
  await assert.rejects(f.list(route, "artifacts"));
});

test("pause and resume verify exact scoped readback, repeated pause does not write", async () => {
  const f = fixture();
  assert.equal((await f.toggle("work", job.job_id, true)).paused, true);
  await f.toggle("work", job.job_id, true);
  assert.equal((await f.toggle("work", job.job_id, false)).paused, false);
  assert.deepEqual(f.calls, [
    "list",
    "pause",
    "list",
    "list",
    "list",
    "resume",
    "list",
  ]);
});

test("unknown, ambiguous or stale routes and unavailable SDK never fall back", async () => {
  const f = fixture();
  f.routes.push({ ...route, connectionId: "remote-b" });
  for (const p of ["", "work", "missing", { ...route, targetProfile: "other" }])
    await assert.rejects(f.toggle(p, job.job_id, true));
  await assert.rejects(resources({}).list("work", "inbox"));
  await assert.rejects(f.list(route, "unknown"));
  await assert.rejects(f.reveal(route, "cron", job));
  assert.deepEqual(f.calls, []);
});

test("unverified scope, ambiguous ID, name-only and terminal targets block writes", async () => {
  for (const jobs of [
    [job, job],
    [{ ...job, state: "completed" }],
    [{ ...job, job_id: "other", name: job.job_id }],
    [job],
  ]) {
    const f = fixture();
    f.jobs = jobs;
    if (jobs.length === 1 && jobs[0] === job) f.scoped = "default";
    await assert.rejects(f.toggle("work", job.job_id, true));
    assert.deepEqual(f.calls, ["list"]);
  }
});

test("reject backend placeholder ID and refuse a route replacement before writing", async () => {
  const f = fixture();
  f.jobs = [{ ...job, job_id: "unknown" }];
  await assert.rejects(f.toggle(route, "unknown", true));
  assert.deepEqual(f.calls, ["list"]);
  let calls = 0;
  const changing = resources({
    profileRoutes: async () => [
      calls ? { ...route, targetProfile: "other" } : route,
    ],
    requestProfile: async () => {
      calls++;
      return { success: true, scoped: "ops", jobs: [job], count: 1 };
    },
  });
  await assert.rejects(changing.toggle(route, job.job_id, true));
  assert.equal(calls, 1);
});

test("reject mismatched receipt, tool error and stale readback without retry", async () => {
  for (const response of [
    { success: false, error: "failed" },
    {
      success: true,
      job: { ...job, job_id: "wrong", enabled: false, state: "paused" },
    },
    null,
  ]) {
    const f = fixture();
    f.response = response;
    f.stale = !response;
    await assert.rejects(f.toggle("work", job.job_id, true));
    assert.equal(f.calls.filter((c) => c === "pause").length, 1);
  }
});
