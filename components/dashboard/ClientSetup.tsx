"use client";

import { useState } from "react";
import { AGENCY_GOOGLE_EMAIL, AGENCY_PROFILE_EMAIL } from "@/lib/admin";
import { GOOGLE_ACCESS_STEPS } from "@/lib/agency-access";
import { websiteAccessSteps } from "@/lib/site-connection";
import type { SetupStep } from "@/lib/client-setup";
import type { ClientSetupSite } from "@/lib/client-setup";
import MetaShareSteps from "@/components/dashboard/MetaShareSteps";

/**
 * "Get set up" checklist on the client dashboard: every account the client
 * needs to give Scramble access to, with the steps for each. Google and Meta
 * tick themselves off once the team has linked them; the website ticks off
 * when the team records a working login. Once everything is done the list
 * folds away into a small "Setup instructions" link at the bottom.
 */
export default function ClientSetup({
  steps,
  site,
  compact,
}: {
  steps: SetupStep[];
  site: ClientSetupSite | null;
  /** All done: show as a closed panel the client can reopen */
  compact: boolean;
}) {
  const tracked = steps.filter((s) => s.done !== null);
  const doneCount = tracked.filter((s) => s.done).length;

  const body = (
    <div className="setup-list">
      {steps.map((step, i) => (
        <details key={step.key} className={`setup-step${step.done ? " is-done" : ""}`} open={!compact && step.done === false}>
          <summary>
            <span className="setup-mark" aria-hidden>{step.done ? "✓" : i + 1}</span>
            <span className="setup-head">
              <span className="setup-title">{step.title}</span>
              <span className="setup-why">{step.why}</span>
            </span>
            <span className={`setup-pill ${step.done ? "on" : step.done === null ? "ask" : "off"}`}>
              {step.done ? "Connected" : step.done === null ? "Tell us when done" : "To do"}
            </span>
          </summary>
          <div className="setup-body">
            <StepBody step={step} site={site} />
          </div>
        </details>
      ))}
      <p className="setup-foot">🔒 You stay in control. You can remove our access at any time from each account&apos;s settings.</p>
    </div>
  );

  if (compact) {
    return (
      <details className="setup-card setup-compact">
        <summary className="setup-compact-sum">Setup instructions <span>All connected ✓</span></summary>
        {body}
      </details>
    );
  }

  return (
    <section className="setup-card" aria-labelledby="setup-title">
      <div className="setup-top">
        <div>
          <h2 id="setup-title" className="setup-h">Get set up</h2>
          <p className="setup-sub">Give the Scramble team access to the accounts below so we can measure your results and start the work.</p>
        </div>
        <div className="setup-progress" aria-label={`${doneCount} of ${tracked.length} connected`}>
          <span className="setup-count">{doneCount} of {tracked.length} connected</span>
          <span className="setup-bar"><span style={{ width: `${tracked.length ? (doneCount / tracked.length) * 100 : 0}%` }} /></span>
        </div>
      </div>
      {body}
    </section>
  );
}

function StepBody({ step, site }: { step: SetupStep; site: ClientSetupSite | null }) {
  switch (step.key) {
    case "search_console":
    case "analytics":
    case "ads":
      return (
        <>
          <CopyEmail email={AGENCY_GOOGLE_EMAIL} label="Our Google account" />
          <p className="setup-text">{GOOGLE_ACCESS_STEPS[step.key]?.steps}</p>
          {step.key === "analytics" && <p className="setup-note">If your website has more than one Analytics property, add us to each one or tell us which is the main one.</p>}
        </>
      );
    case "meta_ads":
      return <MetaShareSteps />;
    case "website": {
      const platform = site?.platform ?? "unknown";
      return (
        <>
          {platform !== "scramble_hosted" && <CopyEmail email={AGENCY_GOOGLE_EMAIL} label="Our login email" />}
          <ol className="setup-ol">
            {websiteAccessSteps(platform, AGENCY_GOOGLE_EMAIL).map((s) => <li key={s}>{s}</li>)}
          </ol>
        </>
      );
    }
    case "business_profile":
      return (
        <>
          <CopyEmail email={AGENCY_PROFILE_EMAIL} label="Add this address" />
          <ol className="setup-ol">
            <li>Open your profile on Google (search your business name while signed in, or go to business.google.com).</li>
            <li>Go to Menu (⋮) → Business Profile settings → Managers → Add.</li>
            <li>Add {AGENCY_PROFILE_EMAIL} as a Manager (not Owner), then let us know.</li>
          </ol>
        </>
      );
  }
}

function CopyEmail({ email, label }: { email: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(email);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard blocked; the address is visible to copy by hand
    }
  };
  return (
    <div className="setup-email">
      <span className="setup-email-label">{label}</span>
      <code>{email}</code>
      <button type="button" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
    </div>
  );
}

