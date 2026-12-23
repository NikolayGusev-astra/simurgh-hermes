import { useEffect, useState } from "react";
import { useValue } from "@hermes/plugin-sdk";
import { candidates, revision } from "./gull.mjs";
const copy = {
  ru: "Чайка-менеджмент|Коллеги, как дела?|Да|Нет|Пусть живёт|Раздать поручения|Остановить всех|Облететь снова|Закрыть|Ждут меня · 48 ч|Да: продолжать в фоне каждые 5 мин, до 6 запусков. Нет: убрать из «Ждут меня». Пусть живёт: ничего не менять.|Задача|Ответ|Нужен человек|Остался шаг|Проверить|Журнал|Остановить|Вернуть скрытые|Под контролем|Нет кандидатов|Запуск|В работе|Пауза|Не подтверждено · проверьте /loop status|Остановлено|Скрыто|Пропущено: проверьте чат и /loop|Цикл завершён|Лимит запусков|Остановка отменяет следующие запуски, не выполненные действия.|Всем|Ожидает проверки|Рекомендация",
  en: "Seagull management|How’s everyone doing?|Yes|No|Let it be|Apply decisions|Stop all|Scan again|Close|Waiting for me · 48h|Yes: continue in background every 5 min, up to 6 runs. No: dismiss. Let it be: leave unchanged.|Task|Reply|Needs input|Next step|Review|History|Stop|Restore dismissed|Supervised|No candidates|Starting|Active|Paused|Unconfirmed · check /loop status|Stopped|Dismissed|Skipped: check chat and /loop|Loop ended|Run limit|Stopping prevents future runs, not actions already taken.|All|Pending review|Suggestion",
  ar: "إدارة النورس|كيف الحال يا زملاء؟|نعم|لا|اتركه|تطبيق|إيقاف الكل|فحص جديد|إغلاق|بانتظاري · ٤٨ ساعة|نعم: متابعة كل ٥ دقائق حتى ٦ مرات. لا: إخفاء. اتركه: بلا تغيير.|المهمة|الرد|بحاجة لقرار|خطوة متبقية|مراجعة|السجل|إيقاف|استعادة المخفي|تحت الإشراف|لا مهام|بدء|نشط|متوقف مؤقتا|تحقق من ‎/loop status|متوقف|مخفي|راجع المحادثة و ‎/loop|انتهت الدورة|حد المحاولات|الإيقاف يمنع التشغيل التالي فقط.|الكل|بانتظار المراجعة|اقتراح",
  fa: "مدیریت مرغ دریایی|همکاران، چه خبر؟|بله|نه|رهایش کن|اعمال|توقف همه|بررسی مجدد|بستن|منتظر من · ۴۸ ساعت|بله: ادامه هر ۵ دقیقه تا ۶ بار. نه: پنهان کردن. رهایش کن: بدون تغییر.|کار|پاسخ|نیاز به تصمیم|گام بعدی|بررسی|تاریخچه|توقف|بازگرداندن|زیر نظر|موردی نیست|شروع|فعال|مکث|بررسی ‎/loop status|متوقف|پنهان|گفتگو و ‎/loop را بررسی کنید|چرخه پایان یافت|سقف اجرا|توقف فقط از اجرای بعدی جلوگیری می‌کند.|همه|در انتظار بررسی|پیشنهاد",
};
const words = (lang) => (copy[lang] ?? copy.en).split("|");
const status = [
  "pending",
  "active",
  "paused",
  "unknown",
  "stopped",
  "dismissed",
  "skipped",
  "ended",
  "limit",
];
const choices = ["yes", "no", "stay"];
// Left-facing silhouette. The leading edge, head and bill share a single facet.
const facets = [
  ["#829ab2", "23,23 15,13 22,14 32,22"],
  ["#53657b", "14,12 3,7 19,9 21,13"],
  ["#acbacd", "21,9 30,11 37,19 24,13"],
  ["#7895af", "25,15 37,20 40,23 33,23"],
  ["#f5fafc", "0,29 11,23 17,23 24,28 11,28 9,27"],
  ["#c9dbe5", "13,29 26,29 38,35 26,34"],
  ["#96b1c6", "19,24 37,24 48,28 26,28"],
  ["#829ab2", "30,29 56,29 40,35"],
  ["#53657b", "45,35 59,29 74,32 64,33"],
  ["#7895af", "51,28 66,25 79,26 65,29"],
  ["#ebf6ff", "28,23 46,5 55,9 41,25"],
  ["#acbacd", "43,25 57,10 64,11 51,24"],
  ["#c9dbe5", "48,4 65,4 81,11 58,8"],
  ["#829ab2", "62,10 82,13 90,18 73,15"],
  ["#53657b", "66,12 79,18 69,17 58,21"],
];
export function GullButton({ lang, manager, shown, toggle }) {
  const t = words(lang),
    state = useValue(manager.state),
    jobs = Object.values(state.jobs ?? {});
  const count = jobs.filter((j) =>
    ["active", "pending"].includes(j.status),
  ).length;
  const title = `${t[0]} · ${t[19]}: ${count}`;
  return (
    <button
      className="sg-bird"
      data-on={!!count}
      title={title}
      aria-label={title}
      aria-expanded={shown}
      onClick={toggle}
      onContextMenu={(e) => {
        e.preventDefault();
        toggle();
      }}
    >
      <svg viewBox="0 0 90 40" width="42" height="24" aria-hidden="true">
        {facets.map(([fill, points], i) => (
          <polygon
            key={points}
            fill={fill}
            points={points}
            style={{ animationDelay: `${-2 + i * 0.095}s` }}
          />
        ))}
      </svg>
      {jobs.length > count && <b className="waiting">!</b>}
    </button>
  );
}
const clip = (text) => text?.replace(/\s+/g, " ").slice(0, 200) || "—";
export function GullPanel({ people, lang, service, close, open, refresh }) {
  const { manager, api } = service,
    t = words(lang),
    state = useValue(manager.state),
    jobs = Object.values(state.jobs ?? {});
  const [batch, setBatch] = useState(0),
    [rows, setRows] = useState([]),
    [picks, pick] = useState({}),
    [loading, load] = useState(true);
  const disabled = state.busy || loading;
  useEffect(() => {
    let cancelled = false;
    load(true);
    setRows([]);
    pick({});
    async function scan() {
      await manager.check();
      const items = candidates(people, manager.state.get().jobs ?? {});
      const out = [];
      for (const item of items) {
        if (cancelled) return;
        try {
          const preview = await api.gull.preview(item);
          out.push({ ...item, preview });
        } catch {
          out.push(item);
        }
      }
      if (!cancelled) {
        setRows(out);
        load(false);
      }
    }
    void scan();
    return () => {
      cancelled = true;
    };
  }, [batch]);
  const count = (choice) =>
    rows.filter((i) => i.preview && (picks[revision(i)] ?? "stay") === choice)
      .length;
  const title = ({ profile, s }) =>
    people.find((p) => p.name === profile)?.sessions.find((x) => x.id === s.id)
      ?.title || s.id;
  const apply = async () => {
    await manager.apply(
      rows
        .filter((i) => i.preview)
        .map((i) => ({ ...i, choice: picks[revision(i)] ?? "stay" })),
    );
    setRows((r) =>
      r.filter((i) => !picks[revision(i)] || picks[revision(i)] === "stay"),
    );
    pick({});
    void refresh();
  };
  return (
    <section className="sg-panel" aria-label={t[0]}>
      <header>
        <strong>{t[1]}</strong>
        <button className="end" aria-label={t[8]} onClick={close}>
          ×
        </button>
      </header>
      <div className="sg-list">
        <div className="line">
          <b>
            {t[19]} · {jobs.length}
          </b>
          <button
            className="end"
            disabled={disabled}
            onClick={() => setBatch(batch + 1)}
          >
            ↻ {t[7]}
          </button>
        </div>
        {jobs.map((j) => (
          <article key={j.nonce}>
            <button onClick={() => open({ name: j.profile }, j.s.id)}>
              {j.profile} / {title(j)}
            </button>
            <div>
              {t[21 + status.indexOf(j.status)]} · {j.ticks ?? 0}/6{" "}
              <button disabled={state.busy} onClick={() => manager.stop(j)}>
                {t[17]}
              </button>
            </div>
          </article>
        ))}
        {jobs.length > 0 && (
          <>
            <button
              className="error"
              disabled={state.busy}
              onClick={manager.off}
            >
              {t[6]}
            </button>
            <small>{t[30]}</small>
          </>
        )}
        {state.undo?.length > 0 && (
          <button className="accent" disabled={disabled} onClick={manager.undo}>
            {t[18]}
          </button>
        )}
        {state.history?.length > 0 && (
          <details open={state.history[0].status === "skipped"}>
            <summary>{t[16]}</summary>
            {state.history.map((e, i) => (
              <div key={i}>
                <small>
                  {new Date(e.at).toLocaleTimeString()} · {e.profile} /{" "}
                  {title({ ...e, s: { id: e.id } })} ·{" "}
                  {t[21 + status.indexOf(e.status)]}
                </small>
              </div>
            ))}
          </details>
        )}
        <h4>
          {t[9]} · {loading ? "…" : rows.length}
        </h4>
        <p>{t[10]}</p>
        {!loading && !rows.length && <p>{t[20]}</p>}
        {rows.length > 0 && (
          <div className="sg-options">
            {choices.map((c, i) => (
              <button
                key={c}
                disabled={disabled}
                onClick={() =>
                  pick(
                    Object.fromEntries(
                      rows.map((r) => [
                        revision(r),
                        c === "yes" && !r.preview?.task ? "stay" : c,
                      ]),
                    ),
                  )
                }
              >
                {t[31]}: {t[i + 2]}
              </button>
            ))}
          </div>
        )}
        {rows.map((item) => {
          const { profile, s, preview: v } = item,
            k = revision(item);
          return (
            <article key={k}>
              <button
                className="accent"
                onClick={() => open({ name: profile }, s.id)}
              >
                {profile} / {s.title || s.id}
              </button>
              {!v ? (
                <p>{t[27]}</p>
              ) : (
                <>
                  <div>
                    <b>{t[11]}:</b> <bdi>{clip(v.task)}</bdi>
                  </div>
                  <div>
                    <b>{t[12]}:</b> <bdi>{clip(v.reply)}</bdi>
                  </div>
                  <small>
                    {
                      t[
                        v.reason === "gate"
                          ? 13
                          : v.reason === "pending"
                            ? 14
                            : 15
                      ]
                    }{" "}
                    · {t[33]}: {t[2 + choices.indexOf(v.choice)]}
                  </small>
                  <div
                    className="sg-options"
                    role="group"
                    aria-label={s.title || s.id}
                  >
                    {choices.map((c, i) => (
                      <button
                        key={c}
                        disabled={disabled || (c === "yes" && !v.task)}
                        aria-pressed={(picks[k] ?? "stay") === c}
                        onClick={() => pick({ ...picks, [k]: c })}
                      >
                        {t[2 + i]}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </article>
          );
        })}
      </div>
      <footer>
        <small>
          {choices.map((c, i) => `${t[2 + i]}: ${count(c)}`).join(" · ")}
        </small>
        <button
          disabled={disabled || (!count("yes") && !count("no"))}
          onClick={apply}
        >
          {state.busy ? "…" : t[5]}
        </button>
      </footer>
    </section>
  );
}
