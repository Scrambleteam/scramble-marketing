"use client";

import { useEffect, useRef, useState } from "react";
import { authFetch } from "@/lib/api-client";
import { PROSPECT_KINDS, PROSPECT_STATUSES, Prospect, ProspectKind, ProspectStatus, QUALITY, Quality, ResearchRun } from "@/lib/backlinks/record";
import type { TeamMember } from "./TeamMemberPicker";

const FILTERS: (ProspectStatus | "all")[] = ["suggested", "approved", "drafted", "rejected", "all"];
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");

/**
 * Link prospects for one client: the agent researches, the team approves or
 * rejects each one, and the agent drafts a pitch for approved ones (into the
 * outreach log, where the team approves it before it's sent). Internal only.
 */
export default function ProspectsPanel({ clientId, member, onDrafted }: { clientId: string; member: TeamMember | null; onDrafted: () => void }) {
  const [prospects, setProspects] = useState<Prospect[]>([]);
  const [research, setResearch] = useState<ResearchRun | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState<ProspectStatus | "all">("suggested");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ site_url: "", name: "", kind: "local_news" as ProspectKind, quality: "medium" as Quality, reason: "", angle: "", contact: "" });
  const wasRunning = useRef(false);

  const load = () =>
    authFetch(`/api/admin/clients/${clientId}/backlinks/prospects`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { prospects: Prospect[]; research: ResearchRun | null }) => {
        setProspects(d.prospects);
        setResearch(d.research);
        setLoaded(true);
        // Say what the agent found when a research run we were watching finishes
        const r = d.research;
        if (wasRunning.current && r && r.status !== "running") {
          wasRunning.current = false;
          if (r.status === "done") {
            setMessage(r.result_count ? `The agent found ${r.result_count} new prospect${r.result_count === 1 ? "" : "s"}. Approve or reject each one.` : "The agent didn't find any new prospects this time.");
            setFilter("suggested");
          }
        }
        if (r?.status === "running") wasRunning.current = true;
      })
      .catch(() => setLoaded(true));

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  const running = research?.status === "running";

  // While the agent researches, check every 5 seconds
  useEffect(() => {
    if (!running) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  const post = async (body: Record<string, unknown>, key: string) => {
    if (!member) {
      setError("Choose who you are first (in Business details above).");
      return false;
    }
    setBusy(key);
    setError("");
    setMessage("");
    const res = await authFetch(`/api/admin/clients/${clientId}/backlinks/prospects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ by: member, ...body }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) {
      setError(data.error || "Couldn't do that.");
      return false;
    }
    await load();
    return true;
  };

  const counts = Object.fromEntries(FILTERS.map((f) => [f, f === "all" ? prospects.length : prospects.filter((p) => p.status === f).length]));
  const shown = prospects.filter((p) => filter === "all" || p.status === filter);

  return (
    <div className="ws-panel">
      <div className="bl-head">
        <h2 className="ws-panel-title">Link prospects</h2>
        <div className="pp-top">
          <button className="bl-link" onClick={() => setAdding((v) => !v)}>{adding ? "Cancel" : "Add one by hand"}</button>
          <button className="agency-btn-primary" onClick={() => post({ action: "research" }, "research")} disabled={busy !== null || running}>
            {running ? "Researching…" : busy === "research" ? "Starting…" : "Find prospects"}
          </button>
        </div>
      </div>
      <p className="ws-help">
        The agent searches the web for real, relevant sites the business could earn a link from: local news, round-ups, associations, suppliers,
        community groups and trade sites. Approve the good ones, then ask the agent to write the pitch. Nothing is sent without your approval.
      </p>

      {running && <div className="pp-running">The agent is researching. This takes one to three minutes; you can leave this page and come back.</div>}
      {research?.status === "failed" && !running && <div className="sc-error">The last research didn&apos;t finish: {research.error}</div>}
      {message && <div className="sc-success">{message}</div>}
      {error && <div className="sc-error">{error}</div>}

      {adding && (
        <div className="pp-add">
          <input className="sc-input" placeholder="Site address (https://…)" value={draft.site_url} onChange={(e) => setDraft({ ...draft, site_url: e.target.value })} />
          <input className="sc-input" placeholder="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          <select className="sc-input" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as ProspectKind })} aria-label="Type">
            {(Object.keys(PROSPECT_KINDS) as ProspectKind[]).map((k) => <option key={k} value={k}>{PROSPECT_KINDS[k]}</option>)}
          </select>
          <select className="sc-input" value={draft.quality} onChange={(e) => setDraft({ ...draft, quality: e.target.value as Quality })} aria-label="Quality">
            {(Object.keys(QUALITY) as Quality[]).map((q) => <option key={q} value={q}>{QUALITY[q]} quality</option>)}
          </select>
          <input className="sc-input wide" placeholder="Why it's relevant" value={draft.reason} onChange={(e) => setDraft({ ...draft, reason: e.target.value })} />
          <input className="sc-input wide" placeholder="Angle: what we'd offer or ask (optional)" value={draft.angle} onChange={(e) => setDraft({ ...draft, angle: e.target.value })} />
          <input className="sc-input" placeholder="Published contact (optional)" value={draft.contact} onChange={(e) => setDraft({ ...draft, contact: e.target.value })} />
          <button
            className="agency-btn-primary"
            disabled={busy !== null || !draft.site_url.trim() || !draft.name.trim() || !draft.reason.trim()}
            onClick={async () => {
              if (await post({ action: "add", ...draft }, "add")) {
                setAdding(false);
                setDraft({ ...draft, site_url: "", name: "", reason: "", angle: "", contact: "" });
                setFilter("approved");
              }
            }}
          >
            {busy === "add" ? "Saving…" : "Add (approved)"}
          </button>
        </div>
      )}

      <div className="pp-filters">
        {FILTERS.map((f) => (
          <button key={f} className={`pp-filter ${filter === f ? "on" : ""}`} onClick={() => setFilter(f)}>
            {f === "all" ? "All" : PROSPECT_STATUSES[f]} <span>{counts[f]}</span>
          </button>
        ))}
      </div>

      {!loaded ? (
        <p className="ws-help">Loading…</p>
      ) : shown.length === 0 ? (
        <p className="ws-help br-empty">{prospects.length === 0 ? "No prospects yet. Press “Find prospects” to start." : "Nothing here."}</p>
      ) : (
        <ul className="br-list">
          {shown.map((p) => (
            <li key={p.id} className={`br-row pp-${p.status}`}>
              <div className="br-main">
                <a href={p.site_url} target="_blank" rel="noopener noreferrer" className="bl-name">{p.name}</a>
                <div className="bl-badges">
                  <span className={`bl-auto ${p.quality === "high" ? "api" : p.quality === "low" ? "manual" : ""}`}>{QUALITY[p.quality]} quality</span>
                  <span className="bl-auto also">{PROSPECT_KINDS[p.kind]}</span>
                  <span className="bl-auto also">{p.site_domain}</span>
                  {p.source === "manual" && <span className="bl-auto also">Added by hand</span>}
                </div>
                <small className="pp-reason">{p.reason}</small>
                {p.angle && <small><strong>Angle:</strong> {p.angle}</small>}
                <small>
                  <strong>Contact:</strong>{" "}
                  {p.contact ? p.contact : "none found"}
                  {p.contact_url && <> · <a href={p.contact_url} target="_blank" rel="noopener noreferrer">where it&apos;s published</a></>}
                </small>
                {p.decided_by && <small>{PROSPECT_STATUSES[p.status]} by {p.decided_by} {day(p.decided_at)}{p.reject_reason ? `: ${p.reject_reason}` : ""}</small>}
                {rejecting === p.id && (
                  <div className="br-won">
                    <input className="sc-input" placeholder="Why not? (helps the agent next time)" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} />
                    <button
                      className="agency-btn-primary pp-reject"
                      disabled={busy !== null}
                      onClick={async () => {
                        if (await post({ action: "decide", prospect_id: p.id, decision: "reject", reason: rejectReason }, p.id)) {
                          setRejecting(null);
                          setRejectReason("");
                        }
                      }}
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
              <div className="br-side">
                {p.status === "suggested" && (
                  <>
                    <button className="agency-btn-primary bl-approve" disabled={busy !== null} onClick={() => post({ action: "decide", prospect_id: p.id, decision: "approve" }, p.id)}>
                      {busy === p.id ? "Saving…" : "Approve"}
                    </button>
                    <button className="bl-link br-remove" disabled={busy !== null} onClick={() => setRejecting(rejecting === p.id ? null : p.id)}>Reject…</button>
                  </>
                )}
                {p.status === "approved" && (
                  <>
                    <button
                      className="agency-btn-primary"
                      disabled={busy !== null}
                      onClick={async () => {
                        if (await post({ action: "draft", prospect_id: p.id }, p.id)) {
                          setMessage(`Pitch for ${p.name} drafted. Check it in the outreach log below.`);
                          onDrafted();
                        }
                      }}
                    >
                      {busy === p.id ? "Writing (about 20 seconds)…" : "Write the pitch"}
                    </button>
                    <button className="bl-link br-remove" disabled={busy !== null} onClick={() => setRejecting(rejecting === p.id ? null : p.id)}>Reject…</button>
                  </>
                )}
                {p.status === "rejected" && (
                  <button className="bl-link" disabled={busy !== null} onClick={() => post({ action: "decide", prospect_id: p.id, decision: "approve" }, p.id)}>Approve after all</button>
                )}
                {p.status === "drafted" && <small>Pitch is in the outreach log</small>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export const PROSPECT_STYLES = `
  .pp-top { display: flex; gap: 14px; align-items: center; }
  .pp-running { background: rgba(74,158,255,0.1); color: #2d7fe0; border-radius: 10px; padding: 10px 14px; font-size: 14px; font-weight: 600; margin-bottom: 10px; }
  .pp-add { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 8px; margin: 10px 0 14px; padding: 12px; border-radius: 12px; background: rgba(122,178,255,0.06); }
  .pp-add .wide { grid-column: 1 / -1; }
  .pp-filters { display: flex; gap: 6px; flex-wrap: wrap; margin: 12px 0 4px; }
  .pp-filter { border: 1px solid rgba(122,178,255,0.3); background: white; color: #5a6b82; border-radius: 999px; padding: 5px 12px; font-family: inherit; font-size: 13px; font-weight: 700; cursor: pointer; }
  .pp-filter span { color: #8a97ab; font-weight: 600; margin-left: 4px; }
  .pp-filter.on { background: #16243a; border-color: #16243a; color: white; }
  .pp-filter.on span { color: rgba(255,255,255,0.7); }
  .pp-reason { color: #4a5a72 !important; font-size: 13px !important; }
  .pp-rejected { opacity: 0.6; }
  .pp-reject { background: #c0392b; border-color: #c0392b; }
`;
