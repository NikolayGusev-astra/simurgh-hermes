import { useState } from "react";
import { feathers } from "./model.mjs";
export function Mark({ state, t, full = false }) {
  return (
    <span title={t[state]} className={"st " + state}>
      {{ waiting: "◆", busy: "●", idle: "○", error: "▲" }[state]}
      {full && <span className="extra"> {t[state]}</span>}
    </span>
  );
}
const PAGE_SIZE = 10;
// Keep the six original sections. Split off two paths per extra profile
// from the outer four sections, never duplicating paths or focus targets.
function birdZones(shown, legacySix) {
  const zones = (shown.length ? shown : [null]).map((p) => ({ p, paths: [] }));
  for (let section = 0; section < 6; section++) {
    const base = (section + (legacySix ? 1 : 0)) % zones.length;
    const extra = section + 6;
    const start = Math.floor(section / 2) * 5;
    for (let j = 0; j < 5; j++) {
      const owner = j >= 3 && extra < zones.length ? extra : base;
      zones[owner].paths.push({ d: feathers[start + j], j, mirror: section % 2, top: section < 2 });
    }
  }
  return zones;
}
export function Bird({ people, t, go, mini = false, alert = null }) {
  const [hot, set] = useState(null),
    [bottom, place] = useState(false);
  const fixed = [...people].sort((a, b) => a.slot - b.slot);
  const count = Math.ceil(fixed.length / PAGE_SIZE);
  const [index, page] = useState(0);
  const segment = index < count ? index : 0;
  const start = segment * PAGE_SIZE;
  const shown = fixed.slice(start, start + PAGE_SIZE);
  const current = shown.find((p) => p.name === hot);
  const targets = birdZones(shown, fixed.length === 6);
  const svg = (
    <svg
      viewBox="0 0 440 326"
      aria-hidden={mini || undefined}
      onMouseLeave={() => set(null)}
    >
      {!mini && (
        <g opacity=".21" stroke="var(--gold)" fill="none" strokeWidth=".75">
          {Array.from({ length: 12 }, (_, i) => (
            <path
              key={i}
              transform={`rotate(${i * 30} 220 159)`}
              d="M220 8 275 66 220 139 165 66Z M220 3v9"
            />
          ))}
          <circle cx="220" cy="159" r="142" />
          <circle cx="220" cy="159" r="151" />
        </g>
      )}
      {targets.map(({ p, paths }, i) => {
        const s = p?.status || "idle",
          msg =
            p &&
            [p.label, t[s], p.project, p.session?.title || t.create]
              .filter(Boolean)
              .join(" / ");
        return (
          <g
            key={i}
            fill={
              {
                busy: "var(--ok)",
                waiting: "var(--warn)",
                error: "var(--bad)",
                idle: "var(--gold)",
              }[s]
            }
            opacity={!mini && current && p !== current ? 0.28 : 1}
            className={s === "busy" && !current ? "spin" : ""}
            {...(!mini && p
              ? {
                  role: "button",
                  tabIndex: 0,
                  "aria-label": msg,
                  onMouseEnter: () => {
                    place(paths[0].top);
                    set(p.name);
                  },
                  onFocus: () => {
                    place(paths[0].top);
                    set(p.name);
                  },
                  onBlur: () => set(null),
                  onClick: () => go(p),
                  onKeyDown: (e) => {
                    if (["Enter", " "].includes(e.key)) {
                      e.preventDefault();
                      go(p);
                    }
                    if (e.key === "Escape") set(null);
                  },
                }
              : {})}
          >
            {paths.map(({ d, j, mirror }, k) => (
              <path
                key={k}
                transform={mirror ? "translate(440 0) scale(-1 1)" : undefined}
                stroke="var(--paper)"
                strokeWidth="1.6"
                opacity={[1, 0.76, 0.56, 0.85, 0.66][j]}
                d={d}
              />
            ))}
          </g>
        );
      })}
      <g pointerEvents="none" aria-hidden="true" stroke="var(--paper)" strokeLinejoin="miter">
        <path fill="var(--gold)" strokeWidth="2" d="M220 39 233 76 220 86 207 76Z M220 89 236 100 220 144 204 100Z M220 149 233 177 220 209 207 177Z" />
        <g className={alert ? "eye-facets alarm-eyes" : "eye-facets ready-eyes"}
           strokeWidth={mini ? 5 : 2.5}>
          {[false, true].map(mirror => (
            <path key={String(mirror)} transform={mirror ? "translate(440 0) scale(-1 1)" : undefined}
              d={mini ? "M166 64 216 85 216 111 185 102Z" : "M190 73 218 86 216 99 200 93Z"} />
          ))}
        </g>
      </g>
    </svg>
  );
  if (mini) return svg;
  return (
    <div className="stage">
      <div className="sky">
        {svg}
        {alert&&<button type="button" className="eye-target" onClick={alert.jump} aria-label={alert.label} title={alert.label}/>}
        {current && (
          <div
            role="tooltip"
            className="tip"
            style={bottom ? { bottom: 0 } : { top: 0 }}
          >
            <div className="line">
              <bdi className="clip accent">{current.label}</bdi>
              <Mark state={current.status} t={t} full />
            </div>
            <small className="clip">{current.project}</small>
            <div className="clip">{current.session?.title || t.create}</div>
          </div>
        )}
      </div>
      {alert&&<button className="urgent-action line full" onClick={alert.jump} title={alert.label}><b className="alarm-count">{alert.count}</b><span className="clip">{alert.label}</span></button>}
      <div className="motto">{t.motto}</div>
      <center>
        <small>{t.hint}</small>
      </center>
      {count > 1 && (
        <div className="line">
          {Array.from({ length: count }, (_, n) => (
            <button
              key={n}
              aria-current={segment === n ? "page" : undefined}
              className={segment === n ? "selected" : ""}
              onClick={() => {
                page(n);
                set(null);
              }}
            >
              {n + 1}
            </button>
          ))}
        </div>
      )}
      <div className="roster">
        {people
          .filter((p) => shown.includes(p))
          .map((p) => (
            <button
              className={"line " + (hot === p.name ? "selected" : "")}
              key={p.name}
              onMouseEnter={() => set(p.name)}
              onMouseLeave={() => set(null)}
              onClick={() => go(p)}
              onFocus={() => set(p.name)}
              onBlur={() => set(null)}
              title={`${p.label} / ${p.session?.title || t.create}`}
            >
              <bdi className="clip flex">{p.label}</bdi>
              <Mark state={p.status} t={t} full />
            </button>
          ))}
      </div>
    </div>
  );
}