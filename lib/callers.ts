/**
 * Server-only helpers for the cold callers section.
 * INTERNAL: nothing here is ever shown on client portals or reports.
 */

import { ACCEPT_INVITE_URL } from "./invite-links";
import { NextRequest } from "next/server";
import { createAdminSupabaseClient } from "./supabase";
import { getRequestUser, isCallerUser } from "./api-auth";
import { listBusyTimes } from "./google-calendar";
import { TEAM_MEMBERS } from "./workspace";

export const COMMISSION_PENCE = 10000;
export const ATTRIBUTION_DAYS = 90;
export const SLOT_MINUTES = 15; // discovery call length
const STEP_MINUTES = 30; // a 15-minute gap after each call
const LEAD_MINUTES = 120; // earliest bookable slot from now
export const BOOKING_DAYS = 10; // how far ahead callers can book
const TZ = "Europe/London";

export type Outcome = "no_answer" | "not_interested" | "booked" | "callback" | "dnc";

export interface CallerRow {
  id: string;
  name: string;
  email: string;
  status: "invited" | "active" | "disabled";
}

/** Where invite and set-password emails send callers */
/** Caller invites and set-password emails land on the shared accept-invite page, which then opens the caller app */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function callerRedirect(_request?: NextRequest): string {
  return ACCEPT_INVITE_URL;
}

/** The signed-in caller, or null. Admins and clients are never callers. */
export async function getCallerUser(request: NextRequest): Promise<CallerRow | null> {
  const user = await getRequestUser(request);
  if (!user || !isCallerUser(user)) return null;
  const { data } = await createAdminSupabaseClient()
    .from("callers")
    .select("id, name, email, status")
    .eq("id", user.id)
    .maybeSingle();
  if (!data || data.status === "disabled") return null;
  return data as CallerRow;
}

// ─── London time ────────────────────────────────────────────────────────────

const partsFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  weekday: "short",
});

function londonParts(ms: number) {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return {
    y: Number(p.year),
    m: Number(p.month),
    d: Number(p.day),
    h: Number(p.hour),
    mi: Number(p.minute),
    s: Number(p.second),
    weekday: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.weekday) + 1, // ISO 1-7
  };
}

function offsetMs(ms: number) {
  const p = londonParts(ms);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000;
}

/** London wall-clock date + time → UTC epoch ms (handles BST) */
export function londonToUtc(y: number, m: number, d: number, h: number, mi: number): number {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let t = guess - offsetMs(guess);
  const again = guess - offsetMs(t);
  if (again !== t) t = again;
  return t;
}

/** YYYY-MM-DD of an instant in London */
export function londonDate(ms: number): string {
  const p = londonParts(ms);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

/** HH:MM of an instant in London */
export function londonTime(ms: number): string {
  const p = londonParts(ms);
  return `${String(p.h).padStart(2, "0")}:${String(p.mi).padStart(2, "0")}`;
}

/** Start of today in London, as UTC ms */
export function londonMidnight(ms = Date.now()): number {
  const p = londonParts(ms);
  return londonToUtc(p.y, p.m, p.d, 0, 0);
}

// ─── Free slots (scrubbed: times and a first name only) ─────────────────────

export interface Slot {
  owner: string;
  start: string; // ISO
  end: string;
}

interface WindowRow {
  owner: string;
  weekday: number;
  start_time: string; // HH:MM:SS
  end_time: string;
}

/**
 * Open discovery-call slots for the next BOOKING_DAYS days: inside each
 * person's windows, minus existing bookings and anything busy on the team
 * calendar. Never returns event details.
 */
export async function freeSlots(opts: { owner?: string; now?: number } = {}): Promise<Slot[]> {
  const now = opts.now ?? Date.now();
  const supabase = createAdminSupabaseClient();
  const { data: windows } = await supabase.from("discovery_windows").select("owner, weekday, start_time, end_time");
  const wins = ((windows ?? []) as WindowRow[]).filter((w) => !opts.owner || w.owner === opts.owner);
  if (!wins.length) return [];

  const from = now + LEAD_MINUTES * 60_000;
  const until = now + BOOKING_DAYS * 86_400_000;

  const { data: booked } = await supabase
    .from("discovery_bookings")
    .select("owner, slot_start, slot_end")
    .eq("status", "booked")
    .gte("slot_end", new Date(now).toISOString())
    .lte("slot_start", new Date(until).toISOString());
  const busy = await listBusyTimes(new Date(now), new Date(until), TEAM_MEMBERS);

  const taken = (owner: string, s: number, e: number) =>
    (booked ?? []).some((b) => b.owner === owner && Date.parse(b.slot_start) < e && Date.parse(b.slot_end) > s) ||
    busy.some((b) => (b.owner === null || b.owner === owner) && b.start < e && b.end > s);

  const slots: Slot[] = [];
  const start = londonParts(now);
  for (let i = 0; i <= BOOKING_DAYS; i++) {
    // Walk London calendar days (noon avoids DST edges)
    const dayMs = londonToUtc(start.y, start.m, start.d, 12, 0) + i * 86_400_000;
    const day = londonParts(dayMs);
    for (const w of wins.filter((x) => x.weekday === day.weekday)) {
      const [sh, sm] = w.start_time.split(":").map(Number);
      const [eh, em] = w.end_time.split(":").map(Number);
      const winEnd = londonToUtc(day.y, day.m, day.d, eh, em);
      for (let s = londonToUtc(day.y, day.m, day.d, sh, sm); s + SLOT_MINUTES * 60_000 <= winEnd; s += STEP_MINUTES * 60_000) {
        const e = s + SLOT_MINUTES * 60_000;
        if (s < from || s > until || taken(w.owner, s, e)) continue;
        slots.push({ owner: w.owner, start: new Date(s).toISOString(), end: new Date(e).toISOString() });
      }
    }
  }
  slots.sort((a, b) => a.start.localeCompare(b.start) || a.owner.localeCompare(b.owner));
  return slots;
}

// ─── Import helpers ─────────────────────────────────────────────────────────

/** UK phone → digits in 0xxxxxxxxxx form, or null */
export function normalisePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let d = raw.replace(/\(0\)/g, "").replace(/[^\d+]/g, "");
  if (d.startsWith("+44")) d = "0" + d.slice(3);
  else if (d.startsWith("0044")) d = "0" + d.slice(4);
  else if (d.startsWith("44") && d.length === 12) d = "0" + d.slice(2);
  d = d.replace(/\D/g, "");
  return d.length >= 10 && d.length <= 11 ? d : null;
}

