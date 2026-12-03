"use client";

import { useEffect, useState } from "react";
import { authFetch } from "@/lib/api-client";
import {
  Backlink,
  CHANNELS,
  Channel,
  LINK_ORIGINS,
  LINK_STATUSES,
  LinkOrigin,
  MAX_FOLLOW_UPS,
  OUTREACH_STATUSES,
  Outreach,
  OutreachStatus,
  QUALITY,
  Quality,
  REL_LABELS,
} from "@/lib/backlinks/record";
import { DIRECTORIES } from "@/lib/backlinks/directories";
import type { TeamMember } from "./TeamMemberPicker";

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");
const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;

/**
 * The backlink record and the outreach log for one client. Every link and every
 * approach to a site is kept here; links are re-checked about once a week.
 * Internal only.
 */
export default function BacklinkRecord({ clientId, member }: { clientId: string; member: TeamMember | null }) {
  const [links, setLinks] = useState<Backlink[]>([]);
  const [outreach, setOutreach] = useState<Outreach[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [now, setNow] = useState(0);

  const [newLink, setNewLink] = useState({ source_url: "", origin: "earned" as LinkOrigin, quality: "" as Quality | "", note: "" });
  const [newOutreach, setNewOutreach] = useState({ site_url: "", contact: "", channel: "email" as Channel, pitch: "" });
  const [wonUrl, setWonUrl] = useState<Record<string, string>>({});
  const [edits, setEdits] = useState<Record<string, { subject: string; body: string }>>({});
  const [openEmail, setOpenEmail] = useState<Record<string, boolean>>({});

  const load = () =>
    authFetch(`/api/admin/clients/${clientId}/backlinks/record`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { links: Backlink[]; outreach: Outreach[] }) => {
        setLinks(d.links);
        setOutreach(d.outreach);
        setNow(Date.now());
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

  const post = async (body: Record<string, unknown>, key: string): Promise<Record<string, unknown> | null> => {
    if (!member) {
      setError("Choose who you are first (in Business details above).");
      return null;
    }
    setBusy(key);
    setError("");
    setMessage("");
    const res = await authFetch(`/api/admin/clients/${clientId}/backlinks/record`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ by: member, ...body }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) {
      setError(data.error || "Couldn't save that.");
      return null;
    }
    await load();
    return data;
  };

  const recent = (iso: string | null) => !!iso && now - new Date(iso).getTime() < THIRTY_DAYS;
  const live = links.filter((l) => l.status === "live");
  const domains = new Set(live.map((l) => l.source_domain)).size;
  const followed = live.filter((l) => l.rel === "follow").length;
  const gained = links.filter((l) => recent(l.first_live_at)).length;
  const lost = links.filter((l) => l.status === "lost" && recent(l.lost_at)).length;
  const directoryName = (key: string | null) => DIRECTORIES.find((d) => d.key === key)?.name;

  const addLink = async () => {
    const r = await post({ action: "add_link", ...newLink }, "add_link");
    if (r) {
      setNewLink({ source_url: "", origin: newLink.origin, quality: "", note: "" });
      setMessage("Link recorded and checked.");
    }
  };

  const addOutreach = async () => {
    if (await post({ action: "add_outreach", ...newOutreach }, "add_outreach")) {
      setNewOutreach({ site_url: "", contact: "", channel: newOutreach.channel, pitch: "" });
      setMessage("Outreach recorded.");
    }
  };

  const checkAll = async () => {
    const r = await post({ action: "check" }, "check_all");
    if (r) setMessage(`Checked ${r.checked} link${r.checked === 1 ? "" : "s"}: ${r.live} live${r.lost ? `, ${r.lost} lost` : ""}.`);
  };

  if (!loaded) return <div className="ws-panel"><p className="ws-help">Loading the link record…</p></div>;
  if (loadError) return <div className="ws-panel"><div className="sc-error">Couldn&apos;t load the link record. Refresh to try again.</div></div>;

  return (
    <>
      <div className="ws-panel">
        <div className="bl-head">
          <h2 className="ws-panel-title">Links</h2>
          <button className="agency-btn-ghost" onClick={checkAll} disabled={busy !== null || links.length === 0}>
            {busy === "check_all" ? "Checking…" : "Check all now"}
          </button>
        </div>
        <p className="ws-help">
          Every link to the client&apos;s site we know about. Each one is checked about once a week: is it still there, is it followed, what does
          the link say. A link is only marked lost after two checks in a row can&apos;t find it. Live directory listings are added automatically.
        </p>

        <div className="br-stats">
          <div><strong>{live.length}</strong><span>live links</span></div>
          <div><strong>{domains}</strong><span>referring domains</span></div>
          <div><strong>{followed}</strong><span>dofollow</span></div>
          <div><strong className="good">+{gained}</strong><span>new (30 days)</span></div>
          <div><strong className={lost ? "bad" : ""}>{lost ? `−${lost}` : 0}</strong><span>lost (30 days)</span></div>
        </div>

        <div className="br-form">
          <input className="sc-input wide" placeholder="Page the link is on, e.g. https://localpaper.co.uk/article" value={newLink.source_url} onChange={(e) => setNewLink({ ...newLink, source_url: e.target.value })} />
          <select className="sc-input" value={newLink.origin} onChange={(e) => setNewLink({ ...newLink, origin: e.target.value as LinkOrigin })} aria-label="Where the link came from">
            {(Object.keys(LINK_ORIGINS) as LinkOrigin[]).map((o) => <option key={o} value={o}>{LINK_ORIGINS[o]}</option>)}
          </select>
          <select className="sc-input" value={newLink.quality} onChange={(e) => setNewLink({ ...newLink, quality: e.target.value as Quality | "" })} aria-label="Quality">
            <option value="">Quality…</option>
            {(Object.keys(QUALITY) as Quality[]).map((q) => <option key={q} value={q}>{QUALITY[q]}</option>)}
          </select>
          <button className="agency-btn-primary" onClick={addLink} disabled={busy !== null || !newLink.source_url.trim()}>{busy === "add_link" ? "Checking…" : "Add link"}</button>
        </div>
        {newLink.origin === "paid" && <p className="br-warn">Paid placements need the team&apos;s approval first, and the link should be marked sponsored or nofollow.</p>}

        {message && <div className="sc-success">{message}</div>}
        {error && <div className="sc-error">{error}</div>}

        {links.length === 0 ? (
          <p className="ws-help br-empty">No links recorded yet.</p>
        ) : (
          <ul className="br-list">
            {links.map((l) => (
              <li key={l.id} className={`br-row ${l.status}`}>
                <div className="br-main">
                  <a href={l.source_url} target="_blank" rel="noopener noreferrer" className="bl-name">{l.source_domain}</a>
                  <div className="bl-badges">
                    <span className={`br-status ${l.status}`}>{LINK_STATUSES[l.status]}{l.status === "lost" && l.lost_at ? ` ${day(l.lost_at)}` : ""}</span>
                    {l.rel && <span className={`bl-auto ${l.rel === "follow" ? "api" : ""}`}>{REL_LABELS[l.rel]}</span>}
                    <span className="bl-auto also">{l.directory ? directoryName(l.directory) ?? "Listing" : LINK_ORIGINS[l.origin]}</span>
                  </div>
                  {l.anchor_text && <small>Link text: “{l.anchor_text}”{l.target_url ? ` → ${l.target_url.replace(/^https?:\/\/(www\.)?/, "")}` : ""}</small>}
                  <small>
                    {l.last_checked_at ? `Checked ${day(l.last_checked_at)}: ${l.check_result ?? ""}` : "Not checked yet"}
                    {l.added_by ? ` · added by ${l.added_by}` : ""}
                  </small>
                </div>
                <div className="br-side">
                  <select className="sc-input" value={l.quality ?? ""} disabled={busy !== null} onChange={(e) => post({ action: "update_link", link_id: l.id, quality: e.target.value }, l.id)} aria-label="Quality">
                    <option value="">Quality…</option>
                    {(Object.keys(QUALITY) as Quality[]).map((q) => <option key={q} value={q}>{QUALITY[q]}</option>)}
                  </select>
                  <div className="br-actions">
                    <button className="bl-link" disabled={busy !== null} onClick={() => post({ action: "check", link_id: l.id }, l.id)}>{busy === l.id ? "Checking…" : "Check"}</button>
                    <button
                      className="bl-link br-remove"
                      disabled={busy !== null}
                      onClick={() => confirm(`Remove ${l.source_domain} from the record? Only do this if it was added by mistake.`) && post({ action: "delete_link", link_id: l.id }, l.id)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="ws-panel">
        <div className="bl-head">
          <h2 className="ws-panel-title">Outreach log</h2>
          <span className="ws-help">{outreach.filter((o) => o.status === "drafted" && o.body).length} drafts to check · {outreach.filter((o) => o.status === "replied").length} waiting for a person · {outreach.filter((o) => o.status === "won").length} won</span>
        </div>
        <p className="ws-help">
          Every approach to a site, whatever the outcome. Pitches the agent writes appear here as drafts: edit and approve each one, send it by
          hand for now, then mark it sent. Later the agent sends approved pitches from the Scramble outreach mailbox. At most {MAX_FOLLOW_UPS} follow-ups per site.
        </p>

        <div className="br-form">
          <input className="sc-input wide" placeholder="Site approached, e.g. https://localpaper.co.uk" value={newOutreach.site_url} onChange={(e) => setNewOutreach({ ...newOutreach, site_url: e.target.value })} />
          <input className="sc-input" placeholder="Contact (name or role)" value={newOutreach.contact} onChange={(e) => setNewOutreach({ ...newOutreach, contact: e.target.value })} />
          <select className="sc-input" value={newOutreach.channel} onChange={(e) => setNewOutreach({ ...newOutreach, channel: e.target.value as Channel })} aria-label="How">
            {(Object.keys(CHANNELS) as Channel[]).map((c) => <option key={c} value={c}>{CHANNELS[c]}</option>)}
          </select>
          <textarea className="sc-input full" rows={2} placeholder="The pitch, in a line or two" value={newOutreach.pitch} onChange={(e) => setNewOutreach({ ...newOutreach, pitch: e.target.value })} />
          <button className="agency-btn-primary" onClick={addOutreach} disabled={busy !== null || !newOutreach.site_url.trim()}>{busy === "add_outreach" ? "Saving…" : "Record outreach"}</button>
        </div>

        {outreach.length === 0 ? (
          <p className="ws-help br-empty">No outreach recorded yet.</p>
        ) : (
          <ul className="br-list">
            {outreach.map((o) => (
              <li key={o.id} className={`br-row o-${o.status}`}>
                <div className="br-main">
                  <a href={o.site_url} target="_blank" rel="noopener noreferrer" className="bl-name">{o.site_domain}</a>
                  <div className="bl-badges">
                    <span className={`br-status o-${o.status}`}>{OUTREACH_STATUSES[o.status]}</span>
                    <span className="bl-auto also">{CHANNELS[o.channel]}{o.contact ? ` · ${o.contact}` : ""}</span>
                    {o.follow_ups > 0 && <span className="bl-auto also">{o.follow_ups} follow-up{o.follow_ups === 1 ? "" : "s"}</span>}
                  </div>
                  {o.pitch && !o.body && <small>“{o.pitch}”</small>}
                  {o.body && o.status === "drafted" && (() => {
                    const e = edits[o.id] ?? { subject: o.subject ?? "", body: o.body };
                    const changed = e.subject !== (o.subject ?? "") || e.body !== o.body;
                    return (
                      <div className="br-draft">
                        <label>Subject<input className="sc-input" value={e.subject} onChange={(ev) => setEdits({ ...edits, [o.id]: { ...e, subject: ev.target.value } })} /></label>
                        <label>Message<textarea className="sc-input" rows={10} value={e.body} onChange={(ev) => setEdits({ ...edits, [o.id]: { ...e, body: ev.target.value } })} /></label>
                        <div className="br-draft-actions">
                          {changed && (
                            <button className="agency-btn-ghost" disabled={busy !== null} onClick={async () => { if (await post({ action: "edit_draft", outreach_id: o.id, ...e }, o.id)) setEdits((prev) => { const next = { ...prev }; delete next[o.id]; return next; }); }}>
                              Save edits
                            </button>
                          )}
                          <button
                            className="agency-btn-primary bl-approve"
                            disabled={busy !== null || changed}
                            title={changed ? "Save your edits first" : undefined}
                            onClick={() => post({ action: "approve_draft", outreach_id: o.id }, o.id)}
                          >
                            {busy === o.id ? "Saving…" : "Approve this pitch"}
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                  {o.body && o.status !== "drafted" && (
                    <>
                      {o.status !== "approved" && (
                        <button className="bl-link br-toggle" onClick={() => setOpenEmail({ ...openEmail, [o.id]: !openEmail[o.id] })}>
                          {openEmail[o.id] ? "Hide the email" : "Show the email"}
                        </button>
                      )}
                      {(openEmail[o.id] || o.status === "approved") && (
                        <div className="br-email">
                          <strong>{o.subject}</strong>
                          <pre>{o.body}</pre>
                        </div>
                      )}
                      {o.status === "approved" && (
                        <div className="br-draft-actions">
                          <button
                            className="agency-btn-ghost"
                            onClick={() => navigator.clipboard?.writeText(`${o.subject}\n\n${o.body}`).then(() => setMessage(`Copied the pitch for ${o.site_domain}. Send it, then mark it sent.`))}
                          >
                            Copy email
                          </button>
                          <button className="agency-btn-primary" disabled={busy !== null} onClick={() => post({ action: "update_outreach", outreach_id: o.id, status: "sent" }, o.id)}>
                            I&apos;ve sent it
                          </button>
                          <button className="bl-link" disabled={busy !== null} onClick={() => post({ action: "edit_draft", outreach_id: o.id, subject: o.subject, body: o.body }, o.id)}>
                            Back to draft
                          </button>
                        </div>
                      )}
                    </>
                  )}
                  <small>
                    {o.body ? "Drafted by the agent for" : "Added by"} {o.created_by} {day(o.created_at)}
                    {o.approved_by ? ` · approved by ${o.approved_by}` : ""}
                    {o.sent_at ? ` · sent ${day(o.sent_at)}` : ""}
                    {o.last_contact_at && o.last_contact_at !== o.sent_at ? ` · last contact ${day(o.last_contact_at)}` : ""}
                  </small>
                  {o.status === "replied" && (
                    <div className="br-won">
                      <input className="sc-input" placeholder="If they linked: the page the link is on" value={wonUrl[o.id] ?? ""} onChange={(e) => setWonUrl({ ...wonUrl, [o.id]: e.target.value })} />
                      <button className="agency-btn-primary" disabled={busy !== null || !(wonUrl[o.id] ?? "").trim()} onClick={() => post({ action: "won_link", outreach_id: o.id, source_url: wonUrl[o.id] }, o.id)}>
                        Record the link
                      </button>
                    </div>
                  )}
                </div>
                <div className="br-side">
                  {o.body && (o.status === "drafted" || o.status === "approved") ? (
                    <small>{o.status === "drafted" ? "Check and approve the pitch before sending." : "Approved. Send it, then press “I've sent it”."}</small>
                  ) : (
                    <select className="sc-input" value={o.status} disabled={busy !== null} onChange={(e) => post({ action: "update_outreach", outreach_id: o.id, status: e.target.value as OutreachStatus }, o.id)} aria-label="Outreach status">
                      {(Object.keys(OUTREACH_STATUSES) as OutreachStatus[])
                        .filter((s) => s !== "approved" || o.body)
                        .map((s) => <option key={s} value={s}>{OUTREACH_STATUSES[s]}</option>)}
                    </select>
                  )}
                  {o.sent_at && (o.status === "sent" || o.status === "no_reply") && (
                    <button className="bl-link" disabled={busy !== null || o.follow_ups >= MAX_FOLLOW_UPS} onClick={() => post({ action: "follow_up", outreach_id: o.id }, o.id)}>
                      {o.follow_ups >= MAX_FOLLOW_UPS ? "No more follow-ups" : "Followed up today"}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

export const RECORD_STYLES = `
  .br-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 10px; margin: 12px 0 16px; }
  .br-stats div { background: rgba(122,178,255,0.08); border-radius: 12px; padding: 10px 12px; display: flex; flex-direction: column; }
  .br-stats strong { font-size: 22px; color: #16243a; }
  .br-stats strong.good { color: #1a8a4f; }
  .br-stats strong.bad { color: #c0392b; }
  .br-stats span { font-size: 12px; color: #5a6b82; }
  .br-form { display: grid; grid-template-columns: 2fr 1fr 1fr auto; gap: 8px; align-items: start; margin-bottom: 8px; }
  .br-form .full { grid-column: 1 / -2; }
  .br-warn { font-size: 13px; color: #8a5a00; background: #fdf0d5; border-radius: 8px; padding: 8px 12px; margin: 0 0 8px; }
  .br-empty { margin-top: 12px; }
  .br-list { list-style: none; margin: 10px 0 0; padding: 0; }
  .br-row { display: grid; grid-template-columns: 1fr 200px; gap: 16px; padding: 12px 0; border-top: 1px solid rgba(122,178,255,0.15); }
  .br-main { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
  .br-main small { font-size: 12px; color: #8a97ab; line-height: 1.4; overflow-wrap: anywhere; }
  .br-side { display: flex; flex-direction: column; gap: 6px; align-items: stretch; }
  .br-actions { display: flex; gap: 14px; }
  .br-remove { color: #c0392b; }
  .br-status { font-size: 11px; font-weight: 700; padding: 2px 9px; border-radius: 999px; background: rgba(122,178,255,0.12); color: #5a6b82; }
  .br-status.live, .br-status.o-won { background: #ddf3e6; color: #17653a; }
  .br-status.lost, .br-status.o-declined { background: #fbe3e0; color: #a5281b; }
  .br-status.o-replied { background: #fdf0d5; color: #8a5a00; }
  .br-status.o-sent { background: rgba(74,158,255,0.14); color: #2d7fe0; }
  .br-row.lost .bl-name { color: #a5281b; }
  .br-won { display: flex; gap: 8px; margin-top: 4px; }
  .br-draft { display: flex; flex-direction: column; gap: 8px; margin-top: 6px; padding: 12px; border-radius: 12px; background: #fffaf0; border: 1px solid #f3dfb2; }
  .br-draft label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: #4a5a72; }
  .br-draft textarea { font-family: inherit; line-height: 1.5; }
  .br-draft-actions { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-top: 4px; }
  .br-email { margin-top: 4px; padding: 10px 12px; border-radius: 10px; background: rgba(122,178,255,0.06); font-size: 13px; color: #16243a; }
  .br-email pre { white-space: pre-wrap; font-family: inherit; margin: 6px 0 0; line-height: 1.5; }
  .br-toggle { align-self: flex-start; font-size: 13px; }
  .br-status.o-approved { background: #ddf3e6; color: #17653a; }
  .br-status.o-drafted { background: #fdf0d5; color: #8a5a00; }
  .br-won .sc-input { flex: 1; }
  @media (max-width: 680px) { .br-row, .br-form { grid-template-columns: 1fr; } .br-form .full { grid-column: auto; } }
`;
