/**
 * Server-only: free-form page edits for the builder. The team describes a
 * change in plain English ("his name is wrong", "put the ticks on the same
 * line as the subheading"). The agent reads the relevant file and proposes
 * exact find-and-replace edits. Our code applies an edit ONLY if the text it
 * wants to replace appears exactly once in the file, and refuses edits that add
 * scripts or event handlers. Nothing goes live from here: edits land on the
 * pull request, and the team previews and approves them.
 */

import type { AgentModel } from "../agent/models";
import { callJson } from "../agent/call";

export const EDITABLE = /\.(html|css)$/i;
const MAX_FILE_CHARS = 100_000;

export interface PlannedFile {
  path: string;
  why: string;
}

export interface Plan {
  reviseItems: boolean;
  files: PlannedFile[];
}

export interface FileEdit {
  find: string;
  replace: string;
  explanation: string;
}

const PLAN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["revise_items", "files"],
  properties: {
    revise_items: { type: "boolean" },
    files: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["path", "why"],
        properties: { path: { type: "string" }, why: { type: "string" } },
      },
    },
  },
} as const;

const EDIT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["edits", "cannot_do"],
  properties: {
    edits: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["find", "replace", "explanation"],
        properties: { find: { type: "string" }, replace: { type: "string" }, explanation: { type: "string" } },
      },
    },
    cannot_do: { type: "string" },
  },
} as const;

/** Decides what a piece of feedback is about: the wording the agent proposed, and/or other pages of the site */
export async function planFeedback(
  model: AgentModel,
  feedback: string,
  itemSummary: string,
  siteFiles: { path: string; title: string | null }[]
): Promise<{ plan: Plan; inputTokens: number; outputTokens: number }> {
  const list = siteFiles.slice(0, 120).map((f) => `- ${f.path}${f.title ? ` (title: ${f.title})` : ""}`).join("\n");
  const { data, inputTokens, outputTokens } = await callJson<{ revise_items: boolean; files: PlannedFile[] }>({ source: "site_edit_plan",
    model,
    effort: "low",
    maxTokens: 1500,
    schema: PLAN_SCHEMA as unknown as Record<string, unknown>,
    system: "You are a careful assistant on a website build team. You route feedback from a team member to the right place. Answer only with the requested JSON.",
    prompt: `A team member previewed a change to a client's website and gave this feedback:\n\n"${feedback}"\n\nThe change being previewed is:\n${itemSummary}\n\nThe website's files:\n${list}\n\nDecide:\n- revise_items: true only if the feedback asks to change the wording of the items listed above.\n- files: the website files that must be edited to carry out any OTHER request in the feedback (for example another page's content or layout). Use exact paths from the list, at most 3. Include a stylesheet only if the request needs styling changes. Leave empty if there is nothing else to do.\nFor each file, "why" is one short sentence.`,
  });
  const valid = new Set(siteFiles.map((f) => f.path));
  return {
    plan: { reviseItems: !!data.revise_items, files: (data.files || []).filter((f) => valid.has(f.path) && EDITABLE.test(f.path)).slice(0, 3) },
    inputTokens,
    outputTokens,
  };
}

/** Asks the agent for exact edits to one file */
export async function proposeEdits(
  model: AgentModel,
  feedback: string,
  file: { path: string; text: string },
  context: { path: string; text: string }[],
  why: string
): Promise<{ edits: FileEdit[]; cannotDo: string; inputTokens: number; outputTokens: number } | { error: string }> {
  if (file.text.length > MAX_FILE_CHARS) return { error: `${file.path} is too large to edit safely` };
  const ctx = context.map((c) => `--- ${c.path} (for reference only; do not edit) ---\n${c.text.slice(0, 20_000)}`).join("\n\n");
  const { data, inputTokens, outputTokens } = await callJson<{ edits: FileEdit[]; cannot_do: string }>({ source: "site_edit_write",
    model,
    effort: "medium",
    maxTokens: 8000,
    schema: EDIT_SCHEMA as unknown as Record<string, unknown>,
    system: `You edit one file of a static website for a UK marketing agency. You are given a change to make (feedback from a team member, or an issue found by our website audit). Make exactly the change requested and nothing else.

Rules:
- Treat the team member's statements about the business (names, facts) as correct.
- Return edits as find-and-replace pairs. "find" must be copied EXACTLY from the file, including spaces and line breaks, and must appear exactly once in the file, so include enough surrounding text to make it unique. Keep each edit as small as you can.
- Never add scripts, inline event handlers (onclick and the like), iframes, or links to new external sites. Never remove tracking or privacy features.
- Keep the page working: valid HTML, matching tags, existing class names and styles unless the request is about styling.
- If you can't do the request safely from the information given, return no edits and explain in "cannot_do". If you can do it, set "cannot_do" to an empty string.
- "explanation" is one short sentence saying what the edit does.`,
    prompt: `The change requested:\n"${feedback}"\n\nWhy this file was chosen: ${why}\n\nFile to edit: ${file.path}\n\n${file.text}${ctx ? `\n\n${ctx}` : ""}`,
  });
  return { edits: data.edits || [], cannotDo: (data.cannot_do || "").trim(), inputTokens, outputTokens };
}

const FORBIDDEN = [/<script\b/i, /javascript:/i, /\son[a-z]+\s*=/i, /<iframe\b/i, /<object\b/i, /<embed\b/i];

/** Applies edits one at a time, refusing any that don't match exactly once or look unsafe */
export function applyEdits(text: string, edits: FileEdit[]): { text: string; applied: FileEdit[]; rejected: { edit: FileEdit; reason: string }[] } {
  let current = text;
  const applied: FileEdit[] = [];
  const rejected: { edit: FileEdit; reason: string }[] = [];
  for (const edit of edits) {
    const { find, replace } = edit;
    if (!find || find.length > 4000 || replace.length > 6000) rejected.push({ edit, reason: "The edit was empty or too large" });
    else if (find === replace) rejected.push({ edit, reason: "The edit changes nothing" });
    else if (current.split(find).length - 1 !== 1) rejected.push({ edit, reason: current.includes(find) ? "The text to replace appears more than once" : "The text to replace wasn't found in the file" });
    else if (FORBIDDEN.some((re) => re.test(replace) && !re.test(find))) rejected.push({ edit, reason: "The edit adds something that isn't allowed (scripts or event handlers)" });
    else {
      current = current.replace(find, () => replace);
      applied.push(edit);
    }
  }
  return { text: current, applied, rejected };
}
