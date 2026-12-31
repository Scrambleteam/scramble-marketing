"use client";

// Cold caller screen. Callers see only their own list, tally and earnings:
// never clients, other callers, or calendar details.

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { authFetch } from "@/lib/api-client";
import { isAdminEmail } from "@/lib/admin";
import { SCRAMBLE_THEME } from "@/lib/scramble-theme";
import { appStyles } from "@/components/admin/teamAppStyles";
import { ANGLES, SCREENING_LABEL, TIER_LABEL, leadAngle, type RegisterStatus, type Screening, type Tier } from "@/lib/caller-prep";

interface Prospect {
  id: string;
  business_name: string;
  contact_name: string | null;
  town: string | null;
  category: string | null;
  score: number | null;
  tier: Tier | null;
  score_seo: number | null;
  score_content: number | null;
  score_outreach: number | null;
  score_ads: number | null;
  fit_reason: string | null;
  evidence_notes: string | null;
  phone: string | null;
  website: string | null;
  hook: string | null;
  tps_status: RegisterStatus;
  ctps_status: RegisterStatus;
  tps_checked_at: string | null;
  screening: Screening;
  status: "new" | "no_answer" | "callback";
  callback_at: string | null;
  last_called_at: string | null;
  call_count: number;
  shared: boolean;
  activity: { outcome: string; note: string | null; callback_at: string | null; at: string; by: string; mine: boolean }[];
}
interface Me {
  caller: { name: string };
  prospects: Prospect[];
  today: { calls: number; bookings: number };
  earnings: { pendingPence: number; earnedPence: number };
}
interface Slot {
  owner: string;
  start: string;
  end: string;
}

type Gate = "checking" | "setup" | "ready" | "not-caller" | "off";

