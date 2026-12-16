"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { authFetch } from "@/lib/api-client";
import { isAdminEmail } from "@/lib/admin";
import type { ReportContent, ReportData } from "@/lib/reports/types";
import ReportPage, { ReportMessage } from "@/components/reports/ReportPage";

interface AdminReport {
  id: string;
  status: "draft" | "published";
  data: ReportData;
  content: ReportContent;
}

/** Admin only: a client's monthly report exactly as the client sees it, drafts included */
export default function AdminReportPage() {
  const { id, reportId } = useParams<{ id: string; reportId: string }>();
  const router = useRouter();
  const [state, setState] = useState<{ report: AdminReport; companyName: string } | "missing" | null>(null);

  useEffect(() => {
    (async () => {
      const { data } = await authClient.auth.getUser();
      if (!isAdminEmail(data.user?.email)) {
        router.replace(`/admin-login?next=${encodeURIComponent(window.location.pathname)}`);
        return;
      }
      const res = await authFetch(`/api/admin/clients/${id}/reports/${reportId}`);
      setState(res.ok ? await res.json() : "missing");
    })().catch(() => setState("missing"));
  }, [id, reportId, router]);

  const back = `/admin/clients/${id}?tab=reports`;
  if (state === null) return <ReportMessage text="Loading…" backHref="" backLabel="" />;
  if (state === "missing") return <ReportMessage text="This report couldn't be found." backHref={back} backLabel="Back to reports" />;
  return (
    <ReportPage
      companyName={state.companyName}
      data={state.report.data}
      content={state.report.content}
      backHref={back}
      backLabel="Back to reports"
      banner={state.report.status === "draft" ? "Draft: the client can't see this yet. Publish it from the Reports tab." : undefined}
    />
  );
}
