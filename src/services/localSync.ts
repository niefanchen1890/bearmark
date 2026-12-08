import { invoke } from "@tauri-apps/api/core";
import type { BearConfig, BearPost, SyncFormat } from "../types/bear";
import { getPost, isTauriRuntime, listPosts } from "./bearApi";
import { parseLocalMarkdownToPost, postToBearDocument } from "../utils/bearHeader";

interface LocalMdFile {
  relative_path: string;
  subdir: string;
  filename: string;
  content: string;
  modified_ms: number;
}

interface LocalStoreSnapshot {
  files: LocalMdFile[];
  index: Record<string, Partial<BearPost>>;
}

function yamlQuote(val: string): string {
  return JSON.stringify(val);
}

export function serializePostToMarkdown(post: BearPost): string {
  const lines: string[] = ["---"];
  lines.push(`uid: ${yamlQuote(post.uid)}`);
  lines.push(`title: ${yamlQuote(post.title ?? "")}`);
  if (post.slug) lines.push(`slug: ${yamlQuote(post.slug)}`);
  const isPublished =
    post.publish !== undefined
      ? post.publish
      : post.status === "published" || post.status === "scheduled";
  lines.push(`publish: ${isPublished ? "true" : "false"}`);
  if (post.status) lines.push(`status: ${yamlQuote(post.status)}`);
  if (post.published_date) {
    lines.push(`published_date: ${yamlQuote(post.published_date)}`);
  }
  if (post.tags && post.tags.length > 0) {
    lines.push("tags:");
    for (const tag of post.tags) {
      lines.push(`  - ${yamlQuote(tag)}`);
    }
  } else {
    lines.push("tags: []");
  }
  lines.push(`is_page: ${post.is_page ? "true" : "false"}`);
  lines.push(`discoverable: ${post.discoverable ? "true" : "false"}`);
  if (post.alias) lines.push(`alias: ${yamlQuote(post.alias)}`);
  if (post.canonical_url) lines.push(`canonical_url: ${yamlQuote(post.canonical_url)}`);
  if (post.meta_description) {
    lines.push(`meta_description: ${yamlQuote(post.meta_description)}`);
  }
  if (post.meta_image) lines.push(`meta_image: ${yamlQuote(post.meta_image)}`);
  if (post.class_name) lines.push(`class_name: ${yamlQuote(post.class_name)}`);
  if (post.lang) lines.push(`lang: ${yamlQuote(post.lang)}`);
  if (post.url) lines.push(`url: ${yamlQuote(post.url)}`);
  if (post.last_modified) lines.push(`last_modified: ${yamlQuote(post.last_modified)}`);
  lines.push("---", "");

  const body = (post.content ?? "").replace(/\r\n/g, "\n");
  return `${lines.join("\n")}${body}\n`;
}

export function buildPostFilename(post: BearPost): string {
  const base = (post.slug || post.title || post.uid || "untitled")
    .trim()
    .replace(/[/\\:*?"<>|]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 120);
  return `${base || post.uid}.md`;
}

export async function getDefaultSyncDir(): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>("get_default_sync_dir");
  }
  try {
    const res = await fetch("/__local_sync/default-dir");
    const data = (await res.json()) as { dir?: string };
    return data.dir ?? "~/Documents/BearMark";
  } catch {
    return "~/Documents/BearMark";
  }
}

export async function openSyncDir(syncDir: string): Promise<void> {
  if (!syncDir.trim()) {
    throw new Error("尚未設定本地同步資料夾");
  }
  if (isTauriRuntime()) {
    await invoke("open_sync_dir", { syncDir });
    return;
  }
  throw new Error("在瀏覽器預覽模式下無法直接開啟 Finder，請透過 Tauri 桌面版開啟");
}

export async function openBearMediaLibrary(subdomain: string): Promise<void> {
  const clean = subdomain.trim().replace(/^\/+|\/+$/g, "");
  if (isTauriRuntime()) {
    await invoke("open_bear_media_window", { subdomain: clean });
    return;
  }
  const url = clean
    ? `https://bearblog.dev/${encodeURIComponent(clean)}/dashboard/media/`
    : "https://bearblog.dev/dashboard/media/";
  window.open(url, "_blank", "noopener,noreferrer");
}

/**
 * Extract all unique http(s) image URLs from a BearPost's Markdown/HTML content and meta_image.
 */
