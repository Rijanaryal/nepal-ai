import { useEffect } from "react";

const SEEN_KEY = "nepal-ai:tu-notice-seen:v1";

export default function TuNoticeWatcher({ onNewNotices }) {
  useEffect(() => {
    let stopped = false;
    async function check() {
      try {
        const response = await fetch("/api/tu/notices", { cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json();
        if (stopped || !Array.isArray(data.notices)) return;
        let seen = [];
        try { seen = JSON.parse(localStorage.getItem(SEEN_KEY) || "null"); } catch {}
        // First visit establishes a baseline so users are not alerted about every old notice.
        if (!Array.isArray(seen)) {
          localStorage.setItem(SEEN_KEY, JSON.stringify(data.notices.map((item) => item.id).slice(-500)));
          return;
        }
        const known = new Set(seen);
        const fresh = data.notices.filter((item) => !known.has(item.id));
        if (fresh.length) {
          onNewNotices?.(fresh);
          localStorage.setItem(SEEN_KEY, JSON.stringify([...new Set([...seen, ...data.notices.map((item) => item.id)])].slice(-500)));
        }
      } catch {
        // A notice site can be temporarily unavailable; retry on the next interval.
      }
    }
    check();
    const timer = window.setInterval(check, 30 * 60 * 1000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [onNewNotices]);
  return null;
}
