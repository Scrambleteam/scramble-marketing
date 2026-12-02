"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { authFetch } from "@/lib/api-client";
import AdminShell from "@/components/admin/AdminShell";
import { AGENCY_PANEL_STYLES } from "@/components/admin/AgencyGooglePanel";
import TeamMemberPicker, { useTeamMember } from "@/components/admin/TeamMemberPicker";
import RunDetail, { LAB_STYLES } from "@/components/admin/agent/RunDetail";
import { Run, nameOf } from "@/components/admin/agent/run-types";
import { RUN_LABELS } from "@/lib/agent/task-info";

// INTERNAL: one agent job, one step at a time. Team only.

export default function JobPage() {
  return (
    <AdminShell>
      <Job />
    </AdminShell>
  );
}

function Job() {
  const { runId } = useParams<{ runId: string }>();
  const { member, setMember } = useTeamMember();
  const [run, setRun] = useState<Run | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [canApply, setCanApply] = useState(false);

  const load = useCallback(async () => {
    const res = await authFetch(`/api/admin/agent/runs/${runId}`).catch(() => null);
    if (!res) return;
    if (res.status === 404) return setNotFound(true);
    if (!res.ok) return;
    const d = await res.json();
    setRun(d.run);
  }, [runId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load the job on mount
    load();
  }, [load]);

  // Whether the client's site is connected decides if the agent can make the change itself
  const clientId = run?.scramble_user_id;
  useEffect(() => {
    if (!clientId) return;
    authFetch("/api/admin/site-connections")
      .then((r) => (r.ok ? r.json() : { byClient: {} }))
      .then((c) => setCanApply(c.byClient?.[clientId]?.mode === "connected"))
      .catch(() => {});
  }, [clientId]);

  return (
    <>
      <style>{AGENCY_PANEL_STYLES}</style>
      <style>{LAB_STYLES}</style>
      <style>{`
        .job-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; margin: 8px 0 22px; }
        .job-head .team-picker { margin: 0; }
      `}</style>

      <Link href="/admin/agent" className="sc-link ws-back">← All jobs</Link>
      <div className="job-head">
        <div>
          <div className="sc-eyebrow-admin">{run ? nameOf(run) : "Agent job"}</div>
          <h1 className="admin-title">{run ? RUN_LABELS[run.task_type] ?? "Job" : "Job"}</h1>
        </div>
        <TeamMemberPicker member={member} onChange={setMember} />
      </div>

      {notFound ? (
        <div className="sc-error">This job couldn&apos;t be found.</div>
      ) : !run ? (
        <p className="ws-help">Loading…</p>
      ) : (
        <RunDetail run={run} canApply={canApply} member={member} onChanged={load} />
      )}
    </>
  );
}