const pounds = (p: number) => `£${(p / 100).toLocaleString("en-GB", { maximumFractionDigits: 0 })}`;
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
const dayKey = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/London" });
const siteHref = (w: string) => (/^https?:\/\//i.test(w) ? w : `https://${w}`);

export default function CallerApp() {
  const router = useRouter();
  const [gate, setGate] = useState<Gate>("checking");

  useEffect(() => {
    const setup = new URLSearchParams(window.location.search).get("setup") === "1";
    let settled = false;
    const decide = (user: { email?: string; app_metadata?: Record<string, unknown> } | null | undefined) => {
      if (settled) return;
      if (!user) return;
      settled = true;
      if (user.app_metadata?.role === "caller") setGate(setup ? "setup" : "ready");
      else if (isAdminEmail(user.email)) router.replace("/admin/app");
      else setGate("not-caller");
    };
    // The invite / set-password link signs them in from the URL first
    const { data: sub } = authClient.auth.onAuthStateChange((_e, session) => decide(session?.user));
    authClient.auth.getSession().then(({ data }) => {
      if (data.session) decide(data.session.user);
      else
        setTimeout(() => {
          if (!settled) router.replace("/admin-login?next=/admin/app/caller");
        }, setup ? 2500 : 0);
    });
    return () => sub.subscription.unsubscribe();
  }, [router]);

  return (
    <div className="ta-root">
      <style>{SCRAMBLE_THEME}</style>
      <style>{appStyles}</style>
      <style>{callerStyles}</style>
      {gate === "checking" && (
        <div className="ta-center">
          <p>Checking access…</p>
        </div>
      )}
      {gate === "setup" && <SetPassword onDone={() => { window.history.replaceState(null, "", "/admin/app/caller"); setGate("ready"); }} />}
      {gate === "ready" && <CallerHome onOff={() => setGate("off")} />}
      {gate === "not-caller" && <Message text="This page is for Scramble’s callers. If that’s you, ask Herbie or Gabriel to send you an invite." />}
      {gate === "off" && <Message text="Your access is switched off at the moment. Speak to Herbie or Gabriel if you think that’s a mistake." />}
    </div>
  );
}

function Message({ text }: { text: string }) {
  const router = useRouter();
  const out = async () => {
    await authClient.auth.signOut();
    router.replace("/admin-login");
  };
  return (
    <main className="ta-main" style={{ paddingTop: 60 }}>
      <section className="ta-card">
        <p className="ta-card-summary">{text}</p>
        <button className="ta-btn" onClick={out}>Sign out</button>
      </section>
    </main>
  );
}

function SetPassword({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (pw.length < 10) return setError("Use at least 10 characters.");
    if (pw !== pw2) return setError("The two passwords don’t match.");
    setBusy(true);
    const { error: err } = await authClient.auth.updateUser({ password: pw });
    setBusy(false);
    if (err) return setError(err.message);
    onDone();
  };
  return (
    <main className="ta-main" style={{ paddingTop: 40 }}>
      <form className="ta-card" onSubmit={save}>
        <h1 className="ta-card-title">Welcome to Scramble</h1>
        <p className="ta-note">Choose a password. You’ll use it with your email to sign in at scramblemarketing.co.uk/admin-login.</p>
        <label className="ta-field">
          New password
          <input className="ta-input" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
        </label>
        <label className="ta-field">
          Type it again
          <input className="ta-input" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
        </label>
        {error && <p className="ta-error">{error}</p>}
        <button className="ta-btn primary" disabled={busy}>{busy ? "Saving…" : "Save password"}</button>
      </form>
    </main>
  );
}

function CallerHome({ onOff }: { onOff: () => void }) {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [callbackFor, setCallbackFor] = useState<Prospect | null>(null);
  const [bookFor, setBookFor] = useState<Prospect | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const [tierFilter, setTierFilter] = useState<"all" | Tier>("all");
  const shown = useMemo(() => (me?.prospects ?? []).filter((p) => tierFilter === "all" || p.tier === tierFilter), [me, tierFilter]);

  useEffect(() => {
    let live = true;
    authFetch("/api/caller/me")
      .then(async (r) => {
        if (r.status === 401) return onOff();
        if (!r.ok) throw new Error();
        const d = (await r.json()) as Me;
        if (live) {
          setMe(d);
          setError("");
        }
      })
      .catch(() => live && setError("Couldn’t load your list. Pull down or try again."));
    return () => {
      live = false;
    };
  }, [version, onOff]);

  // Shared list: pick up what the rest of the team logs, every 30 seconds
  // while the app is open and straight away when the phone comes back to it
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") reload();
    };
    const timer = setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
    };
  }, [reload]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const send = async (p: Prospect, payload: Record<string, unknown>, done: string) => {
    setBusyId(p.id);
    const res = await authFetch("/api/caller/log", { method: "POST", body: JSON.stringify({ prospectId: p.id, ...payload }) });
    const d = await res.json().catch(() => ({}));
    setBusyId(null);
    if (!res.ok) return setToast(d.error || "Couldn’t save that. Try again.");
    setToast(done);
    reload();
  };

  const signOut = async () => {
    await authClient.auth.signOut();
    router.replace("/admin-login");
  };

  return (
    <>
      <header className="ta-header">
        <div>
          <h1 className="ta-hello">{me ? `Hi ${me.caller.name.split(" ")[0]}` : "Your calls"}</h1>
          <p className="ta-date">{new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</p>
        </div>
        <button className="ta-link" onClick={signOut}>Sign out</button>
      </header>

      <main className="ta-main">
        {error && <p className="ta-error">{error}</p>}

        <div className="cc-tally" aria-live="polite">
          <div><strong>{me?.today.calls ?? "–"}</strong><span>Calls today</span></div>
          <div><strong>{me?.today.bookings ?? "–"}</strong><span>Booked today</span></div>
        </div>
        <div className="cc-earn">
          <div><span>Pending</span><strong>{me ? pounds(me.earnings.pendingPence) : "–"}</strong></div>
          <div className="gold"><span>Earned</span><strong>{me ? pounds(me.earnings.earnedPence) : "–"}</strong></div>
          <p>£100 for each client you book who signs and pays their first invoice. <em>Earned</em> updates once their first payment clears.</p>
        </div>

        <CallerRules />

        <div className="cc-listhead">
          <h2 className="ta-section-title">To call <span>{shown.length}</span></h2>
          <div className="cc-tiers" role="group" aria-label="Filter by tier">
            {(["all", "A", "B", "C"] as const).map((t) => (
              <button key={t} className={tierFilter === t ? "on" : ""} aria-pressed={tierFilter === t} onClick={() => setTierFilter(t)}>
                {t === "all" ? "All" : t}
                <small>{t === "all" ? me?.prospects.length ?? 0 : me?.prospects.filter((p) => p.tier === t).length ?? 0}</small>
              </button>
            ))}
          </div>
        </div>
        {!me ? (
          <p className="ta-muted">Loading your list…</p>
        ) : shown.length === 0 ? (
          <p className="ta-empty-block">
            {me.prospects.length ? `No Tier ${tierFilter} businesses on your list right now.` : "Your list is empty. Herbie or Gabriel will add more businesses soon."}
          </p>
        ) : (
          <ul className="ta-list">
            {shown.map((p) => (
              <ProspectCard
                key={p.id}
                p={p}
                busy={busyId === p.id}
                onTps={(v) => send(p, { tps: v }, v === "clear" ? "Screened: clear on TPS and CTPS" : "Removed: on TPS/CTPS")}
                onOutcome={(o) =>
                  o === "callback"
                    ? setCallbackFor(p)
                    : send(p, { outcome: o }, o === "no_answer" ? "Logged: no answer" : o === "not_interested" ? "Logged: not interested" : "Flagged: nobody will call them again")
                }
                onBook={() => setBookFor(p)}
              />
            ))}
          </ul>
        )}
      </main>

      {callbackFor && (
        <CallbackSheet
          p={callbackFor}
          onClose={() => setCallbackFor(null)}
          onSave={async (iso, note) => {
            const p = callbackFor;
            setCallbackFor(null);
            await send(p, { outcome: "callback", callbackAt: iso, note }, `Callback set for ${when(iso)}`);
          }}
        />
      )}
      {bookFor && (
        <BookSheet
          p={bookFor}
          onClose={() => setBookFor(null)}
          onBooked={(msg) => {
            setBookFor(null);
            setToast(msg);
            reload();
          }}
        />
      )}
      {toast && <div className="cc-toast" role="status">{toast}</div>}
    </>
  );
}