export function extractImageUrlsFromPost(post: Pick<BearPost, "content" | "meta_image">): string[] {
  const urls = new Set<string>();
  const text = post.content || "";

  // Markdown images: ![alt](https://... "optional title")
  const mdRegex = /!\[[^\]]*\]\(\s*(https?:\/\/[^\s)"']+)/gi;
  let m: RegExpExecArray | null;
  while ((m = mdRegex.exec(text)) !== null) {
    urls.add(m[1].trim());
  }

  // HTML <img src="https://...">
  const htmlRegex = /<img[^>]+src=["'](https?:\/\/[^"']+)["']/gi;
  while ((m = htmlRegex.exec(text)) !== null) {
    urls.add(m[1].trim());
  }

  if (post.meta_image && /^https?:\/\//i.test(post.meta_image.trim())) {
    urls.add(post.meta_image.trim());
  }

  return Array.from(urls);
}

export interface ImageSyncResult {
  total: number;
  downloaded: number;
  skipped: number;
  failed: number;
}

export async function syncImagesForPosts(
  syncDir: string,
  posts: Pick<BearPost, "content" | "meta_image">[],
  onProgress?: (progress: SyncProgress) => void,
  signal?: AbortSignal
): Promise<ImageSyncResult> {
  if (!syncDir.trim()) {
    throw new Error("請先在設定中指定本地同步資料夾");
  }

  const uniqueUrls = Array.from(
    new Set(posts.flatMap((p) => extractImageUrlsFromPost(p)))
  );
  const total = uniqueUrls.length;
  let done = 0;
  let downloaded = 0;
  let skipped = 0;
  let failed = 0;

  onProgress?.({
    done: 0,
    total,
    currentTitle: total > 0 ? `掃描到 ${total} 張圖片，開始備份...` : "文章中沒有遠端圖片",
  });

  for (const url of uniqueUrls) {
    if (signal?.aborted) break;
    const shortName = url.split("?")[0].split("/").pop() || url;
    try {
      let res: { relative_path: string; skipped: boolean };
      if (isTauriRuntime()) {
        res = await invoke<{ relative_path: string; skipped: boolean }>(
          "download_image_to_local",
          { syncDir, url }
        );
      } else {
        const resp = await fetch("/__local_sync/download-image", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ syncDir, url }),
          signal,
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        res = (await resp.json()) as { relative_path: string; skipped: boolean };
      }
      if (res.skipped) skipped++;
      else downloaded++;
    } catch {
      failed++;
    } finally {
      done++;
      onProgress?.({ done, total, currentTitle: shortName });
    }
  }

  return { total, downloaded, skipped, failed };
}

function normalizeSlugKey(raw?: string | null): string {
  if (!raw) return "";
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/[^/]+/, "")
    .replace(/^\/+|\/+$/g, "")
    .replace(/^posts\//, "");
}

function normalizeTitleKey(raw?: string | null): string {
  return (raw || "").trim().toLowerCase();
}

function resolvePostPublishFlag(post: Partial<BearPost>): boolean {
  if (post.status === "published" || post.status === "scheduled") return true;
  if (post.status === "draft") return false;
  return Boolean(post.publish);
}

function buildIndexMeta(post: BearPost) {
  const isPublished = resolvePostPublishFlag(post);
  return {
    uid: post.uid,
    publish: isPublished,
    status: post.status ?? (isPublished ? "published" : "draft"),
    is_page: Boolean(post.is_page),
    url: post.url,
    last_modified: post.last_modified,
    published_date: post.published_date,
    slug: post.slug,
  };
}

export async function fetchAllOnlineSummaries(
  config: BearConfig,
  onProgress?: (progress: SyncProgress) => void,
  signal?: AbortSignal
): Promise<BearPost[]> {
  const allSummaries: BearPost[] = [];
  let page: number | null = 1;
  while (page !== null) {
    if (signal?.aborted) break;
    const res = await listPosts(
      config,
      { page, status: "all", isPage: "all" },
      {
        signal,
        onRateLimitWait: (sec) =>
          onProgress?.({
            done: 0,
            total: allSummaries.length,
            currentTitle: `觸發 429 限流，等待 ${sec} 秒後繼續讀取清單...`,
          }),
      }
    );
    allSummaries.push(...res.posts);
    page = res.next_page;
  }
  return allSummaries;
}

