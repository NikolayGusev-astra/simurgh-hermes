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
export function Bird({ people, t, go, mini = false }) {
  const [hot, set] = useState(null),
    [bottom, place] = useState(false);
  const current = people.find((p) => p.name === hot);
  const fixed = [...people].sort((a, b) => a.slot - b.slot);
  const slots = [1, 2, 3, 4, 5, 0].map(
    (n, i) => fixed[fixed.length === 6 ? n : i % fixed.length],
  );
  const count = Math.ceil(people.length / 6);
  const [index, page] = useState(0);
  const segment = index < count ? index : 0;
  const shown = fixed.slice(segment * 6, segment * 6 + 6);
  const targets =
    people.length > 6 ? slots.map((_, i) => shown[i % shown.length]) : slots;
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
      {targets.map((p, i) => {
        const s = p?.status || "idle",
          msg =
            p &&
            [p.name, t[s], p.project, p.session?.title || t.create]
              .filter(Boolean)
              .join(" / ");
        return (
          <g
            key={i}
            transform={i % 2 ? "translate(440 0) scale(-1 1)" : ""}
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
                    place(i < 2);
                    set(p.name);
                  },
                  onFocus: () => {
                    place(i < 2);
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
            {feathers
              .slice(Math.floor(i / 2) * 5, Math.floor(i / 2) * 5 + 5)
              .map((d, j) => (
                <path
                  key={j}
                  stroke="var(--paper)"
                  strokeWidth="1.6"
                  opacity={[1, 0.76, 0.56, 0.85, 0.66][j]}
                  d={d}
                />
              ))}
          </g>
        );
      })}
      <path
        pointerEvents="none"
        fill="var(--gold)"
        stroke="var(--paper)"
        strokeWidth="2"
        d="M220 39 230 78 253 87 233 97 220 144 205 100 216 82Z M220 149 233 177 220 209 207 177Z"
      />
      <circle pointerEvents="none" cx="226" cy="86" r="3" fill="var(--paper)" />
    </svg>
  );
  if (mini) return svg;
  return (
    <div className="stage">
      <div className="sky">
        {svg}
        {current && (
          <div
            role="tooltip"
            className="tip"
            style={bottom ? { bottom: 0 } : { top: 0 }}
          >
            <div className="line">
              <bdi className="clip accent">{current.name}</bdi>
              <Mark state={current.status} t={t} full />
            </div>
            <small className="clip">{current.project}</small>
            <div className="clip">{current.session?.title || t.create}</div>
          </div>
        )}
      </div>
      <div className="motto">{t.motto}</div>
      <center>
        <small>{t.hint}</small>
      </center>
      {count > 1 && (
        <div className="line">
          {Array.from({ length: count }, (_, n) => (
            <button
              key={n}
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
              title={p.session?.title || t.create}
            >
              <bdi className="clip flex">{p.name}</bdi>
              <Mark state={p.status} t={t} full />
            </button>
          ))}
      </div>
    </div>
  );
}
