"use client";

import { useEffect } from "react";
import Link from "next/link";
import { SCRAMBLE_THEME } from "@/lib/scramble-theme";
import { monthLabel, ReportContent, ReportData } from "@/lib/reports/types";
import ReportDocument from "@/components/reports/ReportDocument";

/** A full-page monthly report with Back and Download PDF. The PDF is the browser's print-to-PDF. */
export default function ReportPage({
  companyName,
  data,
  content,
  backHref,
  backLabel,
  banner,
}: {
  companyName: string;
  data: ReportData;
  content: ReportContent;
  backHref: string;
  backLabel: string;
  /** Shown above the report on screen only, e.g. "Draft: the client can't see this yet" */
  banner?: React.ReactNode;
}) {
  // The PDF's file name comes from the page title
  useEffect(() => {
    const before = document.title;
    document.title = `${companyName} – ${monthLabel(data.month)} report`;
    return () => {
      document.title = before;
    };
  }, [companyName, data.month]);

  return (
    <div className="sc-root rp-root">
      <style>{SCRAMBLE_THEME}</style>
      <style>{PAGE_STYLES}</style>
      <div className="rp-bar no-print">
        <Link href={backHref} className="sc-link">← {backLabel}</Link>
        <button type="button" className="rp-pdf" onClick={() => window.print()}>Download PDF</button>
      </div>
      {banner && <div className="rp-banner no-print">{banner}</div>}
      <div className="rp-wrap">
        <ReportDocument companyName={companyName} data={data} content={content} />
      </div>
      <p className="rp-hint no-print">To save as a PDF, choose “Save as PDF” as the printer.</p>
    </div>
  );
}

export function ReportMessage({ text, backHref, backLabel }: { text: string; backHref: string; backLabel: string }) {
  return (
    <div className="sc-root" style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100vh", flexDirection: "column", gap: 12 }}>
      <style>{SCRAMBLE_THEME}</style>
      <p style={{ color: "#5a6b82" }}>{text}</p>
      {backHref && <Link href={backHref} className="sc-link">← {backLabel}</Link>}
    </div>
  );
}

const PAGE_STYLES = `
  .rp-root { min-height: 100vh; padding: 24px 16px 48px; }
  .rp-bar { max-width: 880px; margin: 0 auto 16px; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .rp-pdf { padding: 10px 18px; border-radius: 999px; border: none; background: #2d7fe0; color: white; font-family: inherit; font-size: 14px; font-weight: 700; cursor: pointer; }
  .rp-pdf:hover { background: #2470c9; }
  .rp-banner { max-width: 880px; margin: 0 auto 16px; padding: 12px 16px; border-radius: 12px; background: #fff7e6; border: 1px solid #f5c26b; color: #7a4b00; font-size: 14px; font-weight: 600; }
  .rp-wrap { max-width: 880px; margin: 0 auto; }
  .rp-hint { max-width: 880px; margin: 14px auto 0; text-align: center; font-size: 13px; color: #8a97ab; }
  @media print { .rp-root { padding: 0; min-height: 0; } }
`;
