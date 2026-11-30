// Job names and help text for the Agent lab. Pure data, safe to import in client components.

export type TaskType = "meta_titles" | "meta_descriptions" | "alt_text";

export const TASK_INFO: Record<TaskType, { label: string; help: string }> = {
  meta_titles: { label: "Page titles", help: "Writes better titles for pages whose title is missing, too long, too short or duplicated." },
  meta_descriptions: { label: "Meta descriptions", help: "Writes descriptions for pages where one is missing, too long or duplicated." },
  alt_text: { label: "Image alt text", help: "Looks at images that have no alt text and writes a short description for each." },
};
