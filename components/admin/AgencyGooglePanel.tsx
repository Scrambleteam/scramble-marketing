"use client";

import { useEffect, useState } from "react";
import { authFetch } from "@/lib/api-client";

export interface AgencyStatus {
  agencyEmail: string;
  connected: boolean;
  email: string | null;
  connectedBy: string | null;
  updatedAt: string | null;
  ads: { developerToken: boolean; managerAccount: boolean };
}

const ERROR_MESSAGES: Record<string, string> = {
  access_denied: "Google sign-in was cancelled.",
  invalid_state: "The connection request expired or didn't start from this page. Please try again.",
  wrong_account: "That isn't the agency Google account. Sign in with the account clients have added.",
  no_refresh_token: "Google didn't return a long-lived token. Please try again.",
  token_exchange_failed: "Google rejected the sign-in. Check the OAuth client settings in Google Cloud.",
};

function readOAuthResult(): { kind: "success" | "error"; text: string } | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  if (params.get("google") === "connected") {
    return { kind: "success", text: "Agency Google account connected." };
  }
  const code = params.get("google_error");
  if (!code) return null;
  const account = params.get("account");
  return {
    kind: "error",
    text: (ERROR_MESSAGES[code] || `Google connection failed (${code}).`) + (account ? ` You signed in as ${account}.` : ""),
  };
}

/**
 * Connect / reconnect / disconnect the single agency Google account.
 * Shows any result passed back from the OAuth callback in the URL.
 */
