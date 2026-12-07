import type { ReportTrend } from "@/lib/reports/types";

// A small single-series growth chart for the monthly report: area + 2px line,
// recessive grid, the latest value labelled, and an optional "Our work began"
// marker. Plain SVG so it prints into the PDF exactly as shown. Each point has a
// hover tooltip (SVG <title>) on screen.

const W = 520;
const H = 190;
const PAD = { top: 22, right: 46, bottom: 26, left: 40 };
const BLUE = "#2d7fe0";

const short = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** A round number just above the largest value, so the grid reads cleanly */
function niceMax(v: number) {
  if (v <= 0) return 1;
  const mag = 10 ** Math.floor(Math.log10(v));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * mag >= v) ?? 10;
  return step * mag;
}

export default function TrendChart({
  trend,
  /** "week" points are labelled "w/c 3 Nov"; "point" by their end date */
  pointLabel = "week",
}: {
  trend: ReportTrend;
  pointLabel?: "week" | "point";
}) {
  const pts = trend.points;
  if (pts.length < 2) return null;
  const max = niceMax(Math.max(...pts.map((p) => p.value)));
  const iw = W - PAD.left - PAD.right;
  const ih = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (i / (pts.length - 1)) * iw;
  const y = (v: number) => PAD.top + ih - (v / max) * ih;
  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const area = `${line} L${x(pts.length - 1).toFixed(1)},${y(0)} L${x(0).toFixed(1)},${y(0)} Z`;
  const fmt = (v: number) => Math.round(v).toLocaleString("en-GB");
  const tip = (p: (typeof pts)[number]) => `${pointLabel === "week" ? `Week of ${short(p.start)}` : short(p.end)}: ${fmt(p.value)}`;

  // Where our work began, if it falls inside the chart
  let began: number | null = null;
  if (trend.workBegan) {
    const i = pts.findIndex((p) => p.end >= (trend.workBegan as string));
    if (i > 0) began = x(i);
  }
  const xTicks = pts.length > 4 ? [0, Math.floor((pts.length - 1) / 2), pts.length - 1] : pts.map((_, i) => i);
  const last = pts[pts.length - 1];

  return (
    <figure className="tc">
      <figcaption className="tc-title">{trend.label}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${trend.label}: ${pts.map(tip).join("; ")}`} className="tc-svg">
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(max * f)} y2={y(max * f)} className="tc-grid" />
            <text x={PAD.left - 8} y={y(max * f) + 4} textAnchor="end" className="tc-axis">{fmt(max * f)}</text>
          </g>
        ))}
        {began !== null && (
          <g>
            <line x1={began} x2={began} y1={PAD.top - 6} y2={y(0)} className="tc-began" />
            {/* Label on whichever side has room */}
            <text x={began > W / 2 ? began - 5 : began + 5} y={PAD.top - 8} textAnchor={began > W / 2 ? "end" : "start"} className="tc-axis">Our work began</text>
          </g>
        )}
        <path d={area} fill={BLUE} opacity={0.12} />
        <path d={line} fill="none" stroke={BLUE} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {pts.map((p, i) => (
          <g key={p.end}>
            {/* Hit target bigger than the mark */}
            <circle cx={x(i)} cy={y(p.value)} r={10} fill="transparent">
              <title>{tip(p)}</title>
            </circle>
            {i === pts.length - 1 && <circle cx={x(i)} cy={y(p.value)} r={4} fill={BLUE} stroke="white" strokeWidth={2} pointerEvents="none" />}
          </g>
        ))}
        <text x={x(pts.length - 1) + 8} y={y(last.value) + 4} className="tc-value">{fmt(last.value)}</text>
        {xTicks.map((i) => (
          <text key={i} x={x(i)} y={H - 6} textAnchor={i === 0 ? "start" : i === pts.length - 1 ? "end" : "middle"} className="tc-axis">
            {pointLabel === "week" ? short(pts[i].start) : short(pts[i].end)}
          </text>
        ))}
      </svg>
    </figure>
  );
}

export const TREND_STYLES = `
  .tc { margin: 0; border: 1px solid rgba(122,178,255,0.3); border-radius: 14px; padding: 14px 14px 8px; break-inside: avoid; page-break-inside: avoid; }
  .tc-title { font-size: 13px; font-weight: 700; color: #5a6b82; margin-bottom: 4px; }
  .tc-svg { width: 100%; height: auto; display: block; overflow: visible; }
  .tc-grid { stroke: #e3eaf4; stroke-width: 1; }
  .tc-began { stroke: #8a97ab; stroke-width: 1; stroke-dasharray: 3 3; }
  .tc-axis { font-size: 11px; fill: #8a97ab; font-family: inherit; }
  .tc-value { font-size: 13px; font-weight: 800; fill: #16243a; font-family: inherit; }
`;
