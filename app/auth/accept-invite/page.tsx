"use client";

// Accept an invite (or a set-password link): confirm the link, set a password,
// then go to the right place: clients → portal, cold callers → caller app,
// admins → hub. Expired or used links get a clear message and a way to ask
// for a new one.
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient, type User } from "@supabase/supabase-js";
import { SCRAMBLE_THEME } from "@/lib/scramble-theme";
import { isAdminEmail } from "@/lib/admin";
import { homeForRole } from "@/lib/invite-links";

// Reads the link ourselves (detectSessionInUrl off) so nothing races us for the
// tokens. Same storage as the rest of the site, so the session carries over.
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

type View = "checking" | "set" | "expired" | "done";
type OtpType = "invite" | "recovery" | "magiclink" | "signup" | "email";
const OTP_TYPES: OtpType[] = ["invite", "recovery", "magiclink", "signup", "email"];

// The link can only be read once, so share one check per page load
type Checked = { user: User | null; problem: string | null; reset?: boolean };
let checked: Promise<Checked> | null = null;
const confirmLinkOnce = () => (checked ??= confirmLink());

async function confirmLink(): Promise<Checked> {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const query = new URLSearchParams(window.location.search);
  // Take the tokens out of the address bar straight away
  window.history.replaceState(null, "", window.location.pathname);

  const errorCode = hash.get("error_code") || query.get("error_code") || hash.get("error") || query.get("error");
  if (errorCode) return { user: null, problem: errorCode };

  const accessToken = hash.get("access_token");
  if (accessToken) {
    const { data, error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: hash.get("refresh_token") || "" });
    return error || !data.user ? { user: null, problem: "invalid" } : { user: data.user, problem: null, reset: hash.get("type") === "recovery" };
  }

  // Email templates that link with {{ .TokenHash }} instead of {{ .ConfirmationURL }}
  const tokenHash = query.get("token_hash");
  const type = query.get("type") as OtpType | null;
  if (tokenHash && type && OTP_TYPES.includes(type)) {
    const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    return error || !data.user ? { user: null, problem: "invalid" } : { user: data.user, problem: null, reset: type === "recovery" };
  }

  // No link: fine if they're already signed in (e.g. they refreshed the page)
  const { data } = await supabase.auth.getUser();
  return data.user ? { user: data.user, problem: null } : { user: null, problem: "missing" };
}

