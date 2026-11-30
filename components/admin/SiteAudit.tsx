"use client";

import { useEffect, useState } from "react";
import { authFetch } from "@/lib/api-client";
import TeamMemberPicker, { TeamMember } from "./TeamMemberPicker";

type Severity = "critical" | "important" | "minor";

interface Finding {
  type: string;
  severity: Severity;
  label: string;
  recommendation: string;
  count: number;
  items: { url: string; detail?: string }[];
}

interface Audit {
  id: string;
  start_url: string;
  status: "running" | "done" | "failed";
  started_at: string;
  finished_at: string | null;
  pages_crawled: number;
  truncated: boolean;
  summary: { critical?: number; important?: number; minor?: number; sitemap_urls?: number };
  findings: Finding[];
  error: string | null;
  run_by: string | null;
}

const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";

const SEVERITY_LABEL: Record<Severity, string> = { critical: "Critical", important: "Important", minor: "Minor" };

/**
 * Website audit for one client: crawls their own site (read-only), shows what
 * it found, and posts each issue type to the worker inbox. Internal only.
 */
export default function SiteAudit({
  clientId,
  member,
  onMemberChange,
}: {
  clientId: string;
  member: TeamMember | null;
  onMemberChange: (m: TeamMember) => void;
}) {
  const [audits, setAudits] = useState<Audit[] | null>(null);
  const [url, setUrl] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const load = () =>
    authFetch(`/api/admin/clients/${clientId}/audit`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { audits: Audit[]; defaultUrl: string | null }) => {
        setAudits(d.audits);
        setUrl((u) => u || d.defaultUrl || "");
      })
      .catch(() => {
        setLoadError(true);
        setAudits([]);
      });

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  const run = async () => {
    if (!member) return setError("Choose who you are first.");
    setRunning(true);
    setError("");
    setMessage("");
    const res = await authFetch(`/api/admin/clients/${clientId}/audit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ by: member, url: url || undefined }),
    });
    const data = await res.json().catch(() => ({}));
    setRunning(false);
    if (!res.ok) {
      setError(data.error || "The audit didn't finish. It may have timed out; try again.");
      await load();
      return;
    }
    setMessage(
      `Audit done: ${data.summary.pages_crawled} pages checked. ${data.inbox.posted} issue type${data.inbox.posted === 1 ? "" : "s"} posted to the inbox` +
        (data.inbox.verifiedFixed ? `, ${data.inbox.verifiedFixed} earlier issue${data.inbox.verifiedFixed === 1 ? "" : "s"} verified fixed.` : ".")
    );
    await load();
  };

  const latest = audits?.[0];
  const findings = latest?.status === "done" ? latest.findings : [];

  return (
    <div className="sa">
      <p className="ws-help">
        Crawls the client&apos;s website like Google would (read-only; it never changes anything on the site) and checks it
        for broken links, titles, descriptions, headings, sitemap and indexing problems. Each issue type is posted to the
        worker inbox. Issues that no longer show up on a later audit are marked as verified fixed.
      </p>

      <div className="ws-panel">
        <div className="sa-bar">
          <input
            className="sc-input sa-url"
            placeholder="https://client-website.co.uk"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            aria-label="Website address to audit"
          />
          <button onClick={run} disabled={running || !url.trim()} className="agency-btn-primary">
            {running ? "Crawling… up to a minute" : "Run audit"}
          </button>
        </div>
        <TeamMemberPicker member={member} onChange={onMemberChange} />
        {message && <div className="sc-success">{message}</div>}
        {error && <div className="sc-error">{error}</div>}
      </div>

      {audits === null ? (
        <p className="ws-help">Loading…</p>
      ) : loadError ? (
        <div className="sc-error">Couldn&apos;t load audits. Refresh to try again.</div>
      ) : !latest ? (
        <p className="ws-help">No audit yet. Press Run audit.</p>
      ) : (
        <>
          <div className="ws-panel">
            <h2 className="ws-panel-title">Latest audit</h2>
            <p className="ws-help">
              {latest.start_url} · {fmt(latest.started_at)}
              {latest.run_by ? ` · run by ${latest.run_by}` : ""}
            </p>
            {latest.status === "failed" ? (
              <div className="sc-error">{latest.error || "The audit failed."}</div>
            ) : (
              <>
                <div className="sa-stats">
                  <div className="sa-stat"><strong>{latest.pages_crawled}</strong><span>pages checked</span></div>
                  <div className="sa-stat crit"><strong>{latest.summary.critical ?? 0}</strong><span>critical</span></div>
                  <div className="sa-stat imp"><strong>{latest.summary.important ?? 0}</strong><span>important</span></div>
                  <div className="sa-stat"><strong>{latest.summary.minor ?? 0}</strong><span>minor</span></div>
                </div>
                {latest.truncated && (
                  <p className="ws-help">This site is larger than one audit covers (150 pages or about 45 seconds), so only part of it was checked.</p>
                )}
              </>
            )}
          </div>

          {latest.status === "done" && findings.length === 0 && <div className="sc-success">No issues found on the pages checked.</div>}

          <ul className="sa-list">
            {findings.map((f) => (
              <li key={f.type} className="sa-item">
                <button className="sa-head" onClick={() => setOpen(open === f.type ? null : f.type)} aria-expanded={open === f.type}>
                  <span className={`sa-sev ${f.severity}`}>{SEVERITY_LABEL[f.severity]}</span>
                  <span className="sa-label">{f.label}</span>
                  <span className="sa-chevron">{open === f.type ? "−" : "+"}</span>
                </button>
                <p className="sa-rec"><strong>Suggested:</strong> {f.recommendation}</p>
                {open === f.type && (
                  <ul className="sa-urls">
                    {f.items.map((i) => (
                      <li key={i.url}>
                        <a href={i.url} target="_blank" rel="noopener noreferrer">{i.url}</a>
                        {i.detail && <span> · {i.detail}</span>}
                      </li>
                    ))}
                    {f.count > f.items.length && <li className="sa-more">…and {f.count - f.items.length} more</li>}
                  </ul>
                )}
              </li>
            ))}
          </ul>

          {audits.length > 1 && (
            <div className="ws-panel">
              <h2 className="ws-panel-title">Earlier audits</h2>
              <ul className="sa-history">
                {audits.slice(1).map((a) => (
                  <li key={a.id}>
                    {fmt(a.started_at)} · {a.status === "done" ? `${a.pages_crawled} pages, ${a.summary.critical ?? 0} critical, ${a.summary.important ?? 0} important` : a.status}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export const SITE_AUDIT_STYLES = `
  .sa { display: flex; flex-direction: column; gap: 18px; }
  .sa-bar { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
  .sa-url { flex: 1; min-width: 240px; }
  .sa-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 12px; margin-top: 12px; }
  .sa-stat { background: rgba(122,178,255,0.08); border-radius: 14px; padding: 12px 14px; display: flex; flex-direction: column; }
  .sa-stat strong { font-size: 26px; font-weight: 800; color: #16243a; }
  .sa-stat span { font-size: 13px; color: #8a97ab; font-weight: 600; }
  .sa-stat.crit strong { color: #c0392b; }
  .sa-stat.imp strong { color: #b87500; }
  .sa-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
  .sa-item { background: rgba(255,255,255,0.94); border: 1px solid rgba(122,178,255,0.18); border-radius: 16px; padding: 14px 18px; }
  .sa-head { display: flex; align-items: center; gap: 10px; width: 100%; background: none; border: none; padding: 0; text-align: left; cursor: pointer; font-family: inherit; }
  .sa-label { flex: 1; font-size: 15px; font-weight: 700; color: #16243a; }
  .sa-chevron { font-size: 20px; color: #8a97ab; }
  .sa-sev { font-size: 12px; font-weight: 700; padding: 3px 10px; border-radius: 999px; flex-shrink: 0; }
  .sa-sev.critical { background: #fbe0dc; color: #a12c1f; }
  .sa-sev.important { background: #fdf0d5; color: #8a5a00; }
  .sa-sev.minor { background: rgba(74,158,255,0.12); color: #2d7fe0; }
  .sa-rec { font-size: 14px; color: #3a4a62; line-height: 1.5; margin: 8px 0 0; }
  .sa-urls { list-style: none; margin: 12px 0 0; padding: 12px 0 0; border-top: 1px solid rgba(122,178,255,0.15); display: flex; flex-direction: column; gap: 6px; font-size: 13px; color: #5a6b82; word-break: break-all; }
  .sa-urls a { color: #2d7fe0; }
  .sa-more { color: #8a97ab; }
  .sa-history { list-style: none; margin: 0; padding: 0; font-size: 14px; color: #5a6b82; display: flex; flex-direction: column; gap: 6px; }
`;
