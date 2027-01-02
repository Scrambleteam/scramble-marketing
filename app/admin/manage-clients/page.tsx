"use client";

// Manage clients: add, pause / resume and delete clients. Admin only (the page
// is gated by AdminShell; every action is checked again by the API).
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import AdminShell from "@/components/admin/AdminShell";
import { authFetch } from "@/lib/api-client";
import { billingLabel, planLabel } from "@/lib/client-status";
import type { TierKey } from "@/lib/tiers";

interface Row {
  id: string;
  company_name: string;
  email: string;
  tier: TierKey;
  website_domain: string | null;
  subscription_status: string | null;
  status: "active" | "paused";
  paused_at: string | null;
  paused_by: string | null;
  invited_at: string | null;
  has_login: boolean;
  login_accepted: boolean;
}
interface LogEntry {
  id: string;
  business_name: string;
  action: string;
  actor_email: string;
  created_at: string;
}
interface Preview {
  client: { id: string; company_name: string; email: string };
  blocked: string | null;
  removes: { label: string; count: number }[];
  keeps: { label: string; count: number }[];
}

const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" });
const sameName = (a: string, b: string) => a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();
const ACTION_TEXT: Record<string, string> = { added: "added", invited: "sent a portal invite to", paused: "paused", resumed: "resumed", deleted: "deleted" };

export default function ManageClientsPage() {
  return (
    <AdminShell>
      <ManageClients />
    </AdminShell>
  );
}