export default function AcceptInvitePage() {
  const router = useRouter();
  const [view, setView] = useState<View>("checking");
  const [user, setUser] = useState<User | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [reset, setReset] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    confirmLinkOnce().then(({ user, problem, reset }) => {
      if (!live) return;
      setUser(user);
      setProblem(problem);
      setReset(!!reset);
      setView(user ? "set" : "expired");
    });
    return () => {
      live = false;
    };
  }, []);

  const isCaller = user?.app_metadata?.role === "caller";
  const home = homeForRole(user?.app_metadata?.role, isAdminEmail(user?.email));
  const firstName = String(user?.user_metadata?.name ?? "").trim().split(/\s+/)[0] || "";
  const longEnough = password.length >= 8;
  const matches = password.length > 0 && password === confirm;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!longEnough) return setError("Use at least 8 characters.");
    if (!matches) return setError("The two passwords don't match.");
    setSaving(true);
    const { error: err } = await supabase.auth.updateUser({ password });
    setSaving(false);
    if (err) {
      setError(/same/i.test(err.message) ? "That's your current password. Choose a new one, or continue without changing it." : err.message);
      return;
    }
    setView("done");
    // Clients go straight in; callers get a moment to read the next steps
    if (!isCaller) setTimeout(() => router.replace(home), 2200);
  };

  const steps = [isCaller ? "Invite confirmed" : reset ? "Link confirmed" : "Invite confirmed", "Choose a password", isCaller ? "Start calling" : reset ? "Back in" : "Open your portal"];

  return (
    <div className="sc-root ai-root">
      <style>{SCRAMBLE_THEME}</style>
      <style>{styles}</style>

      <main className="ai-wrap">
        <Link href="/landing" className="ai-brand" aria-label="Scramble">
          <span className="ai-mark">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M13 2L4.5 12.5H11L9 22L18.5 10.5H12L13 2Z" fill="white" />
            </svg>
          </span>
          <span className="ai-word">Scramble</span>
        </Link>

        <div className="ai-card">
          {view === "checking" && (
            <div className="ai-center">
              <div className="ai-spinner" aria-hidden="true" />
              <p className="ai-sub">Confirming your invite…</p>
            </div>
          )}

          {view === "set" && (
            <>
              <span className="ai-chip">{isCaller ? "Cold calling team" : reset ? "Your account" : "Client portal"}</span>
              <Steps steps={steps} at={1} />
              <h1 className="ai-title">
                {reset ? "Set a new password" : firstName ? `Welcome aboard, ${firstName}!` : "Welcome to Scramble"}
              </h1>
              <p className="ai-sub">
                {reset ? "Choose a new password for " : "Your invite is confirmed. Choose a password for "}
                <strong>{user?.email}</strong>
                {reset ? "." : isCaller ? " and you’re ready to start calling." : " to sign in to your portal."}
              </p>
              <form onSubmit={save} className="ai-form">
                <label className="ai-label">
                  Password
                  <span className="ai-pw">
                    <input className="sc-input" type={show ? "text" : "password"} autoComplete="new-password" placeholder="At least 8 characters" value={password} onChange={(e) => setPassword(e.target.value)} required />
                    <button type="button" className="ai-eye" onClick={() => setShow((v) => !v)} aria-label={show ? "Hide password" : "Show password"}>{show ? "Hide" : "Show"}</button>
                  </span>
                </label>
                <label className="ai-label">
                  Confirm password
                  <input className="sc-input" type={show ? "text" : "password"} autoComplete="new-password" placeholder="Type it again" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
                </label>
                <ul className="ai-checks" aria-live="polite">
                  <li className={longEnough ? "ok" : ""}>{longEnough ? "✓" : "○"} At least 8 characters</li>
                  <li className={matches ? "ok" : ""}>{matches ? "✓" : "○"} Both passwords match</li>
                </ul>
                {error && <div className="sc-error">{error}</div>}
                <button type="submit" className="sc-btn-primary ai-go" disabled={saving}>
                  {saving ? "Saving…" : isCaller ? "Set password and start →" : "Set password and continue →"}
                </button>
                {error.startsWith("That's your current password") && (
                  <button type="button" className="ai-link-btn" onClick={() => router.replace(home)}>Continue without changing it</button>
                )}
              </form>
            </>
          )}

          {view === "done" && (
            <div className="ai-done">
              <div className="ai-tick" aria-hidden="true">
                <svg width="34" height="34" viewBox="0 0 24 24" fill="none"><path d="M5 12.5l4.2 4.2L19 7" stroke="white" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </div>
              <h1 className="ai-title">{firstName ? `You’re in, ${firstName}` : "You’re all set"}</h1>
              {isCaller ? (
                <>
                  <p className="ai-sub">Your account is ready. Here’s what happens next:</p>
                  <ol className="ai-next">
                    <NextStep n={1} title="Open the caller app">Your leads are waiting, sorted best first, with Call Prep for each one.</NextStep>
                    <NextStep n={2} title="Add it to your home screen">
                      iPhone: tap <b>Share</b> then <b>Add to Home Screen</b>. Android: tap <b>⋮</b> then <b>Install app</b>.
                    </NextStep>
                    <NextStep n={3} title="Sign in next time">Use {user?.email} and the password you just chose.</NextStep>
                  </ol>
                  <button className="sc-btn-primary ai-go" onClick={() => router.replace(home)}>Open the caller app →</button>
                </>
              ) : (
                <>
                  <p className="ai-sub">Taking you in now…</p>
                  <button className="ai-link-btn" onClick={() => router.replace(home)}>Go now →</button>
                </>
              )}
            </div>
          )}

          {view === "expired" && <ExpiredLink problem={problem} />}
        </div>

        <p className="ai-help">Need a hand? Email <a href="mailto:partnerships@scramblemarketing.co.uk">partnerships@scramblemarketing.co.uk</a></p>
      </main>
    </div>
  );
}

