"use client";

import { useEffect, useState } from "react";
import { authFetch } from "@/lib/api-client";
import { AGENT_MODELS, DEFAULT_MODEL } from "@/lib/agent/models";
import { RUN_LABELS, TASK_INFO, TaskType } from "@/lib/agent/task-info";
import AdminShell from "@/components/admin/AdminShell";
import { AGENCY_PANEL_STYLES } from "@/components/admin/AgencyGooglePanel";
import TeamMemberPicker, { useTeamMember } from "@/components/admin/TeamMemberPicker";

// INTERNAL: the Agent lab is for Scramble's team only. Nothing here is shown to clients.

const GRADUATE_MIN_RUNS = 10;
const GRADUATE_MIN_RATE = 0.9;

type Verdict = "approved" | "approved_edited" | "rejected";

interface Run {
  id: string;
  scramble_user_id: string;
  pull_request: {
    pr_url: string;
    pr_number: number;
    preview_url: string | null;
    preview_ready: boolean;
    status_detail: string | null;
    published_by: string | null;
    published_at: string | null;
    statuses: Record<string, number>;
    items: { kind: string; page_url: string; before: string | null; after: string; status: string }[];
  } | null;
  created_at: string;
  task_type: TaskType | "suggestion_fix";
  model: string;
  status: "running" | "done" | "failed";
  output: { items?: Record<string, string>[]; edits?: { path: string; find: string; replace: string; explanation: string }[]; skipped?: { path: string; reason: string }[]; instruction?: string } | null;
  error: string | null;
  cost_usd: number | null;
  duration_ms: number | null;
  verdict: Verdict | null;
  verdict_note: string | null;
  scramble_users: { company_name: string } | { company_name: string }[] | null;
}

interface Score {
  task_type: string;
  model: string;
  runs: number;
  graded: number;
  approved: number;
  edited: number;
  rejected: number;
  failed: number;
  cost: number;
  ms: number;
}

interface ClientLite {
  id: string;
  company_name: string;
}

const nameOf = (r: Run) => (Array.isArray(r.scramble_users) ? r.scramble_users[0] : r.scramble_users)?.company_name || "Client";
const fmt = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export default function AgentLabPage() {
  return (
    <AdminShell>
      <AgentLab />
    </AdminShell>
  );
}

