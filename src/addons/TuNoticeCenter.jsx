import { useEffect, useState } from "react";
import "./addons.css";

const SEEN_KEY = "nepal-ai:tu-notice-seen:v1";

export default function TuNoticeCenter({ language = "en", onNewNotices }) {
  const [notices, setNotices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastChecked, setLastChecked] = useState(null);
  const [newCount, setNewCount] = useState(0);
  const isNepali = language === "ne";

function formatNoticeDate(value) {
  const match = String(value || "").match(
    /\b(20\d{2})[./-](\d{1,2})[./-](\d{1,2})\b/
  );

  if (!match) return "Date unavailable";

  const [, year, month, day] = match;

  return `${year}/${month.padStart(2, "0")}/${day.padStart(2, "0")}`;
}

  async function refresh({ announce = true } = {}) {
    setLoading(true);
    try {
      const response = await fetch("/api/tu/notices", {
        cache: "no-store",
        headers: { Accept: "application/json" },
      });

      const raw = await response.text();
      let result;
      try {
        result = raw ? JSON.parse(raw) : {};
      } catch {
        throw new Error(
          response.status >= 500
            ? "The NEPAL AI server is temporarily unavailable. Please try again."
            : "The notice service returned an unreadable response."
        );
      }

      if (!response.ok) {
        throw new Error(result.error || "Could not check TU notices.");
      }

      const incoming = Array.isArray(result.notices) ? result.notices : [];
      let seenItems = [];
      try {
        const parsed = JSON.parse(localStorage.getItem(SEEN_KEY) || "[]");
        if (Array.isArray(parsed)) seenItems = parsed;
      } catch {
        seenItems = [];
      }

      const seen = new Set(seenItems);
      const fresh = incoming.filter((notice) => notice?.id && !seen.has(notice.id));
      setNotices(incoming);
      setLastChecked(result.checkedAt || new Date().toISOString());
      setError("");

      if (announce && seen.size > 0 && fresh.length > 0) {
        setNewCount(fresh.length);
        onNewNotices?.(fresh);
      }

      const nextSeen = [...new Set([
        ...seen,
        ...incoming.map((notice) => notice?.id).filter(Boolean),
      ])].slice(-500);
      try {
        localStorage.setItem(SEEN_KEY, JSON.stringify(nextSeen));
      } catch {
        // Notice viewing should continue even if browser storage is unavailable.
      }
    } catch (err) {
      setError(err?.message || "Could not check TU notices right now.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh({ announce: true });
    const timer = window.setInterval(() => refresh({ announce: true }), 30 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <section className="nai-notice-panel">
      <header className="nai-notice-header">
        <div>
          <span className="nai-eyebrow">TRIBHUVAN UNIVERSITY</span>
          <h3>{isNepali ? "क्याम्पस सूचना" : "Campus notices"}</h3>
          <p>{isNepali ? "आधिकारिक क्याम्पस सूचना पृष्ठहरू" : "Official campus notice pages"}</p>
        </div>
        <button type="button" className="nai-notice-refresh" onClick={() => refresh({ announce: true })} disabled={loading}>
          {loading ? "…" : isNepali ? "रिफ्रेस" : "Refresh"}
        </button>
      </header>

      {newCount > 0 && <p className="nai-notice-new" role="status">{isNepali ? `${newCount} नयाँ सूचना भेटियो।` : `${newCount} new notice(s) found.`}</p>}
      {error && <p className="nai-billing-alert" role="alert">{error}</p>}
      {loading && notices.length === 0 && <p>{isNepali ? "सूचना जाँच हुँदैछ…" : "Checking official notice pages…"}</p>}
      {!loading && !error && notices.length === 0 && <p>{isNepali ? "अहिले सूचना प्राप्त भएन।" : "No notices could be extracted right now."}</p>}

      <div className="nai-notice-list">
        {notices.slice(0, 12).map((notice) => (
          <a className="nai-notice-item" href={notice.url} target="_blank" rel="noopener noreferrer" key={notice.id}>
            <span className="nai-notice-source">{notice.institution}</span>
            <strong>{notice.title}</strong>
{notice.dateText && <small>{formatNoticeDate(notice.dateText)}</small>}          </a>
        ))}
      </div>

      {lastChecked && <small className="nai-muted">{isNepali ? "अन्तिम जाँच" : "Last checked"}: {new Date(lastChecked).toLocaleString()}</small>}
      <small className="nai-muted">{isNepali ? "नयाँ सूचना जाँच एप खुला हुँदा प्रत्येक ३० मिनेटमा हुन्छ।" : "New notices are checked every 30 minutes while NEPAL AI is open."}</small>
    </section>
  );
}