export default function AgencyGooglePanel({
  status,
  onChange,
}: {
  status: AgencyStatus | null;
  onChange: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [adsTest, setAdsTest] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [kwText, setKwText] = useState("van servicing\nwet belt replacement\nvan mot");
  const [kwBusy, setKwBusy] = useState(false);
  const [kwTest, setKwTest] = useState<{
    ok: boolean;
    message: string;
    accountUsed?: string;
    results?: { keyword: string; monthlySearches: number | null; competition: string | null; lowBidGbp: number | null; highBidGbp: number | null }[];
  } | null>(null);
  // Rendered only client-side (after the admin check), so reading the
  // OAuth result from the URL during the first render is safe.
  const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(readOAuthResult);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has("google") || params.has("google_error")) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  const connect = async () => {
    setBusy(true);
    setMessage(null);
    const res = await authFetch("/api/auth/google/initiate", { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.authUrl) {
      window.location.href = data.authUrl;
    } else {
      setMessage({ kind: "error", text: data.error || "Could not start the Google connection." });
      setBusy(false);
    }
  };

  const testDirectAds = async () => {
    setTesting(true);
    setAdsTest(null);
    const res = await authFetch("/api/admin/google/test-ads", { method: "POST" });
    const data = await res.json().catch(() => null);
    setAdsTest(res.ok && data ? data : { ok: false, message: "The test couldn't run. Try again." });
    setTesting(false);
  };

  const testKeywords = async () => {
    setKwBusy(true);
    setKwTest(null);
    const keywords = kwText.split("\n").map((k) => k.trim()).filter(Boolean);
    const res = await authFetch("/api/admin/google/test-keywords", { method: "POST", body: JSON.stringify({ keywords }) });
    const data = await res.json().catch(() => null);
    setKwTest(res.ok && data ? data : { ok: false, message: "The test couldn't run. Try again." });
    setKwBusy(false);
  };

  const disconnect = async () => {
    if (!confirm("Disconnect the agency Google account? Every client dashboard will stop showing Google data until you reconnect.")) return;
    setBusy(true);
    const res = await authFetch("/api/auth/google/disconnect", { method: "POST" });
    setBusy(false);
    if (!res.ok) setMessage({ kind: "error", text: "Could not disconnect. Please try again." });
    onChange();
  };

  return (
    <div className="agency-panel">
      <div className="agency-panel-main">
        <div>
          <h2 className="agency-panel-title">Agency Google account</h2>
          {status?.connected ? (
            <p className="agency-panel-text">
              <span className="admin-status connected"><span className="admin-status-dot" /> Connected</span>{" "}
              as <strong>{status.email}</strong>
              {status.connectedBy && <> · by {status.connectedBy}</>}
            </p>
          ) : (
            <p className="agency-panel-text">
              Not connected. Sign in as <strong>{status?.agencyEmail ?? "the agency account"}</strong> so
              client dashboards can show data from the accounts clients have shared with you.
            </p>
          )}
        </div>
        <div className="agency-panel-actions">
          <button onClick={connect} disabled={busy || !status} className="agency-btn-primary">
            {busy ? "…" : status?.connected ? "Reconnect" : "Connect Google"}
          </button>
          {status?.connected && (
            <button onClick={disconnect} disabled={busy} className="agency-btn-ghost">
              Disconnect
            </button>
          )}
        </div>
      </div>

      {status && !status.ads.managerAccount && (
        <p className="agency-panel-note">
          Google Ads: no manager account set (GOOGLE_ADS_LOGIN_CUSTOMER_ID), so only Ads accounts the agency email was added to directly will appear.
        </p>
      )}

      {status?.connected && (
        <div style={{ marginTop: 14 }}>
          <button onClick={testDirectAds} disabled={testing} className="agency-btn-ghost" style={{ color: "#2d7fe0", borderColor: "rgba(45,127,224,0.3)" }}>
            {testing ? "Testing…" : "Test Google Ads connection"}
          </button>
          {adsTest && (
            <div className={adsTest.ok ? "sc-success" : "sc-error"} style={{ marginTop: 10 }}>
              {adsTest.message}
            </div>
          )}
        </div>
      )}

      {status?.connected && (
        <div style={{ marginTop: 18 }}>
          <p className="agency-panel-text" style={{ marginBottom: 8 }}>
            <strong>Keyword data test</strong> (UK search volumes from Google Keyword Planner, one search per line, up to 20)
          </p>
          <textarea
            value={kwText}
            onChange={(e) => setKwText(e.target.value)}
            rows={4}
            style={{ width: "100%", maxWidth: 420, padding: 10, borderRadius: 10, border: "1px solid rgba(122,178,255,0.35)", fontSize: 14 }}
          />
          <div style={{ marginTop: 8 }}>
            <button onClick={testKeywords} disabled={kwBusy} className="agency-btn-ghost" style={{ color: "#2d7fe0", borderColor: "rgba(45,127,224,0.3)" }}>
              {kwBusy ? "Asking Google…" : "Test keyword data"}
            </button>
          </div>
          {kwTest && (
            <div className={kwTest.ok ? "sc-success" : "sc-error"} style={{ marginTop: 10 }}>
              {kwTest.message}
              {kwTest.accountUsed && <> (asked through account {kwTest.accountUsed})</>}
              {kwTest.results && kwTest.results.length > 0 && (
                <table style={{ marginTop: 8, fontSize: 13, borderCollapse: "collapse" }}>
                  <thead>
                    <tr><th align="left" style={{ paddingRight: 16 }}>Search</th><th align="right" style={{ paddingRight: 16 }}>Monthly (UK)</th><th align="left" style={{ paddingRight: 16 }}>Competition</th><th align="left">Top-of-page bid</th></tr>
                  </thead>
                  <tbody>
                    {kwTest.results.map((r) => (
                      <tr key={r.keyword}>
                        <td style={{ paddingRight: 16 }}>{r.keyword}</td>
                        <td align="right" style={{ paddingRight: 16 }}>{r.monthlySearches === null ? "no figure" : r.monthlySearches.toLocaleString("en-GB")}</td>
                        <td style={{ paddingRight: 16 }}>{r.competition ?? "–"}</td>
                        <td>{r.lowBidGbp !== null && r.highBidGbp !== null ? `£${r.lowBidGbp.toFixed(2)} – £${r.highBidGbp.toFixed(2)}` : "–"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      )}

      {message && (
        <div className={message.kind === "success" ? "sc-success" : "sc-error"} style={{ marginTop: 14 }}>
          {message.text}
        </div>
      )}
    </div>
  );
}

export const AGENCY_PANEL_STYLES = `
  .agency-panel {
    background: rgba(255,255,255,0.92); border: 1px solid rgba(122, 178, 255, 0.2);
    border-radius: 20px; padding: 24px 26px; margin-bottom: 36px;
    box-shadow: 0 10px 30px rgba(45, 127, 224, 0.07);
  }
  .agency-panel-main { display: flex; align-items: center; justify-content: space-between; gap: 20px; flex-wrap: wrap; }
  .agency-panel-title { font-size: 18px; font-weight: 700; color: #16243a; margin-bottom: 6px; }
  .agency-panel-text { font-size: 14px; color: #5a6b82; line-height: 1.5; max-width: 620px; }
  .agency-panel-note { margin-top: 14px; font-size: 13px; color: #a86a0c; background: rgba(244,185,66,0.12); padding: 10px 14px; border-radius: 10px; }
  .agency-panel-actions { display: flex; gap: 10px; }
  .agency-btn-primary {
    padding: 11px 20px; border-radius: 12px; border: none; cursor: pointer; font-family: inherit;
    font-size: 14px; font-weight: 700; color: white;
    background: linear-gradient(135deg, #4a9eff 0%, #2d7fe0 100%);
    box-shadow: 0 6px 16px rgba(74, 158, 255, 0.3);
  }
  .agency-btn-primary:disabled, .agency-btn-ghost:disabled { opacity: 0.6; cursor: default; }
  .agency-btn-ghost {
    padding: 11px 18px; border-radius: 12px; cursor: pointer; font-family: inherit;
    font-size: 14px; font-weight: 600; color: #c0392b;
    background: white; border: 1px solid rgba(192, 57, 43, 0.25);
  }
`;
