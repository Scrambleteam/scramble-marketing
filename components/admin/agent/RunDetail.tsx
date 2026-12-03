"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { authFetch } from "@/lib/api-client";
import { AGENT_MODELS } from "@/lib/agent/models";
import { Run, STEPS, fmt, stageOf } from "./run-types";

// One agent job, shown one step at a time: the agent works, you check the proposal,
// the preview is built, you look at it (or ask for changes), then it goes live.

const TEXT_KEY: Record<string, string> = { meta_titles: "proposed_title", meta_descriptions: "proposed_description", alt_text: "proposed_alt" };
const POLL_RUN_MS = 4000;
const POLL_CHECK_MS = 10000;
const SLOW_MS = 10 * 60 * 1000;

const shortUrl = (url: string) => {
  try {
    const u = new URL(url);
    return u.pathname === "/" ? u.hostname : u.pathname;
  } catch {
    return url;
  }
};

type Note = { page: string; note: string };

export default function RunDetail({
  run,
  canApply,
  member,
  onChanged,
}: {
  run: Run;
  canApply: boolean;
  member: string | null;
  onChanged: () => Promise<void> | void;
}) {
  const router = useRouter();
  const stage = stageOf(run, canApply);
  const [viewing, setViewing] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [rejecting, setRejecting] = useState(false);
  const [rejectNote, setRejectNote] = useState("");
  const [asking, setAsking] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [builderNotes, setBuilderNotes] = useState<Note[] | null>(null);
  const [slow, setSlow] = useState(false);
  const waitingSince = useRef<number>(0);

  // A new step closes any look-back view and clears old messages
  const [seenScreen, setSeenScreen] = useState(stage.screen);
  if (seenScreen !== stage.screen) {
    setSeenScreen(stage.screen);
    setViewing(null);
    setError("");
    setSlow(false);
  }

  const items = run.output?.items ?? [];
  const pr = run.pull_request;

  // Keep the page moving by itself while we wait on the agent, the preview or the live site
  useEffect(() => {
    waitingSince.current = Date.now();
    if (stage.screen === "working") {
      const t = setInterval(() => onChanged(), POLL_RUN_MS);
      return () => clearInterval(t);
    }
    if (stage.screen === "building" || stage.screen === "publishing") {
      const tick = async () => {
        if (Date.now() - waitingSince.current > SLOW_MS) return setSlow(true);
        await authFetch(`/api/admin/clients/${run.scramble_user_id}/site-changes`, { method: "POST" }).catch(() => null);
        await onChanged();
      };
      tick();
      const t = setInterval(tick, POLL_CHECK_MS);
      return () => clearInterval(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage.screen, run.id]);

  const needMember = () => {
    if (member) return false;
    setError("Choose who you are (top right) first.");
    return true;
  };

  const tryAgain = async () => {
    if (needMember()) return;
    setBusy("retry");
    setError("");
    const res = run.suggestion_id
      ? await authFetch("/api/admin/agent/from-suggestion", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ by: member, suggestion_id: run.suggestion_id }) })
      : await authFetch("/api/admin/agent/runs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ by: member, client_id: run.scramble_user_id, task_type: run.task_type, model: run.model }) });
    const data = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) return setError(data.error || "Couldn't start it again.");
    router.push(`/admin/agent/${data.runId ?? data.run?.id}`);
  };

  const original = (i: number) => (items[i]?.[TEXT_KEY[run.task_type as string]] ?? "") as string;
  const edited = Object.entries(edits).some(([i, v]) => v.trim() !== original(Number(i)).trim());

  const prepare = async (withEdits: Record<string, string>) => {
    const res = await authFetch(`/api/admin/agent/runs/${run.id}/prepare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ by: member, edits: withEdits }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Couldn't build the preview.");
  };

  const approve = async () => {
    if (needMember()) return;
    setBusy("approve");
    setError("");
    try {
      const res = await authFetch(`/api/admin/agent/runs/${run.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ by: member, verdict: edited ? "approved_edited" : "approved" }),
      });
      if (!res.ok) throw new Error("Couldn't save your approval.");
      if (canApply) await prepare(edited ? edits : {});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    }
    setBusy(null);
    await onChanged();
  };

  const retryPrepare = async () => {
    if (needMember()) return;
    setBusy("prepare");
    setError("");
    try {
      await prepare({});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't build the preview.");
    }
    setBusy(null);
    await onChanged();
  };

  const reject = async () => {
    if (needMember()) return;
    setBusy("reject");
    const res = await authFetch(`/api/admin/agent/runs/${run.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ by: member, verdict: "rejected", note: rejectNote }),
    });
    setBusy(null);
    if (!res.ok) return setError("Couldn't save that.");
    await onChanged();
  };

  // The agent found nothing to change and we agree: close the job, and the inbox suggestion with it
  const agreeNothing = async () => {
    if (needMember()) return;
    setBusy("agree");
    setError("");
    const res = await authFetch(`/api/admin/agent/runs/${run.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ by: member, verdict: "approved", note: "No change needed" }),
    });
    if (res.ok && run.suggestion_id) {
      await authFetch(`/api/admin/seo/${run.suggestion_id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ by: member, status: "dismissed" }),
      }).catch(() => null);
    }
    setBusy(null);
    if (!res.ok) return setError("Couldn't save that.");
    await onChanged();
  };

  const reasons = (run.output?.skipped ?? []).length > 0 && (
    <ul className="jf-items">
      {run.output!.skipped!.map((x, i) => (
        <li key={i}>
          <span className="jf-page">{x.path}</span>
          <p className="jf-lead">{x.reason}</p>
        </li>
      ))}
    </ul>
  );

  const undoVerdict = async () => {
    if (needMember()) return;
    setBusy("undo");
    await authFetch(`/api/admin/agent/runs/${run.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ by: member, verdict: null }) });
    setBusy(null);
    await onChanged();
  };

  const sendFeedback = async () => {
    if (needMember()) return;
    if (!feedback.trim()) return setError("Say what needs changing first.");
    setBusy("feedback");
    setError("");
    const res = await authFetch(`/api/admin/agent/runs/${run.id}/revise`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ by: member, feedback }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) return setError(data.error || "The builder couldn't make that change just now.");
    setBuilderNotes(data.notes ?? []);
    if (!data.wordingChanged && !data.pageEdits) {
      return setError("The builder didn't change anything. See its notes, then try saying it another way.");
    }
    setFeedback("");
    setAsking(false);
    await onChanged();
  };

  const publish = async () => {
    if (needMember() || !pr) return;
    if (!confirm(`Publish ${pr.items.length} change${pr.items.length === 1 ? "" : "s"} to the LIVE website now?`)) return;
    setBusy("publish");
    setError("");
    const res = await authFetch(`/api/admin/clients/${run.scramble_user_id}/site-changes/publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ by: member, pr_number: pr.pr_number }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) return setError(data.error || "Couldn't publish.");
    await onChanged();
  };

  const checkNow = async () => {
    setBusy("check");
    waitingSince.current = Date.now();
    setSlow(false);
    await authFetch(`/api/admin/clients/${run.scramble_user_id}/site-changes`, { method: "POST" }).catch(() => null);
    setBusy(null);
    await onChanged();
  };

  // ---------- pieces ----------

  // The approved searches the agent was asked to target on a page (titles and descriptions jobs)
  const targetsFor = (url: string | undefined) => {
    const t = run.input?.pages?.find((p) => p.url === url)?.targetKeywords;
    if (!t?.length) return null;
    return (
      <p className="jf-target">
        Target: {t.map((k) => `${k.keyword}${k.monthlySearches !== null ? ` (${k.monthlySearches.toLocaleString("en-GB")}/month)` : ""}`).join(", ")}
      </p>
    );
  };

  const proposal = (editable: boolean) =>
    run.task_type === "suggestion_fix" ? (
      <>
        {run.output?.instruction && <p className="jf-lead">{run.output.instruction.split("\n")[0]}</p>}
        <ul className="jf-items">
          {(run.output?.edits ?? []).map((e, i) => (
            <li key={i}>
              <span className="jf-page">{e.path}</span>
              <p className="jf-why">{e.explanation}</p>
              <pre className="jf-code jf-before">{e.find}</pre>
              <pre className="jf-code jf-after">{e.replace || "(removed)"}</pre>
            </li>
          ))}
        </ul>
        {(run.output?.skipped ?? []).length > 0 && (
          <details className="jf-more">
            <summary>{run.output!.skipped!.length} not done</summary>
            <ul>{run.output!.skipped!.map((s, i) => <li key={i}><span>{s.path}</span> {s.reason}</li>)}</ul>
          </details>
        )}
      </>
    ) : (
      <ul className="jf-items">
        {items.map((it, i) => {
          const value = edits[String(i)] ?? original(i);
          return (
            <li key={i}>
              {run.task_type === "alt_text" ? (
                <div className="jf-alt">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={it.image_url} alt="" width={64} height={64} />
                  <span className="jf-page">{shortUrl(it.image_url)}</span>
                </div>
              ) : (
                <a className="jf-page" href={it.url} target="_blank" rel="noopener noreferrer">{shortUrl(it.url)}</a>
              )}
              {editable ? (
                <textarea className="sc-input jf-text" rows={2} value={value} onChange={(e) => setEdits((d) => ({ ...d, [String(i)]: e.target.value }))} />
              ) : (
                <p className="jf-new">{value}</p>
              )}
              {targetsFor(it.url)}
              <p className="jf-why">
                {value.length} characters{it.reasoning ? ` · ${it.reasoning}` : ""}
              </p>
            </li>
          );
        })}
      </ul>
    );

  const changes = () =>
    pr && (
      <ul className="jf-items">
        {pr.items.map((it, i) => (
          <li key={i}>
            <a className="jf-page" href={it.page_url} target="_blank" rel="noopener noreferrer">{shortUrl(it.page_url)}</a>
            {it.kind === "page_edit" ? (
              <>
                <pre className="jf-code jf-before">{it.before}</pre>
                <pre className="jf-code jf-after">{it.after}</pre>
              </>
            ) : (
              <>
                <p className="jf-before">Before: {it.before || "(none)"}</p>
                <p className="jf-after">After: {it.after}</p>
              </>
            )}
          </li>
        ))}
      </ul>
    );

  const notes = builderNotes && builderNotes.length > 0 && (
    <div className="jf-notes">
      <strong>The builder&apos;s notes</strong>
      <ul>{builderNotes.map((n, i) => <li key={i}><span>{shortUrl(n.page)}</span> {n.note}</li>)}</ul>
    </div>
  );

  const spinner = (title: string, text: string) => (
    <div className="jf-wait">
      <div className="jf-spinner" aria-hidden />
      <h2>{title}</h2>
      <p>{text}</p>
    </div>
  );

  // ---------- read-only look back at an earlier step ----------

  const lookBack = (step: number) => (
    <div className="jf-screen">
      <p className="jf-eyebrow">Step {step} · looking back</p>
      {step === 1 && (
        <p className="jf-lead">
          The agent finished{run.duration_ms ? ` in ${Math.round(run.duration_ms / 1000)} seconds` : ""}
          {run.run_by ? `. Started by ${run.run_by}` : ""}.
        </p>
      )}
      {step === 2 && (
        <>
          <p className="jf-lead">
            {run.verdict === "rejected" ? "Rejected" : run.verdict === "approved_edited" ? "Approved after edits" : "Approved"}
            {run.verdict_by ? ` by ${run.verdict_by}` : ""}.
          </p>
          {proposal(false)}
        </>
      )}
      {step === 3 && pr && (
        <p className="jf-lead">
          The change was made on a copy of the site, not the live site.{" "}
          <a href={pr.pr_url} target="_blank" rel="noopener noreferrer">See it on GitHub</a>
        </p>
      )}
      {step === 4 && pr && (
        <>
          {pr.preview_url && <a className="agency-btn-ghost jf-big" href={pr.preview_url} target="_blank" rel="noopener noreferrer">Open the preview ↗</a>}
          {changes()}
        </>
      )}
      <button className="agency-btn-primary" onClick={() => setViewing(null)}>Back to where we are</button>
    </div>
  );

  // ---------- the current step ----------

  const current = () => {
    switch (stage.screen) {
      case "working":
        return spinner("The agent is working on this", "It usually takes under a minute. This page updates by itself, and you can leave it: the job will be waiting in the Agent lab.");

      case "failed":
        return (
          <div className="jf-screen">
            <h2>The agent couldn&apos;t finish this</h2>
            <p className="jf-lead">{run.status === "running" ? "It stopped before it was done, probably because it ran out of time." : run.error || "Something went wrong."}</p>
            {(run.suggestion_id || run.task_type !== "suggestion_fix") && (
              <button className="agency-btn-primary jf-big" onClick={tryAgain} disabled={busy !== null}>{busy === "retry" ? "Starting…" : "Try again"}</button>
            )}
          </div>
        );

      case "review":
        return (
          <div className="jf-screen">
            <h2>Check what the agent proposes</h2>
            <p className="jf-lead">
              {run.task_type === "suggestion_fix"
                ? "These are the exact edits it wants to make. Grey is what's there now, bold is what it becomes."
                : "Change any wording you like before you approve it."}
            </p>
            {proposal(run.task_type !== "suggestion_fix" && canApply)}
            {!canApply && <p className="jf-why">This client&apos;s website isn&apos;t connected to GitHub, so after approving you&apos;ll need to make the change by hand.</p>}
            {rejecting ? (
              <div className="jf-reject">
                <input className="sc-input" placeholder="Why? (optional, helps the agent's scoreboard)" value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} autoFocus />
                <div className="jf-actions">
                  <button className="agency-btn-primary jf-danger" onClick={reject} disabled={busy !== null}>{busy === "reject" ? "Saving…" : "Reject this job"}</button>
                  <button className="agency-btn-ghost" onClick={() => setRejecting(false)}>Cancel</button>
                </div>
              </div>
            ) : (
              <div className="jf-actions">
                <button className="agency-btn-primary jf-big" onClick={approve} disabled={busy !== null}>
                  {busy === "approve" ? (canApply ? "Making a copy of the site…" : "Saving…") : canApply ? "Looks good, build a preview →" : "Approve"}
                </button>
                <button className="agency-btn-ghost" onClick={() => setRejecting(true)} disabled={busy !== null}>Reject</button>
              </div>
            )}
          </div>
        );

      case "no_change":
        return (
          <div className="jf-screen">
            <h2>The agent thinks nothing needs changing</h2>
            <p className="jf-lead">It read the pages and didn&apos;t propose any edits. Here&apos;s why:</p>
            {reasons || <p className="jf-lead">It didn&apos;t give a reason.</p>}
            {rejecting ? (
              <div className="jf-reject">
                <input className="sc-input" placeholder="What did it get wrong? (optional)" value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} autoFocus />
                <div className="jf-actions">
                  <button className="agency-btn-primary jf-danger" onClick={reject} disabled={busy !== null}>{busy === "reject" ? "Saving…" : "Reject this job"}</button>
                  <button className="agency-btn-ghost" onClick={() => setRejecting(false)}>Cancel</button>
                </div>
              </div>
            ) : (
              <div className="jf-actions">
                <button className="agency-btn-primary jf-big" onClick={agreeNothing} disabled={busy !== null}>
                  {busy === "agree" ? "Closing…" : run.suggestion_id ? "Agree, close it and the inbox item" : "Agree, close it"}
                </button>
                {(run.suggestion_id || run.task_type !== "suggestion_fix") && (
                  <button className="agency-btn-ghost" onClick={tryAgain} disabled={busy !== null}>{busy === "retry" ? "Starting…" : "Try again"}</button>
                )}
                <button className="agency-btn-ghost" onClick={() => setRejecting(true)} disabled={busy !== null}>It&apos;s wrong</button>
              </div>
            )}
          </div>
        );

      case "no_change_closed":
        return (
          <div className="jf-screen jf-done">
            <h2>Closed: no change needed</h2>
            <p className="jf-lead">{run.verdict_by ? `Agreed by ${run.verdict_by}.` : ""} Nothing changed on the website.</p>
            {reasons}
            <button className="agency-btn-ghost" onClick={undoVerdict} disabled={busy !== null}>Undo</button>
          </div>
        );

      case "prepare":
        return (
          <div className="jf-screen">
            <h2>Approved. Build the preview</h2>
            <p className="jf-lead">The preview wasn&apos;t built. Try again, or go back to the proposal.</p>
            <div className="jf-actions">
              <button className="agency-btn-primary jf-big" onClick={retryPrepare} disabled={busy !== null}>{busy === "prepare" ? "Making a copy of the site…" : "Build the preview →"}</button>
              <button className="agency-btn-ghost" onClick={undoVerdict} disabled={busy !== null}>Back to the proposal</button>
            </div>
          </div>
        );

      case "approved_manual":
        return (
          <div className="jf-screen">
            <h2>Approved</h2>
            <p className="jf-lead">This client&apos;s website isn&apos;t connected to GitHub, so make the change by hand. Connect it under the client&apos;s Connections tab to have the agent do it next time.</p>
            {proposal(false)}
          </div>
        );

      case "rejected":
        return (
          <div className="jf-screen">
            <h2>Rejected</h2>
            <p className="jf-lead">{run.verdict_by ? `By ${run.verdict_by}` : ""}{run.verdict_note ? `: ${run.verdict_note}` : "."}</p>
            <button className="agency-btn-ghost" onClick={undoVerdict} disabled={busy !== null}>Undo</button>
          </div>
        );

      case "building":
        return (
          <>
            {spinner("Building a preview of the site", "The change is on a copy of the site, not the live one. The preview usually takes a minute or two, and this page moves on by itself when it's ready.")}
            {notes}
            {slow && (
              <div className="jf-screen">
                <p className="jf-lead">This is taking longer than usual.</p>
                <div className="jf-actions">
                  <button className="agency-btn-ghost" onClick={checkNow} disabled={busy !== null}>{busy === "check" ? "Checking…" : "Check again"}</button>
                  {pr && <a href={pr.pr_url} target="_blank" rel="noopener noreferrer">See it on GitHub</a>}
                </div>
              </div>
            )}
          </>
        );

      case "preview":
        return (
          <div className="jf-screen">
            <h2>Look at the preview</h2>
            <p className="jf-lead">Open it, check the pages below, then decide.</p>
            {pr?.preview_url && <a className="agency-btn-primary jf-big jf-preview" href={pr.preview_url} target="_blank" rel="noopener noreferrer">Open the preview ↗</a>}
            {changes()}
            {notes}
            {asking ? (
              <div className="jf-reject">
                <textarea
                  className="sc-input"
                  rows={3}
                  maxLength={2000}
                  autoFocus
                  placeholder="Say what to change, on these pages or any other page. For example: make the titles shorter, or on About us the owner is Adam Badger."
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                />
                <div className="jf-actions">
                  <button className="agency-btn-primary" onClick={sendFeedback} disabled={busy !== null || !feedback.trim()}>{busy === "feedback" ? "The builder is working… up to a minute" : "Send to the builder"}</button>
                  <button className="agency-btn-ghost" onClick={() => setAsking(false)} disabled={busy !== null}>Cancel</button>
                </div>
              </div>
            ) : (
              <div className="jf-actions">
                <button className="agency-btn-primary jf-big jf-go" onClick={publish} disabled={busy !== null}>{busy === "publish" ? "Publishing…" : "Looks right, publish it"}</button>
                <button className="agency-btn-ghost" onClick={() => setAsking(true)} disabled={busy !== null}>Something needs changing</button>
              </div>
            )}
          </div>
        );

      case "publishing":
        return spinner("Going live", "Published. We're checking the live site shows the change; this page updates by itself.");

      case "live":
        return (
          <div className="jf-screen jf-done">
            <h2>Live ✓</h2>
            <p className="jf-lead">
              {pr?.published_by ? `Approved by ${pr.published_by}` : "Published"}
              {pr?.published_at ? ` on ${fmt(pr.published_at)}` : ""}. The change is showing on the live site.
            </p>
            {changes()}
          </div>
        );

      case "closed":
        return (
          <div className="jf-screen">
            <h2>Closed without publishing</h2>
            <p className="jf-lead">Nothing changed on the live site.</p>
          </div>
        );
    }
  };

  return (
    <div className="jf">
      <ol className="jf-steps">
        {STEPS.map((label, i) => {
          const n = i + 1;
          const done = n < stage.step || (n === stage.step && stage.tone === "done");
          const now = n === stage.step && stage.tone !== "done";
          const canLook = n < stage.step && run.status === "done";
          return (
            <li key={label} className={`${done ? "done" : ""} ${now ? `now ${stage.tone}` : ""} ${viewing === n ? "viewing" : ""}`}>
              <button type="button" disabled={!canLook} onClick={() => setViewing(viewing === n ? null : n)} title={canLook ? "Look back at this step" : undefined}>
                <span className="jf-num">{done ? "✓" : n}</span>
                <span className="jf-label">{label}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {error && <div className="sc-error">{error}</div>}

      {viewing ? lookBack(viewing) : current()}

      <p className="jf-details">
        {fmt(run.created_at)}
        {run.run_by ? ` · started by ${run.run_by}` : ""} · {AGENT_MODELS[run.model as keyof typeof AGENT_MODELS]?.label ?? run.model}
        {run.cost_usd != null ? ` · $${Number(run.cost_usd).toFixed(3)}` : ""}
        {pr && (
          <>
            {" · "}
            <a href={pr.pr_url} target="_blank" rel="noopener noreferrer">GitHub #{pr.pr_number}</a>
          </>
        )}
      </p>
    </div>
  );
}

export const LAB_STYLES = `
  .al-form { display: flex; gap: 10px; flex-wrap: wrap; margin: 10px 0; }
  .al-form select { flex: 1; min-width: 160px; }
  .al-table-wrap { overflow-x: auto; }
  .al-table { width: 100%; border-collapse: collapse; font-size: 14px; color: #3a4a62; }
  .al-table th { text-align: left; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #8a97ab; padding: 8px 10px; border-bottom: 1px solid rgba(122,178,255,0.2); }
  .al-table td { padding: 10px; border-bottom: 1px solid rgba(122,178,255,0.12); white-space: nowrap; }
  .al-status { font-size: 12px; font-weight: 700; padding: 3px 10px; border-radius: 999px; background: rgba(74,158,255,0.12); color: #2d7fe0; }
  .al-status.good { background: #ddf3e6; color: #17653a; }
  .al-status.warn { background: #fdf0d5; color: #8a5a00; }

  .jf { display: flex; flex-direction: column; gap: 18px; max-width: 760px; }
  .jf-steps { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; }
  .jf-steps li button { width: 100%; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 10px 4px; border: none; border-radius: 12px; background: rgba(122,178,255,0.08); font-family: inherit; color: #8a97ab; cursor: default; }
  .jf-steps li button:not(:disabled) { cursor: pointer; }
  .jf-steps li button:not(:disabled):hover { background: rgba(122,178,255,0.18); }
  .jf-num { width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; font-size: 13px; font-weight: 800; background: white; border: 1px solid rgba(122,178,255,0.35); }
  .jf-label { font-size: 12px; font-weight: 600; text-align: center; line-height: 1.25; }
  .jf-steps li.done button { color: #17653a; }
  .jf-steps li.done .jf-num { background: #1a8a4f; border-color: #1a8a4f; color: white; }
  .jf-steps li.now button { background: #2d7fe0; color: white; }
  .jf-steps li.now .jf-num { color: #2d7fe0; border-color: white; }
  .jf-steps li.now.action button { background: #b87500; }
  .jf-steps li.now.action .jf-num { color: #b87500; }
  .jf-steps li.now.bad button { background: #c0392b; }
  .jf-steps li.now.bad .jf-num { color: #c0392b; }
  .jf-steps li.viewing button { outline: 2px solid #2d7fe0; outline-offset: 1px; }

  .jf-screen, .jf-wait { background: rgba(255,255,255,0.96); border: 1px solid rgba(122,178,255,0.2); border-radius: 20px; padding: 26px 28px; display: flex; flex-direction: column; gap: 14px; box-shadow: 0 10px 30px rgba(45,127,224,0.06); }
  .jf-screen h2, .jf-wait h2 { margin: 0; font-size: 22px; font-weight: 800; color: #16243a; }
  .jf-eyebrow { margin: 0; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; color: #8a97ab; }
  .jf-lead { margin: 0; font-size: 15px; color: #4a5a72; line-height: 1.5; }
  .jf-wait { align-items: center; text-align: center; padding: 44px 28px; }
  .jf-wait p { margin: 0; max-width: 460px; font-size: 15px; color: #5a6b82; line-height: 1.5; }
  .jf-spinner { width: 42px; height: 42px; border-radius: 50%; border: 4px solid rgba(45,127,224,0.15); border-top-color: #2d7fe0; animation: jf-spin 0.9s linear infinite; }
  @keyframes jf-spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .jf-spinner { animation-duration: 3s; } }
  .jf-done h2 { color: #17653a; }

  .jf-items { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 14px; }
  .jf-items li { border-top: 1px solid rgba(122,178,255,0.15); padding-top: 12px; display: flex; flex-direction: column; gap: 6px; font-size: 14px; word-break: break-word; }
  .jf-page { font-size: 13px; font-weight: 700; color: #2d7fe0; text-decoration: none; }
  .jf-new { margin: 0; font-size: 15px; font-weight: 600; color: #16243a; }
  .jf-text { font-size: 15px; color: #16243a; }
  .jf-why { margin: 0; font-size: 13px; color: #8a97ab; }
  .jf-target { margin: 0; align-self: flex-start; font-size: 12px; font-weight: 700; color: #17653a; background: #ddf3e6; border-radius: 999px; padding: 3px 10px; }
  .jf-before { margin: 0; color: #8a97ab; }
  .jf-after { margin: 0; color: #16243a; font-weight: 600; }
  .jf-code { font-size: 12px; white-space: pre-wrap; word-break: break-word; background: rgba(122,178,255,0.08); border-radius: 8px; padding: 8px 10px; font-family: ui-monospace, Menlo, monospace; max-height: 160px; overflow: auto; }
  .jf-alt { display: flex; gap: 12px; align-items: center; }
  .jf-alt img { border-radius: 8px; object-fit: cover; flex-shrink: 0; }
  .jf-more summary { cursor: pointer; font-size: 13px; color: #8a97ab; font-weight: 600; }
  .jf-more ul, .jf-notes ul { margin: 6px 0 0; padding-left: 18px; font-size: 13px; color: #4a5a72; display: flex; flex-direction: column; gap: 4px; }
  .jf-more span, .jf-notes span { color: #8a97ab; }
  .jf-notes { background: rgba(74,158,255,0.06); border-radius: 14px; padding: 14px 16px; font-size: 14px; color: #16243a; }

  .jf-actions { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-top: 4px; }
  .jf-actions a { color: #2d7fe0; font-weight: 600; font-size: 14px; }
  .jf-big { padding: 13px 22px; font-size: 16px; }
  .jf-preview { align-self: flex-start; text-decoration: none; }
  .jf-go { background: #1a8a4f; border-color: #1a8a4f; }
  .jf-danger { background: #c0392b; border-color: #c0392b; }
  .jf-reject { display: flex; flex-direction: column; gap: 10px; }
  .jf-details { margin: 0; font-size: 12px; color: #8a97ab; }
  .jf-details a { color: #8a97ab; }
  @media (max-width: 640px) {
    .jf-label { font-size: 10px; }
    .jf-screen, .jf-wait { padding: 20px 18px; }
  }
`;
