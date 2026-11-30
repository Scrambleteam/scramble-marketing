"use client";

import { useEffect, useState } from "react";
import { authFetch } from "@/lib/api-client";
import { ConnectionMode, MODES, PLATFORMS, Platform, SiteConnection, accessInstructions } from "@/lib/site-connection";
import TeamMemberPicker, { TeamMember } from "./TeamMemberPicker";

/**
 * How far we can work on one client's website. No passwords or keys are kept
 * here: "manual" means the client has invited Scramble as a user and the team
 * applies approved changes by hand. Internal only.
 */
export default function SiteConnectionPanel({
  clientId,
  member,
  onMemberChange,
}: {
  clientId: string;
  member: TeamMember | null;
  onMemberChange: (m: TeamMember) => void;
}) {
  const [conn, setConn] = useState<SiteConnection | null>(null);
  const [agencyEmail, setAgencyEmail] = useState("");
  const [platform, setPlatform] = useState<Platform>("unknown");
  const [mode, setMode] = useState<ConnectionMode>("not_set_up");
  const [url, setUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    authFetch(`/api/admin/clients/${clientId}/site-connection`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { connection: SiteConnection; defaultUrl: string | null; agencyEmail: string }) => {
        setConn(d.connection);
        setPlatform(d.connection.platform);
        setMode(d.connection.mode);
        setUrl(d.connection.site_url ?? d.defaultUrl ?? "");
        setNotes(d.connection.notes ?? "");
        setAgencyEmail(d.agencyEmail);
      })
      .catch(() => setLoadError(true));
  }, [clientId]);

  const dirty = !!conn && (platform !== conn.platform || mode !== conn.mode || (url || "") !== (conn.site_url ?? "") || (notes || "") !== (conn.notes ?? ""));

  const detect = async () => {
    setDetecting(true);
    setError("");
    setMessage("");
    const res = await authFetch(`/api/admin/clients/${clientId}/site-connection/detect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: url || undefined }),
    });
    const data = await res.json().catch(() => ({}));
    setDetecting(false);
    if (!res.ok) return setError(data.error || "Couldn't check the website.");
    setConn((c) => (c ? { ...c, detected_platform: data.platform, detected_at: new Date().toISOString() } : c));
    if (data.platform !== "unknown") setPlatform(data.platform);
    setMessage(`${PLATFORMS[data.platform as Platform]}: ${data.evidence}.`);
  };

  const save = async () => {
    if (!member) return setError("Choose who you are first.");
    setSaving(true);
    setError("");
    setMessage("");
    const res = await authFetch(`/api/admin/clients/${clientId}/site-connection`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ by: member, platform, mode, site_url: url, notes }),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setError(data.error || "Couldn't save.");
    setConn(data.connection);
    setMessage("Saved.");
  };

  const instructions = accessInstructions(platform, agencyEmail || "helloscrambleteam@gmail.com");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(instructions);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard blocked; the text is visible to copy by hand
    }
  };

  if (loadError) return <div className="sc-error">Couldn&apos;t load the website connection. Refresh to try again.</div>;
  if (!conn) return <p className="ws-help">Loading…</p>;

  return (
    <div className="scp">
      <p className="ws-help">
        How far we can work on this client&apos;s website. We never store their passwords: the client invites Scramble as a
        user with limited rights, and the team applies approved changes by hand until a connector exists.
      </p>

      <div className="scp-grid">
        <label className="scp-field">
          <span>Website address</span>
          <input className="sc-input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://client-website.co.uk" />
        </label>
        <label className="scp-field">
          <span>Built on</span>
          <select className="sc-input" value={platform} onChange={(e) => setPlatform(e.target.value as Platform)}>
            {(Object.keys(PLATFORMS) as Platform[]).map((p) => <option key={p} value={p}>{PLATFORMS[p]}</option>)}
          </select>
        </label>
        <label className="scp-field">
          <span>Our access</span>
          <select className="sc-input" value={mode} onChange={(e) => setMode(e.target.value as ConnectionMode)}>
            {(["not_set_up", "manual"] as ConnectionMode[]).map((m) => <option key={m} value={m}>{MODES[m].label}</option>)}
            <option value="connected" disabled>Connected (coming soon)</option>
          </select>
        </label>
      </div>
      <p className="scp-hint">{MODES[mode].help}</p>

      <label className="scp-field">
        <span>Notes (who looks after the site, how to reach them)</span>
        <textarea className="sc-input" rows={2} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>

      <div className="scp-actions">
        <button className="agency-btn-primary" onClick={save} disabled={saving || !dirty}>{saving ? "Saving…" : "Save"}</button>
        <button className="agency-btn-ghost scp-neutral" onClick={detect} disabled={detecting || !url.trim()}>{detecting ? "Checking…" : "Detect what it’s built on"}</button>
        {conn.updated_by && <span className="scp-meta">Last updated by {conn.updated_by}</span>}
      </div>
      <TeamMemberPicker member={member} onChange={onMemberChange} />
      {message && <div className="sc-success">{message}</div>}
      {error && <div className="sc-error">{error}</div>}

      <div className="scp-instr">
        <div className="scp-instr-head">
          <strong>What to ask the client to do</strong>
          <button className="agency-btn-ghost scp-neutral" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
        </div>
        <pre className="ws-instructions">{instructions}</pre>
      </div>
    </div>
  );
}

export const SITE_CONNECTION_STYLES = `
  .scp { display: flex; flex-direction: column; gap: 12px; }
  .scp-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
  .scp-field { display: flex; flex-direction: column; gap: 6px; font-size: 13px; font-weight: 600; color: #4a5a72; }
  .scp-hint { font-size: 13px; color: #8a97ab; margin: -4px 0 0; }
  .scp-actions { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
  .scp-neutral { color: #4a5a72; border-color: rgba(122,178,255,0.35); }
  .scp-meta { font-size: 12px; color: #8a97ab; }
  .scp-instr { border-top: 1px solid rgba(122,178,255,0.15); padding-top: 12px; }
  .scp-instr-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; font-size: 14px; color: #16243a; }
`;
