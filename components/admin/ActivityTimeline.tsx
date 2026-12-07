"use client";

import { useEffect, useState } from "react";
import { authFetch } from "@/lib/api-client";
import { ACTIVITY_AREAS, ActivityArea, ClientNote, NOTE_TYPES, NoteType } from "@/lib/workspace";
import TeamMemberPicker, { TeamMember } from "./TeamMemberPicker";

const ADDABLE: NoteType[] = ["note", "action", "alert"];

type Filter = "all" | "notes" | ActivityArea;
const FILTERS: [Filter, string][] = [
  ["all", "Everything"],
  ["notes", "Team notes"],
  ...(Object.keys(ACTIVITY_AREAS) as ActivityArea[]).map((k) => [k, ACTIVITY_AREAS[k]] as [Filter, string]),
];

/**
 * Add notes and see the client's history, newest first: the team's notes plus
 * every update from the SEO, Keywords, Backlinks and Audit tabs.
 */
export default function ActivityTimeline({
  clientId,
  member,
  onMemberChange,
}: {
  clientId: string;
  member: TeamMember | null;
  onMemberChange: (m: TeamMember) => void;
}) {
  const [notes, setNotes] = useState<ClientNote[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [type, setType] = useState<NoteType>("note");
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const changeFilter = (f: Filter) => {
    if (f === filter) return;
    setNotes(null);
    setLoadError(false);
    setFilter(f);
  };

  useEffect(() => {
    authFetch(`/api/admin/clients/${clientId}/notes${filter === "all" ? "" : `?area=${filter}`}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => setNotes(d.notes))
      .catch(() => {
        setLoadError(true);
        setNotes([]);
      });
  }, [clientId, filter]);

  const add = async () => {
    if (!member) {
      setError("Choose who you are first.");
      return;
    }
    if (!content.trim()) return;
    setSaving(true);
    setError("");
    const res = await authFetch(`/api/admin/clients/${clientId}/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type, content, author: member }),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) {
      setError(data.error || "Could not add the note.");
      return;
    }
    if (filter === "all" || filter === "notes") setNotes((n) => [data.note, ...(n || [])]);
    else changeFilter("all");
    setContent("");
    setType("note");
  };

  return (
    <div className="act">
      <div className="ws-panel">
        <div className="act-types">
          {ADDABLE.map((t) => (
            <button key={t} type="button" className={`act-type ${type === t ? "on" : ""}`} onClick={() => setType(t)}>
              {NOTE_TYPES[t]}
            </button>
          ))}
        </div>
        <textarea
          className="sc-input act-input"
          rows={3}
          placeholder={
            type === "action" ? "What did you do? e.g. Launched new search campaign" :
            type === "alert" ? "What needs watching? e.g. Traffic down 20% this week" :
            "Add a note about this client"
          }
          value={content}
          onChange={(e) => setContent(e.target.value)}
        />
        <div className="wsf-actions" style={{ position: "static", padding: 0, background: "none" }}>
          <TeamMemberPicker member={member} onChange={onMemberChange} />
          <button onClick={add} disabled={saving || !content.trim()} className="agency-btn-primary">
            {saving ? "Adding…" : "Add"}
          </button>
          {error && <span className="prop-error">{error}</span>}
        </div>
      </div>

      <div className="act-filters" role="group" aria-label="Show">
        {FILTERS.map(([key, label]) => (
          <button key={key} type="button" className={`act-filter ${filter === key ? "on" : ""}`} aria-pressed={filter === key} onClick={() => changeFilter(key)}>
            {label}
          </button>
        ))}
      </div>

      {notes === null ? (
        <p className="ws-help">Loading activity…</p>
      ) : loadError ? (
        <div className="sc-error">Couldn&apos;t load activity. Refresh to try again.</div>
      ) : notes.length === 0 ? (
        <p className="ws-help">
          {filter === "all"
            ? "No activity yet. Notes, saved briefs, Google account changes and every update from SEO, Keywords, Backlinks and Audit appear here."
            : filter === "notes"
            ? "No team notes yet."
            : `No ${ACTIVITY_AREAS[filter]} updates yet.`}
        </p>
      ) : (
        <ol className="act-list">
          {notes.map((n) => (
            <li key={n.id} className={`act-item ${n.type} ${n.area ?? ""}`}>
              <div className="act-meta">
                {n.area ? (
                  <span className={`act-tag area ${n.area}`}>{ACTIVITY_AREAS[n.area]}</span>
                ) : (
                  <span className={`act-tag ${n.type}`}>{NOTE_TYPES[n.type]}</span>
                )}
                <span>{n.author}</span>
                <span>·</span>
                <time dateTime={n.created_at}>
                  {new Date(n.created_at).toLocaleString("en-GB", {
                    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
                  })}
                </time>
              </div>
              <p className="act-content">{n.content}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export const ACTIVITY_STYLES = `
  .act { display: flex; flex-direction: column; gap: 20px; }
  .act-types { display: flex; gap: 6px; flex-wrap: wrap; }
  .act-type {
    padding: 6px 12px; border-radius: 9px; border: 1px solid rgba(122, 178, 255, 0.3); cursor: pointer;
    background: white; color: #4a5a72; font-family: inherit; font-size: 13px; font-weight: 600;
  }
  .act-type.on { background: rgba(74, 158, 255, 0.12); border-color: #4a9eff; color: #2d7fe0; }
  .act-input { resize: vertical; line-height: 1.5; }
  .act-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
  .act-item {
    background: rgba(255,255,255,0.94); border: 1px solid rgba(122, 178, 255, 0.16);
    border-left: 4px solid #9fc7f5; border-radius: 14px; padding: 14px 16px;
  }
  .act-item.action { border-left-color: #34c77b; }
  .act-item.alert { border-left-color: #f4b942; }
  .act-item.system { border-left-color: #c3cddb; background: rgba(255,255,255,0.7); }
  .act-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 13px; color: #8a97ab; margin-bottom: 6px; }
  .act-tag { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; padding: 2px 8px; border-radius: 6px; }
  .act-tag.note { color: #2d7fe0; background: rgba(74, 158, 255, 0.12); }
  .act-tag.action { color: #1a8a4f; background: rgba(52, 199, 123, 0.12); }
  .act-tag.alert { color: #a86a0c; background: rgba(244, 185, 66, 0.16); }
  .act-tag.system { color: #5a6b82; background: rgba(122, 178, 255, 0.12); }
  .act-filters { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: -8px; }
  .act-filter {
    padding: 5px 12px; border-radius: 999px; border: 1px solid rgba(122, 178, 255, 0.3); cursor: pointer;
    background: white; color: #5a6b82; font-family: inherit; font-size: 13px; font-weight: 600;
  }
  .act-filter.on { background: #16243a; border-color: #16243a; color: white; }
  .act-tag.area.seo { color: #2d7fe0; background: rgba(74, 158, 255, 0.12); }
  .act-tag.area.keywords { color: #6a3fb0; background: #efe6fb; }
  .act-tag.area.backlinks { color: #17653a; background: #ddf3e6; }
  .act-tag.area.audit { color: #a86a0c; background: rgba(244, 185, 66, 0.16); }
  .act-item.system.seo { border-left-color: #4a9eff; }
  .act-item.system.keywords { border-left-color: #9a6ad6; }
  .act-item.system.backlinks { border-left-color: #34c77b; }
  .act-item.system.audit { border-left-color: #f4b942; }
  .act-content { font-size: 15px; color: #16243a; line-height: 1.55; white-space: pre-wrap; word-break: break-word; }
`;
