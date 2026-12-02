"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { authFetch } from "@/lib/api-client";
import { AGENT_MODELS, DEFAULT_MODEL } from "@/lib/agent/models";
import { RUN_LABELS, TASK_INFO, TaskType } from "@/lib/agent/task-info";
import AdminShell from "@/components/admin/AdminShell";
import { AGENCY_PANEL_STYLES } from "@/components/admin/AgencyGooglePanel";
import TeamMemberPicker, { useTeamMember } from "@/components/admin/TeamMemberPicker";
import { LAB_STYLES } from "@/components/admin/agent/RunDetail";
import { Run, fmt, nameOf, stageOf } from "@/components/admin/agent/run-types";

// INTERNAL: the Agent lab is for Scramble's team only. Nothing here is shown to clients.

const GRADUATE_MIN_RUNS = 10;
const GRADUATE_MIN_RATE = 0.9;

type Tab = "action" | "waiting" | "finished";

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
}

interface ClientLite {
  id: string;
  company_name: string;
}

export default function AgentLabPage() {
  return (
    <AdminShell>
      <AgentLab />
    </AdminShell>
  );
}

function AgentLab() {
  const router = useRouter();
  const { member, setMember } = useTeamMember();
  const [configured, setConfigured] = useState(true);
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [board, setBoard] = useState<Score[]>([]);
  const [clients, setClients] = useState<ClientLite[]>([]);
  const [connected, setConnected] = useState<Set<string>>(new Set());
  const [tab, setTab] = useState<Tab>("action");
  const [showNew, setShowNew] = useState(false);
  const [showBoard, setShowBoard] = useState(false);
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

  const staged = useMemo(
    () => (runs ?? []).map((r) => ({ run: r, stage: stageOf(r, connected.has(r.scramble_user_id)) })),
    [runs, connected]
  );
  const inTab = (t: Tab) =>
    staged.filter(({ stage }) =>
      t === "action" ? stage.tone === "action" || stage.tone === "bad" : t === "waiting" ? stage.tone === "wait" : stage.tone === "done"
    );
  const visible = inTab(tab);

  // While anything is with the agent or a preview, keep the list up to date by itself
  const anyWaiting = staged.some(({ stage }) => stage.tone === "wait");
  useEffect(() => {
    if (!anyWaiting) return;
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [anyWaiting]);

  const start = async () => {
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
    if (!res.ok) return setError(data.error || "Couldn't start the job. Try again.");
    router.push(`/admin/agent/${data.run.id}`);
  };

  return (
    <>
      <style>{AGENCY_PANEL_STYLES}</style>
      <style>{LAB_STYLES}</style>
      <style>{listStyles}</style>

      <div className="al-head">
        <div>
          <div className="sc-eyebrow-admin">Agent lab</div>
          <h1 className="admin-title">Agent jobs</h1>
          <p className="admin-subtitle">Click a job to review it, preview it and approve it. Internal only.</p>
        </div>
        <button className="agency-btn-primary" onClick={() => setShowNew((v) => !v)}>{showNew ? "Close" : "New job"}</button>
      </div>

      {!configured && <div className="sc-error" style={{ marginBottom: 16 }}>The agent isn&apos;t set up yet: ANTHROPIC_API_KEY is missing in Vercel.</div>}

      {showNew && (
        <div className="ws-panel">
          <h2 className="ws-panel-title">Start a job</h2>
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
            <button className="agency-btn-primary" onClick={start} disabled={running || !configured}>{running ? "Starting…" : "Start"}</button>
          </div>
          <p className="ws-help">{TASK_INFO[task].help} It works from the client&apos;s latest website audit, so run an audit first. Jobs from the worker inbox appear here too.</p>
          <TeamMemberPicker member={member} onChange={setMember} />
          {error && <div className="sc-error" style={{ marginTop: 10 }}>{error}</div>}
        </div>
      )}

      <div className="al-tabs">
        {([["action", "Needs you"], ["waiting", "Waiting"], ["finished", "Finished"]] as [Tab, string][]).map(([k, label]) => (
          <button key={k} className={`al-tab ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>
            {label} <span>{inTab(k).length}</span>
          </button>
        ))}
      </div>

      {runs === null ? (
        <p className="ws-help">Loading…</p>
      ) : loadError ? (
        <div className="sc-error">Couldn&apos;t load jobs. Refresh to try again.</div>
      ) : visible.length === 0 ? (
        <div className="al-empty">
          {tab === "action" ? "Nothing needs you right now." : tab === "waiting" ? "Nothing is waiting on the agent or a preview." : "No finished jobs yet."}
        </div>
      ) : (
        <ul className="al-joblist">
          {visible.map(({ run, stage }) => (
            <li key={run.id}>
              <Link href={`/admin/agent/${run.id}`} className="al-job">
                <div className="al-job-main">
                  <span className="al-job-client">{nameOf(run)}</span>
                  <span className="al-job-type">{RUN_LABELS[run.task_type] ?? run.task_type}</span>
                </div>
                <span className={`al-chip ${stage.tone}`}>{stage.label}</span>
                <span className="al-job-when">{fmt(run.created_at)}</span>
                <span className="al-job-go">Open →</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <div className="al-board">
        <button className="al-board-toggle" onClick={() => setShowBoard((v) => !v)}>{showBoard ? "Hide" : "Show"} how well the agent is doing</button>
        {showBoard && (
          <div className="ws-panel">
            <p className="ws-help">A job becomes an agent job when at least {GRADUATE_MIN_RUNS} runs are graded and {Math.round(GRADUATE_MIN_RATE * 100)}% were approved as they were.</p>
            {board.length === 0 ? (
              <p className="ws-help">No runs yet.</p>
            ) : (
              <div className="al-table-wrap">
                <table className="al-table">
                  <thead><tr><th>Job</th><th>Model</th><th>Runs</th><th>As is</th><th>Edited</th><th>Rejected</th><th>Status</th></tr></thead>
                  <tbody>
                    {board.map((b) => {
                      const rate = b.graded ? b.approved / b.graded : 0;
                      const status = b.graded < GRADUATE_MIN_RUNS ? `Testing (${b.graded}/${GRADUATE_MIN_RUNS})` : rate >= GRADUATE_MIN_RATE ? "Agent job" : "Team-assisted";
                      return (
                        <tr key={`${b.task_type}|${b.model}`}>
                          <td>{RUN_LABELS[b.task_type] ?? b.task_type}</td>
                          <td>{AGENT_MODELS[b.model as keyof typeof AGENT_MODELS]?.label ?? b.model}</td>
                          <td>{b.runs}{b.failed ? ` (${b.failed} failed)` : ""}</td>
                          <td>{b.graded ? `${Math.round(rate * 100)}%` : "–"}</td>
                          <td>{b.edited}</td>
                          <td>{b.rejected}</td>
                          <td><span className={`al-status ${status === "Agent job" ? "good" : status === "Team-assisted" ? "warn" : ""}`}>{status}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}

const listStyles = `
  .al-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; margin-bottom: 24px; }
  .al-tabs { display: flex; gap: 8px; margin: 18px 0 14px; flex-wrap: wrap; }
  .al-tab { padding: 9px 16px; border-radius: 999px; border: 1px solid rgba(122,178,255,0.3); background: white; color: #4a5a72; font-family: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
  .al-tab span { margin-left: 6px; color: #8a97ab; font-weight: 700; }
  .al-tab.on { background: #2d7fe0; border-color: #2d7fe0; color: white; }
  .al-tab.on span { color: rgba(255,255,255,0.8); }
  .al-empty { text-align: center; padding: 48px 24px; color: #8a97ab; font-size: 15px; background: rgba(255,255,255,0.7); border: 1px dashed rgba(122,178,255,0.35); border-radius: 18px; }
  .al-joblist { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
  .al-job { display: grid; grid-template-columns: 1fr auto auto auto; gap: 16px; align-items: center; text-decoration: none; color: inherit; background: rgba(255,255,255,0.94); border: 1px solid rgba(122,178,255,0.18); border-radius: 14px; padding: 14px 18px; transition: box-shadow 0.15s; }
  .al-job:hover { box-shadow: 0 6px 18px rgba(45,127,224,0.12); }
  .al-job-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .al-job-client { font-size: 16px; font-weight: 700; color: #16243a; }
  .al-job-type { font-size: 13px; color: #8a97ab; }
  .al-chip { font-size: 12px; font-weight: 700; padding: 5px 12px; border-radius: 999px; background: rgba(74,158,255,0.12); color: #2d7fe0; white-space: nowrap; }
  .al-chip.action { background: #fdf0d5; color: #8a5a00; }
  .al-chip.done { background: #ddf3e6; color: #17653a; }
  .al-chip.bad { background: #fbe0dc; color: #a12c1f; }
  .al-job-when { font-size: 12px; color: #8a97ab; white-space: nowrap; }
  .al-job-go { font-size: 13px; font-weight: 700; color: #2d7fe0; }
  .al-board { margin-top: 28px; }
  .al-board-toggle { background: none; border: none; color: #2d7fe0; font-family: inherit; font-size: 14px; font-weight: 700; cursor: pointer; padding: 6px 0; }
  @media (max-width: 760px) { .al-job { grid-template-columns: 1fr; gap: 6px; } .al-job-go { display: none; } }
`;
