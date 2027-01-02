"use client";

// INTERNAL: cold caller management for Herbie and Gabriel. Admin only.
// Nothing here is shown on client portals or in monthly reports.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { authFetch } from "@/lib/api-client";
import { isAdminEmail } from "@/lib/admin";
import { SCRAMBLE_THEME } from "@/lib/scramble-theme";
import { TEAM_MEMBERS } from "@/lib/workspace";
import { appStyles } from "@/components/admin/teamAppStyles";
import { SCREENING_LABEL, TIER_LABEL, type Screening, type Tier } from "@/lib/caller-prep";

type One<T> = T | T[] | null;
const one = <T,>(v: One<T>): T | null => (Array.isArray(v) ? v[0] ?? null : v);

interface CallerStats {
  calls: number;
  bookings: number;
  conversion: number;
  openProspects: number;
  pendingPence: number;
  earnedPence: number;
}
interface Caller {
  id: string;
  name: string;
  email: string;
  status: "invited" | "active" | "disabled";
  lastSignInAt: string | null;
  stats: CallerStats;
}
interface Commission {
  id: string;
  caller_id: string;
  amount_pence: number;
  status: "pending" | "earned" | "void";
  attribution_ends_at: string;
  cleared_at: string | null;
  created_at: string;
  caller_prospects: One<{ business_name: string }>;
  scramble_users: One<{ company_name: string }>;
}
interface Booking {
  id: string;
  owner: string;
  slot_start: string;
  gcal_event_id: string | null;
  callers: One<{ name: string }>;
  caller_prospects: One<{ business_name: string; contact_name: string | null; phone: string | null }>;
}
interface Activity {
  id: string;
  outcome: string;
  created_at: string;
  callback_at: string | null;
  note: string | null;
  callers: One<{ name: string }>;
  caller_prospects: One<{ business_name: string }>;
}
interface WindowRow {
  owner: string;
  weekday: number;
  start: string;
  end: string;
}
interface Overview {
  callers: Caller[];
  commissions: Commission[];
  bookings: Booking[];
  activity: Activity[];
  windows: { owner: string; weekday: number; start_time: string; end_time: string }[];
  prospects: { counts: Record<string, number>; unassigned: number; total: number };
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const OUTCOME_LABEL: Record<string, string> = {
  no_answer: "No answer",
  not_interested: "Not interested",
  booked: "Booked",
  callback: "Callback",
  dnc: "Do not call",
};
const pounds = (p: number) => `£${(p / 100).toLocaleString("en-GB", { maximumFractionDigits: 0 })}`;
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export default function CallersAdmin() {
  const router = useRouter();
  const [authorized, setAuthorized] = useState(false);
  useEffect(() => {
    authClient.auth.getUser().then(({ data }) => {
      if (isAdminEmail(data.user?.email)) setAuthorized(true);
      else router.replace("/admin-login?next=/admin/app/callers");
    });
  }, [router]);

  return (
    <div className="ta-root">
      <style>{SCRAMBLE_THEME}</style>
      <style>{appStyles}</style>
      <style>{adminStyles}</style>
      {authorized ? (
        <Manage />
      ) : (
        <div className="ta-center">
          <p>Checking access…</p>
        </div>
      )}
    </div>
  );
}

function Manage() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let live = true;
    authFetch("/api/admin/callers")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: Overview) => live && (setData(d), setError("")))
      .catch(() => live && setError("Couldn’t load the cold caller data."));
    return () => {
      live = false;
    };
  }, [version]);

  return (
    <>
      <header className="ta-header">
        <div>
          <h1 className="ta-hello">Cold callers</h1>
          <p className="ta-date">Internal: never shown to clients</p>
        </div>
        <Link href="/admin/app" className="ta-link">← Team app</Link>
      </header>
      <main className="ta-main ca-main">
        {error && <p className="ta-error">{error}</p>}
        {!data ? (
          !error && <p className="ta-muted">Loading…</p>
        ) : (
          <>
            <CallersCard callers={data.callers} onChange={reload} />
            <ImportCard callers={data.callers} prospects={data.prospects} onChange={reload} />
            <ProspectsCard callers={data.callers} version={version} onChange={reload} />
            <WindowsCard windows={data.windows} onChange={reload} />
            <BookingsCard bookings={data.bookings} />
            <CommissionsCard commissions={data.commissions} callers={data.callers} onChange={reload} />
            <ActivityCard activity={data.activity} />
            <DoNotContactCard onChange={reload} />
          </>
        )}
      </main>
    </>
  );
}

// ─── Callers: invite, resend, disable ───────────────────────────────────────

function CallersCard({ callers, onChange }: { callers: Caller[]; onChange: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("invite");
    setMessage("");
    const res = await authFetch("/api/admin/callers", { method: "POST", body: JSON.stringify({ name, email }) });
    const d = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) return setMessage(d.error || "Couldn’t send the invite.");
    setMessage(`✓ Invite sent to ${email}. They’ll choose their own password from the email.`);
    setName("");
    setEmail("");
    onChange();
  };

  const act = async (c: Caller, action: "resend" | "disable" | "enable") => {
    if (action === "disable" && !confirm(`Switch off ${c.name}’s access? Their unfinished prospects go back to the shared list.`)) return;
    setBusy(c.id + action);
    setMessage("");
    const res = await authFetch(`/api/admin/callers/${c.id}`, { method: "PATCH", body: JSON.stringify({ action }) });
    const d = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) return setMessage(d.error || "That didn’t work. Try again.");
    setMessage(
      action === "resend"
        ? d.sent === "password"
          ? `✓ Sent ${c.name} a link to set a new password.`
          : `✓ Invite re-sent to ${c.email}.`
        : action === "disable"
        ? `✓ ${c.name} can no longer sign in.`
        : `✓ ${c.name} can sign in again.`
    );
    onChange();
  };

  return (
    <section className="ta-card">
      <h2 className="ta-card-title">Callers</h2>
      {callers.length === 0 && <p className="ta-note">No callers yet. Invite one below.</p>}
      <ul className="ca-list">
        {callers.map((c) => (
          <li key={c.id} className="ca-caller">
            <div className="ca-caller-top">
              <div>
                <strong>{c.name}</strong>
                <span className="ca-muted">{c.email}</span>
              </div>
              <span className={`ta-chip ${c.status === "disabled" ? "late" : c.lastSignInAt ? "owner" : "kind"}`}>
                {c.status === "disabled" ? "Access off" : c.lastSignInAt ? "Active" : "Invite sent"}
              </span>
            </div>
            <div className="ca-stats">
              <span><b>{c.stats.calls}</b> calls</span>
              <span><b>{c.stats.bookings}</b> booked</span>
              <span><b>{c.stats.conversion}%</b> conversion</span>
              <span><b>{c.stats.openProspects}</b> to call</span>
              <span><b>{pounds(c.stats.pendingPence)}</b> pending</span>
              <span className="gold"><b>{pounds(c.stats.earnedPence)}</b> earned</span>
            </div>
            <div className="ca-actions">
              {c.status !== "disabled" && (
                <button className="ta-link" disabled={!!busy} onClick={() => act(c, "resend")}>
                  {c.lastSignInAt ? "Send password reset" : "Resend invite"}
                </button>
              )}
              {c.status === "disabled" ? (
                <button className="ta-link" disabled={!!busy} onClick={() => act(c, "enable")}>Turn access back on</button>
              ) : (
                <button className="ta-link danger" disabled={!!busy} onClick={() => act(c, "disable")}>Disable / revoke access</button>
              )}
            </div>
          </li>
        ))}
      </ul>

      <form className="ca-invite" onSubmit={invite}>
        <h3>Invite a caller</h3>
        <label className="ta-field">
          Name
          <input className="ta-input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} required />
        </label>
        <label className="ta-field">
          Email
          <input className="ta-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <button className="ta-btn primary" disabled={busy === "invite"}>{busy === "invite" ? "Sending…" : "Send invite"}</button>
        <p className="ta-note">They’ll only ever see their own call list, tally and earnings.</p>
      </form>
      {message && <p className="ta-note" aria-live="polite">{message}</p>}
    </section>
  );
}

