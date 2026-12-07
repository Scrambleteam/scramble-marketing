"use client";

import Link from "next/link";
import { LatestReportSummary, monthLabel } from "@/lib/reports/types";

import type { WorkItem } from "@/lib/client-activity";
export type ClientActivity = WorkItem;

const AREA_LABELS: Record<WorkItem["area"], string> = { seo: "SEO", keywords: "Keywords", backlinks: "Backlinks", audit: "Website check" };

/** A published monthly report in the client's list */
export interface ReportLink {
  id: string;
  month: string;
  published_at: string;
  headline: string | null;
}

// Tab bar and the Overview / Reports / Work in progress tab bodies of the
// client dashboard. Everything shown here is content the Scramble team has
// published; the Live data tab (the service cards) is rendered by the page.

export type ClientTab = "overview" | "reports" | "live" | "work";

export const CLIENT_TABS: [ClientTab, string][] = [
  ["overview", "Overview"],
  ["reports", "Reports"],
  ["live", "Live data"],
  ["work", "Work in progress"],
];

export function TabBar({ tab, onChange }: { tab: ClientTab; onChange: (t: ClientTab) => void }) {
  return (
    <div className="ct-bar" role="tablist" aria-label="Dashboard sections">
      {CLIENT_TABS.map(([key, label]) => (
        <button key={key} role="tab" aria-selected={tab === key} className={`ct-tab ${tab === key ? "on" : ""}`} onClick={() => onChange(key)}>
          {label}
        </button>
      ))}
    </div>
  );
}

const SECTIONS: { key: keyof Omit<LatestReportSummary, "id" | "month">; title: string; empty: string }[] = [
  { key: "highlights", title: "Wins this month", empty: "Your wins will appear here with your first monthly report." },
  { key: "nextSteps", title: "What’s next", empty: "What we’re doing next will appear here with your first monthly report." },
  { key: "workCompleted", title: "What we’ve worked on", empty: "The work we’ve completed will appear here with your first monthly report." },
];

const when = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** Wins, what's next and what we've worked on, all from the newest published monthly report */
export function OverviewTab({
  latestReport,
  reportHref,
}: {
  /** null: no report yet; undefined: loading */
  latestReport: LatestReportSummary | null | undefined;
  reportHref: (id: string) => string;
}) {
  if (latestReport === undefined) return <p className="ct-muted">Loading…</p>;
  return (
    <>
      {latestReport && (
        <p className="ct-from">
          From your {monthLabel(latestReport.month)} report ·{" "}
          <Link href={reportHref(latestReport.id)} className="ct-from-link">Read the full report →</Link>
        </p>
      )}
      <div className="ct-grid">
        {SECTIONS.map((s) => {
          const items = latestReport?.[s.key] ?? [];
          return (
            <section className="ct-card" key={s.key}>
              <h2 className="ct-card-title">{s.title}</h2>
              {items.length === 0 ? (
                <p className="ct-muted">{s.empty}</p>
              ) : (
                <ul className="ct-list ct-bullets">
                  {items.map((text, i) => <li key={i}>{text}</li>)}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}

/** The published monthly reports, newest first */
export function ReportsTab({
  reports,
  reportHref,
}: {
  /** Published monthly reports, newest first; null while loading */
  reports: ReportLink[] | null;
  reportHref: (id: string) => string;
}) {
  return (
    <section className="ct-card">
      <h2 className="ct-card-title">Monthly reports</h2>
      {reports === null ? (
        <p className="ct-muted">Loading…</p>
      ) : reports.length === 0 ? (
        <p className="ct-muted">Your first monthly report, with your results, the work we completed and what’s next, will appear here.</p>
      ) : (
        <ul className="ct-reports">
          {reports.map((r) => (
            <li key={r.id}>
              <Link href={reportHref(r.id)} className="ct-report">
                <span className="ct-report-month">{monthLabel(r.month)}</span>
                {r.headline && <span className="ct-report-head">{r.headline}</span>}
                <span className="ct-report-open">Read the report →</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Finished work, newest first, one plain sentence each */
export function WorkTab({ activity }: { activity: WorkItem[] | null }) {
  return (
    <section className="ct-card">
      <h2 className="ct-card-title">Work in progress</h2>
      {activity === null ? (
        <p className="ct-muted">Loading…</p>
      ) : activity.length === 0 ? (
        <p className="ct-muted">What we’re working on for you, and where it’s up to, will appear here.</p>
      ) : (
        <ul className="ct-list ct-activity">
          {activity.map((a) => (
            <li key={a.id}>
              <span className="ct-activity-top">
                <span className={`ct-area ct-area-${a.area}`}>{AREA_LABELS[a.area]}</span>
                <span className="ct-when">{when(a.created_at)}</span>
              </span>
              <span>{a.text}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export const CLIENT_TABS_STYLES = `
  .ct-bar { display: flex; gap: 4px; margin: 0 0 20px; border-bottom: 1px solid rgba(122,178,255,0.25); overflow-x: auto; }
  .ct-tab { padding: 12px 18px; background: none; border: none; border-bottom: 3px solid transparent; font-family: inherit; font-size: 15px; font-weight: 700; color: #8a97ab; cursor: pointer; white-space: nowrap; margin-bottom: -1px; }
  .ct-tab.on { color: #2d7fe0; border-bottom-color: #2d7fe0; }
  .ct-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 18px; }
  .ct-card { background: rgba(255,255,255,0.94); border: 1px solid rgba(122,178,255,0.18); border-radius: 20px; padding: 22px 24px; box-shadow: 0 10px 28px rgba(45,127,224,0.06); }
  .ct-card-title { font-size: 18px; font-weight: 800; color: #16243a; margin: 0 0 12px; }
  .ct-muted { font-size: 15px; color: #8a97ab; line-height: 1.6; margin: 0; }
  .ct-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
  .ct-list li { display: flex; flex-direction: column; gap: 2px; font-size: 15px; color: #3a4a62; line-height: 1.5; }
  .ct-when { font-size: 12px; color: #8a97ab; }
  .ct-bullets li { display: list-item; margin-left: 18px; list-style: disc; }
  .ct-bullets li::marker { color: #2d7fe0; }
  .ct-from { font-size: 14px; color: #5a6b82; margin: 0 0 12px; }
  .ct-from-link { color: #2d7fe0; font-weight: 700; text-decoration: none; }
  .ct-activity li { padding-bottom: 12px; border-bottom: 1px solid rgba(122,178,255,0.15); }
  .ct-activity li:last-child { border-bottom: none; padding-bottom: 0; }
  .ct-activity-top { display: flex; align-items: center; gap: 8px; }
  .ct-area { font-size: 12px; font-weight: 700; padding: 2px 8px; border-radius: 999px; background: #eef4fc; color: #2d7fe0; }
  .ct-area-keywords { background: #f1edfd; color: #6b46c1; }
  .ct-area-backlinks { background: #e7f7ee; color: #138a4b; }
  .ct-area-audit { background: #fff4e5; color: #9a5b00; }
  .ct-reports { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
  .ct-report { display: flex; flex-direction: column; gap: 4px; padding: 14px 16px; border-radius: 14px; border: 1px solid rgba(122,178,255,0.25); text-decoration: none; background: white; }
  .ct-report:hover { border-color: #2d7fe0; }
  .ct-report-month { font-size: 16px; font-weight: 800; color: #16243a; }
  .ct-report-head { font-size: 15px; color: #3a4a62; line-height: 1.5; }
  .ct-report-open { font-size: 14px; font-weight: 700; color: #2d7fe0; }
`;