function Steps({ steps, at }: { steps: string[]; at: number }) {
  return (
    <ol className="ai-steps" aria-label="Progress">
      {steps.map((label, i) => (
        <li key={label} className={i < at ? "done" : i === at ? "now" : ""} aria-current={i === at ? "step" : undefined}>
          <span className="dot">{i < at ? "✓" : i + 1}</span>
          <span className="lbl">{label}</span>
        </li>
      ))}
    </ol>
  );
}

function NextStep({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li>
      <span className="num">{n}</span>
      <div>
        <strong>{title}</strong>
        <p>{children}</p>
      </div>
    </li>
  );
}

function ExpiredLink({ problem }: { problem: string | null }) {
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setError("");
    const res = await fetch("/api/auth/request-invite", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) }).catch(() => null);
    setSending(false);
    if (!res || !res.ok) return setError("Something went wrong. Please try again, or email partnerships@scramblemarketing.co.uk.");
    setSent(true);
  };

  return (
    <>
      <div className="ai-warn" aria-hidden="true">!</div>
      <h1 className="ai-title">{problem === "missing" ? "This link isn’t complete" : "This link has expired"}</h1>
      <p className="ai-sub">
        {problem === "missing"
          ? "Open the link straight from your invite email. If it still doesn’t work, ask for a new one below."
          : "Invite links only work once and expire after a while. Ask for a new one below and we’ll email it to you."}
      </p>
      {sent ? (
        <div className="sc-success" role="status">
          If that email has an account with us, a new link is on its way. It can take a minute or two, so check your spam folder too. Still nothing after 10 minutes? Email partnerships@scramblemarketing.co.uk.
        </div>
      ) : (
        <form onSubmit={ask} className="ai-form">
          <label className="ai-label">
            Your email
            <input className="sc-input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          {error && <div className="sc-error">{error}</div>}
          <button type="submit" className="sc-btn-primary" disabled={sending}>{sending ? "Sending…" : "Send me a new link →"}</button>
        </form>
      )}
      <p className="ai-foot">
        Already set your password? <Link href="/auth/signin" className="sc-link">Sign in</Link>
      </p>
    </>
  );
}