function AgentLab() {
  const { member, setMember } = useTeamMember();
  const [configured, setConfigured] = useState(true);
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [board, setBoard] = useState<Score[]>([]);
  const [clients, setClients] = useState<ClientLite[]>([]);
  // Clients whose website is connected to GitHub, so approved results can become pull requests
  const [connected, setConnected] = useState<Set<string>>(new Set());
  const [client, setClient] = useState("");
  const [task, setTask] = useState<TaskType>("meta_titles");
  const [model, setModel] = useState<string>(DEFAULT_MODEL);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState(false);

  const load = () =>
    authFetch("/api/admin/agent/runs")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        setConfigured(d.configured);
        setRuns(d.runs);
        setBoard(d.scoreboard);
      })
      .catch(() => {
        setLoadError(true);
        setRuns([]);
      });

  useEffect(() => {
    load();
    authFetch("/api/admin/clients-lite")
      .then((r) => (r.ok ? r.json() : { clients: [] }))
      .then((d) => setClients(d.clients))
      .catch(() => {});
    authFetch("/api/admin/site-connections")
      .then((r) => (r.ok ? r.json() : { byClient: {} }))
      .then((d: { byClient: Record<string, { mode: string }> }) =>
        setConnected(new Set(Object.entries(d.byClient).filter(([, v]) => v.mode === "connected").map(([k]) => k)))
      )
      .catch(() => {});
  }, []);

  const run = async () => {
    if (!member) return setError("Choose who you are first.");
    if (!client) return setError("Choose a client.");
    setRunning(true);
    setError("");
    const res = await authFetch("/api/admin/agent/runs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ by: member, client_id: client, task_type: task, model }),
    });
    const data = await res.json().catch(() => ({}));
    setRunning(false);
    if (!res.ok) setError(data.error || "The run didn't finish. It may have timed out; try again.");
    await load();
  };

  const grade = async (id: string, verdict: Verdict | null, note?: string) => {
    if (!member) return setError("Choose who you are first.");
    setError("");
    const res = await authFetch(`/api/admin/agent/runs/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ by: member, verdict, note }),
    });
    if (!res.ok) return setError("Couldn't save the verdict.");
    await load();
  };

  return (
    <>
      <style>{AGENCY_PANEL_STYLES}</style>
      <style>{labStyles}</style>

      <div style={{ marginBottom: 28 }}>
        <div className="sc-eyebrow-admin">Agent lab</div>
        <h1 className="admin-title">What can the agent do?</h1>
        <p className="admin-subtitle">
          Run a job on a real client, then grade the result. The scoreboard shows which jobs the agent does well enough that
          you only need to approve them. The agent writes text only: it never changes a website. Internal only.
        </p>
      </div>

      {!configured && (
        <div className="sc-error" style={{ marginBottom: 16 }}>
          The agent isn&apos;t set up yet: ANTHROPIC_API_KEY is missing in Vercel.
        </div>
      )}

      <div className="ws-panel">
        <h2 className="ws-panel-title">Run a job</h2>
        <div className="al-form">
          <select className="sc-input" value={client} onChange={(e) => setClient(e.target.value)} aria-label="Client">
            <option value="">Choose a client…</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}
          </select>
          <select className="sc-input" value={task} onChange={(e) => setTask(e.target.value as TaskType)} aria-label="Job">
            {(Object.keys(TASK_INFO) as TaskType[]).map((t) => <option key={t} value={t}>{TASK_INFO[t].label}</option>)}
          </select>
          <select className="sc-input" value={model} onChange={(e) => setModel(e.target.value)} aria-label="Model">
            {Object.entries(AGENT_MODELS).map(([id, m]) => <option key={id} value={id}>{m.label}</option>)}
          </select>
          <button className="agency-btn-primary" onClick={run} disabled={running || !configured}>
            {running ? "Working… up to a minute" : "Run"}
          </button>
        </div>
        <p className="ws-help">{TASK_INFO[task].help} It works from the client&apos;s latest website audit, so run an audit first.</p>
        <TeamMemberPicker member={member} onChange={setMember} />
        {error && <div className="sc-error" style={{ marginTop: 10 }}>{error}</div>}
      </div>

      <div className="ws-panel">
        <h2 className="ws-panel-title">Scoreboard</h2>
        <p className="ws-help">
          A job becomes an agent job when at least {GRADUATE_MIN_RUNS} runs are graded and {Math.round(GRADUATE_MIN_RATE * 100)}% were approved as they were.
        </p>
        {board.length === 0 ? (
          <p className="ws-help">No runs yet.</p>
        ) : (
          <div className="al-table-wrap">
            <table className="al-table">
              <thead>
                <tr><th>Job</th><th>Model</th><th>Runs</th><th>As is</th><th>Edited</th><th>Rejected</th><th>Avg cost</th><th>Status</th></tr>
              </thead>
              <tbody>
                {board.map((b) => {
                  const rate = b.graded ? b.approved / b.graded : 0;
                  const status =
                    b.graded < GRADUATE_MIN_RUNS ? `Testing (${b.graded}/${GRADUATE_MIN_RUNS} graded)` : rate >= GRADUATE_MIN_RATE ? "Agent job" : "Team-assisted";
                  return (
                    <tr key={`${b.task_type}|${b.model}`}>
                      <td>{RUN_LABELS[b.task_type] ?? b.task_type}</td>
                      <td>{AGENT_MODELS[b.model as keyof typeof AGENT_MODELS]?.label ?? b.model}</td>
                      <td>{b.runs}{b.failed ? ` (${b.failed} failed)` : ""}</td>
                      <td>{b.graded ? `${Math.round(rate * 100)}%` : "–"}</td>
                      <td>{b.edited}</td>
                      <td>{b.rejected}</td>
                      <td>${(b.cost / Math.max(b.runs, 1)).toFixed(3)}</td>
                      <td><span className={`al-status ${status === "Agent job" ? "good" : status === "Team-assisted" ? "warn" : ""}`}>{status}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <h2 className="al-heading">Recent runs</h2>
      {runs === null ? (
        <p className="ws-help">Loading…</p>
      ) : loadError ? (
        <div className="sc-error">Couldn&apos;t load runs. Refresh to try again.</div>
      ) : runs.length === 0 ? (
        <p className="ws-help">Nothing yet. Choose a client and press Run.</p>
      ) : (
        <ul className="al-list">
          {runs.map((r) => (
            <RunCard key={r.id} run={r} onGrade={grade} canApply={connected.has(r.scramble_user_id)} member={member} onChanged={load} />
          ))}
        </ul>
      )}
    </>
  );
}

function FinalApproval({
  run,
  pr,
  member,
  busy,
  onCheck,
  onPublished,
  onError,
}: {
  run: Run;
  pr: NonNullable<Run["pull_request"]>;
  member: string | null;
  busy: boolean;
  onCheck: () => void;
  onPublished: (text: string) => void;
  onError: (text: string) => void;
}) {
  const [publishing, setPublishing] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [revising, setRevising] = useState(false);
  const [revisedNote, setRevisedNote] = useState<{ page: string; note: string }[] | null>(null);
  const open = !!pr.statuses.pr_open;

  const sendFeedback = async () => {
    if (!member) return onError("Choose who you are at the top of the page first.");
    if (!feedback.trim()) return onError("Write your feedback first.");
    setRevising(true);
    setRevisedNote(null);
    const res = await authFetch(`/api/admin/agent/runs/${run.id}/revise`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ by: member, feedback }),
    });
    const data = await res.json().catch(() => ({}));
    setRevising(false);
    if (!res.ok) return onError(data.error || "The agent couldn't revise this just now.");
    setRevisedNote(data.notes ?? []);
    setFeedback("");
    const parts = [
      data.wordingChanged > 0 ? `reworded ${data.wordingChanged} of ${data.wordingTotal}` : "",
      data.pageEdits > 0 ? `made ${data.pageEdits} page edit${data.pageEdits === 1 ? "" : "s"}` : "",
    ].filter(Boolean);
    onPublished(
      parts.length
        ? `The builder ${parts.join(" and ")}. A new preview is being built: press Check status in a minute, look at it, then approve.`
        : "The builder didn't change anything. See its notes below."
    );
  };
  const live = !!(pr.statuses.verified || pr.statuses.merged || pr.statuses.not_live);

  const publish = async () => {
    if (!member) return onError("Choose who you are at the top of the page first.");
    if (!confirm(`Publish ${pr.items.length} change${pr.items.length === 1 ? "" : "s"} to the LIVE website now?\n\nYou should have looked at the preview first.`)) return;
    setPublishing(true);
    const res = await authFetch(`/api/admin/clients/${run.scramble_user_id}/site-changes/publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ by: member, pr_number: pr.pr_number }),
    });
    const data = await res.json().catch(() => ({}));
    setPublishing(false);
    if (!res.ok) return onError(data.error || "Couldn't publish.");
    onPublished("Published to the live site. Press Check status in a minute to confirm the change is showing.");
  };

  return (
    <div className="al-apply">
      <strong>Final approval · change #{pr.pr_number}</strong>
      <ol className="al-stages">
        <li className="done">Change prepared on a copy of the site (not live)</li>
        <li className={pr.preview_ready ? "done" : ""}>
          Preview of the site with the change:{" "}
          {pr.preview_url ? (
            <>
              <a href={pr.preview_url} target="_blank" rel="noopener noreferrer">Open the preview</a>
              {!pr.preview_ready && " (still being built; press Check status)"}
            </>
          ) : (
            "not found yet. Press Check status in a minute."
          )}
        </li>
        <li className={live ? "done" : ""}>
          {live ? `Approved and published${pr.published_by ? ` by ${pr.published_by}` : ""}` : "Your approval to publish it live"}
        </li>
      </ol>

      <ul className="al-diff">
        {pr.items.map((it, i) => (
          <li key={i}>
            <a href={it.page_url} target="_blank" rel="noopener noreferrer">{it.page_url}</a>
            {it.kind === "page_edit" ? (
              <>
                <p className="al-why">Page edit (from your feedback)</p>
                <pre className="al-code al-before">{it.before}</pre>
                <pre className="al-code al-after">{it.after}</pre>
              </>
            ) : (
              <>
                <p className="al-before">Now: {it.before || "(none)"}</p>
                <p className="al-after">After: {it.after}</p>
              </>
            )}
          </li>
        ))}
      </ul>

      <div className="al-row">
        <a href={pr.pr_url} target="_blank" rel="noopener noreferrer">View on GitHub</a>
        <button className="agency-btn-ghost al-neutral" onClick={onCheck} disabled={busy}>{busy ? "Checking…" : "Check status"}</button>
        {open && (
          <button className="agency-btn-primary" onClick={publish} disabled={publishing || !pr.preview_ready}>
            {publishing ? "Publishing…" : "Approve and publish"}
          </button>
        )}
      </div>
      {open && !pr.preview_ready && <p className="al-why">You can publish once the preview is ready and you have looked at it.</p>}

      {open && (
        <div className="al-feedback">
          <strong>Feedback for the builder</strong>
          <p className="al-why">Spotted something in the preview? Say what to change, on these pages or any other page of the site, and press Go. The builder makes the changes on the same copy, then you look at the new preview before approving.</p>
          <textarea
            className="sc-input"
            rows={3}
            maxLength={2000}
            placeholder="For example: on the About us page the owner is Adam Badger, not Adam Kirkland. Or: make the titles shorter…"
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
          />
          <button className="agency-btn-primary" onClick={sendFeedback} disabled={revising || !feedback.trim()}>{revising ? "Revising… up to a minute" : "Go"}</button>
          {revisedNote && revisedNote.length > 0 && (
            <ul className="al-notes">
              {revisedNote.map((n, i) => <li key={i}><span>{n.page}</span> {n.note}</li>)}
            </ul>
          )}
        </div>
      )}
      {pr.status_detail && !live && <p className="al-why">{pr.status_detail}</p>}
      {live && <p className="al-why">{Object.entries(pr.statuses).map(([s, n]) => `${n} ${s.replace("_", " ")}`).join(" · ")}</p>}
    </div>
  );
}

