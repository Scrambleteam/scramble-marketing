"use client";

import { useEffect, useState } from "react";
import { authFetch } from "@/lib/api-client";
import { KeywordRow, OPPORTUNITIES } from "@/lib/keyword-opportunities";
import TeamMemberPicker, { TeamMember } from "./TeamMemberPicker";

interface Payload {
  rows: KeywordRow[];
  searchConsole: "ok" | "not_connected" | "error";
  volumeError: string | null;
  periodLabel: string | null;
}

type Filter = "review" | "approved" | "rejected";

const num = (n: number | null) => (n === null ? "–" : n.toLocaleString("en-GB"));
const path = (url: string | null) => {
  if (!url) return "";
  try {
    const u = new URL(url);
    return u.pathname === "/" ? "/" : u.pathname;
  } catch {
    return url;
  }
};

/**
 * Keywords for one client: the searches their site appears for (Search Console)
 * next to UK search volumes (Keyword Planner). The team approves or rejects
 * each one. Internal only. The agent is only ever given approved keywords.
 */
export default function KeywordsTab({
  clientId,
  member,
  onMemberChange,
}: {
  clientId: string;
  member: TeamMember | null;
  onMemberChange: (m: TeamMember) => void;
}) {
  const [data, setData] = useState<Payload | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [filter, setFilter] = useState<Filter>("review");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [newKeyword, setNewKeyword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = () =>
    authFetch(`/api/admin/clients/${clientId}/keywords`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: Payload) => {
        setData(d);
        setLoadError(false);
      })
      .catch(() => setLoadError(true));

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  const decide = async (row: KeywordRow, status: "approved" | "rejected" | "undecided", extra: Record<string, unknown> = {}) => {
    if (!member) return setError("Choose who you are first.");
    setError("");
    setBusyKey(row.keyword);
    const res = await authFetch(`/api/admin/clients/${clientId}/keywords`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        by: member,
        keyword: row.keyword,
        status,
        source: row.source,
        ...(status === "approved" ? { targetPage: row.targetPage ?? row.page ?? undefined } : {}),
        ...extra,
      }),
    });
    setBusyKey(null);
    if (!res.ok) return setError((await res.json().catch(() => ({}))).error || "Couldn't save that.");
    await load();
  };

  const suggest = async () => {
    if (!member) return setError("Choose who you are first.");
    setSuggesting(true);
    setError("");
    setMessage("");
    const res = await authFetch(`/api/admin/clients/${clientId}/keywords/suggest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ by: member }),
    });
    const d = await res.json().catch(() => ({}));
    setSuggesting(false);
    if (!res.ok) return setError(d.error || "The agent couldn't suggest searches just now.");
    setMessage(`The agent suggested ${d.added} new search${d.added === 1 ? "" : "es"}${d.skipped ? ` (${d.skipped} were already on the list)` : ""}.`);
    await load();
  };

  const add = async () => {
    if (!member) return setError("Choose who you are first.");
    const k = newKeyword.trim();
    if (!k) return;
    setError("");
    const res = await authFetch(`/api/admin/clients/${clientId}/keywords`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ by: member, keyword: k, status: "candidate", source: "manual" }),
    });
    if (!res.ok) return setError((await res.json().catch(() => ({}))).error || "Couldn't add that.");
    setNewKeyword("");
    await load();
  };

  const rows = data?.rows ?? [];
  const shown = rows.filter((r) =>
    filter === "approved" ? r.status === "approved" : filter === "rejected" ? r.status === "rejected" : r.status === "undecided" || r.status === "candidate"
  );
  const count = (f: Filter) =>
    rows.filter((r) => (f === "approved" ? r.status === "approved" : f === "rejected" ? r.status === "rejected" : r.status === "undecided" || r.status === "candidate")).length;

  return (
    <div className="kw">
      <p className="ws-help">
        Searches this client&apos;s site already appears for (Search Console, last 28 days) next to how many people search for them in the UK each
        month (Google Keyword Planner). Approve the ones each page should target. The agent only ever sees approved searches and their volumes,
        never rankings, clicks or impressions. Nothing here is shown to the client.
      </p>

      <div className="ws-panel">
        <div className="kw-bar">
          <input
            className="sc-input kw-add"
            placeholder="Add a search, e.g. wet belt replacement"
            value={newKeyword}
            maxLength={120}
            onChange={(e) => setNewKeyword(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && add()}
            aria-label="Add a search"
          />
          <button onClick={add} disabled={!newKeyword.trim()} className="agency-btn-ghost">
            Add
          </button>
          <button onClick={suggest} disabled={suggesting} className="agency-btn-primary">
            {suggesting ? "Thinking… up to a minute" : "Suggest searches (agent)"}
          </button>
        </div>
        <TeamMemberPicker member={member} onChange={onMemberChange} />
        {message && <div className="sc-success">{message}</div>}
        {error && <div className="sc-error">{error}</div>}
        {data?.searchConsole === "not_connected" && (
          <p className="ws-help">Search Console isn&apos;t connected for this client, so there are no rankings to show. Suggested and added searches still work.</p>
        )}
        {data?.searchConsole === "error" && <div className="sc-error">Search Console didn&apos;t answer, so rankings are missing. Refresh to try again.</div>}
        {data?.volumeError && <div className="sc-error">Search volumes are missing: {data.volumeError}</div>}
      </div>

      {data === null && !loadError ? (
        <p className="ws-help">Loading… this can take a few seconds the first time.</p>
      ) : loadError ? (
        <div className="sc-error">Couldn&apos;t load keywords. Refresh to try again.</div>
      ) : (
        <>
          <div className="kw-filters" role="tablist">
            {(
              [
                ["review", "To review"],
                ["approved", "Approved"],
                ["rejected", "Rejected"],
              ] as [Filter, string][]
            ).map(([key, label]) => (
              <button key={key} role="tab" aria-selected={filter === key} className={`kw-filter ${filter === key ? "on" : ""}`} onClick={() => setFilter(key)}>
                {label} ({count(key)})
              </button>
            ))}
          </div>

          {shown.length === 0 ? (
            <p className="ws-help">{filter === "review" ? "Nothing to review. Press Suggest searches, or add one above." : "None yet."}</p>
          ) : (
            <div className="kw-scroll">
              <table className="kw-table">
                <thead>
                  <tr>
                    <th>Search</th>
                    <th className="r">UK / month</th>
                    <th className="r">Position</th>
                    <th className="r">Impressions</th>
                    <th className="r">Clicks</th>
                    <th>What it means</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const o = OPPORTUNITIES[r.opportunity];
                    return (
                      <tr key={r.keyword}>
                        <td>
                          <strong>{r.keyword}</strong>
                          {r.source === "suggested" && <span className="kw-tag">agent</span>}
                          {r.source === "manual" && <span className="kw-tag">added</span>}
                          {(r.targetPage ?? r.page) && <div className="kw-sub">{path(r.targetPage ?? r.page)}</div>}
                          {r.reason && <div className="kw-sub">{r.reason}</div>}
                        </td>
                        <td className="r">{r.volumeKnown ? (r.volume === null ? "no figure" : num(r.volume)) : "–"}</td>
                        <td className="r">{r.position === null ? "–" : r.position.toFixed(1)}</td>
                        <td className="r">{num(r.impressions)}</td>
                        <td className="r">{num(r.clicks)}</td>
                        <td>
                          <span className={`kw-chip ${r.opportunity}`} title={o.help}>
                            {o.label}
                          </span>
                        </td>
                        <td className="kw-actions">
                          {filter === "review" ? (
                            <>
                              <button disabled={busyKey === r.keyword} className="agency-btn-primary kw-btn" onClick={() => decide(r, "approved")}>
                                Approve
                              </button>
                              <button disabled={busyKey === r.keyword} className="agency-btn-ghost kw-btn" onClick={() => decide(r, "rejected")}>
                                Reject
                              </button>
                            </>
                          ) : (
                            <button disabled={busyKey === r.keyword} className="agency-btn-ghost kw-btn" onClick={() => decide(r, "undecided")}>
                              Undo
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {data?.periodLabel && <p className="ws-help">Search Console period: {data.periodLabel}. Volumes are UK monthly averages and are refreshed weekly.</p>}
        </>
      )}
    </div>
  );
}

export const KEYWORDS_STYLES = `
  .kw { display: flex; flex-direction: column; gap: 18px; }
  .kw-bar { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
  .kw-add { flex: 1; min-width: 220px; }
  .kw-filters { display: flex; gap: 6px; }
  .kw-filter { background: none; border: 1px solid rgba(122,178,255,0.3); border-radius: 999px; padding: 6px 14px; font-family: inherit; font-size: 14px; font-weight: 600; color: #5a6b82; cursor: pointer; }
  .kw-filter.on { background: #2d7fe0; border-color: #2d7fe0; color: #fff; }
  .kw-scroll { overflow-x: auto; background: rgba(255,255,255,0.94); border: 1px solid rgba(122,178,255,0.18); border-radius: 16px; }
  .kw-table { width: 100%; border-collapse: collapse; font-size: 14px; color: #16243a; }
  .kw-table th { text-align: left; font-size: 12px; font-weight: 700; color: #8a97ab; padding: 12px 14px; border-bottom: 1px solid rgba(122,178,255,0.18); white-space: nowrap; }
  .kw-table td { padding: 12px 14px; border-bottom: 1px solid rgba(122,178,255,0.1); vertical-align: top; }
  .kw-table tr:last-child td { border-bottom: none; }
  .kw-table .r { text-align: right; white-space: nowrap; }
  .kw-sub { font-size: 12px; color: #8a97ab; margin-top: 3px; word-break: break-all; }
  .kw-tag { margin-left: 8px; font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px; background: rgba(74,158,255,0.12); color: #2d7fe0; }
  .kw-chip { font-size: 12px; font-weight: 700; padding: 3px 10px; border-radius: 999px; white-space: nowrap; background: rgba(122,178,255,0.12); color: #5a6b82; }
  .kw-chip.close { background: #fdf0d5; color: #8a5a00; }
  .kw-chip.weak_title { background: #fbe0dc; color: #a12c1f; }
  .kw-chip.not_ranking { background: rgba(74,158,255,0.12); color: #2d7fe0; }
  .kw-actions { white-space: nowrap; display: flex; gap: 6px; }
  .kw-btn { padding: 6px 12px; font-size: 13px; }
`;