const RULES_SEEN_KEY = "scramble-caller-rules-seen";

/** Caller rules: open until they've been read once, then a one-line bar */
const readRulesSeen = () => {
  try {
    return localStorage.getItem(RULES_SEEN_KEY) === "1";
  } catch {
    return false;
  }
};
const noSubscribe = () => () => {};

function CallerRules() {
  // Read on the phone, not the server, so the "seen" flag survives reloads
  const seen = useSyncExternalStore(noSubscribe, readRulesSeen, () => false);
  const [manual, setManual] = useState<boolean | null>(null);
  const open = manual ?? !seen;
  const toggle = (e: React.SyntheticEvent<HTMLDetailsElement>) => {
    const nowOpen = e.currentTarget.open;
    if (nowOpen === open) return;
    setManual(nowOpen);
    if (!nowOpen)
      try {
        localStorage.setItem(RULES_SEEN_KEY, "1");
      } catch {}
  };
  return (
    <details className="cc-rules" open={open} onToggle={toggle}>
      <summary>Caller rules</summary>
      <ul>
        <li><b>Goal:</b> book a free 15-minute discovery call with Herbie or Gabriel. That’s all.</li>
        <li><b>Never quote prices:</b> “It depends on what you need — they’ll go through options on the free call.”</li>
        <li><b>Never promise rankings or leads:</b> “Honestly, no one can guarantee that.”</li>
        <li><b>Opt-out:</b> if they ask not to be called again, respect it straight away and tap Flag / Do not call.</li>
      </ul>
    </details>
  );
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London" });

const ACTIVITY_LABEL: Record<string, string> = {
  no_answer: "No answer",
  not_interested: "Not interested",
  callback: "Callback",
  booked: "Booked a call",
  dnc: "Do not call",
};

function ProspectCard({
  p,
  busy,
  onTps,
  onOutcome,
  onBook,
}: {
  p: Prospect;
  busy: boolean;
  onTps: (v: "clear" | "listed") => void;
  onOutcome: (o: "no_answer" | "not_interested" | "callback" | "dnc") => void;
  onBook: () => void;
}) {
  const [confirmDnc, setConfirmDnc] = useState(false);
  const canDial = p.screening === "clear";
  const angle = leadAngle(p);
  const pill = p.screening === "clear" ? "ok" : p.screening === "listed" ? "stop" : "wait";
  return (
    <li className="ta-card cc-prospect">
      <div className="cc-top">
        <div>
          <h3 className="cc-name">{p.business_name}</h3>
          <p className="cc-sub">{[p.contact_name, p.category, p.town].filter(Boolean).join(" · ") || "\u00a0"}</p>
        </div>
        {p.tier && (
          <span className={`cc-tier t${p.tier}`} title={`Tier ${p.tier}: ${TIER_LABEL[p.tier]}${p.score !== null ? `, score ${p.score}` : ""}`}>
            {p.tier}
            {p.score !== null && <small>{p.score}</small>}
          </span>
        )}
      </div>

      <div className="ta-chips">
        <span className={`cc-pill ${pill}`}>{pill === "ok" ? "✓ " : pill === "stop" ? "✕ " : "! "}{SCREENING_LABEL[p.screening]}</span>
        {p.status === "callback" && p.callback_at && <span className="ta-chip late">Call back {when(p.callback_at)}</span>}
        {p.status === "no_answer" && <span className="ta-chip">No answer ×{p.call_count}</span>}
      </div>

      {p.activity.length > 0 && (
        <ul className="cc-activity" aria-label="Team activity">
          {p.activity.map((a, i) => (
            <li key={i}>
              <b>{a.mine ? "You" : a.by}</b>: {ACTIVITY_LABEL[a.outcome] ?? a.outcome} · {when(a.at)}
              {a.outcome === "callback" && a.callback_at ? ` (call back ${when(a.callback_at)})` : ""}
              {a.note && <span className="cc-activity-note">“{a.note}”</span>}
            </li>
          ))}
        </ul>
      )}

      <section className="cc-prep" aria-label="Call prep">
        <h4>Call prep</h4>
        {angle ? (
          <p className="cc-angle"><b>{ANGLES[angle].title}:</b> {ANGLES[angle].line}</p>
        ) : (
          <p className="cc-angle"><b>Lead angle:</b> no scores for this one. Use the notes below.</p>
        )}
        {p.fit_reason && <p className="cc-fact"><span>Why they fit</span>{p.fit_reason}</p>}
        {p.evidence_notes && <p className="cc-fact"><span>Evidence</span>{p.evidence_notes}</p>}
        {!p.fit_reason && !p.evidence_notes && p.hook && <p className="cc-fact"><span>Note</span>{p.hook}</p>}
        <p className="cc-remind">Pick one plain-English fact — no tech jargon, and never mention their Google Business Profile unless it’s written above.</p>
      </section>

      {p.website && (
        <a className="cc-site" href={siteHref(p.website)} target="_blank" rel="noopener noreferrer">{p.website.replace(/^https?:\/\//, "")} ↗</a>
      )}

      {!canDial ? (
        <div className="cc-tps">
          <p className="cc-tps-title">Don’t dial until this number is screened.</p>
          <p className="ta-note">
            {p.screening === "expired" && p.tps_checked_at
              ? `Last screened ${shortDate(p.tps_checked_at)}, over 28 days ago. Check ${p.phone ?? "the number"} on TPS and CTPS again.`
              : `Check ${p.phone ?? "the number"} on both the TPS and CTPS registers.`}
          </p>
          <div className="ta-card-actions">
            <button className="ta-btn" disabled={busy} onClick={() => onTps("clear")}>Clear on both</button>
            <button className="ta-btn danger" disabled={busy} onClick={() => onTps("listed")}>Listed</button>
          </div>
        </div>
      ) : (
        <>
          <div className="cc-main-actions">
            <a className="ta-btn primary cc-call" href={p.phone ? `tel:${p.phone.replace(/[^\d+]/g, "")}` : undefined}>📞 Call {p.phone}</a>
            <button className="ta-btn cc-book" disabled={busy} onClick={onBook}>📅 Book</button>
          </div>
          <div className="cc-outcomes">
            <button disabled={busy} onClick={() => onOutcome("no_answer")}>No answer</button>
            <button disabled={busy} onClick={() => onOutcome("not_interested")}>Not interested</button>
            <button disabled={busy} onClick={() => onOutcome("callback")}>Callback</button>
          </div>
        </>
      )}
      {confirmDnc ? (
        <div className="cc-dnc-confirm">
          <span>Never call this business again?</span>
          <button className="ta-link" onClick={() => setConfirmDnc(false)}>Cancel</button>
          <button className="ta-link danger" disabled={busy} onClick={() => onOutcome("dnc")}>Yes, flag it</button>
        </div>
      ) : (
        <button className="ta-link cc-dnc" onClick={() => setConfirmDnc(true)}>Flag / Do not call</button>
      )}
    </li>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="ta-sheet-backdrop" onClick={onClose}>
      <div className="ta-sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="ta-sheet-grip" />
        <h2 className="ta-card-title">{title}</h2>
        {children}
      </div>
    </div>
  );
}

function CallbackSheet({ p, onClose, onSave }: { p: Prospect; onClose: () => void; onSave: (iso: string, note: string) => void }) {
  const [value, setValue] = useState(() => {
    const d = new Date(Date.now() + 24 * 3600_000);
    d.setHours(10, 0, 0, 0);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });
  const [note, setNote] = useState("");
  const [openedAt] = useState(() => Date.now());
  const valid = !!value && new Date(value).getTime() > openedAt;
  return (
    <Sheet title={`Call ${p.business_name} back`} onClose={onClose}>
      <label className="ta-field">
        When
        <input className="ta-input" type="datetime-local" value={value} onChange={(e) => setValue(e.target.value)} />
      </label>
      <label className="ta-field">
        Note (optional)
        <input className="ta-input" maxLength={200} placeholder="e.g. Ask for Sam, back from holiday" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="ta-card-actions">
        <button className="ta-btn" onClick={onClose}>Cancel</button>
        <button className="ta-btn primary" disabled={!valid} onClick={() => onSave(new Date(value).toISOString(), note)}>Save callback</button>
      </div>
    </Sheet>
  );
}

function BookSheet({ p, onClose, onBooked }: { p: Prospect; onClose: () => void; onBooked: (msg: string) => void }) {
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [error, setError] = useState("");
  const [pick, setPick] = useState<Slot | null>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let live = true;
    authFetch("/api/caller/slots")
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!live) return;
        if (!r.ok) return setError(d.error || "Couldn’t load times.");
        setSlots(d.slots ?? []);
      })
      .catch(() => live && setError("Couldn’t load times."));
    return () => {
      live = false;
    };
  }, [version]);

  const byDay = useMemo(() => {
    const m = new Map<string, Slot[]>();
    for (const s of slots ?? []) m.set(dayKey(s.start), [...(m.get(dayKey(s.start)) ?? []), s]);
    return [...m.entries()];
  }, [slots]);

  const book = async () => {
    if (!pick) return;
    setBusy(true);
    setError("");
    const res = await authFetch("/api/caller/book", { method: "POST", body: JSON.stringify({ prospectId: p.id, owner: pick.owner, start: pick.start }) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(d.error || "Couldn’t book that. Try again.");
      setPick(null);
      if (res.status === 409) setVersion((v) => v + 1);
      return;
    }
    onBooked(`Booked: ${pick.owner}, ${when(pick.start)}`);
  };

  return (
    <Sheet title={`Book ${p.business_name}`} onClose={onClose}>
      <p className="ta-note">A free 15-minute discovery call. Pick a time that suits them:</p>
      {error && <p className="ta-error">{error}</p>}
      {!slots && !error && <p className="ta-muted">Finding free times…</p>}
      {slots && slots.length === 0 && <p className="ta-empty-block">No free times in the next 10 days. Log a callback instead and let Herbie or Gabriel know.</p>}
      {byDay.map(([day, list]) => (
        <div key={day} className="cc-day">
          <h3>{day}</h3>
          <div className="cc-slots">
            {list.map((s) => (
              <button key={s.owner + s.start} className={pick === s ? "on" : ""} onClick={() => setPick(s)}>
                {hhmm(s.start)}
                <small>{s.owner}</small>
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="ta-card-actions cc-sticky">
        <button className="ta-btn" onClick={onClose}>Cancel</button>
        <button className="ta-btn primary" disabled={!pick || busy} onClick={book}>
          {busy ? "Booking…" : pick ? `Book ${hhmm(pick.start)} with ${pick.owner}` : "Pick a time"}
        </button>
      </div>
    </Sheet>
  );
}

const callerStyles = `
  .cc-tier { flex-shrink: 0; min-width: 48px; height: 48px; border-radius: 12px; font-weight: 800; font-size: 20px; display: flex; flex-direction: column; align-items: center; justify-content: center; line-height: 1; padding: 0 6px; }
  .cc-tier small { font-size: 11px; font-weight: 700; opacity: 0.8; margin-top: 2px; }
  .cc-tier.tA { background: #0b1630; color: #f4b942; }
  .cc-tier.tB { background: rgba(45,127,224,0.12); color: #2d7fe0; }
  .cc-tier.tC { background: #eef1f6; color: #5a6b82; }
  .cc-pill { font-size: 12px; font-weight: 800; padding: 4px 10px; border-radius: 999px; }
  .cc-pill.ok { background: #ddf3e6; color: #17653a; }
  .cc-pill.wait { background: #fdf0d5; color: #8a5a00; }
  .cc-pill.stop { background: #fbe0dc; color: #a12c1f; }
  .cc-prep { background: #f4f8ff; border: 1px solid rgba(122,178,255,0.3); border-radius: 12px; padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; }
  .cc-prep h4 { margin: 0; font-size: 11px; font-weight: 800; letter-spacing: 1px; text-transform: uppercase; color: #2d7fe0; }
  .cc-angle { margin: 0; font-size: 14px; line-height: 1.45; color: #16243a; }
  .cc-fact { margin: 0; font-size: 14px; line-height: 1.45; color: #3a4a62; }
  .cc-fact span { display: block; font-size: 11px; font-weight: 800; color: #8a97ab; text-transform: uppercase; letter-spacing: 0.6px; }
  .cc-remind { margin: 2px 0 0; font-size: 12px; line-height: 1.4; color: #8a5a00; }
  .cc-tps .ta-btn { white-space: nowrap; padding-left: 10px; padding-right: 10px; }
  .cc-tps-title { margin: 0 0 2px; font-size: 14px; font-weight: 800; color: #8a5a00; }
  .cc-rules { background: #0b1630; color: white; border-radius: 16px; padding: 12px 16px; }
  .cc-rules summary { font-size: 14px; font-weight: 800; color: #f4b942; cursor: pointer; list-style-position: inside; }
  .cc-rules ul { margin: 8px 0 0; padding-left: 18px; font-size: 13px; line-height: 1.5; color: #dbe6f5; display: flex; flex-direction: column; gap: 4px; }
  .cc-rules b { color: white; }
  .cc-listhead { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
  .cc-listhead .ta-section-title { margin: 0; }
  .cc-tiers { display: flex; background: rgba(45,127,224,0.1); border-radius: 999px; padding: 3px; }
  .cc-tiers button { border: none; background: transparent; padding: 6px 12px; border-radius: 999px; font-family: inherit; font-size: 13px; font-weight: 800; color: #4a5a72; min-height: 36px; display: flex; gap: 4px; align-items: baseline; }
  .cc-tiers button small { font-size: 11px; font-weight: 700; opacity: 0.7; }
  .cc-tiers button.on { background: #2d7fe0; color: white; }
  .cc-tally { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .cc-tally div { background: linear-gradient(135deg, #4a9eff 0%, #2d7fe0 100%); color: white; border-radius: 18px; padding: 14px 16px; display: flex; flex-direction: column; box-shadow: 0 8px 20px rgba(45,127,224,0.25); }
  .cc-tally strong { font-size: 30px; font-weight: 800; line-height: 1.1; }
  .cc-tally span { font-size: 13px; font-weight: 700; opacity: 0.9; }
  .cc-earn { background: #0b1630; color: white; border-radius: 18px; padding: 14px 16px; display: grid; grid-template-columns: 1fr 1fr; gap: 6px 10px; }
  .cc-earn div { display: flex; flex-direction: column; }
  .cc-earn span { font-size: 12px; font-weight: 700; color: #9fb3d1; text-transform: uppercase; letter-spacing: 0.8px; }
  .cc-earn strong { font-size: 24px; font-weight: 800; }
  .cc-earn .gold strong { color: #f4b942; }
  .cc-earn p { grid-column: 1 / -1; margin: 4px 0 0; font-size: 12px; color: #9fb3d1; line-height: 1.4; }
  .cc-prospect { gap: 10px; }
  .cc-top { display: flex; justify-content: space-between; gap: 10px; align-items: flex-start; }
  .cc-name { margin: 0; font-size: 18px; font-weight: 800; line-height: 1.25; }
  .cc-sub { margin: 2px 0 0; font-size: 14px; color: #5a6b82; }
  .cc-score { flex-shrink: 0; min-width: 44px; height: 44px; border-radius: 12px; background: #fdf0d5; color: #8a5a00; font-weight: 800; font-size: 17px; display: flex; align-items: center; justify-content: center; padding: 0 8px; }
  .cc-hook { margin: 0; font-size: 15px; line-height: 1.45; color: #16243a; background: #f4f8ff; border-left: 3px solid #4a9eff; padding: 8px 10px; border-radius: 8px; }
  .cc-site { font-size: 14px; font-weight: 700; color: #2d7fe0; text-decoration: none; word-break: break-all; }
  .cc-main-actions { display: grid; grid-template-columns: 1fr auto; gap: 10px; }
  .cc-call { display: flex; align-items: center; justify-content: center; text-decoration: none; min-height: 56px; font-size: 16px; white-space: nowrap; padding: 0 12px; }
  .cc-book { min-height: 56px; flex: none; padding: 0 14px; white-space: nowrap; }
  .cc-outcomes { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .cc-outcomes button { min-height: 52px; border-radius: 14px; border: 1px solid rgba(122,178,255,0.4); background: #f8fbff; font-family: inherit; font-size: 14px; font-weight: 700; color: #16243a; padding: 0 6px; }
  .cc-outcomes button:active { background: #e3eeff; }
  .cc-outcomes button:disabled { opacity: 0.5; }
  .cc-dnc { align-self: flex-start; color: #a12c1f; font-size: 13px; padding: 6px 0; }
  .cc-activity { list-style: none; margin: 0; padding: 8px 10px; background: #f3f7fd; border-radius: 10px; display: flex; flex-direction: column; gap: 6px; font-size: 13px; color: #33445c; }
  .cc-activity b { color: #16243a; }
  .cc-activity-note { display: block; color: #5a6b82; margin-top: 1px; overflow-wrap: anywhere; }
  .cc-dnc-confirm { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font-size: 14px; font-weight: 600; color: #a12c1f; }
  .ta-link.danger { color: #c0392b; }
  .cc-tps { background: #fff8e8; border-radius: 12px; padding: 10px 12px; }
  .cc-day h3 { font-size: 13px; font-weight: 800; color: #4a5a72; margin: 6px 0; }
  .cc-slots { display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: 8px; }
  .cc-slots button { min-height: 52px; border-radius: 12px; border: 1px solid rgba(122,178,255,0.4); background: white; font-family: inherit; font-size: 16px; font-weight: 800; color: #16243a; display: flex; flex-direction: column; align-items: center; justify-content: center; }
  .cc-slots button small { font-size: 11px; font-weight: 700; color: #8a97ab; }
  .cc-slots button.on { background: #2d7fe0; border-color: #2d7fe0; color: white; }
  .cc-slots button.on small { color: #dbe9ff; }
  .cc-sticky { position: sticky; bottom: 0; background: white; padding-top: 8px; }
  .cc-toast { position: fixed; left: 50%; transform: translateX(-50%); bottom: calc(env(safe-area-inset-bottom) + 24px); background: #0b1630; color: white; padding: 12px 18px; border-radius: 14px; font-size: 15px; font-weight: 700; z-index: 60; box-shadow: 0 10px 24px rgba(11,22,48,0.3); max-width: calc(100% - 40px); text-align: center; }
  .ta-root.cc { padding-bottom: 40px; }
`;