export const CLIENT_SETUP_STYLES = `
  .setup-card { background: white; border: 1px solid rgba(122,178,255,.22); border-radius: 22px; padding: 26px 28px; margin-bottom: 28px; box-shadow: 0 12px 34px rgba(45,127,224,.07); }
  .setup-top { display: flex; justify-content: space-between; align-items: flex-end; gap: 18px; flex-wrap: wrap; margin-bottom: 18px; }
  .setup-h { font-size: 22px; font-weight: 800; color: #16243a; margin: 0 0 4px; }
  .setup-sub { font-size: 14px; color: #5a6b82; line-height: 1.55; margin: 0; max-width: 560px; }
  .setup-progress { display: flex; flex-direction: column; gap: 6px; min-width: 190px; }
  .setup-count { font-size: 13px; font-weight: 700; color: #2d7fe0; }
  .setup-bar { height: 6px; border-radius: 99px; background: rgba(74,158,255,.14); overflow: hidden; }
  .setup-bar span { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, #4a9eff, #34c77b); transition: width .4s; }
  .setup-list { display: flex; flex-direction: column; gap: 10px; }
  .setup-step { border: 1px solid rgba(122,178,255,.2); border-radius: 16px; background: rgba(74,158,255,.03); }
  .setup-step.is-done { background: rgba(52,199,123,.04); border-color: rgba(52,199,123,.22); }
  .setup-step > summary { display: flex; align-items: center; gap: 14px; padding: 14px 16px; cursor: pointer; list-style: none; }
  .setup-step > summary::-webkit-details-marker { display: none; }
  .setup-mark { flex-shrink: 0; width: 30px; height: 30px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 14px; font-weight: 800; color: #2d7fe0; background: rgba(74,158,255,.12); }
  .is-done .setup-mark { color: white; background: linear-gradient(135deg, #34c77b, #1a8a4f); }
  .setup-head { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .setup-title { font-size: 15px; font-weight: 700; color: #16243a; }
  .setup-why { font-size: 13px; color: #7a889c; }
  .setup-pill { flex-shrink: 0; font-size: 12px; font-weight: 700; padding: 4px 11px; border-radius: 99px; }
  .setup-pill.on { color: #1a8a4f; background: rgba(52,199,123,.12); }
  .setup-pill.off { color: #b26a00; background: rgba(244,185,66,.18); }
  .setup-pill.ask { color: #4a5a72; background: rgba(74,90,114,.08); }
  .setup-body { padding: 0 16px 16px 60px; font-size: 14px; color: #4a5a72; line-height: 1.6; }
  .setup-text { margin: 10px 0 0; }
  .setup-note { margin: 8px 0 0; font-size: 13px; color: #7a889c; }
  .setup-ol { margin: 10px 0 0 18px; padding: 0; }
  .setup-ol li { margin-bottom: 6px; }
  .setup-email { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px 12px; border-radius: 12px; background: rgba(74,158,255,.08); }
  .setup-email-label { font-size: 12px; font-weight: 700; color: #7a889c; text-transform: uppercase; letter-spacing: .6px; }
  .setup-email code { font-size: 14px; font-weight: 700; color: #16243a; overflow-wrap: anywhere; flex: 1; min-width: 0; }
  .setup-email button { flex-shrink: 0; padding: 6px 12px; border-radius: 8px; border: none; cursor: pointer; font-family: inherit; font-size: 13px; font-weight: 700; color: #2d7fe0; background: white; }
  .setup-foot { font-size: 13px; color: #7a889c; margin: 6px 2px 0; }
  .setup-compact { padding: 0; margin: 32px 0 0; }
  .setup-compact-sum { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 16px 22px; cursor: pointer; font-size: 15px; font-weight: 700; color: #16243a; list-style: none; }
  .setup-compact-sum::-webkit-details-marker { display: none; }
  .setup-compact-sum span { font-size: 13px; color: #1a8a4f; }
  .setup-compact[open] { padding-bottom: 22px; }
  .setup-compact[open] .setup-list { padding: 0 22px; }
  @media (max-width: 600px) {
    .setup-card { padding: 20px 16px; }
    .setup-body { padding-left: 16px; }
    .setup-step > summary { flex-wrap: wrap; gap: 6px 14px; padding: 14px; }
    .setup-head { flex: 1 1 calc(100% - 44px); }
    .setup-pill { margin-left: 44px; }
    .setup-email { flex-direction: column; align-items: flex-start; gap: 4px; }
    .setup-email code { font-size: 13px; flex: none; width: 100%; }
    .setup-email button { margin-top: 4px; }
    .setup-compact { padding: 0; }
  }
`;
