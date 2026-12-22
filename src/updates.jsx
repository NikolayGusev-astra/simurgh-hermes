import { useState, useEffect } from "react";
import { version } from "../package.json";
const labels = {
  ru: ["Автообновление каждые 2 ч", "Ошибка проверки", "Проверено"],
  en: ["Auto-update every 2 hours", "Check failed", "Checked"],
  ar: ["تحديث تلقائي كل ساعتين", "فشل التحقق", "تم التحقق"],
  fa: ["به‌روزرسانی خودکار هر دو ساعت", "بررسی ناموفق بود", "بررسی شد"],
};
// Only the separately installed standalone manager can apply signed releases.
// A catalog install never initiates an external request or rewrites its bundle.
export function UpdateSettings({ files, lang }) {
  const [info, set] = useState(null),
    [busy, lock] = useState(false);
  const [label, failed, checked] = labels[lang] ?? labels.en;
  useEffect(() => {
    let done = false;
    async function load() {
      if (!files?.readText) return;
      const flag = await files.readText("data", "updates-enabled.txt");
      if (!flag.ok || !["on", "off"].includes(flag.text.trim())) return;
      const status = await files.readText("data", "updates-status.json");
      const data = status.ok ? JSON.parse(status.text) : {};
      if (!done)
        set({
          on: flag.text.trim() === "on",
          at: data.at,
          error: data.ok === false,
        });
    }
    load().catch(() => {});
    return () => {
      done = true;
    };
  }, [files]);
  async function change(on) {
    lock(true);
    try {
      const value = on ? "on" : "off";
      const result = await files.writeText(
        "data",
        "updates-enabled.txt",
        value,
      );
      const verify = await files.readText("data", "updates-enabled.txt");
      if (!result.ok || !verify.ok || verify.text !== value) throw Error();
      set({ ...info, on });
    } catch {
      set({ ...info, error: true });
    } finally {
      lock(false);
    }
  }
  return (
    <div style={{ flexBasis: "100%", fontSize: "12px" }}>
      <bdi>Simurgh {version}</bdi>
      {info && (
        <>
          <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <input
              type="checkbox"
              style={{ width: "auto" }}
              checked={info.on}
              disabled={busy}
              onChange={(e) => change(e.target.checked)}
            />
            {label}
          </label>
          {info.on && info.at && (
            <small>
              {info.error ? failed : checked}:{" "}
              {new Date(info.at).toLocaleString(lang)}
            </small>
          )}
          {info.error && (!info.at || !info.on) && <small>{failed}</small>}
        </>
      )}
    </div>
  );
}