const styles = `
  .ai-root { min-height: 100vh; background:
    radial-gradient(900px 500px at 12% -10%, rgba(74,158,255,0.22), transparent 60%),
    radial-gradient(800px 500px at 100% 0%, rgba(45,127,224,0.14), transparent 60%), #f5f9ff; }
  .ai-wrap { max-width: 480px; margin: 0 auto; padding: 56px 20px 48px; }
  .ai-brand { display: flex; align-items: center; justify-content: center; gap: 10px; text-decoration: none; margin-bottom: 26px; }
  .ai-mark { width: 42px; height: 42px; border-radius: 13px; display: flex; align-items: center; justify-content: center;
    background: linear-gradient(135deg, #4a9eff 0%, #2d7fe0 100%); box-shadow: 0 8px 20px rgba(45,127,224,0.3); }
  .ai-word { font-size: 22px; font-weight: 800; letter-spacing: -0.5px; color: #16243a; }
  .ai-card { background: rgba(255,255,255,0.96); border: 1px solid rgba(122,178,255,0.22); border-radius: 24px;
    padding: 32px 30px; box-shadow: 0 24px 60px rgba(22,36,58,0.08), 0 2px 6px rgba(22,36,58,0.04); }
  .ai-center { text-align: center; padding: 18px 0 6px; }
  .ai-spinner { width: 34px; height: 34px; margin: 0 auto 16px; border-radius: 50%; border: 3px solid rgba(74,158,255,0.2); border-top-color: #2d7fe0; animation: ai-spin 0.8s linear infinite; }
  @keyframes ai-spin { to { transform: rotate(360deg); } }
  .ai-chip { display: inline-block; font-size: 12px; font-weight: 700; letter-spacing: 1.2px; text-transform: uppercase; color: #2d7fe0;
    background: rgba(74,158,255,0.1); padding: 6px 11px; border-radius: 999px; margin-bottom: 18px; }
  .ai-steps { list-style: none; display: flex; gap: 6px; margin: 0 0 22px; padding: 0; }
  .ai-steps li { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 6px; position: relative; text-align: center; }
  .ai-steps li:not(:last-child)::after { content: ""; position: absolute; top: 13px; left: calc(50% + 18px); right: calc(-50% + 18px); height: 2px; background: rgba(122,178,255,0.25); border-radius: 2px; }
  .ai-steps li.done:not(:last-child)::after { background: #34c77b; }
  .ai-steps .dot { width: 28px; height: 28px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 800;
    color: #8a97ab; background: white; border: 2px solid rgba(122,178,255,0.3); }
  .ai-steps li.done .dot { color: white; background: #34c77b; border-color: #34c77b; }
  .ai-steps li.now .dot { color: white; background: #2d7fe0; border-color: #2d7fe0; box-shadow: 0 0 0 5px rgba(45,127,224,0.14); }
  .ai-steps .lbl { font-size: 12px; font-weight: 600; color: #8a97ab; line-height: 1.25; }
  .ai-steps li.now .lbl { color: #16243a; }
  .ai-title { font-size: 29px; font-weight: 800; letter-spacing: -0.9px; line-height: 1.15; margin: 0 0 10px; color: #16243a; }
  .ai-sub { font-size: 16px; color: #5a6b82; margin: 0 0 24px; line-height: 1.55; overflow-wrap: anywhere; }
  .ai-form { display: flex; flex-direction: column; gap: 16px; }
  .ai-label { display: flex; flex-direction: column; gap: 7px; font-size: 14px; font-weight: 700; color: #3a4a62; }
  .ai-pw { position: relative; display: block; }
  .ai-pw .sc-input { padding-right: 70px; }
  .ai-eye { position: absolute; right: 8px; top: 50%; transform: translateY(-50%); border: none; background: rgba(74,158,255,0.1); color: #2d7fe0;
    font: inherit; font-size: 13px; font-weight: 700; padding: 7px 10px; border-radius: 9px; cursor: pointer; }
  .ai-checks { list-style: none; margin: -2px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 13.5px; color: #8a97ab; font-weight: 600; }
  .ai-checks li.ok { color: #1a8a4f; }
  .ai-go { width: 100%; padding-top: 15px; padding-bottom: 15px; font-size: 16px; }
  .ai-link-btn { background: none; border: none; color: #2d7fe0; font: inherit; font-weight: 700; cursor: pointer; padding: 6px; }
  .ai-done { text-align: center; }
  .ai-tick { width: 72px; height: 72px; margin: 4px auto 18px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
    background: linear-gradient(135deg, #3fd68a 0%, #1fae66 100%); box-shadow: 0 12px 28px rgba(31,174,102,0.3); animation: ai-pop 0.45s cubic-bezier(.2,1.4,.4,1) both; }
  @keyframes ai-pop { from { transform: scale(0.4); opacity: 0; } to { transform: scale(1); opacity: 1; } }
  .ai-next { list-style: none; margin: 0 0 24px; padding: 0; text-align: left; display: flex; flex-direction: column; gap: 10px; }
  .ai-next li { display: flex; gap: 12px; align-items: flex-start; background: #f5f9ff; border: 1px solid rgba(122,178,255,0.2); border-radius: 15px; padding: 13px 14px; }
  .ai-next .num { flex-shrink: 0; width: 26px; height: 26px; border-radius: 8px; display: flex; align-items: center; justify-content: center;
    font-size: 13px; font-weight: 800; color: white; background: linear-gradient(135deg, #4a9eff 0%, #2d7fe0 100%); }
  .ai-next strong { display: block; font-size: 15px; color: #16243a; margin-bottom: 2px; }
  .ai-next p { margin: 0; font-size: 14px; color: #5a6b82; line-height: 1.45; overflow-wrap: anywhere; }
  .ai-warn { width: 56px; height: 56px; border-radius: 50%; display: flex; align-items: center; justify-content: center; margin-bottom: 16px;
    font-size: 28px; font-weight: 800; color: #a86a0c; background: rgba(244,185,66,0.18); }
  .ai-foot { margin: 22px 0 0; font-size: 14px; color: #8a97ab; text-align: center; }
  .ai-help { text-align: center; font-size: 13.5px; color: #8a97ab; margin-top: 22px; }
  .ai-help a { color: #2d7fe0; font-weight: 600; text-decoration: none; overflow-wrap: anywhere; }
  @media (max-width: 480px) {
    .ai-wrap { padding-top: 32px; }
    .ai-card { padding: 26px 20px; border-radius: 22px; }
    .ai-title { font-size: 26px; }
  }
`;
