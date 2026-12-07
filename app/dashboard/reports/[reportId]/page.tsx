"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { authFetch } from "@/lib/api-client";
import type { PublicReport } from "@/lib/reports/types";
import ReportPage, { ReportMessage } from "@/components/reports/ReportPage";

/** The signed-in client's published monthly report, with a PDF download */
export default function ClientReportPage() {
  const { reportId } = useParams<{ reportId: string }>();
  const router = useRouter();
  const [state, setState] = useState<{ report: PublicReport; companyName: string } | "missing" | null>(null);

  useEffect(() => {
    (async () => {
      const { data } = await authClient.auth.getUser();
      if (!data.user?.email) {
        router.push("/auth/signin");
        return;
      }
      const res = await authFetch(`/api/dashboard/reports/${reportId}`);
      setState(res.ok ? await res.json() : "missing");
    })().catch(() => setState("missing"));
  }, [reportId, router]);

  if (state === null) return <ReportMessage text="Loading your report…" backHref="" backLabel="" />;
  if (state === "missing") return <ReportMessage text="This report couldn't be found." backHref="/dashboard" backLabel="Back to your dashboard" />;
  return (
    <ReportPage
      companyName={state.companyName}
      data={state.report.data}
      content={state.report.content}
      backHref="/dashboard"
      backLabel="Back to your dashboard"
    />
  );
}