function ManageClients() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let live = true;
    authFetch("/api/admin/client-accounts")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        if (!live) return;
        setRows(d.clients);
        setLog(d.log);
      })
      .catch(() => live && setError("Couldn’t load clients. Refresh to try again."));
    return () => {
      live = false;
    };
  }, [version]);

  // A data request (right of access): everything held about this client, as one file
  const downloadData = async (r: Row) => {
    setBusy(r.id);
    setError("");
    try {
      const res = await authFetch(`/api/admin/client-accounts/${r.id}/export`);
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "Couldn’t download the data.");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = res.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] ?? "client-data.json";
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t download the data.");
    } finally {
      setBusy(null);
    }
  };

  const act = async (row: Row, action: "pause" | "resume" | "invite") => {
    if (action === "pause" && !confirm(`Pause ${row.company_name}? Their data is kept, but they can’t use the portal and agents, reports and scheduled checks skip them until you resume.`)) return;
    if (action === "invite" && !confirm(`${row.has_login ? "Send a fresh portal invite" : "Email a portal invite"} to ${row.email}?${row.has_login ? " The old link will stop working." : ""}`)) return;
    setBusy(row.id);
    setNotice("");
    setError("");
    const res = await authFetch(`/api/admin/client-accounts/${row.id}`, { method: "PATCH", body: JSON.stringify({ action }) });
    const d = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) return setError(d.error || "Couldn’t save that.");
    setNotice(
      d.warning ||
        (action === "pause" ? `✓ ${row.company_name} is paused.` : action === "resume" ? `✓ ${row.company_name} is active again.` : `✓ ${row.has_login ? "New portal invite" : "Portal invite"} sent to ${row.email}.`)
    );
    reload();
  };

  return (
    <>
      <style>{styles}</style>
      <div className="mc-head">
        <div>
          <Link href="/admin" className="mc-back">← Client hub</Link>
          <div className="sc-eyebrow-admin">Client hub</div>
          <h1 className="admin-title">Manage clients</h1>
          <p className="admin-subtitle">Add a client, pause their account or delete them. Pausing keeps everything; deleting is permanent.</p>
        </div>
        <button className="mc-primary" onClick={() => setAdding(true)}>+ Add client</button>
      </div>

      {error && <div className="sc-error mc-msg">{error}</div>}
      {notice && <div className="sc-success mc-msg" role="status">{notice}</div>}

      {!rows ? (
        <div className="mc-empty">Loading clients…</div>
      ) : rows.length === 0 ? (
        <div className="mc-empty">No clients yet. Use “Add client” to set one up.</div>
      ) : (
        <ul className="mc-list">
          {rows.map((r) => {
            const billing = billingLabel(r.subscription_status);
            return (
              <li key={r.id} className={`mc-row ${r.status === "paused" ? "paused" : ""}`}>
                <Link href={`/admin/clients/${r.id}`} className="mc-main">
                  <div className="mc-avatar">{r.company_name.trim().charAt(0).toUpperCase()}</div>
                  <div style={{ minWidth: 0 }}>
                    <div className="mc-name">{r.company_name}</div>
                    <div className="mc-sub">{r.email}</div>
                    <div className="mc-badges">
                      <span className={`badge ${r.status === "paused" ? "warn" : "good"}`}>{r.status === "paused" ? "Paused" : "Active"}</span>
                      <span className="badge plan">{planLabel(r.tier)}</span>
                      <span className={`badge ${billing.tone}`}>Billing: {billing.text}</span>
                      <span className="badge muted">{!r.has_login ? "No portal login yet" : r.login_accepted ? "Portal login set up" : r.invited_at ? `Invited ${date(r.invited_at)}, not accepted yet` : "Invite not accepted yet"}</span>
                    </div>
                    {r.status === "paused" && r.paused_at && (
                      <div className="mc-note">Paused {date(r.paused_at)}{r.paused_by ? ` by ${r.paused_by}` : ""}</div>
                    )}
                  </div>
                </Link>
                <div className="mc-actions">
                  {!r.login_accepted && r.status === "active" && (
                    <button className="mc-btn" disabled={busy === r.id} onClick={() => act(r, "invite")}>{r.has_login ? "Resend invite" : "Send portal invite"}</button>
                  )}
                  {r.status === "paused" ? (
                    <button className="mc-btn" disabled={busy === r.id} onClick={() => act(r, "resume")}>Resume</button>
                  ) : (
                    <button className="mc-btn" disabled={busy === r.id} onClick={() => act(r, "pause")}>Pause</button>
                  )}
                  <button className="mc-btn" disabled={busy === r.id} onClick={() => downloadData(r)}>Download data</button>
                  <button className="mc-btn danger" disabled={busy === r.id} onClick={() => setDeleting(r)}>Delete</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {log.length > 0 && (
        <details className="mc-log">
          <summary>Admin log (internal)</summary>
          <ul>
            {log.map((l) => (
              <li key={l.id}>
                <strong>{l.actor_email}</strong> {ACTION_TEXT[l.action] ?? l.action} <strong>{l.business_name}</strong>
                <span> · {new Date(l.created_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" })}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {adding && (
        <AddClient
          onClose={() => setAdding(false)}
          onDone={(msg) => {
            setNotice(msg);
            reload();
          }}
        />
      )}
      {deleting && (
        <DeleteClient
          row={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={(name) => {
            setDeleting(null);
            setNotice(`✓ ${name} was deleted.`);
            reload();
          }}
        />
      )}
    </>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="mc-overlay" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className="mc-modal" onClick={(e) => e.stopPropagation()}>
        <div className="mc-modal-head">
          <h2>{title}</h2>
          <button className="mc-close" onClick={onClose} aria-label="Close">×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function AddClient({ onClose, onDone }: { onClose: () => void; onDone: (msg: string) => void }) {
  const [form, setForm] = useState({ companyName: "", email: "", website: "", tier: "full" as TierKey, serviceArea: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [added, setAdded] = useState<{ id: string; name: string; email: string } | null>(null);
  const [inviting, setInviting] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    const res = await authFetch("/api/admin/client-accounts", { method: "POST", body: JSON.stringify(form) });
    const d = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setError(d.error || "Couldn’t add the client.");
    setAdded({ id: d.id, name: form.companyName.trim(), email: form.email.trim() });
    onDone(`✓ ${form.companyName.trim()} added. No invite has been sent.`);
  };

  const invite = async () => {
    if (!added) return;
    setInviting(true);
    setError("");
    const res = await authFetch(`/api/admin/client-accounts/${added.id}`, { method: "PATCH", body: JSON.stringify({ action: "invite" }) });
    const d = await res.json().catch(() => ({}));
    setInviting(false);
    if (!res.ok) return setError(d.error || "Couldn’t send the invite.");
    onDone(`✓ ${added.name} added and a portal invite was sent to ${added.email}.`);
    onClose();
  };

  if (added)
    return (
      <Modal title="Client added" onClose={onClose}>
        <p className="mc-text">
          <strong>{added.name}</strong> has a workspace now. Their portal invite <strong>hasn’t been sent</strong>.
        </p>
        <p className="mc-text">The invite emails {added.email} a link to set their own password. They connect their own Google and Meta accounts from the portal.</p>
        {error && <div className="sc-error mc-msg">{error}</div>}
        <div className="mc-modal-actions">
          <button className="mc-btn" onClick={onClose}>Not now</button>
          <button className="mc-primary" disabled={inviting} onClick={invite}>{inviting ? "Sending…" : "Send portal invite"}</button>
        </div>
        <Link href={`/admin/clients/${added.id}`} className="mc-link">Open their workspace →</Link>
      </Modal>
    );

  return (
    <Modal title="Add a client" onClose={onClose}>
      <form onSubmit={save} className="mc-form">
        <label className="sc-label">
          Business name
          <input className="sc-input" required maxLength={120} value={form.companyName} onChange={set("companyName")} />
        </label>
        <label className="sc-label">
          Contact email
          <span className="mc-hint">Their portal login. Nothing is sent until you choose to invite them.</span>
          <input className="sc-input" type="email" required maxLength={200} value={form.email} onChange={set("email")} />
        </label>
        <label className="sc-label">
          <span>Website <span className="mc-hint">· Optional</span></span>
          <input className="sc-input" placeholder="example.co.uk" maxLength={200} value={form.website} onChange={set("website")} />
        </label>
        <label className="sc-label">
          Plan
          <select className="sc-input" value={form.tier} onChange={set("tier")}>
            <option value="full">Full Package</option>
            <option value="seo">SEO</option>
            <option value="ads">Google Ads</option>
          </select>
        </label>
        <label className="sc-label">
          <span>Areas they cover <span className="mc-hint">· Optional, goes into the business brief</span></span>
          <input className="sc-input" placeholder="e.g. Taunton and 15 miles around" maxLength={300} value={form.serviceArea} onChange={set("serviceArea")} />
        </label>
        <p className="mc-hint">No passwords or payment details are needed. Billing isn’t changed.</p>
        {error && <div className="sc-error mc-msg">{error}</div>}
        <div className="mc-modal-actions">
          <button type="button" className="mc-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="mc-primary" disabled={saving}>{saving ? "Adding…" : "Add client"}</button>
        </div>
      </form>
    </Modal>
  );
}

function DeleteClient({ row, onClose, onDeleted }: { row: Row; onClose: () => void; onDeleted: (name: string) => void }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);

  useEffect(() => {
    let live = true;
    authFetch(`/api/admin/client-accounts/${row.id}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => live && setPreview(d))
      .catch(() => live && setError("Couldn’t work out what would be deleted. Try again."));
    return () => {
      live = false;
    };
  }, [row.id]);

  const confirmed = sameName(typed, row.company_name);
  const remove = async () => {
    setWorking(true);
    setError("");
    const res = await authFetch(`/api/admin/client-accounts/${row.id}`, { method: "DELETE", body: JSON.stringify({ confirmName: typed }) });
    const d = await res.json().catch(() => ({}));
    setWorking(false);
    if (!res.ok) return setError(d.error || "Couldn’t delete the client.");
    onDeleted(row.company_name);
  };

  return (
    <Modal title={`Delete ${row.company_name}?`} onClose={onClose}>
      {!preview ? (
        <p className="mc-text">{error || "Checking what would be removed…"}</p>
      ) : (
        <>
          {preview.blocked ? (
            <div className="sc-error mc-msg">{preview.blocked}</div>
          ) : (
            <p className="mc-text"><strong>This is permanent.</strong> It can’t be undone. If you might work with them again, pause them instead.</p>
          )}
          <div className="mc-split">
            <div>
              <h3>Will be removed</h3>
              <ul>
                {preview.removes.map((r) => (
                  <li key={r.label}>{r.label}{r.count > 1 ? ` (${r.count})` : ""}</li>
                ))}
              </ul>
            </div>
            {preview.keeps.length > 0 && (
              <div>
                <h3>Kept</h3>
                <ul>
                  {preview.keeps.map((r) => (
                    <li key={r.label}>{r.label}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          {!preview.blocked && (
            <label className="sc-label">
              <span>Type <strong>{row.company_name}</strong> to confirm</span>
              <input className="sc-input" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
            </label>
          )}
          {error && <div className="sc-error mc-msg">{error}</div>}
          <div className="mc-modal-actions">
            <button className="mc-btn" onClick={onClose}>Cancel</button>
            {!preview.blocked && (
              <button className="mc-btn danger solid" disabled={!confirmed || working} onClick={remove}>{working ? "Deleting…" : "Delete permanently"}</button>
            )}
          </div>
        </>
      )}
    </Modal>
  );
}

const styles = `
  .mc-head { display: flex; justify-content: space-between; align-items: flex-end; gap: 20px; flex-wrap: wrap; margin-bottom: 28px; }
  .mc-back { display: table; margin-bottom: 14px; font-size: 14px; font-weight: 600; color: #2d7fe0; text-decoration: none; }
  .mc-primary {
    display: inline-flex; align-items: center; justify-content: center; gap: 8px; white-space: nowrap;
    padding: 12px 22px; border-radius: 13px; border: none; cursor: pointer; font-family: inherit;
    font-size: 15px; font-weight: 700; color: white; background: linear-gradient(135deg, #4a9eff 0%, #2d7fe0 100%);
    box-shadow: 0 8px 20px rgba(45, 127, 224, 0.25);
  }
  .mc-primary:disabled { opacity: 0.6; cursor: default; }
  .mc-msg { margin-bottom: 18px; }
  .mc-empty {
    text-align: center; padding: 56px 24px; color: #8a97ab; font-size: 15px;
    background: rgba(255,255,255,0.7); border: 1px dashed rgba(122, 178, 255, 0.35); border-radius: 18px;
  }
  .mc-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
  .mc-row {
    display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap;
    background: rgba(255,255,255,0.94); border: 1px solid rgba(122, 178, 255, 0.18);
    border-radius: 18px; padding: 18px 20px; box-shadow: 0 8px 24px rgba(45, 127, 224, 0.05);
  }
  .mc-row.paused { background: rgba(255, 250, 238, 0.95); border-color: rgba(232, 155, 31, 0.3); }
  .mc-main { display: flex; gap: 14px; align-items: flex-start; text-decoration: none; color: inherit; min-width: 0; flex: 1 1 320px; }
  .mc-avatar {
    flex-shrink: 0; width: 44px; height: 44px; border-radius: 13px; display: flex; align-items: center; justify-content: center;
    font-size: 18px; font-weight: 800; color: white; background: linear-gradient(135deg, #4a9eff 0%, #2d7fe0 100%);
  }
  .mc-row.paused .mc-avatar { background: linear-gradient(135deg, #f4b942 0%, #e89b1f 100%); }
  .mc-name { font-size: 17px; font-weight: 700; color: #16243a; }
  .mc-main:hover .mc-name { color: #2d7fe0; }
  .mc-sub { font-size: 14px; color: #8a97ab; overflow-wrap: anywhere; }
  .mc-badges { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
  .mc-note { font-size: 13px; color: #a86a0c; margin-top: 6px; }
  .mc-actions { display: flex; gap: 8px; flex-wrap: wrap; }
  .mc-btn {
    padding: 9px 14px; border-radius: 11px; border: 1px solid rgba(122, 178, 255, 0.35); background: white; cursor: pointer;
    font-family: inherit; font-size: 14px; font-weight: 600; color: #2d7fe0; white-space: nowrap;
  }
  .mc-btn:disabled { opacity: 0.55; cursor: default; }
  .mc-btn.danger { color: #c0392b; border-color: rgba(192, 57, 43, 0.3); }
  .mc-btn.danger.solid { color: white; background: #c0392b; border-color: #c0392b; }
  .mc-log { margin-top: 32px; background: rgba(255,255,255,0.8); border: 1px solid rgba(122, 178, 255, 0.16); border-radius: 18px; padding: 16px 20px; }
  .mc-log summary { cursor: pointer; font-size: 15px; font-weight: 700; color: #4a5a72; }
  .mc-log ul { list-style: none; margin: 10px 0 0; padding: 0; }
  .mc-log li { padding: 8px 0; border-top: 1px solid rgba(122, 178, 255, 0.12); font-size: 14px; color: #3a4a62; }
  .mc-log li span { color: #8a97ab; }
  .mc-overlay { position: fixed; inset: 0; z-index: 100; background: rgba(11, 22, 48, 0.45); display: flex; align-items: center; justify-content: center; padding: 20px; }
  .mc-modal { width: 100%; max-width: 520px; max-height: calc(100vh - 40px); overflow-y: auto; background: white; border-radius: 22px; padding: 24px; box-shadow: 0 24px 60px rgba(11, 22, 48, 0.3); }
  .mc-modal-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
  .mc-modal-head h2 { font-size: 21px; font-weight: 800; color: #16243a; margin: 0; }
  .mc-close { border: none; background: none; font-size: 28px; line-height: 1; color: #8a97ab; cursor: pointer; }
  .mc-form { display: flex; flex-direction: column; gap: 14px; }
  .mc-form .sc-label, .mc-modal .sc-label { display: flex; flex-direction: column; gap: 6px; }
  .mc-hint { font-size: 13px; font-weight: 500; color: #8a97ab; }
  .mc-text { font-size: 15px; color: #3a4a62; line-height: 1.5; margin: 0 0 12px; }
  .mc-modal-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 16px; }
  .mc-link { display: inline-block; margin-top: 14px; font-size: 14px; font-weight: 600; color: #2d7fe0; text-decoration: none; }
  .mc-split { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin: 6px 0 16px; }
  .mc-split h3 { font-size: 13px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.8px; color: #8a97ab; margin: 0 0 6px; }
  .mc-split ul { margin: 0; padding-left: 18px; font-size: 14px; color: #3a4a62; line-height: 1.6; }
  @media (max-width: 640px) {
    .mc-split { grid-template-columns: 1fr; }
    .mc-actions { width: 100%; }
    .mc-actions .mc-btn { flex: 1; }
  }
`;
