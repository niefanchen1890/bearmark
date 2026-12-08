import type { BearPost, PostDraftState } from "../types/bear";

const KNOWN_HEADER_KEYS = new Set([
  "title",
  "link",
  "slug",
  "alias",
  "canonical_url",
  "published_date",
  "is_page",
  "meta_description",
  "meta_image",
  "lang",
  "tags",
  "make_discoverable",
  "discoverable",
  "class_name",
  "publish",
]);

/**
 * Format an ISO timestamp or date string into Bear Blog's clean `YYYY-MM-DD HH:mm` local format.
 */
export function formatBearDate(dateStr?: string | null): string {
  if (!dateStr || !dateStr.trim()) return "";
  const trimmed = dateStr.trim();
  // Already in YYYY-MM-DD HH:mm format
  if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return trimmed;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

/**
 * Convert `YYYY-MM-DD HH:mm` (or `YYYY-MM-DD`) into ISO-8601 with local timezone offset
 * expected by Bear Blog API `published_date`.
 */
export function normalizeApiDate(dateStr?: string | null): string {
  if (!dateStr || !dateStr.trim()) return "";
  const trimmed = dateStr.trim();
  // Already has timezone info (Z or +HH:MM / -HH:MM)
  if (/(Z|[+-]\d{2}:\d{2})$/i.test(trimmed) && trimmed.includes("T")) {
    return trimmed;
  }

  // Match YYYY-MM-DD or YYYY-MM-DD HH:mm(:ss)
  const m = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})(?:[\sT](\d{2}):(\d{2})(?::(\d{2}))?)?$/
  );
  if (!m) return trimmed;

  const [, y, mo, day, hh = "00", mm = "00", ss = "00"] = m;
  const d = new Date(
    Number(y),
    Number(mo) - 1,
    Number(day),
    Number(hh),
    Number(mm),
    Number(ss)
  );
  if (Number.isNaN(d.getTime())) return trimmed;

  const offsetMin = -d.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const absMin = Math.abs(offsetMin);
  const offH = String(Math.floor(absMin / 60)).padStart(2, "0");
  const offM = String(absMin % 60).padStart(2, "0");
  return `${y}-${mo}-${day}T${hh}:${mm}:${ss}${sign}${offH}:${offM}`;
}

function parseBool(raw: string, fallback: boolean): boolean {
  const v = raw.trim().toLowerCase();
  if (v === "true" || v === "yes" || v === "1") return true;
  if (v === "false" || v === "no" || v === "0") return false;
  return fallback;
}

/**
 * Serialize post metadata into Bear Blog's native top-of-post header lines.
 */
export function buildBearHeaderLines(data: {
  title?: string;
  slug?: string;
  published_date?: string | null;
  lang?: string;
  tags?: string[];
  alias?: string;
  canonical_url?: string;
  is_page?: boolean;
  meta_description?: string;
  meta_image?: string;
  discoverable?: boolean;
  class_name?: string;
  publish?: boolean;
}): string {
  const lines: string[] = [];
  lines.push(`title: ${data.title ?? ""}`);
  if (data.slug) lines.push(`link: ${data.slug}`);
  if (data.published_date) {
    lines.push(`published_date: ${formatBearDate(data.published_date)}`);
  }
  if (data.lang) lines.push(`lang: ${data.lang}`);
  if (data.tags && data.tags.length > 0) {
    lines.push(`tags: ${data.tags.join(", ")}`);
  }
  if (data.alias) lines.push(`alias: ${data.alias}`);
  if (data.canonical_url) lines.push(`canonical_url: ${data.canonical_url}`);
  if (data.meta_description) lines.push(`meta_description: ${data.meta_description}`);
  if (data.meta_image) lines.push(`meta_image: ${data.meta_image}`);
  if (data.is_page) lines.push(`is_page: true`);
  if (data.discoverable) lines.push(`make_discoverable: true`);
  if (data.class_name) lines.push(`class_name: ${data.class_name}`);
  return lines.join("\n");
}

/**
 * Combine Bear Blog native header block and markdown body into a single editable document.
 */
export function draftToBearDocument(draft: PostDraftState): string {
  const header = buildBearHeaderLines(draft);
  const body = draft.content ?? "";
  return body ? `${header}\n\n${body}` : `${header}\n\n`;
}