export function matchOnlinePost(
  onlineList: BearPost[],
  target: { uid?: string | null; slug?: string | null; title?: string | null }
): BearPost | undefined {
  // 1. Exact remote UID match
  if (target.uid && !target.uid.startsWith("local:") && !target.uid.startsWith("local-")) {
    const byUid = onlineList.find((p) => p.uid === target.uid);
    if (byUid) return byUid;
  }

  // 2. Exact or normalized slug match
  const targetSlugNorm = normalizeSlugKey(target.slug);
  if (targetSlugNorm) {
    const bySlug = onlineList.find(
      (p) =>
        normalizeSlugKey(p.slug) === targetSlugNorm ||
        normalizeSlugKey(p.url) === targetSlugNorm
    );
    if (bySlug) return bySlug;
  }

  // 3. Exact title match
  const targetTitle = normalizeTitleKey(target.title);
  if (targetTitle) {
    const byTitle = onlineList.find((p) => normalizeTitleKey(p.title) === targetTitle);
    if (byTitle) return byTitle;
  }

  return undefined;
}

/**
 * Reconcile local `.md` files with Bear Blog online post list (only fetches lightweight
 * paginated list, 20 posts/req) so every local post gets its true `uid`, `status`
 * (`published`/`draft`/`scheduled`), `publish`, and `url` in `.bearmark-index.json`.
 */
export async function reconcileLocalIndexWithOnline(
  config: BearConfig,
  localPosts: BearPost[],
  onProgress?: (progress: SyncProgress) => void,
  signal?: AbortSignal
): Promise<{ matched: number; totalLocal: number }> {
  if (!config.sync_dir.trim() || localPosts.length === 0) {
    return { matched: 0, totalLocal: localPosts.length };
  }

  const onlineList = await fetchAllOnlineSummaries(config, onProgress, signal);
  const updates: Record<string, ReturnType<typeof buildIndexMeta>> = {};
  let matched = 0;

  for (const local of localPosts) {
    if (!local.local_path) continue;
    const found = matchOnlinePost(onlineList, {
      uid: local.uid,
      slug: local.slug,
      title: local.title,
    });
    if (found) {
      updates[local.local_path] = buildIndexMeta(found);
      matched++;
    }
  }

  if (matched > 0) {
    if (isTauriRuntime()) {
      await invoke("update_local_index", {
        syncDir: config.sync_dir,
        entriesJson: JSON.stringify(updates),
      });
    } else {
      await fetch("/__local_sync/update-index", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ syncDir: config.sync_dir, entries: updates }),
      });
    }
  }

  return { matched, totalLocal: localPosts.length };
}

export async function findExistingOnlinePost(
  config: BearConfig,
  target: { slug?: string | null; title?: string | null }
): Promise<BearPost | undefined> {
  const onlineList = await fetchAllOnlineSummaries(config);
  return matchOnlinePost(onlineList, target);
}

export async function loadLocalPosts(syncDir: string): Promise<BearPost[]> {
  if (!syncDir.trim()) return [];
  let snapshot: LocalStoreSnapshot;
  if (isTauriRuntime()) {
    snapshot = await invoke<LocalStoreSnapshot>("list_local_posts", { syncDir });
  } else {
    const res = await fetch(
      `/__local_sync/list?syncDir=${encodeURIComponent(syncDir)}`
    );
    if (!res.ok) return [];
    snapshot = (await res.json()) as LocalStoreSnapshot;
  }

  const posts = snapshot.files.map((file) => {
    const idxMeta = snapshot.index?.[file.relative_path] || {};
    return parseLocalMarkdownToPost(file.content, {
      ...idxMeta,
      local_path: file.relative_path,
      subdir: file.subdir,
      filename: file.filename,
      modified_ms: file.modified_ms,
    });
  });

  // Sort newest first by published_date or last_modified
  posts.sort((a, b) => {
    const ta = new Date(a.published_date || a.last_modified || 0).getTime() || 0;
    const tb = new Date(b.published_date || b.last_modified || 0).getTime() || 0;
    return tb - ta;
  });

  return posts;
}

export async function deleteLocalPost(
  syncDir: string,
  relativePath?: string,
  uid?: string
): Promise<void> {
  if (!syncDir.trim()) return;
  if (isTauriRuntime()) {
    await invoke("delete_local_post", {
      syncDir,
      relativePath: relativePath ?? null,
      uid: uid ?? null,
    });
    return;
  }
  await fetch("/__local_sync/delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ syncDir, relativePath, uid }),
  });
}

export function computeLocalRelativePath(post: BearPost): string {
  const subdir = post.is_page ? "pages" : "posts";
  const filename = buildPostFilename(post);
  return `${subdir}/${filename}`;
}

