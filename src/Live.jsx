import { useEffect, useState, useSyncExternalStore } from "react";
import { quiet } from "./activity.mjs";
const labels = {
  ru: [
    "Живая активность",
    "Компактно",
    "Подробно",
    "Журнал",
    "Выключено",
    "Нет новых событий",
    "Формирует ответ",
    "В работе",
    "Готово",
    "Ошибка",
    "Нет результата",
    "Читает",
    "Записывает",
    "Изменяет",
    "Ищет в файлах",
    "Выполняет",
    "Ищет в интернете",
    "Открывает страницу",
    "Загружает навык",
    "Запускает подзадачу",
    "Выполняет код",
    "Последнее",
  ],
  en: [
    "Live activity",
    "Compact",
    "Details",
    "Log",
    "Off",
    "No new events",
    "Writing reply",
    "Working",
    "Done",
    "Error",
    "No result",
    "Reading",
    "Writing",
    "Editing",
    "Searching files",
    "Running",
    "Searching the web",
    "Opening page",
    "Loading skill",
    "Delegating",
    "Running code",
    "Latest",
  ],
  ar: [
    "النشاط المباشر",
    "موجز",
    "تفاصيل",
    "السجل",
    "إيقاف",
    "لا أحداث جديدة",
    "يكتب الرد",
    "يعمل",
    "تم",
    "خطأ",
    "لا نتيجة",
    "يقرأ",
    "يكتب",
    "يعدّل",
    "يبحث في الملفات",
    "ينفّذ",
    "يبحث في الويب",
    "يفتح صفحة",
    "يحمّل مهارة",
    "يفوّض",
    "ينفّذ الشفرة",
    "الأخير",
  ],
  fa: [
    "فعالیت زنده",
    "کوتاه",
    "جزئیات",
    "گزارش",
    "خاموش",
    "بدون رویداد تازه",
    "در حال پاسخ",
    "در حال کار",
    "انجام شد",
    "خطا",
    "بدون نتیجه",
    "خواندن",
    "نوشتن",
    "ویرایش",
    "جستجوی فایل",
    "اجرا",
    "جستجوی وب",
    "باز کردن صفحه",
    "بارگیری مهارت",
    "واگذاری",
    "اجرای کد",
    "آخرین",
  ],
};
const tools = [
  "read_file",
  "write_file",
  "patch",
  "search_files",
  "terminal",
  "web_search",
  "web_extract",
  "skill_view",
  "delegate_task",
  "execute_code",
];
export function LiveMode({ lang, mode, save }) {
  const t = labels[lang];
  return (
    <label>
      {t[0]}{" "}
      <select
        aria-label={t[0]}
        value={mode}
        onChange={(e) => save({ liveMode: e.target.value })}
      >
        {["compact", "detail", "log", "off"].map((m, i) => (
          <option key={m} value={m}>
            {t[i + 1]}
          </option>
        ))}
      </select>
    </label>
  );
}
function clock(ms) {
  const secs = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
}
export function Live({ log, session, profile, lang, mode }) {
  const t = labels[lang];
  const entry = useSyncExternalStore(log.subscribe, () =>
    log.get(session.runtimeId, profile),
  );
  const [, tick] = useState(0);
  const busy = session.status === "busy" && entry && entry.phase !== "idle";
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(timer);
  }, [!!busy]);
  if (!entry) return null;
  const now = Date.now();
  const calls = entry.calls.filter((c) => busy || c.state !== "running");
  const running = calls.filter((c) => c.state === "running");
  const current = running.at(-1);
  function label(c, compact = false) {
    const title = t[11 + tools.indexOf(c.tool)];
    const action = tools.includes(c.tool)
      ? title
      : c.tool.replace(/^mcp__/, "").replaceAll("__", " · ");
    return (
      <>
        {action} {!compact && c.detail && <bdi>{c.detail}</bdi>}
      </>
    );
  }
  function time(c) {
    return (
      <bdi>
        {c.state === "running" && c.percent != null ? `${c.percent}% · ` : ""}
        {c.start != null ? clock((c.end ?? now) - c.start) : ""}
      </bdi>
    );
  }
  const last = calls.at(-1);
  if (!busy && !last) return null;
  const summary = (
    <>
      {current ? (
        <>
          {label(current, mode === "compact")}{" "}
          {running.length > 1 ? `+${running.length - 1} ` : ""}· {time(current)}
        </>
      ) : busy ? (
        <>
          {entry.phase === "writing" ? t[6] : t[7]}
          {last && mode !== "compact" && (
            <>
              {" "}
              · {t[21]}: {label(last)}
            </>
          )}
        </>
      ) : (
        t[3] + " (" + calls.length + ")"
      )}
      {busy && quiet(entry, now) && (
        <span className="waiting">
          {" "}
          · {t[5]} {clock(now - entry.last)}
        </span>
      )}
    </>
  );
  if (!calls.length) return <div className="smg-live">{summary}</div>;
  return (
    <details className="smg-live" key={mode} open={mode === "log"}>
      <summary title={t[3]}>{summary}</summary>
      {calls.map((c) => (
        <div key={c.id} className={c.state === "failed" ? "error" : ""}>
          {
            {
              running: "● " + t[7],
              done: "✓ " + t[8],
              failed: "× " + t[9],
              interrupted: "– " + t[10],
            }[c.state]
          }{" "}
          · {label(c)} {time(c)}
        </div>
      ))}
    </details>
  );
}