export function postToBearDocument(post: BearPost): string {
  const header = buildBearHeaderLines(post);
  const body = (post.content ?? "").replace(/\r\n/g, "\n");
  return `${header}\n\n${body}\n`;
}

/**
 * Parse a Bear Blog native header + body document back into draft fields and body content.
 * Recognizes consecutive `key: value` lines at the top of the document, separated from body
 * by a blank line (or `___`).
 */
export function parseBearDocument(
  doc: string,
  baseDraft: PostDraftState
): PostDraftState {
  const normalized = doc.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");

  const headers: Record<string, string> = {};
  let i = 0;
  let foundAnyHeader = false;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed === "") {
      if (foundAnyHeader) {
        i++; // consume separating blank line
        break;
      }
      // Leading blank lines before headers
      i++;
      continue;
    }

    if (trimmed === "___" && foundAnyHeader) {
      i++;
      if (i < lines.length && lines[i].trim() === "") i++;
      break;
    }

    const match = line.match(/^([a-zA-Z_]+)\s*:\s*(.*)$/);
    if (match && KNOWN_HEADER_KEYS.has(match[1].toLowerCase())) {
      headers[match[1].toLowerCase()] = match[2].trim();
      foundAnyHeader = true;
      i++;
    } else {
      break;
    }
  }

  if (!foundAnyHeader) {
    return {
      ...baseDraft,
      content: normalized,
    };
  }

  const body = lines.slice(i).join("\n");

  const next: PostDraftState = {
    ...baseDraft,
    content: body,
  };

  if ("title" in headers) next.title = headers.title;
  if ("link" in headers) next.slug = headers.link;
  else if ("slug" in headers) next.slug = headers.slug;
  else next.slug = "";

  if ("published_date" in headers) {
    next.published_date = headers.published_date;
  } else {
    next.published_date = "";
  }

  if ("lang" in headers) next.lang = headers.lang;
  else next.lang = "";

  if ("tags" in headers) {
    next.tags = headers.tags
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  } else {
    next.tags = [];
  }

  next.alias = headers.alias ?? "";
  next.canonical_url = headers.canonical_url ?? "";
  next.meta_description = headers.meta_description ?? "";
  next.meta_image = headers.meta_image ?? "";
  next.class_name = headers.class_name ?? "";
  next.is_page = "is_page" in headers ? parseBool(headers.is_page, false) : false;

  if ("make_discoverable" in headers) {
    next.discoverable = parseBool(headers.make_discoverable, false);
  } else if ("discoverable" in headers) {
    next.discoverable = parseBool(headers.discoverable, false);
  } else {
    next.discoverable = false;
  }

  if ("publish" in headers) {
    next.publish = parseBool(headers.publish, baseDraft.publish);
  }

  return next;
}

function unquoteYaml(raw: string): string {
  const s = raw.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    try {
      if (s.startsWith('"')) return JSON.parse(s) as string;
    } catch {
      // fallback to slicing
    }
    return s.slice(1, -1);
  }
  return s;
}

/**
 * Parse a local markdown file (either YAML frontmatter `---` or Bear native header)
 * into a BearPost object, merged with optional `.bearmark-index.json` metadata.
 */
