"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { authFetch } from "@/lib/api-client";
import { isAdminEmail } from "@/lib/admin";
import { SCRAMBLE_THEME } from "@/lib/scramble-theme";
import { clientServices, AdminClient } from "@/lib/client-status";
import ClientDashboardView, { DashboardMetrics, PREVIEW_BAR_STYLES } from "@/components/dashboard/ClientDashboardView";
import type { ReportLink } from "@/components/dashboard/ClientTabs";
import { toWorkItems, WorkItem } from "@/lib/client-activity";
import { LatestReportSummary, ReportListItem, toLatest } from "@/lib/reports/types";
import type { ClientSetupSite } from "@/lib/client-setup";

/**
 * Admin only: the client's dashboard exactly as they see it when they log in
 * (same component, same data, published updates only). Nothing here changes
 * anything for the client.
 */
export default function ViewAsClientPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [authorized, setAuthorized] = useState(false);
  const [client, setClient] = useState<AdminClient | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [reports, setReports] = useState<ReportLink[] | null>(null);
  const [latestReport, setLatestReport] = useState<LatestReportSummary | null | undefined>(undefined);
  const [activity, setActivity] = useState<WorkItem[] | null>(null);
  const [site, setSite] = useState<ClientSetupSite | null | undefined>(undefined);

  useEffect(() => {
    authClient.auth.getUser().then(({ data }) => {
      if (isAdminEmail(data.user?.email)) setAuthorized(true);
      else router.replace(`/admin-login?next=${encodeURIComponent(window.location.pathname)}`);
    });
  }, [router]);

  useEffect(() => {
    if (!authorized) return;
    authFetch(`/api/admin/clients/${id}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => setClient(d.client))
      .catch(() => setNotFound(true));
    authFetch(`/api/admin/clients/${id}/metrics`)
      .then((r) => (r.ok ? r.json() : {}))
      .then(setMetrics)
      .catch(() => setMetrics({}));
    // Published reports only, as the client sees them; the newest fills the Overview tab
    authFetch(`/api/admin/clients/${id}/reports`)
      .then((r) => (r.ok ? r.json() : { reports: [] }))
      .then(async (d: { reports: (ReportListItem & { headline?: string | null })[] }) => {
        const published = d.reports.filter((r) => r.status === "published" && r.published_at);
        setReports(published.map((r) => ({ id: r.id, month: r.month, published_at: r.published_at as string, headline: r.headline ?? null })));
        if (!published.length) return setLatestReport(null);
        const full = await authFetch(`/api/admin/clients/${id}/reports/${published[0].id}`).then((r) => (r.ok ? r.json() : null));
        setLatestReport(full?.report ? toLatest(full.report) : null);
      })
      .catch(() => {
        setReports([]);
        setLatestReport(null);
      });
    // Same rule as the client's own page: finished work only, as plain sentences
    authFetch(`/api/admin/clients/${id}/notes`)
      .then((r) => (r.ok ? r.json() : { notes: [] }))
      .then((d: { notes: { id: string; created_at: string; area: string | null; content: string }[] }) => setActivity(toWorkItems(d.notes)))
      .catch(() => setActivity([]));

    // Only the platform and status, as the client's own page gets them
    authFetch(`/api/admin/clients/${id}/site-connection`)
      .then((r) => (r.ok ? r.json() : { connection: null }))
      .then((d: { connection: ClientSetupSite | null }) => setSite(d.connection ? { platform: d.connection.platform, mode: d.connection.mode } : null))
      .catch(() => setSite(null));
  }, [authorized, id]);

  if (!authorized || (!client && !notFound)) {
    return (
      <div className="sc-root" style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100vh" }}>
        <style>{SCRAMBLE_THEME}</style>
        <p style={{ color: "#5a6b82" }}>Loading…</p>
      </div>
    );
  }
  if (notFound || !client) {
    return (
      <div className="sc-root" style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100vh", flexDirection: "column", gap: 12 }}>
        <style>{SCRAMBLE_THEME}</style>
        <p style={{ color: "#5a6b82" }}>This client couldn&apos;t be found.</p>
        <Link href="/admin" className="sc-link">← Back to all clients</Link>
      </div>
    );
  }

  return (
    <ClientDashboardView
      preview
      companyName={client.company_name}
      services={clientServices(client)}
      metrics={metrics}
      reports={reports}
      latestReport={latestReport}
      activity={activity}
      site={site}
      reportHref={(reportId) => `/admin/clients/${id}/reports/${reportId}`}
      nav={
        <nav className="sc-nav">
          <style>{PREVIEW_BAR_STYLES}</style>
          <div className="sc-nav-inner">
            <div className="pv-bar">
              <span className="pv-note">
                Viewing as {client.company_name}: this is exactly what they see when they log in. Only you can see this.
              </span>
              <Link href={`/admin/clients/${id}`} className="sc-link pv-back">← Back to {client.company_name}</Link>
            </div>
          </div>
        </nav>
      }
    />
  );
}
