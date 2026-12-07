"use client";

import { changeOf, formatMeasure, monthLabel, ReportContent, ReportData, ReportMeasure, ReportTrend, SOCIAL_PLATFORMS, SocialStat, socialChange } from "@/lib/reports/types";
import TrendChart, { TREND_STYLES } from "@/components/reports/TrendChart";

/** Follower growth: earlier month ends, then this month (from 0 if the page started this month) */
function socialTrend(x: SocialStat, period: ReportData["period"]): ReportTrend | null {
  if (x.followers === null) return null;
  const monthEnd = (m: string) => {
    const [y, mo] = m.split("-").map(Number);
    return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
  };
  const points = [
    ...(x.startedThisMonth ? [{ start: period.start, end: period.start, value: 0 }] : []),
    ...(x.history ?? []).filter((h) => h.followers !== null).map((h) => ({ start: monthEnd(h.month), end: monthEnd(h.month), value: h.followers as number })),
    ...(!x.startedThisMonth && !x.history?.length && x.previousFollowers !== null
      ? [{ start: period.start, end: period.start, value: x.previousFollowers }]
      : []),
    { start: period.end, end: period.end, value: x.followers },
  ];
  const p = SOCIAL_PLATFORMS[x.platform];
  return points.length >= 2 ? { key: `social_${x.platform}`, label: `${p.name} ${p.followers}`, points } : null;
}

// One monthly report, as the client reads it on screen and as the PDF prints.
// Used by the client's report page, the admin copy and the admin editor preview,
// so all three always match.

const GROUPS: [ReportMeasure["group"], string][] = [
  ["search", "Google search"],
  ["website", "Your website"],
  ["ads", "Google Ads"],
];

const fmtDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export default function ReportDocument({
  companyName,
  data,
  content,
}: {
  companyName: string;
  data: ReportData;
  content: ReportContent;
}) {
  const groups = GROUPS.map(([key, title]) => ({ key, title, measures: data.measures.filter((m) => m.group === key) })).filter((g) => g.measures.length);

  return (
    <article className="rd">
      <style>{REPORT_STYLES}</style>
      <style>{TREND_STYLES}</style>
      <header className="rd-head">
        <div className="rd-brand">
          <span className="rd-mark" aria-hidden>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M13 2L4.5 12.5H11L9 22L18.5 10.5H12L13 2Z" fill="white" /></svg>
          </span>
          Scramble Marketing
        </div>
        <p className="rd-kicker">Monthly report · {companyName}</p>
        <h1 className="rd-title">{monthLabel(data.month)}</h1>
        <p className="rd-period">
          {fmtDate(data.period.start)} to {fmtDate(data.period.end)}, compared with {monthLabel(data.previousPeriod.start.slice(0, 7))}
        </p>
      </header>

      {content.headline && <p className="rd-headline">{content.headline}</p>}
      {content.summary && content.summary.split(/\n{2,}/).map((p, i) => <p key={i} className="rd-summary">{p}</p>)}

      {content.highlights.length > 0 && (
        <section className="rd-section">
          <h2 className="rd-h2">Highlights</h2>
          <ul className="rd-bullets">{content.highlights.map((h, i) => <li key={i}>{h}</li>)}</ul>
        </section>
      )}

      {!!data.trends?.length && (
        <section className="rd-section">
          <h2 className="rd-h2">How things are growing</h2>
          <div className="rd-charts">
            {data.trends.map((t) => <TrendChart key={t.key} trend={t} />)}
          </div>
        </section>
      )}

      {groups.map((g) => (
        <section className="rd-section" key={g.key}>
          <h2 className="rd-h2">{g.title}</h2>
          <div className="rd-grid">
            {g.measures.map((m) => {
              const change = changeOf(m);
              return (
                <div className="rd-measure" key={m.key}>
                  <span className="rd-label">{m.label}</span>
                  <span className="rd-value">{formatMeasure(m.value, m)}</span>
                  {change && <span className={`rd-change ${change.tone}`}>{change.text}</span>}
                  {m.baseline !== null && (
                    <span className="rd-base">When we started: {formatMeasure(m.baseline, m)}</span>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}

      {!!data.social?.length && (
        <section className="rd-section">
          <h2 className="rd-h2">Social media</h2>
          <div className="rd-grid">
            {data.social.flatMap((x) => {
              const p = SOCIAL_PLATFORMS[x.platform];
              const cards: [string, number | null, number | null, string][] = [
                [`${p.name} ${p.followers}`, x.followers, x.previousFollowers, "At the end of the month"],
                [`${p.name} ${p.views}`, x.views, x.previousViews, "During the month"],
              ];
              return cards
                .filter(([, v]) => v !== null)
                .map(([label, v, before, when]) => {
                  const change = socialChange(v, before, x.startedThisMonth);
                  return (
                    <div className="rd-measure" key={label}>
                      <span className="rd-label">{label}</span>
                      <span className="rd-value">{(v as number).toLocaleString("en-GB")}</span>
                      {change && <span className={`rd-change ${change.startsWith("−") ? "bad" : change.startsWith("Same") ? "flat" : "good"}`}>{change}</span>}
                      <span className="rd-base">{when}</span>
                    </div>
                  );
                });
            })}
          </div>
          {data.social.some((x) => socialTrend(x, data.period)) && (
            <div className="rd-charts" style={{ marginTop: 12 }}>
              {data.social.map((x) => {
                const t = socialTrend(x, data.period);
                return t ? <TrendChart key={t.key} trend={t} pointLabel="point" /> : null;
              })}
            </div>
          )}
        </section>
      )}

      {data.newPageOne.length > 0 && (
        <section className="rd-section">
          <h2 className="rd-h2">New on page one of Google</h2>
          <p className="rd-note-sm">Searches where your website moved into the top ten results this month.</p>
          <table className="rd-table">
            <thead><tr><th>Search</th><th>Position</th><th>Last month</th></tr></thead>
            <tbody>
              {data.newPageOne.map((q) => (
                <tr key={q.query}>
                  <td>{q.query}</td>
                  <td>{q.position.toFixed(1)}</td>
                  <td>{q.previousPosition ? q.previousPosition.toFixed(1) : "Not showing"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {data.topQueries.length > 0 && (
        <section className="rd-section">
          <h2 className="rd-h2">What people searched to find you</h2>
          <table className="rd-table">
            <thead><tr><th>Search</th><th>Clicks</th><th>Times seen</th><th>Position</th></tr></thead>
            <tbody>
              {data.topQueries.map((q) => (
                <tr key={q.query}>
                  <td>{q.query}</td>
                  <td>{q.clicks.toLocaleString("en-GB")}</td>
                  <td>{q.impressions.toLocaleString("en-GB")}</td>
                  <td>{q.position.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {content.workCompleted.length > 0 && (
        <section className="rd-section">
          <h2 className="rd-h2">Work we completed</h2>
          <ul className="rd-bullets rd-done">{content.workCompleted.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </section>
      )}

      {content.nextSteps.length > 0 && (
        <section className="rd-section">
          <h2 className="rd-h2">Next month</h2>
          <ul className="rd-bullets">{content.nextSteps.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </section>
      )}

      {content.note && <p className="rd-note">{content.note}</p>}

      <footer className="rd-foot">
        Figures from Google Search Console, Google Analytics{data.measures.some((m) => m.group === "ads") ? " and Google Ads" : ""}
        {data.social?.length ? `, and ${data.social.map((x) => SOCIAL_PLATFORMS[x.platform].name).join(" and ")} as recorded by our team` : ""}.
        {data.baselineFrom ? ` “When we started” is the 28 days up to ${fmtDate(data.baselineFrom)}, before our work began.` : ""}
        {" "}Any questions, just reply to us or get in touch with the Scramble team.
      </footer>
    </article>
  );
}

export const REPORT_STYLES = `
  .rd { background: white; border-radius: 20px; padding: 40px 44px; box-shadow: 0 10px 28px rgba(45,127,224,0.08); color: #16243a; font-family: inherit; max-width: 880px; margin: 0 auto; }
  .rd-head { border-bottom: 2px solid #2d7fe0; padding-bottom: 18px; margin-bottom: 22px; }
  .rd-brand { display: flex; align-items: center; gap: 8px; font-weight: 800; font-size: 14px; color: #2d7fe0; margin-bottom: 18px; }
  .rd-mark { width: 26px; height: 26px; border-radius: 8px; background: #2d7fe0; display: inline-flex; align-items: center; justify-content: center; }
  .rd-kicker { margin: 0; font-size: 13px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: #8a97ab; }
  .rd-title { margin: 4px 0 6px; font-size: 34px; font-weight: 800; }
  .rd-period { margin: 0; font-size: 14px; color: #5a6b82; }
  .rd-headline { font-size: 21px; font-weight: 800; line-height: 1.4; margin: 0 0 12px; }
  .rd-summary { font-size: 16px; line-height: 1.7; color: #3a4a62; margin: 0 0 12px; }
  .rd-section { margin-top: 28px; break-inside: avoid; page-break-inside: avoid; }
  .rd-h2 { font-size: 18px; font-weight: 800; margin: 0 0 12px; }
  .rd-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
  .rd-charts { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; }
  .rd-measure { display: flex; flex-direction: column; gap: 4px; border: 1px solid rgba(122,178,255,0.3); border-radius: 14px; padding: 14px 16px; break-inside: avoid; }
  .rd-label { font-size: 13px; font-weight: 700; color: #5a6b82; }
  .rd-value { font-size: 26px; font-weight: 800; }
  .rd-change { font-size: 13px; font-weight: 700; }
  .rd-change.good { color: #138a4b; }
  .rd-change.bad { color: #c2410c; }
  .rd-change.flat { color: #5a6b82; }
  .rd-base { font-size: 12px; color: #8a97ab; }
  .rd-bullets { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 8px; font-size: 15px; line-height: 1.6; color: #3a4a62; }
  .rd-done li::marker { color: #2d7fe0; }
  .rd-table { width: 100%; border-collapse: collapse; font-size: 14px; }
  .rd-table th { text-align: left; font-size: 12px; text-transform: uppercase; letter-spacing: 0.03em; color: #8a97ab; padding: 6px 8px; border-bottom: 1px solid rgba(122,178,255,0.3); }
  .rd-table td { padding: 8px; border-bottom: 1px solid rgba(122,178,255,0.15); color: #3a4a62; }
  .rd-table td:not(:first-child), .rd-table th:not(:first-child) { text-align: right; white-space: nowrap; }
  .rd-note-sm { font-size: 14px; color: #5a6b82; margin: -6px 0 10px; }
  .rd-note { margin-top: 26px; padding: 14px 16px; border-radius: 12px; background: #f1f6fd; font-size: 14px; line-height: 1.6; color: #3a4a62; }
  .rd-foot { margin-top: 30px; padding-top: 14px; border-top: 1px solid rgba(122,178,255,0.3); font-size: 12px; line-height: 1.6; color: #8a97ab; }
  @media (max-width: 640px) {
    .rd { padding: 24px 18px; border-radius: 14px; }
    .rd-title { font-size: 28px; }
    .rd-table { font-size: 13px; }
  }
  @media print {
    @page { size: A4; margin: 14mm; }
    body, .sc-root { background: white !important; }
    .no-print { display: none !important; }
    .rd { box-shadow: none; padding: 0; max-width: none; border-radius: 0; }
    .rd, .rd * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
`;
