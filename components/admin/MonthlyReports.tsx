"use client";

import { useCallback, useEffect, useState } from "react";
import { authFetch } from "@/lib/api-client";
import { lastCompleteMonth, monthLabel, ReportContent, ReportData, ReportListItem } from "@/lib/reports/types";
import ReportDocument from "@/components/reports/ReportDocument";
import TeamMemberPicker, { TeamMember } from "./TeamMemberPicker";

interface FullReport extends ReportListItem {
  data: ReportData;
  content: ReportContent;
  facts: unknown;
  model: string | null;
  cost_usd: number | null;
}

/** The editor keeps lists as one item per line */
interface Draft {
  headline: string;
  summary: string;
  highlights: string;
  workCompleted: string;
  nextSteps: string;
  note: string;
}

const toDraft = (c: ReportContent): Draft => ({
  headline: c.headline ?? "",
  summary: c.summary ?? "",
  highlights: (c.highlights ?? []).join("\n"),
  workCompleted: (c.workCompleted ?? []).join("\n"),
  nextSteps: (c.nextSteps ?? []).join("\n"),
  note: c.note ?? "",
});

const lines = (s: string) => s.split("\n").map((l) => l.replace(/^\s*[-•*]\s*/, "").trim()).filter(Boolean);
const fromDraft = (d: Draft): ReportContent => ({
  headline: d.headline.trim(),
  summary: d.summary.trim(),
  highlights: lines(d.highlights),
  workCompleted: lines(d.workCompleted),
  nextSteps: lines(d.nextSteps),
  note: d.note.trim(),
});

/** The last 12 complete months, newest first */
function recentMonths(): string[] {
  const last = lastCompleteMonth();
  const [y, m] = last.split("-").map(Number);
  return Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7));
}

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";

/**
 * Admin only: monthly client reports. The agent drafts the words from the month's
 * numbers and work log; the team edits them and publishes. Nothing reaches the
 * client until someone presses Publish.
 */
