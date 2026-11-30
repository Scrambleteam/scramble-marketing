/**
 * Pure helpers that make exact, small text edits to the HTML of a static site:
 * the page title, the meta description, and image alt text. They only ever
 * replace one known piece of a page, and refuse to guess: if the page doesn't
 * look as expected, they return an error and change nothing.
 */

export const escText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const escAttr = (s: string) => escText(s).replace(/"/g, "&quot;");

export type Edit = { html: string; before: string | null } | { error: string };

/** Which file in the repository serves a page address, or null */
export function pathForUrl(pageUrl: string, files: Set<string>): string | null {
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(pageUrl).pathname);
  } catch {
    return null;
  }
  let p = pathname.replace(/^\/+/, "");
  if (p === "" || p.endsWith("/")) p += "index.html";
  if (files.has(p)) return p;
  if (files.has(`${p}.html`)) return `${p}.html`;
  if (files.has(`${p}/index.html`)) return `${p}/index.html`;
  return null;
}

export function setTitle(html: string, title: string): Edit {
  const re = /<title\b[^>]*>([\s\S]*?)<\/title>/gi;
  const found = [...html.matchAll(re)];
  if (found.length !== 1) return { error: found.length === 0 ? "No <title> found on the page" : "More than one <title> on the page" };
  const m = found[0];
  const inner = m[1];
  return { html: html.slice(0, m.index) + m[0].replace(inner, escText(title)) + html.slice((m.index ?? 0) + m[0].length), before: inner.trim() };
}

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag);
  return m ? (m[2] ?? m[3] ?? "") : null;
}

export function setDescription(html: string, description: string): Edit {
  const tags = [...html.matchAll(/<meta\b[^>]*>/gi)].filter((m) => (attr(m[0], "name") || "").toLowerCase() === "description");
  if (tags.length > 1) return { error: "More than one meta description on the page" };

  if (tags.length === 1) {
    const m = tags[0];
    if (!/\scontent\s*=\s*("[^"]*"|'[^']*')/i.test(m[0])) return { error: "The meta description tag has no content attribute" };
    const before = attr(m[0], "content") ?? "";
    const fixed = m[0].replace(/(\s)content\s*=\s*("[^"]*"|'[^']*')/i, `$1content="${escAttr(description)}"`);
    return { html: html.slice(0, m.index) + fixed + html.slice((m.index ?? 0) + m[0].length), before };
  }

  // None yet: add one straight after the title
  const t = /<\/title>/i.exec(html);
  if (!t) return { error: "No <title> to place the description after" };
  const at = t.index + t[0].length;
  const indent = /\n([ \t]*)<title/i.exec(html)?.[1] ?? "    ";
  return { html: html.slice(0, at) + `\n${indent}<meta name="description" content="${escAttr(description)}">` + html.slice(at), before: null };
}

/** Adds alt text to images with this address that have no alt attribute at all (alt="" means decorative and is left alone) */
export function setImageAlt(html: string, pageUrl: string, imageUrl: string, alt: string): Edit {
  let target: string;
  try {
    target = new URL(imageUrl).toString();
  } catch {
    return { error: "Invalid image address" };
  }
  let changed = 0;
  let sawWithAlt = false;
  const out = html.replace(/<img\b[^>]*>/gi, (tag) => {
    const src = attr(tag, "src") ?? attr(tag, "data-src");
    if (!src) return tag;
    let abs: string;
    try {
      abs = new URL(src, pageUrl).toString();
    } catch {
      return tag;
    }
    if (abs !== target) return tag;
    if (/\salt\s*=/i.test(tag)) {
      sawWithAlt = true;
      return tag;
    }
    changed++;
    return tag.replace(/^<img\b/i, `<img alt="${escAttr(alt)}"`);
  });
  if (changed === 0) return { error: sawWithAlt ? "That image already has alt text" : "That image wasn't found in the page's HTML" };
  return { html: out, before: null };
}

/** Replaces the alt text on images with this address whose alt currently equals `previous` (the text we added earlier) */
export function updateImageAlt(html: string, pageUrl: string, imageUrl: string, previous: string, alt: string): Edit {
  let target: string;
  try {
    target = new URL(imageUrl).toString();
  } catch {
    return { error: "Invalid image address" };
  }
  const prev = escAttr(previous);
  let changed = 0;
  const out = html.replace(/<img\b[^>]*>/gi, (tag) => {
    const src = attr(tag, "src") ?? attr(tag, "data-src");
    if (!src) return tag;
    try {
      if (new URL(src, pageUrl).toString() !== target) return tag;
    } catch {
      return tag;
    }
    if (attr(tag, "alt") !== prev) return tag;
    changed++;
    return tag.replace(/(\s)alt\s*=\s*("[^"]*"|'[^']*')/i, `$1alt="${escAttr(alt)}"`);
  });
  if (changed === 0) return { error: "The image with our alt text wasn't found in the page" };
  return { html: out, before: previous };
}
