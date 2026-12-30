"use client";

// Accept an invite (or a set-password link): confirm the link, set a password,
// then go to the right place: clients → portal, cold callers → caller app,
// admins → hub. Expired or used links get a clear message and a way to ask
// for a new one.
import { useEffect, useState } from "react";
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
let checked: Promise<{ user: User | null; problem: string | null }> | null = null;
const confirmLinkOnce = () => (checked ??= confirmLink());

async function confirmLink(): Promise<{ user: User | null; problem: string | null }> {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const query = new URLSearchParams(window.location.search);
  // Take the tokens out of the address bar straight away
  window.history.replaceState(null, "", window.location.pathname);

  const errorCode = hash.get("error_code") || query.get("error_code") || hash.get("error") || query.get("error");
  if (errorCode) return { user: null, problem: errorCode };

  const accessToken = hash.get("access_token");
  if (accessToken) {
    const { data, error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: hash.get("refresh_token") || "" });
    return error || !data.user ? { user: null, problem: "invalid" } : { user: data.user, problem: null };
  }

  // Email templates that link with {{ .TokenHash }} instead of {{ .ConfirmationURL }}
  const tokenHash = query.get("token_hash");
  const type = query.get("type") as OtpType | null;
  if (tokenHash && type && OTP_TYPES.includes(type)) {
    const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    return error || !data.user ? { user: null, problem: "invalid" } : { user: data.user, problem: null };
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
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    confirmLinkOnce().then(({ user, problem }) => {
      if (!live) return;
      setUser(user);
      setProblem(problem);
      setView(user ? "set" : "expired");
    });
    return () => {
      live = false;
    };
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (password.length < 8) return setError("Use at least 8 characters.");
    if (password !== confirm) return setError("The two passwords don't match.");
    setSaving(true);
    const { data, error: err } = await supabase.auth.updateUser({ password });
    setSaving(false);
    if (err) {
      setError(/same/i.test(err.message) ? "That's your current password. Choose a new one, or continue without changing it." : err.message);
      return;
    }
    setView("done");
    const u = data.user ?? user;
    setTimeout(() => router.replace(homeForRole(u?.app_metadata?.role, isAdminEmail(u?.email))), 1200);
  };

  const skip = () => router.replace(homeForRole(user?.app_metadata?.role, isAdminEmail(user?.email)));
  const isCaller = user?.app_metadata?.role === "caller";

  return (
    <div className="sc-root">
      <style>{SCRAMBLE_THEME}</style>
      <style>{styles}</style>
      <nav className="sc-nav">
        <div className="sc-nav-inner">
          <Link href="/landing" className="sc-logo">
            <div className="sc-logo-mark">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
                <path d="M13 2L4.5 12.5H11L9 22L18.5 10.5H12L13 2Z" fill="white" />
              </svg>
            </div>
            <span className="sc-logo-text">Scramble</span>
          </Link>
        </div>
      </nav>

      <div className="ai-wrap">
        <div className="sc-card ai-card">
          {view === "checking" && <p className="ai-sub" style={{ textAlign: "center" }}>Checking your link…</p>}

          {view === "set" && (
            <>
              <h1 className="ai-title">Welcome to Scramble</h1>
              <p className="ai-sub">
                Choose a password for <strong>{user?.email}</strong>. You’ll use it to sign in to {isCaller ? "the caller app" : "your Scramble portal"}.
              </p>
              <form onSubmit={save} className="ai-form">
                <label className="sc-label">
                  Password
                  <input className="sc-input" type="password" autoComplete="new-password" placeholder="At least 8 characters" value={password} onChange={(e) => setPassword(e.target.value)} required />
                </label>
                <label className="sc-label">
                  Confirm password
                  <input className="sc-input" type="password" autoComplete="new-password" placeholder="Type it again" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
                </label>
                {error && <div className="sc-error">{error}</div>}
                <button type="submit" className="sc-btn-primary" disabled={saving}>{saving ? "Saving…" : "Set password and continue →"}</button>
                {error.startsWith("That's your current password") && (
                  <button type="button" className="ai-link-btn" onClick={skip}>Continue without changing it</button>
                )}
              </form>
            </>
          )}

          {view === "done" && (
            <div style={{ textAlign: "center" }}>
              <div style={{ fontSize: 44, marginBottom: 12 }}>✅</div>
              <h1 className="ai-title">You’re all set</h1>
              <p className="ai-sub">Taking you in…</p>
            </div>
          )}

          {view === "expired" && <ExpiredLink problem={problem} />}
        </div>
      </div>
    </div>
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
      <div style={{ fontSize: 40, marginBottom: 12 }}>⚠️</div>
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
          <label className="sc-label">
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
  .ai-wrap { max-width: 460px; margin: 0 auto; padding: 150px 24px 80px; }
  .ai-card { padding: 36px; }
  .ai-title { font-size: 30px; font-weight: 800; letter-spacing: -1px; margin-bottom: 8px; color: #16243a; }
  .ai-sub { font-size: 16px; color: #5a6b82; margin-bottom: 26px; line-height: 1.5; overflow-wrap: anywhere; }
  .ai-form { display: flex; flex-direction: column; gap: 18px; }
  .ai-form .sc-label { display: flex; flex-direction: column; gap: 6px; }
  .ai-link-btn { background: none; border: none; color: #2d7fe0; font: inherit; font-weight: 600; cursor: pointer; }
  .ai-foot { margin-top: 22px; font-size: 14px; color: #8a97ab; text-align: center; }
  @media (max-width: 480px) { .ai-wrap { padding-top: 120px; } .ai-card { padding: 26px 22px; } }
`;