const TEXT_KEY: Record<string, string> = { meta_titles: "proposed_title", meta_descriptions: "proposed_description", alt_text: "proposed_alt" };

function RunCard({
  run,
  onGrade,
  canApply,
  member,
  onChanged,
}: {
  run: Run;
  onGrade: (id: string, v: Verdict | null, note?: string) => void;
  canApply: boolean;
  member: string | null;
  onChanged: () => void;
}) {
  const [note, setNote] = useState(run.verdict_note ?? "");
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const items = run.output?.items ?? [];
  const approved = run.verdict === "approved" || run.verdict === "approved_edited";

  const openPr = async () => {
    if (!member) return setMsg({ ok: false, text: "Choose who you are at the top of the page first." });
    setBusy(true);
    setMsg(null);
    const res = await authFetch(`/api/admin/agent/runs/${run.id}/prepare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ by: member, edits }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMsg({ ok: false, text: data.error || "Couldn't open the pull request." });
    setMsg({ ok: true, text: `Change prepared with ${data.applied} change${data.applied === 1 ? "" : "s"}.${data.skipped?.length ? ` ${data.skipped.length} skipped: ${data.skipped.map((s: { target: string; reason: string }) => `${s.target} (${s.reason})`).join("; ")}.` : ""}` });
    onChanged();
  };

  const check = async () => {
    setBusy(true);
    setMsg(null);
    const res = await authFetch(`/api/admin/clients/${run.scramble_user_id}/site-changes`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMsg({ ok: false, text: data.error || "Couldn't check." });
    setMsg({ ok: true, text: `Checked: ${data.merged} merged, ${data.verified} live and verified, ${data.notLive} not live yet, ${data.closed} closed.` });
    onChanged();
  };

  return (
    <li className="al-card">
      <div className="al-top">
        <strong>{nameOf(run)}</strong>
        <span>{RUN_LABELS[run.task_type] ?? run.task_type}</span>
        <span>{AGENT_MODELS[run.model as keyof typeof AGENT_MODELS]?.label ?? run.model}</span>
        <span className="al-meta">
          {fmt(run.created_at)}
          {run.duration_ms ? ` · ${(run.duration_ms / 1000).toFixed(0)}s` : ""}
          {run.cost_usd != null ? ` · $${Number(run.cost_usd).toFixed(3)}` : ""}
        </span>
      </div>

      {run.status === "failed" && <div className="sc-error">{run.error || "The run failed."}</div>}

      {run.status === "done" && run.task_type === "suggestion_fix" && (
        <div className="al-fix">
          <p className="al-why">{run.output?.instruction?.split("\n")[0]}</p>
          <ul className="al-items">
            {(run.output?.edits ?? []).map((e, i) => (
              <li key={i}>
                <strong>{e.path}</strong>
                <p className="al-why">{e.explanation}</p>
                <pre className="al-code al-before">{e.find}</pre>
                <pre className="al-code al-after">{e.replace || "(removed)"}</pre>
              </li>
            ))}
          </ul>
          {(run.output?.skipped ?? []).length > 0 && (
            <ul className="al-notes">
              {run.output!.skipped!.map((s, i) => <li key={i}><span>{s.path}</span> {s.reason}</li>)}
            </ul>
          )}
        </div>
      )}

      {run.status === "done" && run.task_type !== "suggestion_fix" && (
        <ul className="al-items">
          {items.map((it, i) => (
            <li key={i}>
              {run.task_type === "meta_titles" && (
                <>
                  <a href={it.url} target="_blank" rel="noopener noreferrer">{it.url}</a>
                  <p className="al-new">{it.proposed_title} <span className="al-count">({it.proposed_title?.length} characters)</span></p>
                  <p className="al-why">{it.reasoning} · confidence {it.confidence}</p>
                </>
              )}
              {run.task_type === "meta_descriptions" && (
                <>
                  <a href={it.url} target="_blank" rel="noopener noreferrer">{it.url}</a>
                  <p className="al-new">{it.proposed_description} <span className="al-count">({it.proposed_description?.length} characters)</span></p>
                  <p className="al-why">{it.reasoning} · confidence {it.confidence}</p>
                </>
              )}
              {run.task_type === "alt_text" && (
                <div className="al-alt">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={it.image_url} alt={it.proposed_alt} width={72} height={72} />
                  <div>
                    <p className="al-new">{it.proposed_alt}</p>
                    <p className="al-why">confidence {it.confidence}</p>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {run.status === "done" && approved && canApply && !run.pull_request && (
        <div className="al-apply">
          <strong>Apply to the website</strong>
          <p className="al-why">Prepares these changes on a copy of the live site. Nothing goes live until you look at the preview and approve it. Change any wording first if you like.</p>
          {run.task_type !== "suggestion_fix" && items.map((it, i) => (
            <label key={i} className="al-edit">
              <span>{run.task_type === "alt_text" ? it.image_url : it.url}</span>
              <textarea className="sc-input" rows={2} defaultValue={it[TEXT_KEY[run.task_type as string]]} onChange={(e) => setEdits((d) => ({ ...d, [String(i)]: e.target.value }))} />
            </label>
          ))}
          <button className="agency-btn-primary" onClick={openPr} disabled={busy}>{busy ? "Preparing…" : "Prepare change"}</button>
        </div>
      )}

      {run.pull_request && (
        <FinalApproval run={run} pr={run.pull_request} member={member} busy={busy} onCheck={check} onPublished={(text) => { setMsg({ ok: true, text }); onChanged(); }} onError={(text) => setMsg({ ok: false, text })} />
      )}
      {msg && <div className={msg.ok ? "sc-success" : "sc-error"} style={{ marginTop: 10 }}>{msg.text}</div>}

      {run.status === "done" && (
        <div className="al-grade">
          <span>Your verdict:</span>
          {([["approved", "Approve as it is"], ["approved_edited", "Good, after edits"], ["rejected", "Reject"]] as [Verdict, string][]).map(([v, label]) => (
            <button key={v} className={`al-vbtn ${v} ${run.verdict === v ? "on" : ""}`} onClick={() => onGrade(run.id, run.verdict === v ? null : v, note)}>
              {label}
            </button>
          ))}
          <input className="sc-input al-note" placeholder="Why? (optional)" value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => run.verdict && onGrade(run.id, run.verdict, note)} />
        </div>
      )}
    </li>
  );
}

const labStyles = `
  .al-form { display: flex; gap: 10px; flex-wrap: wrap; margin: 10px 0; }
  .al-form select { flex: 1; min-width: 160px; }
  .al-heading { font-size: 18px; font-weight: 800; color: #16243a; margin: 28px 0 12px; }
  .al-table-wrap { overflow-x: auto; }
  .al-table { width: 100%; border-collapse: collapse; font-size: 14px; color: #3a4a62; }
  .al-table th { text-align: left; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #8a97ab; padding: 8px 10px; border-bottom: 1px solid rgba(122,178,255,0.2); }
  .al-table td { padding: 10px; border-bottom: 1px solid rgba(122,178,255,0.12); white-space: nowrap; }
  .al-status { font-size: 12px; font-weight: 700; padding: 3px 10px; border-radius: 999px; background: rgba(74,158,255,0.12); color: #2d7fe0; }
  .al-status.good { background: #ddf3e6; color: #17653a; }
  .al-status.warn { background: #fdf0d5; color: #8a5a00; }
  .al-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 14px; }
  .al-card { background: rgba(255,255,255,0.94); border: 1px solid rgba(122,178,255,0.18); border-radius: 16px; padding: 16px 18px; }
  .al-top { display: flex; gap: 12px; flex-wrap: wrap; align-items: baseline; font-size: 14px; color: #3a4a62; margin-bottom: 10px; }
  .al-meta { margin-left: auto; font-size: 12px; color: #8a97ab; }
  .al-items { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
  .al-items li { border-top: 1px solid rgba(122,178,255,0.15); padding-top: 10px; font-size: 13px; word-break: break-word; }
  .al-items a { color: #2d7fe0; }
  .al-new { font-size: 15px; font-weight: 600; color: #16243a; margin: 4px 0; }
  .al-count { font-size: 12px; font-weight: 500; color: #8a97ab; }
  .al-why { font-size: 13px; color: #5a6b82; margin: 0; }
  .al-alt { display: flex; gap: 12px; align-items: center; }
  .al-alt img { border-radius: 8px; object-fit: cover; flex-shrink: 0; }
  .al-grade { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 14px; padding-top: 12px; border-top: 1px solid rgba(122,178,255,0.15); font-size: 13px; font-weight: 600; color: #4a5a72; }
  .al-vbtn { padding: 7px 12px; border-radius: 10px; border: 1px solid rgba(122,178,255,0.35); background: white; font-family: inherit; font-size: 13px; font-weight: 600; color: #4a5a72; cursor: pointer; }
  .al-vbtn.approved.on { background: #1a8a4f; border-color: #1a8a4f; color: white; }
  .al-vbtn.approved_edited.on { background: #b87500; border-color: #b87500; color: white; }
  .al-vbtn.rejected.on { background: #c0392b; border-color: #c0392b; color: white; }
  .al-apply { margin-top: 14px; padding: 14px 16px; border-radius: 14px; background: rgba(74,158,255,0.06); border: 1px solid rgba(122,178,255,0.2); display: flex; flex-direction: column; gap: 8px; font-size: 14px; color: #16243a; }
  .al-apply a { color: #2d7fe0; font-weight: 600; }
  .al-edit { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: #8a97ab; word-break: break-all; }
  .al-edit textarea { font-size: 14px; color: #16243a; }
  .al-stages { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; color: #8a97ab; }
  .al-stages li.done { color: #1a8a4f; font-weight: 600; }
  .al-diff { list-style: none; margin: 4px 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
  .al-diff li { font-size: 13px; word-break: break-word; border-top: 1px solid rgba(122,178,255,0.2); padding-top: 8px; }
  .al-before { margin: 2px 0; color: #8a97ab; }
  .al-after { margin: 2px 0; color: #16243a; font-weight: 600; }
  .al-feedback { border-top: 1px solid rgba(122,178,255,0.25); padding-top: 12px; display: flex; flex-direction: column; gap: 8px; }
  .al-feedback button { align-self: flex-start; }
  .al-notes { margin: 0; padding-left: 18px; font-size: 13px; color: #3a4a62; display: flex; flex-direction: column; gap: 4px; word-break: break-word; }
  .al-notes span { color: #8a97ab; }
  .al-code { font-size: 12px; white-space: pre-wrap; word-break: break-word; background: rgba(122,178,255,0.08); border-radius: 8px; padding: 8px 10px; margin: 4px 0; font-family: ui-monospace, Menlo, monospace; max-height: 140px; overflow: auto; }
  .al-fix { display: flex; flex-direction: column; gap: 8px; }
  .al-row { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
  .al-neutral { color: #4a5a72; border-color: rgba(122,178,255,0.35); align-self: flex-start; }
  .al-note { flex: 1; min-width: 160px; padding: 7px 10px; font-size: 13px; }
`;
