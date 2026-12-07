/**
 * Server-only: a small GitHub client for the sites Scramble builds and hosts.
 * Uses ONE fine-grained token (GITHUB_AGENT_TOKEN in Vercel) limited to the
 * client repositories, with permission to read files and open pull requests.
 * The main branch is protected, so the token can only propose changes.
 * The token is never logged or returned.
 */

const API = "https://api.github.com";

export class GithubError extends Error {
  constructor(public readonly code: "not_configured" | "api_error", message: string, public readonly status?: number) {
    super(message);
    this.name = "GithubError";
  }
}

export interface Repo {
  owner: string;
  name: string;
  full: string;
}

export function parseRepo(input: string | null | undefined): Repo | null {
  const m = /^([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100})$/.exec((input || "").trim());
  return m ? { owner: m[1], name: m[2], full: `${m[1]}/${m[2]}` } : null;
}

export function githubConfigured(): boolean {
  return !!process.env.GITHUB_AGENT_TOKEN?.trim();
}

async function gh<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = process.env.GITHUB_AGENT_TOKEN?.trim();
  if (!token) throw new GithubError("not_configured", "GITHUB_AGENT_TOKEN is not set in Vercel");
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "scramble-agent",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
    },
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const hint = res.status === 401 ? " (the token was rejected or has expired)" : res.status === 403 ? " (the token lacks permission)" : res.status === 404 ? " (not found, or the token can't see this repository)" : "";
    throw new GithubError("api_error", `GitHub ${res.status}${hint}${body?.message ? `: ${String(body.message).slice(0, 200)}` : ""}`, res.status);
  }
  return res.json() as Promise<T>;
}

const enc = (path: string) => path.split("/").map(encodeURIComponent).join("/");

export async function getRepoInfo(repo: Repo) {
  const r = await gh<{ full_name: string; private: boolean; default_branch: string; permissions?: { push?: boolean; pull?: boolean; admin?: boolean } }>(`/repos/${repo.full}`);
  return { fullName: r.full_name, isPrivate: r.private, defaultBranch: r.default_branch, canPush: !!r.permissions?.push, canAdmin: !!r.permissions?.admin };
}

export async function getBranch(repo: Repo, branch: string) {
  const b = await gh<{ commit: { sha: string }; protected: boolean }>(`/repos/${repo.full}/branches/${enc(branch)}`);
  return { sha: b.commit.sha, protected: b.protected };
}

