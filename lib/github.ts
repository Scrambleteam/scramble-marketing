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
  const pr = await gh<{ state: string; merged: boolean; merged_at: string | null }>(`/repos/${repo.full}/pulls/${number}`);
  return { state: pr.state, merged: pr.merged, mergedAt: pr.merged_at };
}