export default function MonthlyReports({
  clientId,
  companyName,
  member,
  onMemberChange,
}: {
  clientId: string;
  companyName: string;
  member: TeamMember | null;
  onMemberChange: (m: TeamMember) => void;
}) {
  const [reports, setReports] = useState<ReportListItem[] | null>(null);
  const [month, setMonth] = useState(lastCompleteMonth());
  const [open, setOpen] = useState<FullReport | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<"" | "generate" | "save" | "publish" | "load">("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadList = useCallback(
    () =>
      authFetch(`/api/admin/clients/${clientId}/reports`)
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then((d: { reports: ReportListItem[] }) => setReports(d.reports))
        .catch(() => setError("Couldn't load reports. Refresh to try again.")),
    [clientId]
  );

  const openReport = useCallback(
    async (reportId: string) => {
      setBusy("load");
      setError("");
      try {
        const r = await authFetch(`/api/admin/clients/${clientId}/reports/${reportId}`);
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "Couldn't open the report");
        setOpen(d.report);
        setMonth(d.report.month);
        setDraft(toDraft(d.report.content));
        setDirty(false);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't open the report");
      } finally {
        setBusy("");
      }
    },
    [clientId]
  );

  useEffect(() => {
    loadList();
  }, [loadList]);

  const existing = reports?.find((r) => r.month === month) ?? null;

  const generate = async () => {
    if (!member) return setError("Choose who you are first");
    if (dirty && !confirm("You have unsaved edits. Redrafting replaces them. Carry on?")) return;
    setBusy("generate");
    setError("");
    setMessage("");
    try {
      const r = await authFetch(`/api/admin/clients/${clientId}/reports`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ by: member, month }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Couldn't draft the report");
      await loadList();
      setBusy("");
      await openReport(d.id);
      setMessage(`Drafted the ${monthLabel(month)} report. Check every line before publishing.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't draft the report");
    } finally {
      setBusy("");
    }
  };

  const patch = async (body: Record<string, unknown>, kind: "save" | "publish") => {
    if (!open) return false;
    if (!member) {
      setError("Choose who you are first");
      return false;
    }
    setBusy(kind);
    setError("");
    setMessage("");
    try {
      const r = await authFetch(`/api/admin/clients/${clientId}/reports/${open.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ by: member, ...body }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Couldn't save");
      setOpen((o) => (o ? { ...o, ...d.report } : o));
      await loadList();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save");
      return false;
    } finally {
      setBusy("");
    }
  };

  const save = async () => {
    if (!draft) return;
    const content = fromDraft(draft);
    if (await patch({ content }, "save")) {
      setOpen((o) => (o ? { ...o, content } : o));
      setDirty(false);
      setMessage("Saved.");
    }
  };

  const publish = async () => {
    if (!open) return;
    if (dirty) return setError("Save your edits before publishing");
    if (!confirm(`Publish the ${monthLabel(open.month)} report? ${companyName} will see it on their dashboard straight away.`)) return;
    if (await patch({ action: "publish" }, "publish")) setMessage(`Published. ${companyName} can now see it under Reports → Monthly.`);
  };

  const unpublish = async () => {
    if (!open || !confirm("Hide this report from the client again?")) return;
    if (await patch({ action: "unpublish" }, "publish")) setMessage("Unpublished. The client can no longer see it.");
  };

  const edit = (k: keyof Draft, v: string) => {
    setDraft((d) => (d ? { ...d, [k]: v } : d));
    setDirty(true);
  };

  const published = open?.status === "published";
  const months = recentMonths();

  return (
    <div className="mr">
      <p className="ws-help">
        Monthly reports for {companyName}. The agent drafts the words from the month&apos;s Google numbers and our work log; we
        check and edit them, then publish. The client sees nothing until it&apos;s published, and can download it as a PDF.
      </p>

      <div className="ws-panel">
        <div className="mr-row">
          <label className="mr-field">
            <span>Month</span>
            <select value={month} onChange={(e) => setMonth(e.target.value)} disabled={!!busy}>
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                  {reports?.find((r) => r.month === m) ? ` (${reports.find((r) => r.month === m)!.status})` : ""}
                </option>
              ))}
            </select>
          </label>
          {existing && open?.id !== existing.id && (
            <button className="agency-btn-ghost" onClick={() => openReport(existing.id)} disabled={!!busy}>
              Open {existing.status}
            </button>
          )}
          <button
            className="agency-btn-primary"
            onClick={generate}
            disabled={!!busy || existing?.status === "published"}
            title={existing?.status === "published" ? "Unpublish it first to redraft it" : undefined}
          >
            {busy === "generate" ? "Drafting… (about a minute)" : existing ? "Redraft" : "Draft report"}
          </button>
        </div>
        <TeamMemberPicker member={member} onChange={onMemberChange} />
        {message && <div className="sc-success">{message}</div>}
        {error && <div className="sc-error">{error}</div>}
      </div>

      {reports && reports.length > 0 && (
        <div className="ws-panel">
          <h2 className="ws-panel-title">All reports</h2>
          <ul className="mr-list">
            {reports.map((r) => (
              <li key={r.id} className={open?.id === r.id ? "on" : ""}>
                <button className="mr-link" onClick={() => openReport(r.id)} disabled={!!busy}>{monthLabel(r.month)}</button>
                <span className={`mr-status ${r.status}`}>{r.status === "published" ? "Published" : "Draft"}</span>
                <span className="mr-meta">
                  {r.status === "published"
                    ? `by ${r.published_by ?? "?"}, ${when(r.published_at)}`
                    : `drafted ${when(r.generated_at)}${r.updated_by ? `, edited by ${r.updated_by}` : ""}`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {open && draft && (
        <>
          <div className="ws-panel">
            <div className="mr-head">
              <h2 className="ws-panel-title">
                {monthLabel(open.month)} <span className={`mr-status ${open.status}`}>{published ? "Published" : "Draft"}</span>
              </h2>
              <div className="mr-actions">
                <a className="agency-btn-ghost" href={`/admin/clients/${clientId}/reports/${open.id}`} target="_blank" rel="noreferrer">
                  Full page / PDF ↗
                </a>
                <button className="agency-btn-ghost" onClick={save} disabled={!!busy || !dirty}>
                  {busy === "save" ? "Saving…" : dirty ? "Save edits" : "Saved"}
                </button>
                {published ? (
                  <button className="agency-btn-ghost" onClick={unpublish} disabled={!!busy}>Unpublish</button>
                ) : (
                  <button className="agency-btn-primary" onClick={publish} disabled={!!busy}>
                    {busy === "publish" ? "Publishing…" : "Publish to client"}
                  </button>
                )}
              </div>
            </div>
            {published && <p className="ws-help">This is live on the client&apos;s dashboard. Saved edits show to them straight away.</p>}
            {!!open.data.skipped?.length && (
              <div className="mr-warn">Couldn&apos;t read: {open.data.skipped.join(", ")}. Those numbers are missing from the report.</div>
            )}

            <label className="mr-field">
              <span>Headline (one sentence)</span>
              <input value={draft.headline} maxLength={140} onChange={(e) => edit("headline", e.target.value)} />
            </label>
            <label className="mr-field">
              <span>Summary (a blank line starts a new paragraph)</span>
              <textarea rows={6} value={draft.summary} maxLength={1500} onChange={(e) => edit("summary", e.target.value)} />
            </label>
            <label className="mr-field">
              <span>Highlights (one per line)</span>
              <textarea rows={4} value={draft.highlights} onChange={(e) => edit("highlights", e.target.value)} />
            </label>
            <label className="mr-field">
              <span>Work we completed (one per line)</span>
              <textarea rows={7} value={draft.workCompleted} onChange={(e) => edit("workCompleted", e.target.value)} />
            </label>
            <label className="mr-field">
              <span>Next month (one per line)</span>
              <textarea rows={4} value={draft.nextSteps} onChange={(e) => edit("nextSteps", e.target.value)} />
            </label>
            <label className="mr-field">
              <span>Note (optional, shown in a box near the end)</span>
              <textarea rows={2} value={draft.note} maxLength={500} onChange={(e) => edit("note", e.target.value)} />
            </label>
            <p className="mr-meta">
              Drafted by {open.generated_by ?? "?"} on {when(open.generated_at)}
              {open.model ? ` with ${open.model}` : ""}
              {open.cost_usd ? ` ($${Number(open.cost_usd).toFixed(2)})` : ""}.
            </p>
          </div>

          <details className="ws-panel mr-facts">
            <summary>What the agent was given (team only)</summary>
            <p className="ws-help">The work log and plans the draft was written from. Check the draft doesn&apos;t claim anything that isn&apos;t here.</p>
            <pre>{JSON.stringify(open.facts, null, 2)}</pre>
          </details>

          <div className="mr-preview">
            <p className="ws-help">Preview: exactly what the client will see{dirty ? " (including your unsaved edits)" : ""}.</p>
            <ReportDocument companyName={companyName} data={open.data} content={fromDraft(draft)} />
          </div>
        </>
      )}
    </div>
  );
}

export const MONTHLY_REPORTS_STYLES = `
  .mr { display: flex; flex-direction: column; gap: 16px; }
  .mr-row { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px; margin-bottom: 12px; }
  .mr-field { display: flex; flex-direction: column; gap: 6px; margin-bottom: 14px; font-size: 13px; font-weight: 700; color: #4a5a72; }
  .mr-row .mr-field { margin-bottom: 0; }
  .mr-field input, .mr-field textarea, .mr-field select { font-family: inherit; font-size: 15px; font-weight: 400; color: #16243a; padding: 10px 12px; border-radius: 10px; border: 1px solid rgba(122,178,255,0.4); background: white; line-height: 1.5; }
  .mr-field textarea { resize: vertical; }
  .mr-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .mr-list li { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 10px; }
  .mr-list li.on { background: #f1f6fd; }
  .mr-link { background: none; border: none; padding: 0; font-family: inherit; font-size: 15px; font-weight: 700; color: #2d7fe0; cursor: pointer; }
  .mr-status { font-size: 12px; font-weight: 700; padding: 2px 8px; border-radius: 999px; vertical-align: middle; }
  .mr-status.draft { background: #fff7e6; color: #7a4b00; }
  .mr-status.published { background: #e7f7ee; color: #138a4b; }
  .mr-meta { font-size: 13px; color: #8a97ab; }
  .mr-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 10px; }
  .mr-head .ws-panel-title { margin: 0; }
  .mr-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .mr-actions a { text-decoration: none; display: inline-block; }
  .mr-warn { margin-bottom: 14px; padding: 10px 14px; border-radius: 10px; background: #fff7e6; border: 1px solid #f5c26b; color: #7a4b00; font-size: 14px; }
  .mr-facts summary { cursor: pointer; font-weight: 700; color: #16243a; }
  .mr-facts pre { max-height: 420px; overflow: auto; font-size: 12px; background: #f6f8fb; padding: 12px; border-radius: 10px; white-space: pre-wrap; word-break: break-word; }
  .mr-preview { background: #eef4fc; border-radius: 20px; padding: 18px; }
`;
