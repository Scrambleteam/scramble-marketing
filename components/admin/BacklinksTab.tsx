"use client";

import { useEffect, useState } from "react";
import { authFetch } from "@/lib/api-client";
import { AUTOMATION, DIRECTORIES, Directory, LISTING_STATUSES, ListingStatus, PHASES, PROFILE_FIELDS } from "@/lib/backlinks/directories";
import { buildFilingPrompt } from "@/lib/backlinks/filing-prompt";
import TeamMemberPicker, { TeamMember } from "./TeamMemberPicker";
import BacklinkRecord, { RECORD_STYLES } from "./BacklinkRecord";
import ProspectsPanel, { PROSPECT_STYLES } from "./ProspectsPanel";

interface Profile {
  details: Record<string, string>;
  updated_by: string | null;
  updated_at: string;
  approved_by: string | null;
  approved_at: string | null;
}

interface Listing {
  directory: string;
  status: ListingStatus;
  listing_url: string | null;
  note: string | null;
  updated_by: string | null;
  updated_at: string;
}

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");

/**
 * Backlinks for one client: the plan, one approved set of business details,
 * and the checklist of directories. Internal only.
 */
export default function BacklinksTab({
  clientId,
  member,
  onMemberChange,
}: {
  clientId: string;
  member: TeamMember | null;
  onMemberChange: (m: TeamMember) => void;
}) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [details, setDetails] = useState<Record<string, string>>({});
  const [listings, setListings] = useState<Record<string, Listing>>({});
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [showPlan, setShowPlan] = useState(false);
  const [recordKey, setRecordKey] = useState(0);
  const [promptFor, setPromptFor] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = () =>
    authFetch(`/api/admin/clients/${clientId}/backlinks`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { profile: Profile | null; draft: Record<string, string> | null; listings: Listing[] }) => {
        setProfile(d.profile);
        setDetails(d.profile?.details ?? d.draft ?? {});
        setListings(Object.fromEntries(d.listings.map((l) => [l.directory, l])));
        setDirty(false);
        setLoaded(true);
      })
      .catch(() => {
        setLoadError(true);
        setLoaded(true);
      });

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  const post = async (body: Record<string, unknown>, key: string) => {
    if (!member) {
      setError("Choose who you are first.");
      return false;
    }
    setBusy(key);
    setError("");
    setMessage("");
    const res = await authFetch(`/api/admin/clients/${clientId}/backlinks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ by: member, ...body }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) {
      setError(data.error || "Couldn't save that.");
      return false;
    }
    return true;
  };

  const saveProfile = async () => {
    if (await post({ action: "profile", details }, "profile")) {
      setMessage("Details saved. Approve them once they're right.");
      await load();
    }
  };

  const approve = async () => {
    if (await post({ action: "approve" }, "approve")) {
      setMessage("Details approved. These are now used for every listing.");
      await load();
    }
  };

  const saveListing = async (directory: string, patch: Partial<Listing>) => {
    const current = listings[directory];
    const next = { status: current?.status ?? "not_started", listing_url: current?.listing_url ?? null, note: current?.note ?? null, ...patch };
    if (await post({ action: "listing", directory, ...next }, directory)) {
      await load();
      // A live listing link is added to the link record, so reload it
      if (next.listing_url) setRecordKey((k) => k + 1);
    }
  };

  // Prompts are built only from the approved details, never from unsaved edits
  const detailsReady = !!profile?.approved_at && !dirty;
  const promptText = (d: Directory) => (profile && member ? buildFilingPrompt({ directory: d, details: profile.details, member }) : "");

  const togglePrompt = (key: string) => {
    setCopied(false);
    setPromptFor((k) => (k === key ? null : key));
  };

  const copyPrompt = async (d: Directory) => {
    try {
      await navigator.clipboard.writeText(promptText(d));
      setCopied(true);
    } catch {
      setError("Couldn't copy. Select the prompt text and copy it by hand.");
    }
  };

  const counts = Object.keys(LISTING_STATUSES).reduce(
    (acc, s) => ({ ...acc, [s]: DIRECTORIES.filter((d) => (listings[d.key]?.status ?? "not_started") === s).length }),
    {} as Record<ListingStatus, number>
  );
  const inProgress = counts.in_progress + counts.submitted + counts.verifying;

  return (
    <div className="bl">
      <p className="ws-help">
        Listings on UK directories, all using one approved set of business details, so the name, address and phone number match everywhere.
        Below that, every link and outreach attempt. Internal only: nothing here is shown to the client.
      </p>

      <div className="ws-panel">
        <div className="bl-head">
          <h2 className="ws-panel-title">The plan</h2>
          <button className="bl-link" onClick={() => setShowPlan((v) => !v)}>{showPlan ? "Hide" : "Show"} phases</button>
        </div>
        {showPlan ? (
          <ol className="bl-phases">
            {PHASES.map((p) => (
              <li key={p.n} className={p.status}>
                <span className="bl-phase-n">{p.n}</span>
                <div>
                  <strong>{p.title}</strong> <span className={`bl-tag ${p.status}`}>{p.status === "done" ? "Built" : p.status === "next" ? "Next" : "Later"}</span>
                  <p>{p.text}</p>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="ws-help">Phases 0 and 1 are built, and the first part of phase 2: the agent finds prospects on the web and drafts pitches for the team to approve. Still to come: competitor link gaps (needs a link data tool) and sending from the outreach mailbox.</p>
        )}
      </div>

      <div className="ws-panel">
        <div className="bl-head">
          <h2 className="ws-panel-title">Business details</h2>
          {profile?.approved_at && !dirty ? (
            <span className="bl-tag done">Approved by {profile.approved_by} · {day(profile.approved_at)}</span>
          ) : (
            <span className="bl-tag next">{profile ? "Not approved yet" : "First draft: check and save"}</span>
          )}
        </div>
        {!loaded ? (
          <p className="ws-help">Loading…</p>
        ) : loadError ? (
          <div className="sc-error">Couldn&apos;t load. Refresh to try again.</div>
        ) : (
          <>
            <div className="bl-fields">
              {PROFILE_FIELDS.map((f) => (
                <label key={f.key} className={`bl-field ${f.long ? "wide" : ""}`}>
                  <span>
                    {f.label}
                    {f.long && <em> {(details[f.key] ?? "").length}/{f.max}</em>}
                  </span>
                  {f.long ? (
                    <textarea className="sc-input" rows={f.max > 200 ? 4 : 2} maxLength={f.max} value={details[f.key] ?? ""} onChange={(e) => { setDetails((d) => ({ ...d, [f.key]: e.target.value })); setDirty(true); }} />
                  ) : (
                    <input className="sc-input" maxLength={f.max} value={details[f.key] ?? ""} onChange={(e) => { setDetails((d) => ({ ...d, [f.key]: e.target.value })); setDirty(true); }} />
                  )}
                  {f.hint && <small>{f.hint}</small>}
                </label>
              ))}
            </div>
            <div className="bl-actions">
              <button className="agency-btn-primary" onClick={saveProfile} disabled={busy !== null || (!dirty && !!profile)}>{busy === "profile" ? "Saving…" : "Save details"}</button>
              {profile && !profile.approved_at && !dirty && (
                <button className="agency-btn-primary bl-approve" onClick={approve} disabled={busy !== null}>{busy === "approve" ? "Approving…" : "Approve details"}</button>
              )}
              <TeamMemberPicker member={member} onChange={onMemberChange} />
            </div>
            {message && <div className="sc-success">{message}</div>}
            {error && <div className="sc-error">{error}</div>}
          </>
        )}
      </div>

      <div className="ws-panel">
        <div className="bl-head">
          <h2 className="ws-panel-title">Directories</h2>
          <span className="ws-help">{counts.live + counts.already_listed} live · {inProgress} in progress · {counts.not_started} to do</span>
        </div>
        <p className="ws-help bl-check">Check first: search each site for the business before submitting. If it&apos;s already there, choose &quot;Already listed&quot; and paste the link, so we claim and correct that listing instead of creating a duplicate.</p>
        <div className="bl-legend">
          {(Object.keys(AUTOMATION) as (keyof typeof AUTOMATION)[]).map((a) => (
            <span key={a} title={AUTOMATION[a].help}><span className={`bl-auto ${a}`}>{AUTOMATION[a].label}</span> {AUTOMATION[a].help}</span>
          ))}
        </div>
        <ul className="bl-list">
          {DIRECTORIES.map((d) => {
            const l = listings[d.key];
            const status = (l?.status ?? "not_started") as ListingStatus;
            return (
              <li key={d.key} className={`bl-row ${status}`}>
                <div className="bl-main">
                  <a href={d.url} target="_blank" rel="noopener noreferrer" className="bl-name">{d.name}</a>
                  <div className="bl-badges">
                    <span className={`bl-auto ${d.automation}`}>{AUTOMATION[d.automation].label}</span>
                    {d.alsoVia?.map((a) => <span key={a} className="bl-auto also">or {AUTOMATION[a].label.toLowerCase()}</span>)}
                    {d.priority === 1 && <span className="bl-auto top">Do first</span>}
                    {d.sector === "motor" && <span className="bl-auto also">Motor trade</span>}
                  </div>
                  <small>{d.note ? `${d.note} ` : ""}Verification: {d.verification}.</small>
                </div>
                <div className="bl-state">
                  <select className="sc-input" value={status} disabled={busy === d.key} onChange={(e) => saveListing(d.key, { status: e.target.value as ListingStatus })} aria-label={`${d.name} status`}>
                    {(Object.keys(LISTING_STATUSES) as ListingStatus[]).map((s) => <option key={s} value={s}>{LISTING_STATUSES[s]}</option>)}
                  </select>
                  {(status === "live" || status === "already_listed" || status === "submitted" || status === "verifying") && (
                    <input
                      className="sc-input"
                      placeholder={status === "already_listed" ? "Link to the existing listing" : "Link to the listing"}
                      defaultValue={l?.listing_url ?? ""}
                      onBlur={(e) => e.target.value.trim() !== (l?.listing_url ?? "") && saveListing(d.key, { listing_url: e.target.value.trim() || null })}
                    />
                  )}
                  {l?.updated_by && <small>{l.updated_by} · {day(l.updated_at)}</small>}
                  {status !== "live" && status !== "already_listed" && status !== "not_suitable" && (
                    <button
                      type="button"
                      className="bl-prompt-btn"
                      onClick={() => togglePrompt(d.key)}
                      aria-expanded={promptFor === d.key}
                    >
                      {promptFor === d.key ? "Hide prompt" : "Create prompt"}
                    </button>
                  )}
                </div>
                {promptFor === d.key && (
                  <div className="bl-prompt">
                    {!detailsReady ? (
                      <p className="sc-error">Save and approve the business details above first. The prompt is built from the approved details only.</p>
                    ) : !member ? (
                      <p className="sc-error">Choose who you are first (next to the Save details button), so the prompt says who&apos;s supervising.</p>
                    ) : (
                      <>
                        <ol className="bl-prompt-steps">
                          <li>Copy the prompt.</li>
                          <li>Open <a href={d.url} target="_blank" rel="noopener noreferrer">{d.name}</a> in Chrome and open Claude in Chrome on that tab.</li>
                          <li>Paste the prompt and watch. Claude stops for sign-ins, CAPTCHAs, codes, terms, anything paid and the final submit.</li>
                          <li>When it&apos;s done, set the status here and paste the listing link.</li>
                        </ol>
                        <textarea className="sc-input bl-prompt-text" readOnly rows={14} value={promptText(d)} onFocus={(e) => e.target.select()} aria-label={`Prompt for ${d.name}`} />
                        <div className="bl-actions">
                          <button type="button" className="agency-btn-primary" onClick={() => copyPrompt(d)}>{copied ? "Copied ✓" : "Copy prompt"}</button>
                          <a className="bl-link" href={d.url} target="_blank" rel="noopener noreferrer">Open {d.name} ↗</a>
                          {status === "not_started" && (
                            <button type="button" className="bl-link" disabled={busy === d.key} onClick={() => saveListing(d.key, { status: "in_progress" })}>Mark in progress</button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      <ProspectsPanel clientId={clientId} member={member} onDrafted={() => setRecordKey((k) => k + 1)} />

      <BacklinkRecord key={recordKey} clientId={clientId} member={member} />
    </div>
  );
}

export const BACKLINKS_STYLES = `
  .bl { display: flex; flex-direction: column; gap: 18px; }
  .bl-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 10px; }
  .bl-head .ws-panel-title { margin: 0; }
  .bl-link { background: none; border: none; color: #2d7fe0; font-family: inherit; font-size: 14px; font-weight: 700; cursor: pointer; padding: 0; }
  .bl-phases { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
  .bl-phases li { display: flex; gap: 12px; align-items: flex-start; }
  .bl-phases p { margin: 4px 0 0; font-size: 14px; color: #5a6b82; line-height: 1.5; }
  .bl-phase-n { width: 28px; height: 28px; flex-shrink: 0; border-radius: 50%; display: grid; place-items: center; font-weight: 800; font-size: 13px; background: rgba(122,178,255,0.12); color: #5a6b82; }
  .bl-phases li.done .bl-phase-n { background: #1a8a4f; color: white; }
  .bl-phases li.next .bl-phase-n { background: #2d7fe0; color: white; }
  .bl-tag { font-size: 12px; font-weight: 700; padding: 3px 10px; border-radius: 999px; background: rgba(122,178,255,0.12); color: #5a6b82; white-space: nowrap; }
  .bl-tag.done { background: #ddf3e6; color: #17653a; }
  .bl-tag.next { background: #fdf0d5; color: #8a5a00; }
  .bl-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; }
  .bl-field { display: flex; flex-direction: column; gap: 4px; font-size: 13px; font-weight: 700; color: #4a5a72; }
  .bl-field.wide { grid-column: 1 / -1; }
  .bl-field em { font-style: normal; font-weight: 500; color: #8a97ab; }
  .bl-field small { font-weight: 500; color: #8a97ab; }
  .bl-actions { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin: 14px 0 6px; }
  .bl-actions .team-picker { margin: 0 0 0 auto; }
  .bl-approve { background: #1a8a4f; border-color: #1a8a4f; }
  .bl-legend { display: flex; flex-direction: column; gap: 6px; font-size: 13px; color: #5a6b82; margin-bottom: 14px; }
  .bl-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
  .bl-row { display: grid; grid-template-columns: 1fr 240px; gap: 16px; padding: 14px 0; border-top: 1px solid rgba(122,178,255,0.15); }
  .bl-main { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .bl-main small, .bl-state small { font-size: 12px; color: #8a97ab; line-height: 1.4; }
  .bl-name { font-size: 15px; font-weight: 700; color: #16243a; text-decoration: none; }
  .bl-name:hover { color: #2d7fe0; }
  .bl-badges { display: flex; gap: 6px; flex-wrap: wrap; }
  .bl-auto { font-size: 11px; font-weight: 700; padding: 2px 9px; border-radius: 999px; white-space: nowrap; background: rgba(122,178,255,0.12); color: #5a6b82; }
  .bl-auto.api { background: #ddf3e6; color: #17653a; }
  .bl-auto.import { background: rgba(74,158,255,0.14); color: #2d7fe0; }
  .bl-auto.service { background: #efe6fb; color: #6a3fb0; }
  .bl-auto.manual { background: #fdf0d5; color: #8a5a00; }
  .bl-auto.also { background: white; border: 1px solid rgba(122,178,255,0.3); color: #8a97ab; }
  .bl-auto.top { background: #16243a; color: white; }
  .bl-state { display: flex; flex-direction: column; gap: 6px; }
  .bl-row.live .bl-name::after, .bl-row.already_listed .bl-name::after { content: " ✓"; color: #1a8a4f; }
  .bl-check { margin: 0 0 10px; }
  .bl-row.not_suitable { opacity: 0.55; }
  .bl-prompt-btn { align-self: flex-start; background: white; border: 1px solid #2d7fe0; color: #2d7fe0; border-radius: 8px; padding: 6px 12px; font-family: inherit; font-size: 13px; font-weight: 700; cursor: pointer; }
  .bl-prompt-btn:hover { background: rgba(45,127,224,0.08); }
  .bl-prompt { grid-column: 1 / -1; background: #f6f9fc; border: 1px solid rgba(122,178,255,0.25); border-radius: 10px; padding: 14px 16px; }
  .bl-prompt .sc-error { margin: 0; }
  .bl-prompt-steps { margin: 0 0 10px; padding-left: 20px; font-size: 13px; color: #4a5a72; line-height: 1.6; }
  .bl-prompt-text { width: 100%; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; line-height: 1.5; resize: vertical; background: white; }
  .bl-prompt .bl-actions { margin: 10px 0 0; }
  .bl-link:disabled { opacity: 0.5; cursor: default; }
  @media (max-width: 680px) { .bl-row { grid-template-columns: 1fr; } }
${RECORD_STYLES}
${PROSPECT_STYLES}`;