/** Website → bare lower-case host, or null */
export function normaliseDomain(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    return host.includes(".") ? host : null;
  } catch {
    return null;
  }
}

/** Minimal RFC 4180 CSV parser (quoted fields, commas and newlines inside quotes) */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((f) => f.trim())) rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim())) rows.push(row);
  return rows;
}

/**
 * Accepted CSV headings (case, spaces, underscores and hyphens don't matter).
 * Covers the 21-column Client Scout export plus the optional tier / TPS / CTPS
 * columns and the older short headings (Business, Score, Hook, TPS...).
 */
export const CSV_COLUMNS: Record<string, string[]> = {
  business_name: ["business name", "business", "company", "name"],
  contact_name: ["contact name", "contact", "owner name", "owner"],
  town: ["town", "area", "town/area", "location", "city"],
  category: ["category", "trade", "sector"],
  website: ["website", "url", "site", "web"],
  google_profile_url: ["google profile url", "google profile", "gbp url", "google business profile"],
  phone: ["phone", "phone number", "telephone", "tel", "number"],
  email: ["email", "email address"],
  address: ["address"],
  legal_form: ["legal form"],
  pecr_flag: ["pecr flag", "pecr"],
  score: ["score total", "score", "client scout score", "scout score"],
  score_seo: ["score seo"],
  score_content: ["score content"],
  score_outreach: ["score outreach"],
  score_ads: ["score ads"],
  tier: ["tier", "rating"],
  fit_reason: ["fit reason"],
  evidence_notes: ["evidence notes", "evidence"],
  date_checked: ["date checked"],
  hook: ["hook", "observation", "note", "notes", "reason"],
  tps_status: ["tps status"],
  ctps_status: ["ctps status"],
  tps_checked_at: ["tps checked at", "tps checked", "screened at", "tps ctps checked at"],
  tps: ["tps", "tps/ctps", "tps ctps"], // older single column: applies to both registers
};

const normHeader = (h: string) => h.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");

export function mapHeaders(header: string[]): Record<string, number> {
  const norm = header.map(normHeader);
  const out: Record<string, number> = {};
  for (const [key, names] of Object.entries(CSV_COLUMNS)) {
    const idx = norm.findIndex((h) => names.includes(h));
    if (idx >= 0) out[key] = idx;
  }
  return out;
}

/** A/B/C from a tier column ("A", "Tier A", "a - priority") */
export function tierFrom(raw: string | undefined): "A" | "B" | "C" | null {
  const m = (raw ?? "").trim().toUpperCase().match(/^(?:TIER\s*)?([ABC])\b/);
  return m ? (m[1] as "A" | "B" | "C") : null;
}

/** A date/time from the CSV, or null. Accepts ISO and UK dd/mm/yyyy */
export function dateFrom(raw: string | undefined): string | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  const uk = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const t = uk ? Date.UTC(+uk[3], +uk[2] - 1, +uk[1], 12) : Date.parse(v);
  return Number.isFinite(t) && t <= Date.now() + 86_400_000 ? new Date(t).toISOString() : null;
}

/** "clear" / "listed" / "unchecked" from a TPS column value */
export function tpsFrom(raw: string | undefined): "clear" | "listed" | "unchecked" {
  const v = (raw ?? "").trim().toLowerCase();
  if (!v) return "unchecked";
  if (/^(listed|yes|y|true|registered|on tps|on ctps|tps|ctps)$/.test(v)) return "listed";
  if (/^(clear|no|n|false|not listed|checked|ok|pass)$/.test(v)) return "clear";
  return "unchecked";
}
