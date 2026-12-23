import { GullButton, GullPanel } from './Gull.jsx';
import { questions, asked } from './questions.mjs';
import { supervisor } from './supervisor.mjs';
import { Live, LiveMode } from './Live.jsx';
import { createLog, types } from './activity.mjs';
import { UpdateSettings } from "./updates.jsx";
import { useEffect, useState, useRef } from "react";
import {
  host,
  writeClipboardText,
  useValue,
  atom,
  useI18n,
  useTheme,
  THEMES_AREA,
  useQuery,
  ROUTES_AREA,
  SIDEBAR_NAV_AREA,
  PALETTE_AREA,
} from "@hermes/plugin-sdk";
import { adapter } from "./adapter.mjs";
import { resources } from "./resources.mjs";
import { strings } from "./strings.mjs";
import {
  key,
  locale,
  activity,
  buckets,
  destination,
  recentProfiles,
  recentSessions,
} from "./model.mjs";
import { Bird, Mark } from "./bird.jsx";
import { themes, paint } from "./themes.mjs";
import { projectQueue, dueAt, markReply } from "./followup.mjs";
import { sessionText, matchesSession, profileLabel } from "./identity.mjs";
import { requests, nextRequest, checkWaiting, monitor } from "./attention.mjs";
import { css } from "./style.mjs";
const kinds = ["inbox", "artifacts", "cron", "create"],
  path = "/simurgh",
  id = "simurgh";
