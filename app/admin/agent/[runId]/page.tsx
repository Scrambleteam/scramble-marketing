"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { authFetch } from "@/lib/api-client";
import AdminShell from "@/components/admin/AdminShell";
import { AGENCY_PANEL_STYLES } from "@/components/admin/AgencyGooglePanel";
import TeamMemberPicker, { useTeamMember } from "@/components/admin/TeamMemberPicker";
import RunDetail, { LAB_STYLES } from "@/components/admin/agent/RunDetail";
import { Run, Verdict } from "@/components/admin/agent/run-types";
import { RUN_LABELS } from "@/lib/agent/task-info";

// INTERNAL: one agent job: review, prepare, preview, give feedback, approve. Team only.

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
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const res = await authFetch(`/api/admin/agent/runs/${runId}`);
    if (!res.ok) return setNotFound(true);
    const d = await res.json();
    setRun(d.run);
    const conns = await authFetch("/api/admin/site-connections").then((r) => (r.ok ? r.json() : { byClient: {} })).catch(() => ({ byClient: {} }));
    setCanApply(conns.byClient?.[d.run.scramble_user_id]?.mode === "connected");
  }, [runId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load the job on mount
    load();
  }, [load]);

  const grade = async (id: string, verdict: Verdict | null, note?: string) => {
    if (!member) return setError("Choose who you are first.");
    setError("");
    const res = await authFetch(`/api/admin/agent/runs/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ by: member, verdict, note }),
    });
    if (!res.ok) return setError("Couldn't save the verdict.");
    await load();
  };

  return (
    <>
      <style>{AGENCY_PANEL_STYLES}</style>
      <style>{LAB_STYLES}</style>

      <Link href="/admin/agent" className="sc-link ws-back">← All jobs</Link>
      <div style={{ margin: "8px 0 20px" }}>
        <div className="sc-eyebrow-admin">Agent job</div>
        <h1 className="admin-title">{run ? RUN_LABELS[run.task_type] ?? "Job" : "Job"}</h1>
      </div>

      <div className="ws-panel" style={{ marginBottom: 16 }}>
        <TeamMemberPicker member={member} onChange={setMember} />
        {error && <div className="sc-error" style={{ marginTop: 10 }}>{error}</div>}
      </div>

      {notFound ? (
        <div className="sc-error">This job couldn&apos;t be found.</div>
      ) : !run ? (
        <p className="ws-help">Loading…</p>
      ) : (
        <RunDetail run={run} onGrade={grade} canApply={canApply} member={member} onChanged={load} />
      )}
    </>
  );
}
