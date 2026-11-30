// Job names and help text for the Agent lab. Pure data, safe to import in client components.

export type TaskType = "meta_titles" | "meta_descriptions" | "alt_text";

export const TASK_INFO: Record<TaskType, { label: string; help: string }> = {
  meta_titles: { label: "Page titles", help: "Writes better titles for pages whose title is missing, too long, too short or duplicated." },
  meta_descriptions: { label: "Meta descriptions", help: "Writes descriptions for pages where one is missing, too long or duplicated." },
  alt_text: { label: "Image alt text", help: "Looks at images that have no alt text and writes a short description for each." },
};

/** Names for every kind of run shown in the Agent lab, including the ones started from an inbox suggestion */
export const RUN_LABELS: Record<string, string> = {
  ...Object.fromEntries(Object.entries(TASK_INFO).map(([k, v]) => [k, v.label])),
  suggestion_fix: "Fix from inbox suggestion",
};

/** Which audit findings the specialised jobs already handle; everything else becomes a 'suggestion_fix' */
export const FINDING_TO_JOB: Record<string, TaskType> = {
  title_missing: "meta_titles",
  title_duplicate: "meta_titles",
  title_length: "meta_titles",
  meta_missing: "meta_descriptions",
  meta_duplicate: "meta_descriptions",
  meta_long: "meta_descriptions",
  images_no_alt: "alt_text",
};