/** Paths of all .html files on a branch */
export async function listHtmlFiles(repo: Repo, branch: string): Promise<string[]> {
  const t = await gh<{ tree: { path: string; type: string }[]; truncated?: boolean }>(`/repos/${repo.full}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
  return t.tree.filter((e) => e.type === "blob" && /\.html$/i.test(e.path) && !e.path.startsWith("node_modules/")).map((e) => e.path);
}

/** Paths of the files the builder is allowed to edit: .html and .css (never scripts or config) */
export async function listEditableFiles(repo: Repo, branch: string): Promise<string[]> {
  const t = await gh<{ tree: { path: string; type: string }[] }>(`/repos/${repo.full}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
  return t.tree.filter((e) => e.type === "blob" && /\.(html|css)$/i.test(e.path) && !e.path.startsWith("node_modules/")).map((e) => e.path);
}

export async function getFileText(repo: Repo, path: string, ref: string): Promise<{ text: string; sha: string }> {
  const f = await gh<{ content: string; sha: string; encoding: string }>(`/repos/${repo.full}/contents/${enc(path)}?ref=${encodeURIComponent(ref)}`);
  return { text: Buffer.from(f.content, "base64").toString("utf8"), sha: f.sha };
}

export async function createBranch(repo: Repo, name: string, fromSha: string) {
  await gh(`/repos/${repo.full}/git/refs`, { method: "POST", body: JSON.stringify({ ref: `refs/heads/${name}`, sha: fromSha }) });
}

export async function putFile(repo: Repo, path: string, text: string, message: string, branch: string, sha: string) {
  await gh(`/repos/${repo.full}/contents/${enc(path)}`, {
    method: "PUT",
    body: JSON.stringify({ message, content: Buffer.from(text, "utf8").toString("base64"), branch, sha }),
  });
}

export async function createPullRequest(repo: Repo, opts: { title: string; head: string; base: string; body: string }) {
  const pr = await gh<{ number: number; html_url: string }>(`/repos/${repo.full}/pulls`, { method: "POST", body: JSON.stringify(opts) });
  return { number: pr.number, url: pr.html_url };
}

export async function getPullRequest(repo: Repo, number: number) {
  const pr = await gh<{ state: string; merged: boolean; merged_at: string | null; head: { sha: string } }>(`/repos/${repo.full}/pulls/${number}`);
  return { state: pr.state, merged: pr.merged, mergedAt: pr.merged_at, headSha: pr.head.sha };
}

const PREVIEW_HOST = /^https:\/\/[a-z0-9.-]+\.vercel\.app(\/[^\s)"'|<>]*)?$/i;

/**
 * Finds the Vercel preview of a pull request: a copy of the live site with the
 * change on it. Looks at GitHub's deployment records for the commit first, then
 * at Vercel's comment on the pull request. Only vercel.app addresses are accepted.
 */
export async function findPreview(repo: Repo, prNumber: number, headSha: string): Promise<{ url: string | null; ready: boolean }> {
  try {
    const deployments = await gh<{ id: number; environment: string }[]>(`/repos/${repo.full}/deployments?sha=${encodeURIComponent(headSha)}&per_page=10`);
    for (const d of deployments) {
      if (/production/i.test(d.environment) && !/preview/i.test(d.environment)) continue;
      const statuses = await gh<{ state: string; environment_url?: string; target_url?: string }[]>(`/repos/${repo.full}/deployments/${d.id}/statuses?per_page=5`);
      const latest = statuses[0];
      const url = latest?.environment_url || latest?.target_url || null;
      if (url && PREVIEW_HOST.test(url)) return { url, ready: latest.state === "success" };
    }
  } catch {
    // the token may not be allowed to read deployments; fall back to the pull request comment
  }
  try {
    const comments = await gh<{ user?: { login?: string }; body?: string }[]>(`/repos/${repo.full}/issues/${prNumber}/comments?per_page=30`);
    for (const c of [...comments].reverse()) {
      if (!/vercel/i.test(c.user?.login || "")) continue;
      const url = (c.body || "").match(/https:\/\/[a-z0-9.-]+\.vercel\.app[^\s)"'|<>]*/i)?.[0];
      // Some sites build more than one preview (one per Vercel project) and the comment lists them all:
      // only call it ready once nothing in it is still building, queued or failed
      if (url && PREVIEW_HOST.test(url)) return { url, ready: /ready/i.test(c.body || "") && !/building|queued|initializing|error|failed|canceled/i.test(c.body || "") };
    }
  } catch {
    // no preview found
  }
  return { url: null, ready: false };
}

/** Merges a pull request, but only if it still points at the commit that was previewed */
export async function mergePullRequest(repo: Repo, number: number, expectedSha: string, title: string) {
  await gh(`/repos/${repo.full}/pulls/${number}/merge`, {
    method: "PUT",
    body: JSON.stringify({ merge_method: "squash", sha: expectedSha, commit_title: title }),
  });
}

/** Adds a comment to a pull request */
export async function commentOnPullRequest(repo: Repo, number: number, body: string) {
  await gh(`/repos/${repo.full}/issues/${number}/comments`, { method: "POST", body: JSON.stringify({ body }) });
}

/** Pull requests merged into `base` between two dates (ISO), newest first, up to 100 */
export async function listMergedPullRequests(repo: Repo, base: string, from: string, to: string): Promise<{ number: number; title: string; mergedAt: string }[]> {
  const prs = await gh<{ number: number; title: string; merged_at: string | null }[]>(
    `/repos/${repo.full}/pulls?state=closed&base=${encodeURIComponent(base)}&sort=updated&direction=desc&per_page=100`
  );
  return prs
    .filter((p) => p.merged_at && p.merged_at >= from && p.merged_at < to)
    .map((p) => ({ number: p.number, title: p.title, mergedAt: p.merged_at as string }));
}