const local = () => host.state.connectionId.get() === "local";
function guard() {
  if (!local()) throw Error("Local connection required");
}
async function read(api) {
  const batch = new Map();
  guard();
  const names = Array.from(new Set(await api.profiles()));
  const result = [];
  let next = 0;
  async function worker() {
    while (next < names.length) {
      const i = next++,
        name = names[i];
      guard();
      try {
        result[i] = { name, ...(await api.snapshot(name, batch)) };
      } catch {
        result[i] = { name, failed: true, sessions: [], projects: [] };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, names.length) }, worker));
  guard();
  return result;
}
function Resources({ p, kind, t, client, run, create, blocked }) {
  const [confirm, ask] = useState(null),
    [preview, show] = useState(null);
  const q = useQuery({
    queryKey: [id, "items", p.name, kind],
    enabled: kind !== "create",
    retry: false,
    staleTime: 0,
    gcTime: 0,
    queryFn: async () => {
      guard();
      let rows = await client.list(p.name, kind);
      guard();
      return rows;
    },
  });
  if (kind === "create")
    return (
      <>
        {p.folders
          .filter((f) => !f.unknown)
          .map((f) => (
            <button
              key={key(f.id)}
              className="line full"
              disabled={blocked || p.failed}
              onClick={() => create(p, f.id)}
            >
              <span className="accent">＋</span>
              <bdi>{f.name}</bdi>
            </button>
          ))}
      </>
    );
  if (q.isError)
    return (
      <div className="note">
        {t.failed} <button onClick={() => q.refetch()}>{t.retry}</button>
      </div>
    );
  if (q.isPending) return <div className="note">{t.loading}</div>;
  return (
    <>
      <button disabled={q.isFetching} onClick={() => q.refetch()}>
        ↻ {t.refresh}
      </button>
      {!q.data.length && <div className="note">{t.empty}</div>}
      <List
        rows={q.data}
        t={t}
        render={(item) => (
          <div className="panel" key={item.id}>
            <bdi>{item.title || item.id}</bdi>
            <div>
              <small dir="auto">
                {kind === "inbox"
                  ? { Unread: t.unread, Read: t.read, Running: t.running }[
                      item.detail
                    ] || item.detail
                  : item.detail}
              </small>
            </div>
            {kind === "cron" ? (
              typeof item.paused === "boolean" && (
                <div>
                  {confirm?.id === item.id && confirm.paused === item.paused ? (
                    <>
                      <p>
                        <bdi>{p.label}</bdi> · {t.question}{" "}
                        <b>{item.paused ? t.resume : t.pause}</b>
                      </p>
                      <button
                        disabled={blocked}
                        onClick={() =>
                          run(async () => {
                            ask(null);
                            await client.toggle(p.name, item.id, !item.paused);
                            await q.refetch({ throwOnError: true });
                          })
                        }
                      >
                        {t.confirm}
                      </button>
                      <button onClick={() => ask(null)}>{t.cancel}</button>
                    </>
                  ) : (
                    <button className="accent" onClick={() => ask(item)}>
                      {item.paused ? t.resume : t.pause}
                    </button>
                  )}
                </div>
              )
            ) : (
              <div className="tabs">
                {item.preview && (
                  <button
                    onClick={() => show(preview === item.id ? null : item.id)}
                  >
                    {t.view}
                  </button>
                )}
                {item.sessionId && (
                  <button
                    onClick={() => run(() => client.reveal(p.name, kind, item))}
                  >
                    {t.source}
                  </button>
                )}
              </div>
            )}
            {preview === item.id && (
              <pre dir="auto">{String(item.preview)}</pre>
            )}
          </div>
        )}
      />
    </>
  );
}
function List({ rows, render, t }) {
  const [limit, set] = useState(24);
  return (
    <>
      {rows.slice(0, limit).map(render)}
      {rows.length > limit && (
        <button onClick={() => set(limit + 40)}>
          {t.more} · {rows.length - limit}
        </button>
      )}
    </>
  );
}
function App({ service, page = false }) {
  const { prefs, save, api, client } = service,
    settings = useValue(prefs),
    awaiting = useValue(service.questions),
    focus = useValue(host.state.focusedStoredSessionId),
    profile = useValue(host.state.focusedSessionProfile),
    connection = useValue(host.state.connectionId);
  const appearance = useTheme();
  const paintedName = appearance.theme.name.replace(/-(light|dark)$/, "");
  const lang = locale(settings.language, useI18n().locale, navigator.language),
    t = strings[lang],
    rtl = ["fa", "ar"].includes(lang);
  const [target, select] = useState(null),
    [query, search] = useState(""),
    [scope, filter] = useState(""),
    [options, configure] = useState(false),
    [gull, showGull] = useState(false),
    [compact, shrink] = useState(false),
    [problem, fail] = useState(false),
    [blocked, block] = useState(false),
    lock = useRef(false);
  const data = useQuery({
    queryKey: [id, "roster", connection, "followup48-v3"],
    enabled: connection === "local",
    queryFn: () => read(api),
    refetchInterval: 20000,
    retry: false,
    staleTime: 6000,
    gcTime: 30000,
  });
  const now = Date.now();
  const [, tick] = useState(0);
  const [undo, setUndo] = useState(null);
  const [copy, setCopy] = useState(null);
  const copySeq = useRef(0);
  useEffect(() => {
    if (!copy) return;
    const timer = setTimeout(() => setCopy(null), 2800);
    return () => clearTimeout(timer);
  }, [copy]);
  async function copySession(p, s, link) {
    const seq = ++copySeq.current;
    try {
      await writeClipboardText(sessionText(p.name, s.id, link));
      if (seq === copySeq.current)
        setCopy({
          key: key(p.name, s.id),
          label: link ? t.linkCopied : t.idCopied,
        });
    } catch {
      if (seq === copySeq.current) setCopy({ label: t.copyError, error: true });
    }
  }
  // Forget only the exact old receipt once a later turn is actually observed.
  // Opening a session or merely refreshing the roster must not re-arm it.
  useEffect(()=>{
    if(connection!=="local"||!data.data)return;
    const marks={...prefs.get().dismissed};let changed=false;
    for(const p of data.data)for(const s of p.sessions){
      const k=key(p.name,s.id),mark=marks[k];
      if(mark&&s.turn&&s.turn.at>mark.at){delete marks[k];changed=true}
    }
    if(changed)save({dismissed:marks});
  },[data.data,connection]);
  const refetch = data.refetch;
  useEffect(() => {
    if (connection !== "local") return;
    let timer;
    function update() {
      clearTimeout(timer);
      timer = setTimeout(() => void refetch({ cancelRefetch: false }), 350);
    }
    const subscriptions=['clarify.request','approval.request','clarify.resolved','approval.resolved','clarify.settled','approval.settled','turn.completed'].map(type=>host.onEvent?.(type,update));
    const off = host.state.busyBySession?.listen?.(update);
    const stop = host.state.awaitingResponse?.listen?.(update);
    return () => {
      clearTimeout(timer);
      subscriptions.forEach(dispose=>dispose?.());
      off?.();
      stop?.();
    };
  }, [connection, refetch]);
  // One shared lightweight poll for pane and overview. No transcript reads on this path.
  useQuery({queryKey:[id,'attention',connection],enabled:connection==='local'&&!!data.data?.some(p=>p.sessions.some(monitor)),
    queryFn:async()=>{guard();if(await checkWaiting(api,data.data||[])){guard();await refetch({cancelRefetch:false})}return true},
    refetchInterval:3000,refetchIntervalInBackground:true,retry:false,staleTime:2000,gcTime:0});
  const people = recentProfiles(data.data || []).map((p) => {
    p.sessions = p.sessions.map((s) =>
      projectQueue(asked(awaiting,p.name,s,{runtime:host.state.focusedSessionId?.get(),profile,id:focus})?{...s,status:'waiting'}:s, p.name, settings.dismissed, now),
    );
    const folders = buckets(p, t.none, t.serviceSessions),
      session = destination(p, settings.last[key(p.name)]),
      project = folders.find((f) => f.items.includes(session))?.name;
    return {
      ...p,
      label: profileLabel(p.name),
      folders,
      session,
      project,
      status: p.failed ? "error" : activity(p.sessions),
    };
  });
  useEffect(() => {
    if (
      connection === "local" &&
      focus &&
      profile &&
      settings.last[key(profile)] !== focus
    )
      save({ last: { ...prefs.get().last, [key(profile)]: focus } });
  }, [connection, focus, profile]);
  useEffect(() => {
    if (connection !== "local") {
      select(null);
      search("");
      filter("");
    }
  }, [connection]);
  const pending=connection==='local'?requests(people):[];
  const urgent=nextRequest(pending,profile,focus);
  const alertLabel=urgent?`${t.urgent} (${pending.length}) · ${urgent.p.label} / ${urgent.s.title||t.untitled}`:t.overview;
  const assigned = people.find((p) => p.name === target?.profile);

  const fold = (k, byDefault = false) => settings.folds[k] ?? byDefault;
  const flip = (k, byDefault) =>
    save({ folds: { ...settings.folds, [k]: !fold(k, byDefault) } });
  const run = async (fn) => {
    if (lock.current) return;
    lock.current = true;
    block(true);
    fail(false);
    try {
      guard();
      await fn();
    } catch {
      fail(true);
    } finally {
      block(false);
      lock.current = false;
    }
  };
  const open = (p, sid) =>
    run(async () => {
      await api.open(p.name, sid);
      save({ last: { ...prefs.get().last, [key(p.name)]: sid } });
    });
  const create = (p, pid) =>
    run(async () => {
      await api.create(p.name, pid);
      select(null);
      void data.refetch();
    });
  const show = (p, kind) => {
    select({ profile: p?.name ?? null, kind });
    fail(false);
    shrink(false);
  };
  const go = (p) =>
    p.failed
      ? data.refetch()
      : p.session
        ? open(p, p.session.id)
        : show(p, "create");
  const jump=()=>{showGull(false);if(urgent)return open(urgent.p,urgent.s.id)};
  const birds=people.map(p=>{const target=pending.find(item=>item.p===p);return target?{...p,session:target.s,project:p.folders.find(f=>f.items.includes(target.s))?.name}:p});
  const goHome = () => {
    select(null);
    filter("");
    search("");
    shrink(false);
    fail(false);
  };
  const pin = (k) => {
    let pins = settings.pins.includes(k)
      ? settings.pins.filter((x) => x !== k)
      : [...settings.pins, k];
    save({ pins });
  };
  function acknowledge(profile, s, revert = false) {
    const dismissed = markReply(
      prefs.get().dismissed,
      profile,
      s,
      Date.now(),
      revert,
    );
    save({ dismissed });
    setUndo(revert ? null : { profile, s: { id: s.id, turn: s.turn } });
  }
  function chat(p, s, flat = false) {
    const k = key(p.name, s.id),
      pinned = settings.pins.includes(k),
      selected = focus === s.id && profile === p.name;
    return (
      <div key={k}>
      <div className="line session">
        <button
          disabled={blocked}
          className={"line flex " + (selected ? "selected" : "")}
          title={`${p.label} / ${s.title || s.id}`}
          onClick={() => open(p, s.id)}
        >
          <span className="clip flex">
            <bdi>{s.title || t.untitled}</bdi>
            {flat && (
              <small className="clip">
                {p.label} / {p.folders.find((f) => f.items.includes(s))?.name}
              </small>
            )}
          </span>
          {s.unread && <span className="number">●</span>}
          {s.status !== "idle" ? (
            <Mark t={t} state={s.status} />
          ) : s.queue === "waiting" ? (
            <span className="waiting" title={t.reply}>
              ↩
            </span>
          ) : s.queue === "busy" ? (
            <Mark t={t} state="busy" />
          ) : null}
        </button>
        {s.status === "idle" && (s.queue === "waiting" || s.dismissed) && (
          <button
            className="read-reply"
            aria-label={s.dismissed ? t.restore : t.dismiss}
            title={s.dismissed ? t.restore : t.dismiss}
            onClick={() => acknowledge(p.name, s, s.dismissed)}
          >
            {s.dismissed ? "↶" : "✓"}
          </button>
        )}
        <button
          type="button"
          className="copy-session"
          aria-label={`${t.copyId}: ${s.id}`}
          title={`${t.copyId} · ${s.id}\nShift + ${t.copyLink}`}
          onClick={(e) => copySession(p, s, e.shiftKey)}
        >
          {copy?.key === k ? (
            "✓"
          ) : (
            <svg
              width="15"
              height="15"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              aria-hidden="true"
            >
              <rect x="7" y="7" width="10" height="11" rx="2" />
              <path d="M4.5 13H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v.6" />
            </svg>
          )}
        </button>
        <button
          aria-pressed={pinned}
          title={pinned ? t.unpin : t.pin}
          onClick={() => pin(k)}
        >
          {pinned ? "★" : "☆"}
        </button>
      </div>
      {s.runtimeId && settings.liveMode !== 'off' && <Live key={s.runtimeId} profile={p.name} log={service.log} lang={lang} mode={settings.liveMode} session={s} />}
      </div>
    );
  }
  const actions = (
    <div className="global-tools" role="group" aria-label={t.controls}>
      {kinds.map((kind, i) => (
        <button
          key={kind}
          title={t[kind]}
          aria-label={t[kind]}
          aria-pressed={target?.kind === kind}
          className={target?.kind === kind ? "selected" : ""}
          disabled={blocked || !people.length}
          onClick={() => {
            if (target?.kind === kind) {
              goHome();
              return;
            }
            show(
              kind === "create"
                ? assigned ||
                    people.find((p) => p.name === profile) ||
                    people[0]
                : null,
              kind,
            );
          }}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            stroke="currentColor"
            fill="none"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path
              d={
                [
                  "M3 5h18v14H3z M3 6l9 7 9-7",
                  "M6 3h8l5 5v13H6z M14 3v6h5 M9 13h7 M9 17h5",
                  "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l4 2",
                  "M12 4v16 M4 12h16",
                ][i]
              }
            />
          </svg>
          <span>{kind === "create" ? t.shortNew : t[kind]}</span>
        </button>
      ))}
    </div>
  );
  function folder(p, f) {
    let k = key(p.name, f.id),
      pre = f.items.some((s) => s.id === focus && profile === p.name),
      expanded = fold(k, pre),
      state = activity(f.items);
    return (
      <div key={k}>
        <div className="line">
          <button
            className="line flex"
            title={f.name}
            aria-expanded={expanded}
            onClick={() => flip(k, pre)}
          >
            {expanded ? "⌄" : rtl ? "‹" : "›"}
            <span className="clip flex">
              <bdi>{f.name}</bdi>
            </span>
            {state !== "idle" && <Mark state={state} t={t} />}
            <small>{f.items.length}</small>
          </button>
          {!f.unknown && (
            <button
              title={`${t.create} · ${p.label} / ${f.name}`}
              disabled={blocked}
              onClick={() => create(p, f.id)}
            >
              ＋
            </button>
          )}
        </div>
        {expanded && (
          <div className="tree">
            {!f.items.length && <small>{t.noSessions}</small>}
            <List t={t} rows={f.items} render={(s) => chat(p, s)} />
          </div>
        )}
      </div>
    );
  }
  function branch(p) {
    const k = key(p.name),
      chosen = p.name === profile,
      expanded = fold(k, chosen),
      count = p.sessions.filter((s) => s.unread).length;
    return (
      <div key={k}>
        <div className="line">
          <button
            className={"line flex profile " + (chosen ? "selected" : "")}
            onClick={() => go(p)}
            title={`${p.label} / ${p.session?.title || t.create}`}
          >
            <span className="avatar">
              {Array.from(p.label)[0]?.toUpperCase()}
            </span>
            <bdi className="clip flex">{p.label}</bdi>
            {count > 0 && <span className="number">{count}</span>}
            <Mark t={t} state={p.status} full={p.status !== "idle"} />
          </button>
          <button
            aria-label={`${t.projects}: ${p.label}`}
            aria-expanded={expanded}
            onClick={() => flip(k, chosen)}
          >
            {expanded ? "⌄" : rtl ? "‹" : "›"}
          </button>
        </div>
        {expanded && (
          <div className="tree">
            {p.failed ? (
              <button onClick={() => data.refetch()}>
                {t.failed} · {t.retry}
              </button>
            ) : (
              p.folders.map((f) => folder(p, f))
            )}
          </div>
        )}
      </div>
    );
  }
  const flat = recentSessions(people);
  const deadline = flat.reduce((at, { s }) => {
    const end = dueAt(s);
    return end > now ? Math.min(at, end) : at;
  }, Infinity);
  useEffect(() => {
    if (!Number.isFinite(deadline)) return;
    const timer = setTimeout(
      () => tick((x) => x + 1),
      Math.max(1, deadline - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [deadline]);
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), 7000);
    return () => clearTimeout(timer);
  }, [undo]);
  const lists = {
    pinned: flat.filter(({ p, s }) =>
      settings.pins.includes(key(p.name, s.id)),
    ),
    running: flat.filter(({ s }) => s.queue === "busy"),
    waiting: [...pending,...flat.filter(({ s }) => s.status!=="waiting" && s.queue === "waiting")],
  };
  const matches = (lists[scope] || flat).filter(
    ({ p, s }) =>
      !query ||
      matchesSession(
        p.name,
        s,
        p.folders.find((f) => f.items.includes(s))?.name,
        query,
      ),
  );
  const roster = (
    <>
      <input
        type="search"
        value={query}
        aria-label={t.search}
        placeholder={t.search}
        onChange={(e) => search(e.target.value)}
      />
      <div className="section">
        {Object.entries(lists).map(([k, v], i) => (
          <button
            className={"line full " + (scope === k ? "selected" : "")}
            key={k}
            title={k === "waiting" ? t.reply : t[k]}
            onClick={() => filter(scope === k ? "" : k)}
          >
            <span className={["accent", "busy", "waiting"][i]}>
              {["☆", "●", "◆"][i]}
            </span>
            {t[k]}
            <small className="end">{v.length}</small>
          </button>
        ))}
      </div>
      {query || scope ? (
        <>
          <button onClick={goHome}>{t.all}</button>
          {scope === "waiting" && (
            <div className="note">
              <small>{t.reply}</small>
            </div>
          )}
          {!matches.length && <div className="note">{t.empty}</div>}
          <List
            key={scope + query}
            t={t}
            rows={matches}
            render={({ p, s }) => chat(p, s, true)}
          />
        </>
      ) : (
        people.map(branch)
      )}
    </>
  );
  const view = target ? (
    <>
      <button className="line" onClick={goHome}>
        {rtl ? "→" : "←"} {t.back} · {t[target.kind]}
      </button>
      <select
        aria-label={t.profiles}
        disabled={blocked}
        value={target.profile ?? ""}
        onChange={(e) => select({ ...target, profile: e.target.value || null })}
      >
        {target.kind !== "create" && <option value="">{t.all}</option>}
        {people.map((p) => (
          <option key={p.name} value={p.name}>
            {p.label}
          </option>
        ))}
      </select>
      {target.profile && !assigned ? (
        <div className="note">{t.failed}</div>
      ) : (
        (assigned ? [assigned] : people).map((p) => (
          <div className="section" key={key(p.name, target.kind)}>
            <div className="line">
              <bdi className="accent clip flex">{p.label}</bdi>
              {target.kind === "create" && <small>{t.project}</small>}
            </div>
            <Resources
              client={client}
              kind={target.kind}
              p={p}
              t={t}
              run={run}
              create={create}
              blocked={blocked}
            />
          </div>
        ))
      )}
    </>
  ) : page ? (
    <div className="sg-field">
      <Bird people={birds} t={t} go={go} alert={urgent?{label:alertLabel,jump,count:pending.length}:null} />
      <GullButton lang={lang} manager={service.manager} shown={gull} toggle={()=>{configure(false);showGull(!gull)}}/>
    </div>
  ) : compact ? (
    <div className="compact">
      {people.map((p) => (
        <button
          key={p.name}
          title={`${p.label}: ${t[p.status]}`}
          onClick={() => go(p)}
        >
          <span className="avatar">{p.label.slice(0, 2)}</span>
          <Mark t={t} state={p.status} />
        </button>
      ))}
    </div>
  ) : (
    roster
  );
  return (
    <section
      className="smg"
      data-theme={
        paintedName === "simurgh-signal"
          ? "signal"
          : paintedName === "simurgh"
            ? "simurgh"
            : "native"
      }
      style={paint(appearance)}
      lang={lang}
      dir={rtl ? "rtl" : "ltr"}
    >
      <style>{css}</style>
      <div className="head">
        <button
          className="logo"
          title={alertLabel}
          aria-label={alertLabel}
          onClick={() => {
            if(urgent)return jump();
            goHome();
            if (!page) host.navigate(path);
          }}
        >
          <Bird mini people={birds} t={t} go={go} alert={urgent}/>
          <span>{t.name}</span>
          {urgent&&<b className="alarm-count" role="status">{pending.length}</b>}
        </button>
        <div className="end" />
        <button
          className="sidebar-toggle"
          title={page ? t.toggleSidebar : t.hideSidebar}
          aria-label={page ? t.toggleSidebar : t.hideSidebar}
          onClick={async () => {
            try {
              const result = await service.toggleSidebar();
              if (!result?.ok) fail(true);
            } catch {
              fail(true);
            }
          }}
        >
          <svg
            aria-hidden="true"
            width="17"
            height="17"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
            strokeLinecap="round"
          >
            <rect x="1.5" y="2.5" width="17" height="15" rx="2" />
            <path d="M7 3v14 M14 7l-3 3 3 3" />
          </svg>
        </button>
        {!page && (
          <button
            title={compact ? t.grow : t.shrink}
            onClick={() => {
              select(null);
              shrink(!compact);
            }}
          >
            ⋮⋮
          </button>
        )}
        <button
          title={t.refresh}
          disabled={data.isFetching || connection !== "local"}
          onClick={() => data.refetch()}
        >
          ↻
        </button>
        <button
          aria-expanded={options}
          title={t.controls}
          onClick={() => configure(!options)}
        >
          ⚙
        </button>
        {(!page || target || gull) && connection === 'local' && data.data && <GullButton lang={lang} manager={service.manager} shown={gull} toggle={()=>{configure(false);showGull(!gull)}}/>}
      </div>
      {gull && connection==='local' && data.data && <GullPanel people={people} lang={lang} service={service} refresh={refetch} close={()=>showGull(false)} open={(p,sid)=>{showGull(false);open(p,sid)}}/>}
      {options && (
        <div className="line tools" style={{flexWrap:"wrap"}}>
          <LiveMode lang={lang} mode={settings.liveMode} save={save} />
          <UpdateSettings files={service.files} lang={lang}/>
          <label>
            {t.theme}
            <select
              value={appearance.themeName}
              onChange={(e) => appearance.setTheme(e.target.value)}
            >
              {appearance.availableThemes.map((item) => (
                <option key={item.name} value={item.name}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t.language}
            <select
              value={settings.language}
              onChange={(e) => save({ language: e.target.value })}
            >
              <option value="auto">{t.auto}</option>
              <option value="ru">Русский</option>
              <option value="en">English</option>
              <option value="ar">العربية</option>
              <option value="fa">فارسی</option>
            </select>
          </label>
        </div>
      )}
      {(!page || target) && connection === "local" && actions}
      {copy && (
        <div
          role="status"
          className={"copy-status " + (copy.error ? "error" : "accent")}
        >
          {copy.label}
        </div>
      )}
      {undo && (
        <div className="line note" role="status">
          {t.read}
          <button
            className="end accent"
            onClick={() => acknowledge(undo.profile, undo.s, true)}
          >
            {t.undo}
          </button>
        </div>
      )}
      {people.some((p) => p.failed) && (
        <small className="note" role="status">
          {t.incomplete}
        </small>
      )}
      {problem && (
        <div className="note error" role="alert">
          {t.failed}
          <button onClick={() => fail(false)}>×</button>
        </div>
      )}
      <div
        className="scroll"
        key={key(target?.profile, target?.kind)}
        aria-busy={blocked}
      >
        {connection !== "local" ? (
          t.local
        ) : data.isError ? (
          <button onClick={() => data.refetch()}>
            {t.failed} · {t.retry}
          </button>
        ) : data.isPending ? (
          t.loading
        ) : !people.length ? (
          t.empty
        ) : (
          view
        )}
      </div>
      {!page && (
        <div className="strip section">
          <button onClick={goHome}>{t.profiles}</button>
          <button className="accent" onClick={() => host.navigate(path)}>
            {t.overview}
          </button>
          <button
            onClick={() => {
              const val = !people.every((p) =>
                fold(key(p.name), p.name === profile),
              );
              save({
                folds: Object.fromEntries(
                  people.flatMap((p) => [
                    [key(p.name), val],
                    ...p.folders.map((f) => [key(p.name, f.id), val]),
                  ]),
                ),
              });
              goHome();
            }}
          >
            {people.every((p) => fold(key(p.name), p.name === profile))
              ? t.collapse
              : t.expand}
          </button>
        </div>
      )}
    </section>
  );
}
export default {
  id,
  name: "Simurgh",
  register(ctx) {
    for (const theme of themes)
      ctx.register({
        id: "theme-" + theme.name,
        area: THEMES_AREA,
        data: theme,
      });
    const prefs = atom({
      language: "auto",
      liveMode: "detail",
      last: {},
      folds: {},
      pins: [],
      dismissed: {},
      ...ctx.storage.get("settings"),
    });
    const scoped = {
      ...host,
      profileRoutes: async () => {
        guard();
        const routes = await host.profileRoutes("local");
        guard();
        return routes.filter(
          (r) => r.mode === "local" && r.connectionId === "local",
        );
      },
    };
    const log = createLog();
    for (const type of types) ctx.onEvent(type, event => {
      if (local() && prefs.get().liveMode !== 'off') log.push(event);
    });
    ctx.onDispose(host.state.connectionId.listen(log.clear));
    const service = {
      log,
      questions: questions(ctx,atom,host),
      files: ctx.files,
      toggleSidebar: () => ctx.runAction("view.toggleSidebar"),
      prefs,
      save: (patch) => {
        const next = { ...prefs.get(), ...patch };
        if (next.liveMode === 'off') log.clear();
        prefs.set(next);
        ctx.storage.set("settings", next);
      },
      api: adapter(scoped),
      client: resources(scoped),
    };
    service.manager = supervisor(service, ctx, atom, local);
    ctx.register({
      id: "tree",
      area: "panes",
      title: "Simurgh",
      data: { placement: "left", width: "310px" },
      render: () => <App service={service} />,
    });
    ctx.register({
      id: "overview",
      area: ROUTES_AREA,
      data: { path },
      render: () => <App service={service} page />,
    });
    ctx.register({
      id: "nav",
      area: SIDEBAR_NAV_AREA,
      data: { path, label: "Simurgh", codicon: "organization" },
    });
    ctx.register({
      id: "open",
      area: PALETTE_AREA,
      data: {
        id: "simurgh.open",
        label: "Simurgh",
        keywords: ["profiles", "sessions", "симург"],
        run: () => host.navigate(path),
      },
    });
  },
};