// ─── Client Scout import ────────────────────────────────────────────────────

function ImportCard({ callers, prospects, onChange }: { callers: Caller[]; prospects: Overview["prospects"]; onChange: () => void }) {
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [assign, setAssign] = useState("none");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const active = callers.filter((c) => c.status !== "disabled");

  const pickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setFileName(f.name);
    setCsv(await f.text());
    setMessage("");
  };

  const run = async (body: Record<string, unknown>) => {
    setBusy(true);
    setMessage("");
    const res = await authFetch("/api/admin/callers/import", { method: "POST", body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMessage(d.error || "Import failed.");
    const split = Object.entries((d.assigned ?? {}) as Record<string, number>).map(([n, c]) => `${n}: ${c}`).join(", ");
    setMessage(
      body.assignUnassigned
        ? `✓ Shared out. ${split || "Nothing to assign."}`
        : `✓ Added ${d.added}${d.listed ? ` (${d.listed} on TPS/CTPS, kept as do-not-call)` : ""}. Filled in details on ${d.updatedExisting ?? 0} already in the system; ${d.alreadyKnown} unchanged. Skipped ${d.duplicatesInFile} duplicates in the file and ${d.missingPhoneOrName} without a name or valid phone.${split ? ` Assigned: ${split}.` : ""}`
    );
    setCsv("");
    setFileName("");
    onChange();
  };

  const c = prospects.counts;
  return (
    <section className="ta-card">
      <h2 className="ta-card-title">Client Scout import</h2>
      <p className="ta-note">
        {prospects.total} businesses so far: {c.new ?? 0} new, {(c.no_answer ?? 0) + (c.callback ?? 0)} to retry, {c.booked ?? 0} booked, {c.signed ?? 0} signed,{" "}
        {c.not_interested ?? 0} not interested, {c.dnc ?? 0} do-not-call.
      </p>
      <details className="ca-details">
        <summary>CSV columns</summary>
        <p className="ta-note">
          The Client Scout export (21 columns) works as it is. It needs <b>business_name</b> and <b>phone</b>; tiers come from <b>score_total</b> (A 65+, B 50–64, C under 50) unless there’s a <b>tier</b> column.
          Optional screening columns: <b>tps_status</b>, <b>ctps_status</b> (“clear” or “listed”) and <b>tps_checked_at</b>. Anything listed becomes do-not-call.
        </p>
        <p className="ta-note">
          Businesses already in the system (matched by phone or website) are never re-added or re-assigned, but empty details like scores and fit reasons are filled in, so re-uploading a file is safe.
        </p>
      </details>
      <label className="ta-field">
        CSV file
        <input className="ta-input ca-file" type="file" accept=".csv,text/csv" onChange={pickFile} />
      </label>
      <label className="ta-field">
        Give the new businesses to
        <select className="ta-input" value={assign} onChange={(e) => setAssign(e.target.value)}>
          <option value="none">Shared with all callers</option>
          <option value="split">Split between the callers (each gets their own)</option>
          {active.map((x) => (
            <option key={x.id} value={x.id}>{x.name} only</option>
          ))}
        </select>
      </label>
      <div className="ta-card-actions">
        <button className="ta-btn primary" disabled={!csv || busy} onClick={() => run({ csv, assign })}>{busy ? "Importing…" : fileName ? `Import ${fileName}` : "Import"}</button>
      </div>
      {message && <p className="ta-note" aria-live="polite">{message}</p>}
    </section>
  );
}

// ─── Prospects: tiers and TPS/CTPS screening ────────────────────────────────

interface ProspectRow {
  id: string;
  business_name: string;
  town: string | null;
  category: string | null;
  phone: string | null;
  score: number | null;
  tier: Tier | null;
  tps_checked_at: string | null;
  status: string;
  callback_at: string | null;
  screening: Screening;
  callers: One<{ name: string }>;
}

const STATUS_LABEL: Record<string, string> = {
  new: "New",
  no_answer: "No answer",
  callback: "Callback",
  not_interested: "Not interested",
  booked: "Booked",
  dnc: "Do not call",
  signed: "Signed",
};

function ProspectsCard({ callers, version, onChange }: { callers: Caller[]; version: number; onChange: () => void }) {
  const [tier, setTier] = useState("");
  const [screen, setScreen] = useState("");
  const [status, setStatus] = useState("open");
  const [caller, setCaller] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<ProspectRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [local, setLocal] = useState(0);
  const [assign, setAssign] = useState<AssignRequest | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const usable = callers.filter((c) => c.status !== "disabled");

  useEffect(() => {
    let live = true;
    const q = new URLSearchParams({ status, page: String(page) });
    if (tier) q.set("tier", tier);
    if (screen) q.set("screen", screen);
    if (caller) q.set("caller", caller);
    if (query) q.set("q", query);
    authFetch(`/api/admin/callers/prospects?${q}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        if (!live) return;
        setRows(d.prospects);
        setTotal(d.total);
        setPageSize(d.pageSize);
        setSelected(new Set());
      })
      .catch(() => live && setMessage("Couldn’t load prospects."));
    return () => {
      live = false;
    };
  }, [tier, screen, status, caller, query, page, version, local]);

  const filter = (fn: () => void) => {
    fn();
    setPage(0);
  };
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const allOnPage = !!rows?.length && rows.every((r) => selected.has(r.id));

  // Every prospect matching the current filters, across all pages
  const selectAll = async () => {
    const q = new URLSearchParams({ status, idsOnly: "1" });
    if (tier) q.set("tier", tier);
    if (screen) q.set("screen", screen);
    if (caller) q.set("caller", caller);
    if (query) q.set("q", query);
    setBusy(true);
    const res = await authFetch(`/api/admin/callers/prospects?${q}`);
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMessage(d.error || "Couldn’t select them.");
    setSelected(new Set(d.ids));
  };
  const moveTo = (value: string) => {
    if (!value || !selected.size) return;
    setAssign({ kind: "move", ids: [...selected], to: value === "unassigned" ? null : value });
  };
  const afterAssign = () => {
    setLocal((v) => v + 1);
    onChange();
  };

  const mark = async (ids: string[], action: "tps_clear" | "tps_listed") => {
    if (!ids.length) return;
    if (action === "tps_listed" && !confirm(`Mark ${ids.length === 1 ? "this business" : `${ids.length} businesses`} as listed on TPS/CTPS? They become Do Not Call for every caller.`)) return;
    setBusy(true);
    setMessage("");
    const res = await authFetch("/api/admin/callers/prospects", { method: "PATCH", body: JSON.stringify({ ids, action }) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMessage(d.error || "Couldn’t save.");
    setMessage(
      action === "tps_clear"
        ? `✓ ${d.updated} marked TPS/CTPS cleared today${d.skippedListed ? ` (${d.skippedListed} already listed, left as Do Not Call)` : ""}.`
        : `✓ ${d.updated} marked listed: Do Not Call.`
    );
    setLocal((v) => v + 1);
    onChange();
  };

  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <section className="ta-card">
      <h2 className="ta-card-title">Prospects</h2>
      <div className="ca-filters">
        <select className="ta-input" value={tier} onChange={(e) => filter(() => setTier(e.target.value))} aria-label="Tier">
          <option value="">All tiers</option>
          {(["A", "B", "C"] as const).map((t) => <option key={t} value={t}>Tier {t}: {TIER_LABEL[t]}</option>)}
          <option value="none">No tier</option>
        </select>
        <select className="ta-input" value={screen} onChange={(e) => filter(() => setScreen(e.target.value))} aria-label="TPS/CTPS">
          <option value="">Any TPS/CTPS status</option>
          <option value="needs">Needs TPS/CTPS check / expired (&gt;28 days)</option>
          <option value="clear">Clear (checked in the last 28 days)</option>
          <option value="listed">Listed: Do Not Call</option>
        </select>
        <select className="ta-input" value={status} onChange={(e) => filter(() => setStatus(e.target.value))} aria-label="Call status">
          <option value="open">Still to call</option>
          <option value="all">All statuses</option>
        </select>
        <select className="ta-input" value={caller} onChange={(e) => filter(() => setCaller(e.target.value))} aria-label="Caller">
          <option value="">Any caller</option>
          {callers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          <option value="unassigned">Shared (all callers)</option>
        </select>
        <form
          className="ca-search"
          onSubmit={(e) => {
            e.preventDefault();
            filter(() => setQuery(search.trim()));
          }}
        >
          <input className="ta-input" placeholder="Search name, town or phone" value={search} onChange={(e) => setSearch(e.target.value)} />
        </form>
      </div>

      <div className="ca-bulk">
        <label>
          <input type="checkbox" checked={allOnPage} onChange={() => setSelected(allOnPage ? new Set() : new Set(rows?.map((r) => r.id)))} /> {selected.size ? `${selected.size} selected` : "Select page"}
        </label>
        {total > (rows?.length ?? 0) && selected.size < total && (
          <button className="ta-link" disabled={busy} onClick={selectAll}>Select all {total}</button>
        )}
        {selected.size > 0 && (
          <button className="ta-link" disabled={busy} onClick={() => setSelected(new Set())}>Clear</button>
        )}
        <span className="ca-muted">{total} found</span>
      </div>
      <div className="ca-bulk ca-bulk-actions">
        <select
          className="ta-input ca-move"
          value=""
          disabled={busy || !selected.size}
          onChange={(e) => moveTo(e.target.value)}
          aria-label="Move selected prospects to"
        >
          <option value="">{selected.size ? `Move ${selected.size} to…` : "Move to… (tick some first)"}</option>
          {usable.map((c) => (
            <option key={c.id} value={c.id}>{c.name}{c.status === "invited" ? " (invited)" : ""}</option>
          ))}
          <option value="unassigned">Shared (all callers)</option>
        </select>
        <button className="ta-link" disabled={busy || !usable.length} onClick={() => setAssign({ kind: "split" })}>Split between callers</button>
        <button className="ta-link" disabled={busy || !selected.size} onClick={() => mark([...selected], "tps_clear")}>TPS/CTPS Cleared</button>
        <button className="ta-link danger" disabled={busy || !selected.size} onClick={() => mark([...selected], "tps_listed")}>TPS/CTPS Listed</button>
      </div>
      {message && <p className="ta-note" aria-live="polite">{message}</p>}

      {!rows ? (
        <p className="ta-note">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="ta-note">Nothing matches.</p>
      ) : (
        <ul className="ca-list">
          {rows.map((r) => (
            <li key={r.id} className="ca-prospect">
              <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.business_name}`} />
              <span className={`ca-tier t${r.tier ?? "x"}`} title={r.tier ? TIER_LABEL[r.tier] : "No tier"}>{r.tier ?? "–"}</span>
              <div className="ca-prospect-body">
                <button className="ca-name" onClick={() => setViewing(r.id)}>{r.business_name}</button>
                <span className="ca-muted">
                  {[r.category, r.town, r.phone].filter(Boolean).join(" · ")}
                  {r.score !== null ? ` · score ${r.score}` : ""} · {one(r.callers)?.name ?? "shared"} · {STATUS_LABEL[r.status] ?? r.status}
                  {r.status === "callback" && r.callback_at ? ` (${when(r.callback_at)})` : ""}
                </span>
                <span className={`ca-pill ${r.screening}`}>
                  {SCREENING_LABEL[r.screening]}
                  {r.tps_checked_at && r.screening !== "needs_check" ? ` (${date(r.tps_checked_at)})` : ""}
                </span>
              </div>
              <div className="ca-prospect-actions">
                {r.screening !== "listed" && (
                  <button className="ta-link" disabled={busy} onClick={() => mark([r.id], "tps_clear")}>Cleared</button>
                )}
                {r.screening !== "listed" && (
                  <button className="ta-link danger" disabled={busy} onClick={() => mark([r.id], "tps_listed")}>Listed</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {pages > 1 && (
        <div className="ca-pager">
          <button className="ta-link" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>← Previous</button>
          <span className="ca-muted">Page {page + 1} of {pages}</span>
          <button className="ta-link" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>Next →</button>
        </div>
      )}
      {assign && <AssignSheet request={assign} callers={usable} onClose={() => setAssign(null)} onDone={afterAssign} />}
      {viewing && <ProspectSheet id={viewing} onClose={() => setViewing(null)} />}
    </section>
  );
}

// ─── Move or split prospects: confirm first, then show the result ──────────

type AssignRequest = { kind: "move"; ids: string[]; to: string | null } | { kind: "split" };

interface AssignPreview {
  selected: number;
  moving: number;
  unchanged: number;
  skippedLocked: number;
  skippedNotFresh: number;
  notFound?: number;
  notEligible?: number;
  callbacks: { id: string; business_name: string; callback_at: string; from: string }[];
  counts: { id: string | null; name: string; before: number; after: number; tiersAfter?: Record<"A" | "B" | "C" | "none", number> }[];
}
interface AssignResult {
  moved: number;
  skippedLocked: number;
  skippedNotFresh: number;
  unchanged: number;
  notFound: number;
  callbacksMoved: number;
  counts: { id: string | null; name: string; open: number }[];
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function AssignSheet({ request, callers, onClose, onDone }: { request: AssignRequest; callers: Caller[]; onClose: () => void; onDone: () => void }) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set(callers.map((c) => c.id)));
  const [preview, setPreview] = useState<AssignPreview | null>(null);
  const [result, setResult] = useState<AssignResult | null>(null);
  const [busy, setBusy] = useState(request.kind === "move");
  const [error, setError] = useState("");

  const body = useCallback(
    (confirm?: number) =>
      JSON.stringify(
        request.kind === "move"
          ? { kind: "move", ids: request.ids, to: request.to, confirm: confirm === undefined ? undefined : { moving: confirm } }
          : { kind: "split", callers: [...picked], confirm: confirm === undefined ? undefined : { moving: confirm } }
      ),
    [request, picked]
  );

  const check = useCallback(async () => {
    setBusy(true);
    setError("");
    const res = await authFetch("/api/admin/callers/assign", { method: "POST", body: body() });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(d.error || "Couldn’t work that out.");
    setPreview(d.preview);
  }, [body]);

  // A move previews straight away; a split waits for the callers to be ticked
  useEffect(() => {
    if (request.kind !== "move") return;
    let live = true;
    authFetch("/api/admin/callers/assign", { method: "POST", body: body() })
      .then(async (res) => ({ ok: res.ok, d: await res.json().catch(() => ({})) }))
      .then(({ ok, d }) => {
        if (!live) return;
        setBusy(false);
        if (!ok) setError(d.error || "Couldn’t work that out.");
        else setPreview(d.preview);
      });
    return () => {
      live = false;
    };
  }, [request, body]);

  const confirm = async () => {
    if (!preview) return;
    setBusy(true);
    setError("");
    const res = await authFetch("/api/admin/callers/assign", { method: "POST", body: body(preview.moving) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.status === 409 && d.preview) {
      setPreview(d.preview);
      return setError(d.error);
    }
    if (!res.ok) return setError(d.error || "Couldn’t move them. Nothing was changed.");
    setResult(d.result);
    onDone();
  };

  const target = request.kind === "move" ? (request.to ? callers.find((c) => c.id === request.to)?.name ?? "that caller" : "the shared list") : "";
  const pickedNames = callers.filter((c) => picked.has(c.id)).map((c) => c.name);
  const title = result
    ? "Done"
    : request.kind === "move"
      ? `Move to ${target}`
      : "Split between callers";

  return (
    <div className="ta-sheet-backdrop" onClick={onClose}>
      <div className="ta-sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="ta-sheet-grip" />
        <h2 className="ta-card-title">{title}</h2>

        {result ? (
          <>
            <p className="ca-done">✓ Moved {plural(result.moved, "prospect")}.</p>
            <ul className="ca-notes">
              {result.callbacksMoved > 0 && <li>{plural(result.callbacksMoved, "callback")} moved with {result.callbacksMoved === 1 ? "its prospect" : "their prospects"}.</li>}
              {result.skippedLocked > 0 && <li>{result.skippedLocked} skipped: signed, booked or with a commission.</li>}
              {result.skippedNotFresh > 0 && <li>{result.skippedNotFresh} skipped: called since you checked.</li>}
              {result.unchanged > 0 && <li>{result.unchanged} stayed with the caller who already had them.</li>}
            </ul>
            <table className="ca-table">
              <thead><tr><th>Caller</th><th>Still to call now</th></tr></thead>
              <tbody>{result.counts.map((c) => <tr key={c.id ?? "none"}><td>{c.name}</td><td>{c.open}</td></tr>)}</tbody>
            </table>
            <button className="ta-btn" onClick={onClose}>Close</button>
          </>
        ) : (
          <>
            {request.kind === "split" && (
              <>
                <p className="ca-muted">
                  Shares out every prospect that’s still <b>new with no calls logged</b>, evenly, with the A, B and C tiers spread fairly. Anything already rung, on a callback, booked, signed or Do Not Call stays where it is.
                </p>
                <fieldset className="ca-pick">
                  <legend>Include</legend>
                  {callers.map((c) => (
                    <label key={c.id}>
                      <input
                        type="checkbox"
                        checked={picked.has(c.id)}
                        onChange={() => {
                          setPreview(null);
                          setPicked((s) => {
                            const n = new Set(s);
                            if (n.has(c.id)) n.delete(c.id);
                            else n.add(c.id);
                            return n;
                          });
                        }}
                      />
                      {c.name}{c.status === "invited" ? " (invited)" : ""}
                    </label>
                  ))}
                </fieldset>
                {!preview && (
                  <button className="ta-btn" disabled={busy || !picked.size} onClick={check}>
                    {busy ? "Working it out…" : picked.size ? `Check the split for ${pickedNames.join(", ")}` : "Tick at least one caller"}
                  </button>
                )}
              </>
            )}

            {busy && !preview && request.kind === "move" && <p className="ta-note">Working it out…</p>}

            {preview && (
              <>
                <p className="ca-headline">
                  {preview.moving
                    ? request.kind === "move"
                      ? `${plural(preview.moving, "prospect")} will move to ${target}.`
                      : `${plural(preview.moving, "prospect")} will move.`
                    : "Nothing would move."}
                </p>
                <ul className="ca-notes">
                  {preview.skippedLocked > 0 && <li>{preview.skippedLocked} skipped: signed, booked or with a commission.</li>}
                  {preview.unchanged > 0 && <li>{preview.unchanged} {request.kind === "move" ? `already with ${target}` : "stay with the caller who has them"}.</li>}
                  {!!preview.notFound && <li>{preview.notFound} no longer exist.</li>}
                  {!!preview.notEligible && <li>{preview.notEligible} not included: already rung, on a callback, booked, signed or Do Not Call.</li>}
                </ul>
                {preview.callbacks.length > 0 && (
                  <div className="ca-warn" role="alert">
                    <b>⚠ {plural(preview.callbacks.length, "callback")} due. {preview.callbacks.length === 1 ? "It moves" : "They move"} with the prospect, so the new caller makes the call:</b>
                    <ul>
                      {preview.callbacks.slice(0, 8).map((c) => (
                        <li key={c.id}>{c.business_name}: {when(c.callback_at)} (from {c.from})</li>
                      ))}
                      {preview.callbacks.length > 8 && <li>and {preview.callbacks.length - 8} more</li>}
                    </ul>
                  </div>
                )}
                <table className="ca-table">
                  <thead><tr><th>Caller</th><th>Now</th><th>After</th><th>A / B / C</th></tr></thead>
                  <tbody>
                    {preview.counts
                      .filter((c) => c.before || c.after)
                      .map((c) => (
                        <tr key={c.id ?? "none"} className={c.after !== c.before ? "changed" : ""}>
                          <td>{c.name}</td>
                          <td>{c.before}</td>
                          <td><b>{c.after}</b></td>
                          <td className="ca-muted">{c.tiersAfter ? `${c.tiersAfter.A} / ${c.tiersAfter.B} / ${c.tiersAfter.C}` : ""}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
                <p className="ca-muted">Counts are prospects still to call. Status, notes, call history and TPS/CTPS results stay with each prospect; past calls stay credited to whoever made them.</p>
                <div className="ca-sheet-actions">
                  <button className="ta-link" onClick={onClose}>Cancel</button>
                  <button className="ta-btn" disabled={busy || !preview.moving} onClick={confirm}>
                    {busy ? "Moving…" : preview.moving ? `Confirm: move ${preview.moving}` : "Nothing to move"}
                  </button>
                </div>
              </>
            )}
            {error && <p className="ta-error" aria-live="polite">{error}</p>}
            {!preview && <button className="ta-link" onClick={onClose}>Cancel</button>}
          </>
        )}
      </div>
    </div>
  );
}

// ─── One prospect in full ───────────────────────────────────────────────────

interface ProspectDetail {
  prospect: {
    id: string;
    created_at: string;
    business_name: string;
    contact_name: string | null;
    town: string | null;
    category: string | null;
    address: string | null;
    phone: string | null;
    email: string | null;
    website: string | null;
    google_profile_url: string | null;
    legal_form: string | null;
    pecr_flag: string | null;
    score: number | null;
    tier: Tier | null;
    score_seo: number | null;
    score_content: number | null;
    score_outreach: number | null;
    score_ads: number | null;
    fit_reason: string | null;
    evidence_notes: string | null;
    hook: string | null;
    date_checked: string | null;
    tps_status: string;
    ctps_status: string;
    tps_checked_at: string | null;
    status: string;
    callback_at: string | null;
    last_called_at: string | null;
    call_count: number;
    dnc_reason: string | null;
    import_batch: string | null;
    screening: Screening;
    callers: One<{ name: string; status: string }>;
  };
  calls: { id: string; created_at: string; outcome: string; callback_at: string | null; note: string | null; callers: One<{ name: string }> }[];
  bookings: { id: string; owner: string; slot_start: string; status: string; callers: One<{ name: string }> }[];
  commission: { id: string; status: string; amount_pence: number; attribution_ends_at: string; callers: One<{ name: string }> } | null;
  moves: { id: string; created_at: string; kind: string; from_caller_name: string | null; to_caller_name: string | null; had_callback: boolean; moved_by: string }[];
}

const REGISTER = { unchecked: "Not checked", clear: "Clear", listed: "Listed" } as Record<string, string>;
const safeHref = (url: string | null) => (url && /^https?:\/\//i.test(url) ? url : url ? `https://${url}` : null);

function ProspectSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const [data, setData] = useState<ProspectDetail | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    authFetch(`/api/admin/callers/prospects/${id}`)
      .then(async (r) => ({ ok: r.ok, d: await r.json().catch(() => ({})) }))
      .then(({ ok, d }) => {
        if (!live) return;
        if (ok) setData(d);
        else setError(d.error || "Couldn’t load that prospect.");
      });
    return () => {
      live = false;
    };
  }, [id]);

  const p = data?.prospect;
  const site = safeHref(p?.website ?? null);
  const gbp = safeHref(p?.google_profile_url ?? null);
  return (
    <div className="ta-sheet-backdrop" onClick={onClose}>
      <div className="ta-sheet ca-detail" role="dialog" aria-label={p?.business_name ?? "Prospect"} onClick={(e) => e.stopPropagation()}>
        <div className="ta-sheet-grip" />
        {error && <p className="ta-error">{error}</p>}
        {!p ? (
          !error && <p className="ta-note">Loading…</p>
        ) : (
          <>
            <div className="ca-detail-top">
              <span className={`ca-tier t${p.tier ?? "x"}`}>{p.tier ?? "–"}</span>
              <div>
                <h2 className="ta-card-title">{p.business_name}</h2>
                <span className="ca-muted">{[p.category, p.town].filter(Boolean).join(" · ")}</span>
              </div>
            </div>
            <div className="ca-facts">
              <span>With <b>{one(p.callers)?.name ?? "every caller (shared)"}</b></span>
              <span>Status <b>{STATUS_LABEL[p.status] ?? p.status}</b>{p.status === "callback" && p.callback_at ? ` · ${when(p.callback_at)}` : ""}</span>
              <span>{plural(p.call_count, "call")}{p.last_called_at ? `, last ${when(p.last_called_at)}` : ""}</span>
              {p.score !== null && <span>Score <b>{p.score}</b>{p.tier ? ` · ${TIER_LABEL[p.tier]}` : ""}</span>}
            </div>

            <section className="ca-sec">
              <h3>Contact</h3>
              {p.contact_name && <p>{p.contact_name}</p>}
              {p.phone ? <p><a href={`tel:${p.phone.replace(/[^\d+]/g, "")}`}>{p.phone}</a></p> : <p className="ca-muted">No phone number</p>}
              {p.email && <p>{p.email}</p>}
              {p.address && <p className="ca-muted">{p.address}</p>}
              <p className="ca-links">
                {site && <a href={site} target="_blank" rel="noopener noreferrer">Website ↗</a>}
                {gbp && <a href={gbp} target="_blank" rel="noopener noreferrer">Google profile ↗</a>}
              </p>
            </section>

            <section className="ca-sec">
              <h3>Opt-out check (TPS / CTPS)</h3>
              <span className={`ca-pill ${p.screening}`}>{SCREENING_LABEL[p.screening]}{p.tps_checked_at && p.screening !== "needs_check" ? ` (${date(p.tps_checked_at)})` : ""}</span>
              <p className="ca-muted">TPS: {REGISTER[p.tps_status] ?? p.tps_status} · CTPS: {REGISTER[p.ctps_status] ?? p.ctps_status}</p>
              {p.dnc_reason && <p className="ca-muted">Do Not Call: {p.dnc_reason}</p>}
              {(p.pecr_flag || p.legal_form) && <p className="ca-muted">{[p.legal_form && `Legal form: ${p.legal_form}`, p.pecr_flag && `PECR: ${p.pecr_flag}`].filter(Boolean).join(" · ")}</p>}
            </section>

            {(p.fit_reason || p.evidence_notes || p.hook) && (
              <section className="ca-sec">
                <h3>Why they’re a fit</h3>
                {p.fit_reason && <p>{p.fit_reason}</p>}
                {p.hook && <p><b>Opener:</b> {p.hook}</p>}
                {p.evidence_notes && <><h4>Evidence notes</h4><p className="ca-pre">{p.evidence_notes}</p></>}
                {[p.score_seo, p.score_content, p.score_outreach, p.score_ads].some((x) => x !== null) && (
                  <p className="ca-muted">SEO {p.score_seo ?? "–"} · Content {p.score_content ?? "–"} · Outreach {p.score_outreach ?? "–"} · Ads {p.score_ads ?? "–"}</p>
                )}
                {p.date_checked && <p className="ca-muted">Researched {p.date_checked}</p>}
              </section>
            )}

            <section className="ca-sec">
              <h3>Call history</h3>
              {data.calls.length === 0 ? (
                <p className="ca-muted">Not called yet.</p>
              ) : (
                <ul className="ca-history">
                  {data.calls.map((c) => (
                    <li key={c.id}>
                      <b>{OUTCOME_LABEL[c.outcome] ?? c.outcome}</b> · {one(c.callers)?.name ?? "removed caller"} · {when(c.created_at)}
                      {c.callback_at && <span className="ca-muted"> · callback {when(c.callback_at)}</span>}
                      {c.note && <p className="ca-muted">“{c.note}”</p>}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {(data.bookings.length > 0 || data.commission) && (
              <section className="ca-sec">
                <h3>Bookings and commission</h3>
                {data.bookings.map((b) => (
                  <p key={b.id}>Discovery call with {b.owner}, {when(b.slot_start)} · booked by {one(b.callers)?.name ?? "removed caller"}{b.status === "cancelled" ? " (cancelled)" : ""}</p>
                ))}
                {data.commission && <p>Commission {pounds(data.commission.amount_pence)} for {one(data.commission.callers)?.name ?? "removed caller"} · {data.commission.status}</p>}
              </section>
            )}

            {data.moves.length > 0 && (
              <section className="ca-sec">
                <h3>Moves</h3>
                <ul className="ca-history">
                  {data.moves.map((m) => (
                    <li key={m.id}>
                      {m.from_caller_name ?? "Shared"} → <b>{m.to_caller_name ?? "Shared"}</b> · {m.kind === "split" ? "split" : "moved"} by {m.moved_by} · {when(m.created_at)}
                      {m.had_callback && <span className="ca-muted"> · callback went with it</span>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <button className="ta-btn" onClick={onClose}>Close</button>
          </>
        )}
      </div>
    </div>
  );
}

// ─── Discovery-call windows ─────────────────────────────────────────────────

function WindowsCard({ windows, onChange }: { windows: Overview["windows"]; onChange: () => void }) {
  const [rows, setRows] = useState<WindowRow[]>(() =>
    windows.map((w) => ({ owner: w.owner, weekday: w.weekday, start: w.start_time.slice(0, 5), end: w.end_time.slice(0, 5) }))
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const set = (i: number, patch: Partial<WindowRow>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const save = async () => {
    setBusy(true);
    setMessage("");
    const res = await authFetch("/api/admin/callers/windows", { method: "PUT", body: JSON.stringify({ windows: rows }) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMessage(d.error || "Couldn’t save.");
    setMessage("✓ Saved. Callers will see these times straight away.");
    onChange();
  };

  return (
    <section className="ta-card">
      <h2 className="ta-card-title">Discovery-call times</h2>
      <p className="ta-note">
        When callers can book you (UK time). Each call is 15 minutes with a 15-minute gap. Anything busy on the team calendar is skipped: events naming only one of you block just that person; anything else blocks you both.
      </p>
      {rows.map((w, i) => (
        <div key={i} className="ca-window">
          <select className="ta-input" value={w.owner} onChange={(e) => set(i, { owner: e.target.value })} aria-label="Who">
            {TEAM_MEMBERS.map((m) => <option key={m}>{m}</option>)}
          </select>
          <select className="ta-input" value={w.weekday} onChange={(e) => set(i, { weekday: Number(e.target.value) })} aria-label="Day">
            {DAYS.map((d, j) => <option key={d} value={j + 1}>{d}</option>)}
          </select>
          <input className="ta-input" type="time" value={w.start} onChange={(e) => set(i, { start: e.target.value })} aria-label="From" />
          <input className="ta-input" type="time" value={w.end} onChange={(e) => set(i, { end: e.target.value })} aria-label="Until" />
          <button className="ta-link danger" onClick={() => setRows((r) => r.filter((_, j) => j !== i))} aria-label="Remove">✕</button>
        </div>
      ))}
      <div className="ta-card-actions">
        <button className="ta-btn" onClick={() => setRows((r) => [...r, { owner: TEAM_MEMBERS[0], weekday: 2, start: "10:00", end: "12:00" }])}>+ Add a time</button>
        <button className="ta-btn primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save times"}</button>
      </div>
      {message && <p className="ta-note" aria-live="polite">{message}</p>}
    </section>
  );
}

// ─── Do-not-contact list ────────────────────────────────────────────────────

interface DncEntry { id: string; created_at: string; phone_norm: string | null; domain: string | null; email: string | null; business_name: string | null; reason: string; added_by: string }

function DoNotContactCard({ onChange }: { onChange: () => void }) {
  const [entries, setEntries] = useState<DncEntry[] | null>(null);
  const [form, setForm] = useState({ businessName: "", phone: "", website: "", email: "", reason: "" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let live = true;
    authFetch("/api/admin/do-not-contact")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { entries: DncEntry[] }) => live && setEntries(d.entries))
      .catch(() => live && setMessage("Couldn’t load the do-not-contact list."));
    return () => {
      live = false;
    };
  }, [version]);

  const add = async () => {
    setBusy(true);
    setMessage("");
    const res = await authFetch("/api/admin/do-not-contact", { method: "POST", body: JSON.stringify(form) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMessage(d.error || "Couldn’t add it.");
    setForm({ businessName: "", phone: "", website: "", email: "", reason: "" });
    setMessage("✓ Added. Any matching prospect is now do-not-call, and outreach to that website is blocked.");
    setVersion((v) => v + 1);
    onChange();
  };
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <section className="ta-card">
      <h2 className="ta-card-title">Do-not-contact list</h2>
      <p className="ta-note">
        Anyone who has asked not to be contacted. It stays even if a prospect is deleted or imported again, and every call list and outreach draft checks it. Callers choosing “Don’t call again” add to it automatically.
      </p>
      <div className="ca-dnc-form">
        <input className="ta-input" placeholder="Business name (optional)" value={form.businessName} onChange={set("businessName")} maxLength={200} />
        <input className="ta-input" placeholder="Phone" value={form.phone} onChange={set("phone")} maxLength={40} inputMode="tel" />
        <input className="ta-input" placeholder="Website" value={form.website} onChange={set("website")} maxLength={300} />
        <input className="ta-input" placeholder="Email" value={form.email} onChange={set("email")} maxLength={320} type="email" />
        <input className="ta-input" placeholder="Why (e.g. asked by phone on 2 Jan)" value={form.reason} onChange={set("reason")} maxLength={300} />
      </div>
      <div className="ta-card-actions">
        <button className="ta-btn primary" disabled={busy} onClick={add}>{busy ? "Adding…" : "Add to the list"}</button>
      </div>
      {message && <p className="ta-note" aria-live="polite">{message}</p>}
      {entries && (
        entries.length === 0 ? (
          <p className="ta-muted">Nobody on the list yet.</p>
        ) : (
          <ul className="ca-dnc-list">
            {entries.map((e) => (
              <li key={e.id}>
                <strong>{e.business_name || e.domain || e.phone_norm || e.email}</strong>
                <span>{[e.phone_norm, e.domain, e.email].filter(Boolean).join(" · ")}</span>
                <span className="ta-muted">{e.reason} · {e.added_by} · {new Date(e.created_at).toLocaleDateString("en-GB")}</span>
              </li>
            ))}
          </ul>
        )
      )}
    </section>
  );
}

// ─── Upcoming discovery calls ───────────────────────────────────────────────

function BookingsCard({ bookings }: { bookings: Booking[] }) {
  return (
    <section className="ta-card">
      <h2 className="ta-card-title">Booked discovery calls</h2>
      {bookings.length === 0 ? (
        <p className="ta-note">None coming up.</p>
      ) : (
        <ul className="ca-list">
          {bookings.map((b) => {
            const p = one(b.caller_prospects);
            return (
              <li key={b.id} className="ca-row">
                <div>
                  <strong>{when(b.slot_start)} · {b.owner}</strong>
                  <span className="ca-muted">
                    {[p?.contact_name, p?.business_name].filter(Boolean).join(", ")}
                    {p?.phone ? ` · ${p.phone}` : ""} · booked by {one(b.callers)?.name ?? "a caller"}
                    {!b.gcal_event_id ? " · not on the calendar (check the Google connection)" : ""}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// ─── Commissions ────────────────────────────────────────────────────────────

function CommissionsCard({ commissions, callers, onChange }: { commissions: Commission[]; callers: Caller[]; onChange: () => void }) {
  const [clients, setClients] = useState<{ id: string; company_name: string }[]>([]);
  const [linking, setLinking] = useState<string | null>(null);
  const [clientId, setClientId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const names = new Map(callers.map((c) => [c.id, c.name]));
  const [now] = useState(() => Date.now());

  useEffect(() => {
    authFetch("/api/admin/clients-lite")
      .then((r) => (r.ok ? r.json() : { clients: [] }))
      .then((d) => setClients(d.clients ?? []))
      .catch(() => {});
  }, []);

  const act = async (c: Commission, action: "earned" | "void" | "pending") => {
    if (action === "void" && !confirm("Mark this as not owed (didn’t sign, or outside the window)?")) return;
    setBusy(true);
    setMessage("");
    const res = await authFetch(`/api/admin/callers/commissions/${c.id}`, {
      method: "PATCH",
      body: JSON.stringify({ action, ...(action === "earned" && clientId ? { scrambleUserId: clientId } : {}) }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    setLinking(null);
    setClientId("");
    if (!res.ok) return setMessage(d.error || "That didn’t work.");
    setMessage(action === "earned" ? `✓ £${c.amount_pence / 100} released to ${names.get(c.caller_id) ?? "the caller"}.` : "✓ Updated.");
    onChange();
  };

  return (
    <section className="ta-card">
      <h2 className="ta-card-title">Commissions</h2>
      <p className="ta-note">£100 per signed client, owed once their first invoice has cleared. Release it here; callers see it as Earned straight away.</p>
      {commissions.length === 0 ? (
        <p className="ta-note">No bookings yet.</p>
      ) : (
        <ul className="ca-list">
          {commissions.map((c) => {
            const expired = c.status === "pending" && Date.parse(c.attribution_ends_at) < now;
            return (
              <li key={c.id} className="ca-row ca-comm">
                <div>
                  <strong>{one(c.caller_prospects)?.business_name ?? "Business"}</strong>
                  <span className="ca-muted">
                    {names.get(c.caller_id) ?? "Caller"} · booked {date(c.created_at)} ·{" "}
                    {c.status === "earned"
                      ? `cleared ${c.cleared_at ? date(c.cleared_at) : ""}${one(c.scramble_users) ? ` · ${one(c.scramble_users)?.company_name}` : ""}`
                      : c.status === "void"
                      ? "not owed"
                      : expired
                      ? "window ended " + date(c.attribution_ends_at)
                      : "window ends " + date(c.attribution_ends_at)}
                  </span>
                </div>
                <span className={`ta-chip ${c.status === "earned" ? "owner" : c.status === "void" || expired ? "late" : "kind"}`}>
                  {c.status === "earned" ? `${pounds(c.amount_pence)} earned` : c.status === "void" ? "Void" : expired ? "Expired" : "Pending"}
                </span>
                <div className="ca-actions">
                  {c.status === "pending" &&
                    (linking === c.id ? (
                      <>
                        <select className="ta-input" value={clientId} onChange={(e) => setClientId(e.target.value)} aria-label="Which client">
                          <option value="">Link to a client (optional)…</option>
                          {clients.map((x) => <option key={x.id} value={x.id}>{x.company_name}</option>)}
                        </select>
                        <button className="ta-btn primary" disabled={busy} onClick={() => act(c, "earned")}>Confirm first invoice cleared</button>
                        <button className="ta-link" onClick={() => setLinking(null)}>Cancel</button>
                      </>
                    ) : (
                      <>
                        <button className="ta-link" disabled={busy} onClick={() => setLinking(c.id)}>Mark first invoice cleared</button>
                        <button className="ta-link danger" disabled={busy} onClick={() => act(c, "void")}>Not owed</button>
                      </>
                    ))}
                  {c.status !== "pending" && (
                    <button className="ta-link" disabled={busy} onClick={() => act(c, "pending")}>Undo</button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {message && <p className="ta-note" aria-live="polite">{message}</p>}
    </section>
  );
}

// ─── Activity log ───────────────────────────────────────────────────────────

function ActivityCard({ activity }: { activity: Activity[] }) {
  return (
    <section className="ta-card">
      <h2 className="ta-card-title">Recent calls</h2>
      {activity.length === 0 ? (
        <p className="ta-note">No calls logged yet.</p>
      ) : (
        <ul className="ca-list">
          {activity.map((a) => (
            <li key={a.id} className="ca-row">
              <div>
                <strong>
                  {one(a.callers)?.name ?? "Caller"}: {OUTCOME_LABEL[a.outcome] ?? a.outcome}
                </strong>
                <span className="ca-muted">
                  {one(a.caller_prospects)?.business_name} · {when(a.created_at)}
                  {a.callback_at ? ` · call back ${when(a.callback_at)}` : ""}
                  {a.note ? ` · ${a.note}` : ""}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const adminStyles = `
  .ca-main { max-width: 760px; }
  .ca-filters { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; }
  .ca-filters .ta-input { min-height: 44px; font-size: 14px; padding: 0 10px; }
  .ca-search { grid-column: 1 / -1; }
  .ca-bulk { display: flex; flex-wrap: wrap; gap: 4px 14px; align-items: center; font-size: 14px; font-weight: 700; color: #4a5a72; border-top: 1px solid rgba(122,178,255,0.2); padding-top: 8px; }
  .ca-bulk label { display: flex; gap: 6px; align-items: center; }
  .ca-bulk .ca-muted { margin-left: auto; }
  .ca-prospect { display: grid; grid-template-columns: auto auto 1fr auto; gap: 10px; align-items: start; border-bottom: 1px solid rgba(122,178,255,0.18); padding-bottom: 10px; }
  .ca-prospect:last-child { border-bottom: none; }
  .ca-prospect input[type=checkbox], .ca-bulk input[type=checkbox] { width: 20px; height: 20px; margin-top: 2px; accent-color: #2d7fe0; }
  .ca-prospect-body { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .ca-prospect-actions { display: flex; flex-direction: column; align-items: flex-end; }
  .ca-prospect-actions .ta-link { padding: 2px 0; font-size: 13px; }
  .ca-tier { width: 30px; height: 30px; border-radius: 8px; font-weight: 800; font-size: 15px; display: flex; align-items: center; justify-content: center; }
  .ca-tier.tA { background: #0b1630; color: #f4b942; }
  .ca-tier.tB { background: rgba(45,127,224,0.12); color: #2d7fe0; }
  .ca-tier.tC, .ca-tier.tx { background: #eef1f6; color: #5a6b82; }
  .ca-pill { align-self: flex-start; font-size: 12px; font-weight: 800; padding: 3px 9px; border-radius: 999px; }
  .ca-pill.clear { background: #ddf3e6; color: #17653a; }
  .ca-pill.needs_check, .ca-pill.expired { background: #fdf0d5; color: #8a5a00; }
  .ca-pill.listed { background: #fbe0dc; color: #a12c1f; }
  .ca-pager { display: flex; justify-content: space-between; align-items: center; }

  .ca-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
  .ca-caller { border: 1px solid rgba(122,178,255,0.25); border-radius: 14px; padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; }
  .ca-caller-top { display: flex; justify-content: space-between; gap: 10px; align-items: flex-start; }
  .ca-caller-top div, .ca-row > div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .ca-muted { font-size: 13px; color: #5a6b82; line-height: 1.4; }
  .ca-stats { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 13px; color: #4a5a72; }
  .ca-stats b { color: #16243a; }
  .ca-stats .gold b { color: #b07d10; }
  .ca-actions { display: flex; flex-wrap: wrap; gap: 4px 14px; align-items: center; }
  .ca-actions .ta-input { flex: 1 1 220px; }
  .ta-link.danger { color: #c0392b; }
  .ca-invite { display: flex; flex-direction: column; gap: 10px; border-top: 1px solid rgba(122,178,255,0.25); padding-top: 12px; }
  .ca-invite h3 { margin: 0; font-size: 15px; }
  .ca-details summary { font-size: 14px; font-weight: 700; color: #2d7fe0; cursor: pointer; }
  .ca-file { padding-top: 12px; }
  .ca-window { display: grid; grid-template-columns: 1.2fr 1fr 1fr 1fr auto; gap: 6px; align-items: center; }
  .ca-dnc-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
  .ca-dnc-form input:last-child { grid-column: 1 / -1; }
  .ca-dnc-list { list-style: none; margin: 12px 0 0; padding: 0; display: grid; gap: 8px; }
  .ca-dnc-list li { display: grid; gap: 2px; padding: 8px 0; border-top: 1px solid rgba(0,0,0,.06); overflow-wrap: anywhere; }
  .ca-window .ta-input { padding: 0 8px; min-height: 44px; font-size: 15px; }
  .ca-row { border-bottom: 1px solid rgba(122,178,255,0.18); padding-bottom: 10px; display: flex; flex-wrap: wrap; gap: 6px 10px; justify-content: space-between; align-items: flex-start; }
  .ca-row:last-child { border-bottom: none; }
  .ca-comm .ca-actions { flex-basis: 100%; }
  .ca-bulk-actions { border-top: none; padding-top: 0; }
  .ca-move { flex: 1 1 200px; min-height: 44px; font-size: 14px; padding: 0 10px; }
  .ca-name { all: unset; cursor: pointer; font-weight: 800; color: #16243a; text-decoration: underline; text-decoration-color: rgba(45,127,224,0.35); text-underline-offset: 3px; overflow-wrap: anywhere; }
  .ca-name:hover, .ca-name:focus-visible { color: #2d7fe0; }
  .ca-name:focus-visible { outline: 2px solid #2d7fe0; outline-offset: 2px; border-radius: 4px; }
  .ca-pick { border: 1px solid rgba(122,178,255,0.3); border-radius: 12px; padding: 8px 12px; display: flex; flex-direction: column; gap: 2px; margin: 0; }
  .ca-pick legend { font-size: 13px; font-weight: 800; color: #4a5a72; padding: 0 4px; }
  .ca-pick label { display: flex; gap: 10px; align-items: center; min-height: 40px; font-weight: 700; }
  .ca-pick input { width: 20px; height: 20px; accent-color: #2d7fe0; }
  .ca-headline { margin: 0; font-size: 17px; font-weight: 800; color: #16243a; }
  .ca-done { margin: 0; font-size: 18px; font-weight: 800; color: #17653a; }
  .ca-notes { margin: 0; padding-left: 18px; font-size: 14px; color: #4a5a72; display: flex; flex-direction: column; gap: 2px; }
  .ca-notes:empty { display: none; }
  .ca-warn { background: #fdf0d5; color: #6b4600; border-radius: 12px; padding: 10px 12px; font-size: 14px; }
  .ca-warn ul { margin: 6px 0 0; padding-left: 18px; }
  .ca-table { width: 100%; border-collapse: collapse; font-size: 14px; }
  .ca-table th { text-align: left; font-size: 12px; color: #5a6b82; font-weight: 800; padding: 4px 6px; border-bottom: 1px solid rgba(122,178,255,0.3); }
  .ca-table td { padding: 7px 6px; border-bottom: 1px solid rgba(122,178,255,0.15); }
  .ca-table tr.changed td:first-child { font-weight: 800; }
  .ca-sheet-actions { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
  .ca-sheet-actions .ta-btn { flex: 1; max-width: 280px; }
  .ca-detail-top { display: flex; gap: 12px; align-items: flex-start; }
  .ca-detail-top h2 { margin: 0; overflow-wrap: anywhere; }
  .ca-facts { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 14px; color: #4a5a72; }
  .ca-facts b { color: #16243a; }
  .ca-sec { border-top: 1px solid rgba(122,178,255,0.25); padding-top: 10px; display: flex; flex-direction: column; gap: 4px; }
  .ca-sec h3 { margin: 0 0 2px; font-size: 14px; color: #16243a; }
  .ca-sec h4 { margin: 6px 0 0; font-size: 13px; color: #4a5a72; }
  .ca-sec p { margin: 0; font-size: 14px; line-height: 1.45; overflow-wrap: anywhere; }
  .ca-sec a { color: #2d7fe0; font-weight: 700; }
  .ca-links { display: flex; gap: 14px; }
  .ca-pre { white-space: pre-wrap; }
  .ca-history { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; font-size: 14px; }
  @media (max-width: 480px) {
    .ca-window { grid-template-columns: 1fr 1fr; }
    .ca-table th:last-child, .ca-table td:last-child { white-space: nowrap; }
  }
`;