export function parseLocalMarkdownToPost(
  rawText: string,
  meta: Partial<BearPost> & { local_path?: string; subdir?: string; filename?: string; modified_ms?: number }
): BearPost {
  const normalized = rawText.replace(/\r\n/g, "\n");
  const fallbackSlug = (meta.filename || "").replace(/\.md$/i, "");
  const isPageDefault = meta.is_page ?? meta.subdir === "pages";

  // Case 1: YAML frontmatter
  if (normalized.startsWith("---\n")) {
    const endIdx = normalized.indexOf("\n---", 4);
    if (endIdx !== -1) {
      const fmBlock = normalized.slice(4, endIdx);
      const bodyStart = normalized.indexOf("\n", endIdx + 4);
      const body = bodyStart === -1 ? "" : normalized.slice(bodyStart + 1).replace(/^\n/, "");

      const kv: Record<string, string> = {};
      const tags: string[] = [];
      let inTags = false;

      for (const line of fmBlock.split("\n")) {
        if (inTags) {
          const itemMatch = line.match(/^\s*-\s*(.+)$/);
          if (itemMatch) {
            tags.push(unquoteYaml(itemMatch[1]));
            continue;
          }
          if (line.trim() !== "") inTags = false;
        }
        const m = line.match(/^([a-zA-Z_]+)\s*:\s*(.*)$/);
        if (!m) continue;
        const key = m[1].toLowerCase();
        const val = m[2].trim();
        if (key === "tags") {
          if (val === "" || val === "|") {
            inTags = true;
          } else if (val.startsWith("[") && val.endsWith("]")) {
            val
              .slice(1, -1)
              .split(",")
              .map((x) => unquoteYaml(x))
              .filter(Boolean)
              .forEach((t) => tags.push(t));
          } else {
            val
              .split(",")
              .map((x) => unquoteYaml(x))
              .filter(Boolean)
              .forEach((t) => tags.push(t));
          }
        } else {
          kv[key] = unquoteYaml(val);
        }
      }

      const publish =
        "publish" in kv
          ? parseBool(kv.publish, meta.publish ?? false)
          : (meta.publish ?? (kv.status === "published" || kv.status === "scheduled"));

      return {
        uid: kv.uid || meta.uid || `local:${meta.local_path || fallbackSlug}`,
        title: kv.title || fallbackSlug,
        content: body,
        slug: kv.slug || kv.link || fallbackSlug,
        publish,
        status:
          (kv.status as BearPost["status"]) ||
          meta.status ||
          (publish ? "published" : "draft"),
        published_date: kv.published_date || meta.published_date || null,
        tags,
        is_page: "is_page" in kv ? parseBool(kv.is_page, isPageDefault) : isPageDefault,
        discoverable:
          "discoverable" in kv
            ? parseBool(kv.discoverable, false)
            : "make_discoverable" in kv
              ? parseBool(kv.make_discoverable, false)
              : Boolean(meta.discoverable),
        alias: kv.alias ?? meta.alias ?? "",
        canonical_url: kv.canonical_url ?? meta.canonical_url ?? "",
        meta_description: kv.meta_description ?? meta.meta_description ?? "",
        meta_image: kv.meta_image ?? meta.meta_image ?? "",
        class_name: kv.class_name ?? meta.class_name ?? "",
        lang: kv.lang ?? meta.lang ?? "",
        url: kv.url || meta.url,
        last_modified:
          kv.last_modified ||
          meta.last_modified ||
          (meta.modified_ms ? new Date(meta.modified_ms).toISOString() : undefined),
        local_path: meta.local_path,
      };
    }
  }

  // Case 2: Bear native header format
  const baseDraft: PostDraftState = {
    uid: meta.uid || null,
    title: fallbackSlug,
    content: "",
    slug: fallbackSlug,
    publish: meta.publish ?? (meta.status === "published" || meta.status === "scheduled"),
    status: meta.status,
    published_date: meta.published_date ?? "",
    tags: [],
    is_page: isPageDefault,
    discoverable: Boolean(meta.discoverable),
    alias: meta.alias ?? "",
    canonical_url: meta.canonical_url ?? "",
    meta_description: meta.meta_description ?? "",
    meta_image: meta.meta_image ?? "",
    class_name: meta.class_name ?? "",
    lang: meta.lang ?? "",
    url: meta.url,
    last_modified: meta.last_modified,
  };

  const parsed = parseBearDocument(normalized, baseDraft);
  return {
    uid: meta.uid || `local:${meta.local_path || fallbackSlug}`,
    title: parsed.title || fallbackSlug,
    content: parsed.content,
    slug: parsed.slug || fallbackSlug,
    publish: parsed.publish,
    status:
      meta.status || (parsed.publish ? "published" : "draft"),
    published_date: parsed.published_date || null,
    tags: parsed.tags,
    is_page: parsed.is_page,
    discoverable: parsed.discoverable,
    alias: parsed.alias,
    canonical_url: parsed.canonical_url,
    meta_description: parsed.meta_description,
    meta_image: parsed.meta_image,
    class_name: parsed.class_name,
    lang: parsed.lang,
    url: meta.url,
    last_modified:
      meta.last_modified ||
      (meta.modified_ms ? new Date(meta.modified_ms).toISOString() : undefined),
    local_path: meta.local_path,
  };
}