export async function syncSinglePostToLocal(
  syncDir: string,
  post: BearPost,
  format: SyncFormat = "bear",
  previousRelativePath?: string,
  exactRelativePath?: string
): Promise<string> {
  if (!syncDir.trim()) {
    throw new Error("尚未設定本地同步資料夾");
  }
  let subdir = post.is_page ? "pages" : "posts";
  let filename = buildPostFilename(post);
  if (exactRelativePath && exactRelativePath.includes("/")) {
    const [sub, ...rest] = exactRelativePath.split("/");
    const name = rest.join("/");
    if ((sub === "posts" || sub === "pages") && name.trim()) {
      subdir = sub;
      filename = name;
    }
  }
  const content =
    format === "yaml"
      ? serializePostToMarkdown(post)
      : postToBearDocument(post);
  const metaJson = JSON.stringify(buildIndexMeta(post));

  if (isTauriRuntime()) {
    return invoke<string>("write_local_post", {
      syncDir,
      subdir,
      filename,
      uid: post.uid,
      content,
      metaJson,
      previousRelativePath: previousRelativePath ?? null,
    });
  }

  const res = await fetch("/__local_sync/write", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      syncDir,
      subdir,
      filename,
      uid: post.uid,
      content,
      metaJson,
      previousRelativePath: previousRelativePath ?? null,
    }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`本地寫入失敗: ${err}`);
  }
  const data = (await res.json()) as { path: string };
  return data.path;
}

export interface SyncProgress {
  done: number;
  total: number;
  currentTitle: string;
}

export interface SyncResult {
  synced: number;
  failed: number;
  cancelled: boolean;
  dir: string;
  errors: string[];
}

export async function syncAllPostsToLocal(
  config: BearConfig,
  onProgress?: (progress: SyncProgress) => void,
  signal?: AbortSignal
): Promise<SyncResult> {
  if (!config.sync_dir.trim()) {
    throw new Error("請先在設定中指定本地同步資料夾");
  }

  let cancelled = false;

  // 1. Collect all posts across all pages sequentially (throttled by bearApi)
  const allSummaries: BearPost[] = [];
  let page: number | null = 1;
  while (page !== null) {
    if (signal?.aborted) {
      return { synced: 0, failed: 0, cancelled: true, dir: config.sync_dir, errors: [] };
    }
    const res = await listPosts(
      config,
      { page, status: "all", isPage: "all" },
      {
        signal,
        onRateLimitWait: (sec) =>
          onProgress?.({
            done: 0,
            total: allSummaries.length,
            currentTitle: `觸發 429 限流，等待 ${sec} 秒後繼續讀取清單...`,
          }),
      }
    );
    allSummaries.push(...res.posts);
    page = res.next_page;
  }

  const total = allSummaries.length;
  let done = 0;
  let synced = 0;
  let failed = 0;
  const errors: string[] = [];

  onProgress?.({
    done: 0,
    total,
    currentTitle: `共 ${total} 篇，每篇間隔 ${config.request_interval_ms || 1100} ms 依序下載...`,
  });

  // 2. Fetch full content strictly sequentially so we respect Bear Blog's 60 req/min limit
  for (const summary of allSummaries) {
    if (signal?.aborted) {
      cancelled = true;
      break;
    }
    const label = summary.title || summary.slug || summary.uid;
    try {
      const full = await getPost(config, summary.uid, {
        signal,
        onRateLimitWait: (sec) =>
          onProgress?.({
            done,
            total,
            currentTitle: `觸發 429 限流，等待 ${sec} 秒後重試「${label}」...`,
          }),
      });
      // Merge list summary with full detail so status/publish/url are never lost
      const merged: BearPost = {
        ...summary,
        ...full,
        status: full.status ?? summary.status,
        publish:
          full.publish !== undefined
            ? full.publish
            : summary.publish !== undefined
              ? summary.publish
              : (full.status ?? summary.status) === "published" ||
                (full.status ?? summary.status) === "scheduled",
      };
      await syncSinglePostToLocal(config.sync_dir, merged, config.sync_format);
      synced++;
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        cancelled = true;
        break;
      }
      failed++;
      errors.push(`${label}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (!cancelled) {
        done++;
        onProgress?.({
          done,
          total,
          currentTitle: label,
        });
      }
    }
  }

  return { synced, failed, cancelled, dir: config.sync_dir, errors };
}
