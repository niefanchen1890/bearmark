import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bold,
  Code,
  Columns2,
  Download,
  Eye,
  FileCode,
  Heading2,
  Image,
  ImageUp,
  Italic,
  Link,
  List,
  Moon,
  PanelLeft,
  PanelRight,
  Quote,
  Save,
  Sigma,
  Sun,
  UploadCloud,
} from "lucide-react";
import type {
  BearConfig,
  BearPost,
  BearPostPayload,
  DataSourceMode,
  LayoutMode,
  MetaEditorMode,
  PostDraftState,
  PostStatusFilter,
} from "./types/bear";
import {
  createPost,
  deletePost,
  getPost,
  listPosts,
  loadConfig,
  saveConfig,
  updatePost,
} from "./services/bearApi";
import {
  computeLocalRelativePath,
  deleteLocalPost,
  getDefaultSyncDir,
  loadLocalPosts,
  matchOnlinePost,
  openBearMediaLibrary,
  openSyncDir,
  reconcileLocalIndexWithOnline,
  syncAllPostsToLocal,
  syncImagesForPosts,
  syncSinglePostToLocal,
  type SyncProgress,
} from "./services/localSync";
import {
  draftToBearDocument,
  normalizeApiDate,
  parseBearDocument,
} from "./utils/bearHeader";
import {
  MarkdownEditor,
  type MarkdownEditorHandle,
} from "./components/MarkdownEditor";
import { MarkdownPreview } from "./components/MarkdownPreview";
import { PostSidebar } from "./components/PostSidebar";
import { TagSidebar, type SelectedTag } from "./components/TagSidebar";
import { MetadataPanel } from "./components/MetadataPanel";
import { SettingsModal } from "./components/SettingsModal";

function emptyDraft(): PostDraftState {
  return {
    uid: null,
    title: "",
    content: "",
    slug: "",
    publish: false,
    status: "draft",
    published_date: "",
    tags: [],
    is_page: false,
    discoverable: false,
    alias: "",
    canonical_url: "",
    meta_description: "",
    meta_image: "",
    class_name: "",
    lang: "",
  };
}

function postToDraft(post: BearPost): PostDraftState {
  return {
    uid: post.uid,
    title: post.title ?? "",
    content: post.content ?? "",
    slug: post.slug ?? "",
    publish:
      post.publish !== undefined
        ? post.publish
        : post.status === "published" || post.status === "scheduled",
    status: post.status,
    published_date: post.published_date ?? "",
    tags: post.tags ?? [],
    is_page: Boolean(post.is_page),
    discoverable: Boolean(post.discoverable),
    alias: post.alias ?? "",
    canonical_url: post.canonical_url ?? "",
    meta_description: post.meta_description ?? "",
    meta_image: post.meta_image ?? "",
    class_name: post.class_name ?? "",
    lang: post.lang ?? "",
    url: post.url,
    last_modified: post.last_modified,
    local_path: post.local_path,
  };
}

function isRemoteUid(uid?: string | null): uid is string {
  return Boolean(uid && !uid.startsWith("local:") && !uid.startsWith("local-"));
}

function draftToPayload(draft: PostDraftState): BearPostPayload {
  const payload: BearPostPayload = {
    title: draft.title.trim(),
    content: draft.content,
    publish: draft.publish,
    tags: draft.tags,
    is_page: draft.is_page,
    discoverable: draft.discoverable,
  };
  if (draft.slug.trim()) payload.slug = draft.slug.trim();
  if (draft.published_date.trim()) {
    payload.published_date = normalizeApiDate(draft.published_date);
  }
  if (draft.alias.trim() || draft.uid) payload.alias = draft.alias.trim();
  if (draft.canonical_url.trim() || draft.uid)
    payload.canonical_url = draft.canonical_url.trim();
  if (draft.meta_description.trim() || draft.uid)
    payload.meta_description = draft.meta_description.trim();
  if (draft.meta_image.trim() || draft.uid)
    payload.meta_image = draft.meta_image.trim();
  if (draft.class_name.trim() || draft.uid)
    payload.class_name = draft.class_name.trim();
  if (draft.lang.trim() || draft.uid) payload.lang = draft.lang.trim();
  return payload;
}

export function App() {
  const [config, setConfig] = useState<BearConfig>({
    subdomain: "",
    api_key: "",
    sync_dir: "",
    auto_sync_on_save: true,
    sync_format: "bear",
    request_interval_ms: 1100,
  });
  const [configLoaded, setConfigLoaded] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const syncAbortRef = useRef<AbortController | null>(null);

  const [dataSource, setDataSource] = useState<DataSourceMode>("online");
  const [localPosts, setLocalPosts] = useState<BearPost[]>([]);
  const [onlinePosts, setOnlinePosts] = useState<BearPost[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [nextPage, setNextPage] = useState<number | null>(null);
  const [listLoading, setListLoading] = useState(false);

  const [statusFilter, setStatusFilter] = useState<PostStatusFilter>("all");
  const [typeFilter, setTypeFilter] = useState<"all" | "posts" | "pages">("all");
  const [selectedTag, setSelectedTag] = useState<SelectedTag>(null);
  const [searchQuery, setSearchQuery] = useState("");

  const [draft, setDraft] = useState<PostDraftState>(emptyDraft);
  const [rawHeaderDoc, setRawHeaderDoc] = useState<string>(() =>
    draftToBearDocument(emptyDraft())
  );
  const [isDirty, setIsDirty] = useState(false);
  const [autoSaveStatus, setAutoSaveStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [postLoading, setPostLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [layoutMode, setLayoutMode] = useState<LayoutMode>("split");
  const [metaMode, setMetaMode] = useState<MetaEditorMode>(() => {
    const saved = localStorage.getItem("bearmark_meta_mode");
    return saved === "panel" ? "panel" : "header";
  });
  // 2 = TagSidebar + PostSidebar + Editor, 1 = PostSidebar + Editor, 0 = Editor only
  const [leftPaneLevel, setLeftPaneLevel] = useState<0 | 1 | 2>(2);
  const [metaOpen, setMetaOpen] = useState(() => {
    const saved = localStorage.getItem("bearmark_meta_mode");
    return saved === "panel";
  });
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const saved = localStorage.getItem("bearmark_theme");
    return saved === "dark" ? "dark" : "light";
  });

  const [toast, setToast] = useState<{ type: "ok" | "error"; text: string } | null>(
    null
  );
  const [pendingNav, setPendingNav] = useState<
    | { type: "select"; post: BearPost }
    | { type: "new" }
    | null
  >(null);

  const editorRef = useRef<MarkdownEditorHandle | null>(null);
  const toastTimer = useRef<number | null>(null);
  const autoSaveTimerRef = useRef<number | null>(null);
  const autoSaveQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const draftRef = useRef<PostDraftState>(draft);
  draftRef.current = draft;
  const swipeStateRef = useRef({ accumX: 0, lastEventAt: 0, cooldownUntil: 0 });

  const configured = Boolean(config.subdomain && config.api_key);

  const showToast = useCallback((type: "ok" | "error", text: string) => {
    setToast({ type, text });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3500);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("bearmark_theme", theme);
  }, [theme]);

  // Two-finger horizontal trackpad swipe:
  // Swipe left (deltaX > 0): 2 -> 1 (hide tags) -> 0 (hide post list)
  // Swipe right (deltaX < 0): 0 -> 1 (restore post list) -> 2 (restore tags)
  useEffect(() => {
    const hasHorizontalScroll = (target: EventTarget | null): boolean => {
      let el = target instanceof HTMLElement ? target : null;
      while (el && el !== document.body) {
        if (el.scrollWidth > el.clientWidth + 4) {
          const overflowX = window.getComputedStyle(el).overflowX;
          if (overflowX === "auto" || overflowX === "scroll") {
            return true;
          }
        }
        el = el.parentElement;
      }
      return false;
    };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return;
      const absX = Math.abs(e.deltaX);
      const absY = Math.abs(e.deltaY);
      if (absX < 4 || absX <= absY * 1.4) return;
      if (hasHorizontalScroll(e.target)) return;

      const now = Date.now();
      const state = swipeStateRef.current;
      if (now < state.cooldownUntil) return;

      if (
        now - state.lastEventAt > 180 ||
        (state.accumX !== 0 && Math.sign(state.accumX) !== Math.sign(e.deltaX))
      ) {
        state.accumX = 0;
      }
      state.lastEventAt = now;
      state.accumX += e.deltaX;

      if (Math.abs(state.accumX) >= 65) {
        const swipeLeft = state.accumX > 0;
        state.accumX = 0;
        state.cooldownUntil = now + 450;
        setLeftPaneLevel((lvl) => {
          if (swipeLeft) {
            return lvl > 0 ? ((lvl - 1) as 0 | 1 | 2) : 0;
          }
          return lvl < 2 ? ((lvl + 1) as 0 | 1 | 2) : 2;
        });
      }
    };

    window.addEventListener("wheel", onWheel, { passive: true });
    return () => window.removeEventListener("wheel", onWheel);
  }, []);

  const handleSwitchMetaMode = (mode: MetaEditorMode) => {
    setMetaMode(mode);
    localStorage.setItem("bearmark_meta_mode", mode);
    if (mode === "header") {
      setRawHeaderDoc(draftToBearDocument(draft));
      setMetaOpen(false);
    } else {
      setMetaOpen(true);
    }
  };

  const refreshLocalPosts = useCallback(
    async (dirOverride?: string): Promise<BearPost[]> => {
      const dir = (dirOverride ?? config.sync_dir).trim();
      if (!dir) {
        setLocalPosts([]);
        return [];
      }
      setListLoading(true);
      try {
        const items = await loadLocalPosts(dir);
        setLocalPosts(items);
        return items;
      } catch (err) {
        showToast("error", `讀取本地文章失敗: ${String(err)}`);
        return [];
      } finally {
        setListLoading(false);
      }
    },
    [config.sync_dir, showToast]
  );

  useEffect(() => {
    loadConfig()
      .then(async (cfg) => {
        if (!cfg.sync_dir) {
          try {
            cfg.sync_dir = await getDefaultSyncDir();
          } catch {
            // ignore
          }
        }
        setConfig(cfg);
        if (cfg.sync_dir) {
          const items = await loadLocalPosts(cfg.sync_dir).catch(() => []);
          setLocalPosts(items);
          if (items.length > 0) {
            setDataSource("local");
            // Auto-reconcile any local files missing real Bear Blog UID/status (e.g. synced before index existed)
            const needsReconcile = items.some((p) => !isRemoteUid(p.uid));
            if (needsReconcile && cfg.subdomain && cfg.api_key) {
              reconcileLocalIndexWithOnline(cfg, items)
                .then(async (res) => {
                  if (res.matched > 0) {
                    const updated = await loadLocalPosts(cfg.sync_dir).catch(() => []);
                    setLocalPosts(updated);
                    showToast(
                      "ok",
                      `已自動校對 ${res.matched} 篇本地文章的線上狀態與 UID`
                    );
                  }
                })
                .catch(() => {});
            }
          }
        }
        setConfigLoaded(true);
        if (!cfg.subdomain || !cfg.api_key) {
          setSettingsOpen(true);
        }
      })
      .catch((err) => {
        setConfigLoaded(true);
        showToast("error", `讀取設定失敗: ${String(err)}`);
      });
  }, [showToast]);

  const fetchOnlinePosts = useCallback(
    async (targetPage = 1, append = false) => {
      if (!config.subdomain || !config.api_key) return;
      setListLoading(true);
      try {
        const res = await listPosts(config, {
          page: targetPage,
          status: statusFilter,
          isPage: typeFilter,
        });
        setOnlinePosts((prev) => (append ? [...prev, ...res.posts] : res.posts));
        setTotalCount(res.count);
        setPage(res.page);
        setNextPage(res.next_page);
      } catch (err) {
        showToast("error", err instanceof Error ? err.message : String(err));
      } finally {
        setListLoading(false);
      }
    },
    [config, statusFilter, typeFilter, showToast]
  );

  useEffect(() => {
    if (configLoaded && configured && dataSource === "online") {
      fetchOnlinePosts(1, false);
    }
  }, [configLoaded, configured, dataSource, fetchOnlinePosts]);

  // Visible posts according to dataSource (local filters client-side instantaneously)
  const visiblePosts = useMemo(() => {
    if (dataSource === "online") return onlinePosts;
    return localPosts.filter((p) => {
      if (typeFilter === "posts" && p.is_page) return false;
      if (typeFilter === "pages" && !p.is_page) return false;
      if (statusFilter !== "all") {
        const st = p.status || (p.publish ? "published" : "draft");
        if (st !== statusFilter) return false;
      }
      return true;
    });
  }, [dataSource, onlinePosts, localPosts, statusFilter, typeFilter]);

  const handleSaveConfig = async (newCfg: BearConfig) => {
    await saveConfig(newCfg);
    setConfig(newCfg);
    if (newCfg.sync_dir) {
      const items = await refreshLocalPosts(newCfg.sync_dir);
      if (items.length > 0) setDataSource("local");
    }
    showToast("ok", "已儲存 Bear Blog API 設定");
  };

  const persistDraftLocally = useCallback(
    (targetDraft: PostDraftState): Promise<string | undefined> => {
      const task = async (): Promise<string | undefined> => {
        const dir = config.sync_dir.trim();
        if (!dir) return targetDraft.local_path;
        // Don't write completely empty brand-new draft unless it already has a local_path
        if (
          !targetDraft.local_path &&
          !targetDraft.title.trim() &&
          !targetDraft.content.trim() &&
          targetDraft.tags.length === 0
        ) {
          return undefined;
        }

        const localUid = targetDraft.uid || `local-${Date.now()}`;
        const localPost: BearPost = {
          uid: localUid,
          title: targetDraft.title,
          content: targetDraft.content,
          slug: targetDraft.slug,
          publish: targetDraft.publish,
          status: targetDraft.status ?? (targetDraft.publish ? "published" : "draft"),
          published_date: targetDraft.published_date || null,
          tags: targetDraft.tags,
          is_page: targetDraft.is_page,
          discoverable: targetDraft.discoverable,
          alias: targetDraft.alias,
          canonical_url: targetDraft.canonical_url,
          meta_description: targetDraft.meta_description,
          meta_image: targetDraft.meta_image,
          class_name: targetDraft.class_name,
          lang: targetDraft.lang,
          url: targetDraft.url,
          last_modified: new Date().toISOString(),
        };

        // CRITICAL: Never rename the file on every keystroke while editing!
        // Always write in-place to the existing `local_path` (or stable draft filename).
        const targetRelPath =
          targetDraft.local_path ||
          `${localPost.is_page ? "pages" : "posts"}/draft-${localUid.replace(/[^a-zA-Z0-9_-]/g, "")}.md`;

        await syncSinglePostToLocal(
          dir,
          localPost,
          config.sync_format,
          undefined,
          targetRelPath
        );

        // Update localPosts state in-place without ever adding duplicate entries
        const updatedItem: BearPost = { ...localPost, local_path: targetRelPath };
        setLocalPosts((prev) => {
          const idx = prev.findIndex(
            (p) =>
              p.local_path === targetRelPath ||
              (targetDraft.local_path && p.local_path === targetDraft.local_path) ||
              (p.uid === localUid)
          );
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = updatedItem;
            return copy;
          }
          return [updatedItem, ...prev];
        });

        if (targetDraft.local_path !== targetRelPath || !targetDraft.uid) {
          setDraft((prev) => {
            if (prev.local_path === targetDraft.local_path && prev.uid === targetDraft.uid) {
              return { ...prev, uid: localUid, local_path: targetRelPath };
            }
            return prev;
          });
        }

        return targetRelPath;
      };

      // Serialize all local auto-saves so two writes can never race
      const next = autoSaveQueueRef.current.then(task, task);
      autoSaveQueueRef.current = next.catch(() => {});
      return next;
    },
    [config.sync_dir, config.sync_format]
  );

  // Instant debounced local auto-save (600ms after typing stops) + auto tag-category jump
  useEffect(() => {
    if (!isDirty || saving || !config.sync_dir.trim()) return;
    setAutoSaveStatus("saving");
    if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);

    autoSaveTimerRef.current = window.setTimeout(async () => {
      const snapshot = draftRef.current;
      try {
        await persistDraftLocally(snapshot);
        setAutoSaveStatus("saved");
        // If user is currently in "無標籤" and just added tag(s), auto-jump to that tag category!
        if (selectedTag === "__untagged__" && snapshot.tags.length > 0) {
          setSelectedTag(snapshot.tags[0]);
        }
      } catch {
        setAutoSaveStatus("idle");
      }
    }, 600);

    return () => {
      if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    };
  }, [draft.title, draft.content, draft.slug, draft.tags, draft.published_date, draft.lang, draft.is_page, draft.discoverable, draft.alias, draft.canonical_url, draft.meta_description, draft.meta_image, draft.class_name, isDirty, saving, config.sync_dir, persistDraftLocally, selectedTag]);

  const openPostNow = async (post: BearPost) => {
    // Local mode: load directly from disk snapshot (0 API requests, instant!)
    if (dataSource === "local" && post.content !== undefined) {
      const next = postToDraft(post);
      setDraft(next);
      setRawHeaderDoc(draftToBearDocument(next));
      setIsDirty(false);
      setAutoSaveStatus("idle");
      return;
    }

    setPostLoading(true);
    try {
      const full = await getPost(config, post.uid);
      const next = postToDraft(full);
      setDraft(next);
      setRawHeaderDoc(draftToBearDocument(next));
      setIsDirty(false);
      setAutoSaveStatus("idle");
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : String(err));
    } finally {
      setPostLoading(false);
    }
  };

  const openNewPostNow = async () => {
    const fresh = emptyDraft();
    const localUid = `local-${Date.now()}`;
    fresh.uid = localUid;

    // If currently inside a specific #tag category, pre-fill that tag automatically!
    // Otherwise jump to "無標籤" so the new post appears right there.
    if (selectedTag && selectedTag !== "__untagged__") {
      fresh.tags = [selectedTag];
    } else {
      setSelectedTag("__untagged__");
    }

    // Ensure status filter doesn't hide the new draft
    if (statusFilter === "published" || statusFilter === "scheduled") {
      setStatusFilter("all");
    }

    setDraft(fresh);
    setRawHeaderDoc(draftToBearDocument(fresh));
    setIsDirty(false);

    // Immediately create the local draft file so it shows up in the category list right away
    if (config.sync_dir.trim()) {
      const stableRelPath = `posts/draft-${localUid.replace(/[^a-zA-Z0-9_-]/g, "")}.md`;
      fresh.local_path = stableRelPath;
      setDraft({ ...fresh });
      try {
        const rel = await persistDraftLocally(fresh);
        if (rel) {
          setDataSource("local");
          setAutoSaveStatus("saved");
        }
      } catch {
        // ignore
      }
    }

    setTimeout(() => editorRef.current?.focus(), 50);
  };

  const handleSelectPost = async (post: BearPost) => {
    // Clicking the already-selected post does nothing
    const isSame =
      post.local_path && draft.local_path
        ? post.local_path === draft.local_path
        : draft.uid !== null && post.uid === draft.uid;
    if (isSame) return;

    // In local mode with auto-save, flush any pending keystroke to disk immediately and switch smoothly!
    if (isDirty && config.sync_dir.trim() && dataSource === "local") {
      if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
      await persistDraftLocally(draftRef.current).catch(() => {});
      await openPostNow(post);
      return;
    }

    if (isDirty) {
      setPendingNav({ type: "select", post });
      return;
    }
    await openPostNow(post);
  };

  const handleNewPost = async () => {
    if (isDirty && config.sync_dir.trim() && dataSource === "local") {
      if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
      await persistDraftLocally(draftRef.current).catch(() => {});
      await openNewPostNow();
      return;
    }
    if (isDirty) {
      setPendingNav({ type: "new" });
      return;
    }
    await openNewPostNow();
  };

  const updateDraft = useCallback((patch: Partial<PostDraftState>) => {
    setDraft((prev) => {
      const next = { ...prev, ...patch };
      setRawHeaderDoc(draftToBearDocument(next));
      return next;
    });
    setIsDirty(true);
  }, []);

  const handleEditorChange = useCallback(
    (value: string) => {
      if (metaMode === "header") {
        setRawHeaderDoc(value);
        setDraft((prev) => parseBearDocument(value, prev));
        setIsDirty(true);
      } else {
        setDraft((prev) => ({ ...prev, content: value }));
        setIsDirty(true);
      }
    },
    [metaMode]
  );

  const handleSavePost = useCallback(
    async (overridePublish?: boolean) => {
      if (!draft.title.trim()) {
        showToast("error", "請先輸入文章標題（Bear Blog 建立文章必填 title）");
        return;
      }

      // Cancel any pending debounced auto-save so it can NEVER race with publishing/saving
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }

      const nextDraft: PostDraftState =
        overridePublish !== undefined
          ? { ...draft, publish: overridePublish }
          : draft;

      setSaving(true);
      const hasLocalDir = Boolean(config.sync_dir.trim());
      const oldLocalUid = !isRemoteUid(nextDraft.uid) ? nextDraft.uid : null;
      let prevLocalRelPath = nextDraft.local_path;

      // Wait for any in-flight auto-save write to finish before pushing online
      await autoSaveQueueRef.current.catch(() => {});

      // 1. In local mode (or when auto_sync_on_save is enabled), save locally in-place first
      let savedLocalFirst = false;
      if (hasLocalDir && (dataSource === "local" || config.auto_sync_on_save)) {
        try {
          const tempLocalPost: BearPost = {
            uid: nextDraft.uid || `local-${Date.now()}`,
            title: nextDraft.title,
            content: nextDraft.content,
            slug: nextDraft.slug,
            publish: nextDraft.publish,
            status: nextDraft.publish ? "published" : "draft",
            published_date: nextDraft.published_date || null,
            tags: nextDraft.tags,
            is_page: nextDraft.is_page,
            discoverable: nextDraft.discoverable,
            alias: nextDraft.alias,
            canonical_url: nextDraft.canonical_url,
            meta_description: nextDraft.meta_description,
            meta_image: nextDraft.meta_image,
            class_name: nextDraft.class_name,
            lang: nextDraft.lang,
            url: nextDraft.url,
            last_modified: new Date().toISOString(),
          };
          const inPlaceRel = prevLocalRelPath || computeLocalRelativePath(tempLocalPost);
          await syncSinglePostToLocal(
            config.sync_dir,
            tempLocalPost,
            config.sync_format,
            undefined,
            inPlaceRel
          );
          prevLocalRelPath = inPlaceRel;
          savedLocalFirst = true;
        } catch {
          // will report below if online also fails
        }
      }

      if (!configured) {
        if (savedLocalFirst) {
          setDraft((prev) => ({ ...prev, local_path: prevLocalRelPath }));
          setIsDirty(false);
          await refreshLocalPosts();
          showToast("ok", "已儲存到本地（尚未設定 Bear Blog API，未同步到線上）");
        } else {
          setSettingsOpen(true);
        }
        setSaving(false);
        return;
      }

      // 2. Automatically push to Bear Blog online (overwrite existing post if slug/title matches)
      try {
        const payload = draftToPayload(nextDraft);
        const ctrl = {
          onRateLimitWait: (sec: number) =>
            showToast("error", `觸發 Bear Blog 429 限流，等待 ${sec} 秒後自動重試...`),
        };

        let targetUid: string | null = isRemoteUid(nextDraft.uid) ? nextDraft.uid : null;
        if (!targetUid) {
          // Instant O(1) in-memory check against localPosts (0 API calls instead of scanning all 18+ pages!)
          const localMatch = matchOnlinePost(
            localPosts.filter((p) => isRemoteUid(p.uid)),
            { slug: nextDraft.slug, title: nextDraft.title }
          );
          if (localMatch && isRemoteUid(localMatch.uid)) {
            targetUid = localMatch.uid;
          } else if (dataSource === "online") {
            // Only fetch page 1 in online mode (fast, 1 request)
            const firstPage = await listPosts(config, { page: 1 }).catch(() => null);
            const remoteMatch = firstPage
              ? matchOnlinePost(firstPage.posts, {
                  slug: nextDraft.slug,
                  title: nextDraft.title,
                })
              : undefined;
            if (remoteMatch && isRemoteUid(remoteMatch.uid)) {
              targetUid = remoteMatch.uid;
            }
          }
        }

        const savedRaw = targetUid
          ? await updatePost(config, targetUid, payload, ctrl)
          : await createPost(config, payload, ctrl);

        const resolvedPublish =
          savedRaw.publish !== undefined
            ? savedRaw.publish
            : savedRaw.status === "published" || savedRaw.status === "scheduled"
              ? true
              : savedRaw.status === "draft"
                ? false
                : nextDraft.publish;

        // Safe merge: never allow a partial API response (omitted/empty fields) to wipe local draft fields
        const saved: BearPost = {
          uid: savedRaw.uid || targetUid || nextDraft.uid || `local-${Date.now()}`,
          title: savedRaw.title?.trim() ? savedRaw.title : nextDraft.title,
          content:
            typeof savedRaw.content === "string" && savedRaw.content.length > 0
              ? savedRaw.content
              : nextDraft.content,
          slug: savedRaw.slug?.trim() ? savedRaw.slug : nextDraft.slug,
          publish: resolvedPublish,
          status:
            savedRaw.status ?? (resolvedPublish ? "published" : "draft"),
          published_date:
            savedRaw.published_date !== undefined && savedRaw.published_date !== null
              ? savedRaw.published_date
              : nextDraft.published_date || null,
          tags: Array.isArray(savedRaw.tags) ? savedRaw.tags : nextDraft.tags,
          is_page:
            savedRaw.is_page !== undefined ? savedRaw.is_page : nextDraft.is_page,
          discoverable:
            savedRaw.discoverable !== undefined
              ? savedRaw.discoverable
              : nextDraft.discoverable,
          alias: savedRaw.alias ?? nextDraft.alias,
          canonical_url: savedRaw.canonical_url ?? nextDraft.canonical_url,
          meta_description: savedRaw.meta_description ?? nextDraft.meta_description,
          meta_image: savedRaw.meta_image ?? nextDraft.meta_image,
          class_name: savedRaw.class_name ?? nextDraft.class_name,
          lang: savedRaw.lang ?? nextDraft.lang,
          url: savedRaw.url || nextDraft.url,
          last_modified: savedRaw.last_modified || new Date().toISOString(),
        };

        const finalLocalRelPath = computeLocalRelativePath(saved);
        const savedDraft = { ...postToDraft(saved), local_path: finalLocalRelPath };
        setDraft(savedDraft);
        setRawHeaderDoc(draftToBearDocument(savedDraft));
        setIsDirty(false);

        // 3. Update local file & index in-place (removes old draft file & old local-* UID entries)
        let localNote = "";
        if (hasLocalDir && (dataSource === "local" || config.auto_sync_on_save)) {
          try {
            await syncSinglePostToLocal(
              config.sync_dir,
              saved,
              config.sync_format,
              prevLocalRelPath
            );
            // Also clean up any leftover local draft indexed under the temporary `local-...` UID
            if (oldLocalUid && oldLocalUid !== saved.uid) {
              await deleteLocalPost(config.sync_dir, undefined, oldLocalUid).catch(() => {});
            }
            // Quietly back up any new remote images referenced in this post
            await syncImagesForPosts(config.sync_dir, [
              {
                content: saved.content ?? nextDraft.content,
                meta_image: saved.meta_image ?? nextDraft.meta_image,
              },
            ]).catch(() => {});
            localNote = "（已同步本地與線上）";
          } catch {
            localNote = "（線上已更新，但本地寫入失敗）";
          }
        }

        // Prevent the post from "disappearing" out of the sidebar if current status filter excludes its new status
        const newStatus = saved.status || (saved.publish ? "published" : "draft");
        if (statusFilter !== "all" && statusFilter !== newStatus) {
          setStatusFilter("all");
        }

        const actionLabel =
          newStatus === "scheduled"
            ? "已排程發布（時間未到，位於「排程」分類）"
            : targetUid
              ? saved.publish
                ? "已覆蓋更新並發布線上文章"
                : "已覆蓋更新草稿"
              : saved.publish
                ? "已建立並發布新文章"
                : "已建立新草稿";

        showToast("ok", `${actionLabel}${localNote}`);

        if (dataSource === "local") {
          await refreshLocalPosts();
        } else {
          fetchOnlinePosts(1, false);
        }
      } catch (err) {
        if (savedLocalFirst) {
          setIsDirty(false);
          await refreshLocalPosts();
          showToast(
            "error",
            `已儲存到本地，但自動更新到線上失敗：${
              err instanceof Error ? err.message : String(err)
            }`
          );
        } else {
          showToast("error", err instanceof Error ? err.message : String(err));
        }
      } finally {
        setSaving(false);
      }
    },
    [
      configured,
      draft,
      config,
      dataSource,
      localPosts,
      statusFilter,
      showToast,
      refreshLocalPosts,
      fetchOnlinePosts,
    ]
  );

  const handleSyncAllLocal = async () => {
    if (!configured) {
      setSettingsOpen(true);
      return;
    }
    if (!config.sync_dir.trim()) {
      showToast("error", "請先在設定中填寫本地同步資料夾");
      setSettingsOpen(true);
      return;
    }
    const abortCtrl = new AbortController();
    syncAbortRef.current = abortCtrl;
    setSyncing(true);
    setSyncProgress({ done: 0, total: 0, currentTitle: "正在讀取文章清單..." });
    try {
      const result = await syncAllPostsToLocal(
        config,
        (p) => setSyncProgress(p),
        abortCtrl.signal
      );

      // Reload local files and switch to local-first mode automatically!
      if (result.synced > 0) {
        await refreshLocalPosts(config.sync_dir);
        setDataSource("local");
      }

      if (result.cancelled) {
        showToast(
          "ok",
          result.synced > 0
            ? `已停止同步（已完成 ${result.synced} 篇並切換為本地模式）`
            : "已停止同步"
        );
      } else if (result.failed > 0) {
        showToast(
          "error",
          `同步完成：成功 ${result.synced} 篇，失敗 ${result.failed} 篇（已切換為本地模式）`
        );
      } else {
        showToast(
          "ok",
          `已將全部 ${result.synced} 篇文章同步到本地並切換為本地模式（儲存將自動更新到線上）`
        );
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        showToast("error", err instanceof Error ? err.message : String(err));
      }
    } finally {
      syncAbortRef.current = null;
      setSyncing(false);
      setSyncProgress(null);
    }
  };

  const handleCancelSync = () => {
    syncAbortRef.current?.abort();
  };

  const handleSyncImagesLocal = async () => {
    if (!config.sync_dir.trim()) {
      showToast("error", "請先在設定中填寫本地同步資料夾");
      setSettingsOpen(true);
      return;
    }
    const targets =
      localPosts.length > 0
        ? localPosts
        : [{ content: draft.content, meta_image: draft.meta_image }];

    const abortCtrl = new AbortController();
    syncAbortRef.current = abortCtrl;
    setSyncing(true);
    setSyncProgress({ done: 0, total: 0, currentTitle: "正在掃描文章內的圖片..." });
    try {
      const res = await syncImagesForPosts(
        config.sync_dir,
        targets,
        (p) => setSyncProgress(p),
        abortCtrl.signal
      );
      if (res.total === 0) {
        showToast("ok", "未在文章中找到需要備份的遠端圖片連結");
      } else if (res.failed > 0) {
        showToast(
          "error",
          `圖片備份完成：新下載 ${res.downloaded} 張、已存在略過 ${res.skipped} 張、失敗 ${res.failed} 張`
        );
      } else {
        showToast(
          "ok",
          `圖片備份完成：新下載 ${res.downloaded} 張、已存在略過 ${res.skipped} 張（存於 images/）`
        );
      }
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : String(err));
    } finally {
      syncAbortRef.current = null;
      setSyncing(false);
      setSyncProgress(null);
    }
  };

  const handleOpenBearMedia = async () => {
    try {
      await openBearMediaLibrary(config.subdomain);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : String(err));
    }
  };

  const handleSyncCurrentLocal = async () => {
    if (!config.sync_dir.trim()) {
      showToast("error", "請先在設定中填寫本地同步資料夾");
      setSettingsOpen(true);
      return;
    }
    try {
      const targetPost: BearPost = {
        uid: draft.uid || `local-${Date.now()}`,
        title: draft.title || "untitled",
        content: draft.content,
        slug: draft.slug,
        publish: draft.publish,
        status: draft.status,
        published_date: draft.published_date || null,
        tags: draft.tags,
        is_page: draft.is_page,
        discoverable: draft.discoverable,
        alias: draft.alias,
        canonical_url: draft.canonical_url,
        meta_description: draft.meta_description,
        meta_image: draft.meta_image,
        class_name: draft.class_name,
        lang: draft.lang,
        url: draft.url,
        last_modified: draft.last_modified,
      };
      const writtenPath = await syncSinglePostToLocal(
        config.sync_dir,
        targetPost,
        config.sync_format
      );
      showToast("ok", `已匯出到本地：${writtenPath}`);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : String(err));
    }
  };

  const handleOpenSyncDir = async () => {
    try {
      await openSyncDir(config.sync_dir);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteSpecificPost = async (
    post: BearPost,
    mode: "both" | "local-only" = "both"
  ) => {
    setDeleting(true);
    try {
      if (mode === "both" && configured && isRemoteUid(post.uid)) {
        try {
          await deletePost(config, post.uid);
        } catch (err) {
          // If Bear Blog already returns 404 (already deleted online), still clean up local file
          const msg = err instanceof Error ? err.message : String(err);
          if (!msg.includes("(404)")) {
            throw err;
          }
        }
      }
      if (config.sync_dir.trim()) {
        // When deleting local-only, pass ONLY relative_path so sibling files with the same uid are untouched
        await deleteLocalPost(
          config.sync_dir,
          post.local_path,
          mode === "both" ? post.uid : undefined
        );
      }
      const isCurrentOpen =
        post.local_path && draft.local_path
          ? draft.local_path === post.local_path
          : draft.uid === post.uid;
      if (isCurrentOpen) {
        const fresh = emptyDraft();
        setDraft(fresh);
        setRawHeaderDoc(draftToBearDocument(fresh));
        setIsDirty(false);
      }
      showToast(
        "ok",
        mode === "local-only"
          ? `已刪除本地檔案：${post.local_path || post.title}`
          : `已永久刪除文章「${post.title || post.slug || post.uid}」`
      );
      if (dataSource === "local") {
        await refreshLocalPosts();
      } else {
        fetchOnlinePosts(1, false);
      }
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : String(err));
    } finally {
      setDeleting(false);
    }
  };

  const handleDeletePost = async () => {
    if (!draft.uid) return;
    setDeleting(true);
    try {
      if (configured && isRemoteUid(draft.uid)) {
        await deletePost(config, draft.uid);
      }
      if (config.sync_dir.trim()) {
        await deleteLocalPost(config.sync_dir, draft.local_path, draft.uid);
      }
      const fresh = emptyDraft();
      setDraft(fresh);
      setRawHeaderDoc(draftToBearDocument(fresh));
      setIsDirty(false);
      showToast("ok", "已永久刪除文章（線上與本地）");
      if (dataSource === "local") {
        await refreshLocalPosts();
      } else {
        fetchOnlinePosts(1, false);
      }
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : String(err));
    } finally {
      setDeleting(false);
    }
  };

  const wordStats = useMemo(() => {
    const text = draft.content.trim();
    if (!text) return { chars: 0, words: 0, readMin: 0 };
    const cjk = (text.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || []).length;
    const latinWords = text
      .replace(/[\u4e00-\u9fff\u3400-\u4dbf]/g, " ")
      .split(/\s+/)
      .filter(Boolean).length;
    const total = cjk + latinWords;
    return {
      chars: text.length,
      words: total,
      readMin: Math.max(1, Math.ceil(total / 250)),
    };
  }, [draft.content]);

  return (
    <div className="app-shell">
      <div
        className={`pane-slide pane-slide-tags ${leftPaneLevel >= 2 ? "open" : "closed"}`}
        aria-hidden={leftPaneLevel < 2}
      >
        <TagSidebar
          posts={visiblePosts}
          selectedTag={selectedTag}
          onSelectTag={setSelectedTag}
        />
      </div>
      <div
        className={`pane-slide pane-slide-posts ${leftPaneLevel >= 1 ? "open" : "closed"}`}
        aria-hidden={leftPaneLevel < 1}
      >
        <PostSidebar
          posts={visiblePosts}
          totalCount={dataSource === "local" ? visiblePosts.length : totalCount}
          selectedUid={draft.uid}
          selectedLocalPath={draft.local_path}
          selectedTag={selectedTag}
          dataSource={dataSource}
          localCount={localPosts.length}
          statusFilter={statusFilter}
          typeFilter={typeFilter}
          searchQuery={searchQuery}
          loading={listLoading}
          hasMore={dataSource === "online" && Boolean(nextPage)}
          configured={configured}
          subdomain={config.subdomain}
          syncing={syncing}
          syncProgress={syncProgress}
          hasSyncDir={Boolean(config.sync_dir.trim())}
          onSelectPost={handleSelectPost}
          onDeletePost={handleDeleteSpecificPost}
          onSelectTag={setSelectedTag}
          onDataSourceChange={(mode) => {
            setDataSource(mode);
            if (mode === "local") {
              refreshLocalPosts();
            } else if (configured) {
              fetchOnlinePosts(1, false);
            }
          }}
          onNewPost={handleNewPost}
          onRefresh={async () => {
            if (dataSource === "local") {
              const items = await refreshLocalPosts();
              if (configured && items.length > 0) {
                try {
                  const res = await reconcileLocalIndexWithOnline(config, items);
                  if (res.matched > 0) {
                    await refreshLocalPosts();
                    showToast("ok", `已與 Bear Blog 校對 ${res.matched} 篇文章狀態`);
                  }
                } catch {
                  // ignore if offline
                }
              }
            } else {
              fetchOnlinePosts(1, false);
            }
          }}
          onSyncAllLocal={handleSyncAllLocal}
          onSyncImagesLocal={handleSyncImagesLocal}
          onCancelSync={handleCancelSync}
          onOpenSyncDir={handleOpenSyncDir}
          onLoadMore={() => nextPage && fetchOnlinePosts(nextPage, true)}
          onStatusFilterChange={(f) => {
            setStatusFilter(f);
            setPage(1);
          }}
          onTypeFilterChange={(f) => {
            setTypeFilter(f);
            setPage(1);
          }}
          onSearchChange={setSearchQuery}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      </div>

      <main className="workspace">
        {/* Top bar */}
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="icon-btn"
              onClick={() => setLeftPaneLevel((lvl) => (lvl === 2 ? 0 : 2))}
              title="切換左側標籤與文章欄（也可雙指左右滑動逐層收合/展開）"
            >
              <PanelLeft size={16} />
            </button>

            <input
              type="text"
              className="title-input"
              placeholder="輸入文章標題..."
              value={draft.title}
              onChange={(e) => updateDraft({ title: e.target.value })}
            />
          </div>

          <div className="topbar-right">
            <div className="meta-mode-switcher" role="group" aria-label="Metadata 編輯模式">
              <button
                className={metaMode === "header" ? "active" : ""}
                onClick={() => handleSwitchMetaMode("header")}
                title="Bear 原生檔頭模式：直接在文章最前面編輯 title / link / tags 等欄位"
              >
                原生檔頭
              </button>
              <button
                className={metaMode === "panel" ? "active" : ""}
                onClick={() => handleSwitchMetaMode("panel")}
                title="側邊表單模式：使用右側面板表單編輯 Metadata"
              >
                表單面板
              </button>
            </div>

            <div className="layout-switcher" role="group" aria-label="檢視模式">
              <button
                className={layoutMode === "editor" ? "active" : ""}
                onClick={() => setLayoutMode("editor")}
                title="純編輯模式"
              >
                <FileCode size={14} />
              </button>
              <button
                className={layoutMode === "split" ? "active" : ""}
                onClick={() => setLayoutMode("split")}
                title="分屏即時預覽"
              >
                <Columns2 size={14} />
              </button>
              <button
                className={layoutMode === "preview" ? "active" : ""}
                onClick={() => setLayoutMode("preview")}
                title="純預覽模式"
              >
                <Eye size={14} />
              </button>
            </div>

            <button
              className="icon-btn"
              onClick={handleSyncCurrentLocal}
              title="將目前文章同步/匯出到本地 .md"
            >
              <Download size={16} />
            </button>

            <button
              className="icon-btn"
              onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
              title="切換深淺主題"
            >
              {theme === "light" ? <Moon size={16} /> : <Sun size={16} />}
            </button>

            <button
              className="btn btn-secondary"
              onClick={() => handleSavePost()}
              disabled={saving || postLoading}
              title="儲存（Cmd/Ctrl + S）"
            >
              <Save size={14} />
              {saving ? "儲存中..." : isDirty ? "儲存 *" : "儲存"}
            </button>

            {!draft.publish && (
              <button
                className="btn btn-primary"
                onClick={() => handleSavePost(true)}
                disabled={saving || postLoading}
                title="儲存並發布到 Bear Blog"
              >
                <UploadCloud size={14} />
                發布
              </button>
            )}

            <button
              className={`icon-btn ${metaOpen ? "active" : ""}`}
              onClick={() => setMetaOpen((v) => !v)}
              title="切換 Metadata 面板"
            >
              <PanelRight size={16} />
            </button>
          </div>
        </header>

        {/* Formatting toolbar */}
        <div className="format-bar">
          <div className="format-buttons">
            <button
              className="fmt-btn"
              onClick={() => editorRef.current?.insertLinePrefix("## ")}
              title="標題 (H2)"
            >
              <Heading2 size={15} />
            </button>
            <button
              className="fmt-btn"
              onClick={() => editorRef.current?.wrapSelection("**", "**", "粗體文字")}
              title="粗體 (Cmd+B)"
            >
              <Bold size={15} />
            </button>
            <button
              className="fmt-btn"
              onClick={() => editorRef.current?.wrapSelection("*", "*", "斜體文字")}
              title="斜體 (Cmd+I)"
            >
              <Italic size={15} />
            </button>
            <span className="fmt-sep" />
            <button
              className="fmt-btn"
              onClick={() =>
                editorRef.current?.wrapSelection("[", "](https://)", "連結文字")
              }
              title="連結 (Cmd+K)"
            >
              <Link size={15} />
            </button>
            <button
              className="fmt-btn"
              onClick={() =>
                editorRef.current?.wrapSelection("![", "](https://)", "圖片描述")
              }
              title="插入圖片語法"
            >
              <Image size={15} />
            </button>
            <button
              className="fmt-btn fmt-btn-text"
              onClick={handleOpenBearMedia}
              title="開啟內建 Bear Blog 媒體庫視窗：登入一次即可直接上傳圖片到 Bear Blog 並複製連結"
            >
              <ImageUp size={14} />
              <span>Bear 媒體庫</span>
            </button>
            <span className="fmt-sep" />
            <button
              className="fmt-btn"
              onClick={() => editorRef.current?.wrapSelection("`", "`", "code")}
              title="行內程式碼"
            >
              <Code size={15} />
            </button>
            <button
              className="fmt-btn"
              onClick={() =>
                editorRef.current?.insertSnippet("\n```ts\n// code\n```\n")
              }
              title="程式碼區塊"
            >
              <FileCode size={15} />
            </button>
            <button
              className="fmt-btn"
              onClick={() => editorRef.current?.insertLinePrefix("> ")}
              title="引用"
            >
              <Quote size={15} />
            </button>
            <button
              className="fmt-btn"
              onClick={() => editorRef.current?.insertLinePrefix("- ")}
              title="清單"
            >
              <List size={15} />
            </button>
            <button
              className="fmt-btn"
              onClick={() =>
                editorRef.current?.insertSnippet("\n$$\nE = mc^2\n$$\n")
              }
              title="LaTeX 數學公式"
            >
              <Sigma size={15} />
            </button>
          </div>

          <div className="status-stats">
            <span>
              {autoSaveStatus === "saving"
                ? "本地自動儲存中..."
                : autoSaveStatus === "saved"
                  ? "已即時存至本地"
                  : isRemoteUid(draft.uid)
                    ? draft.publish
                      ? "已發布"
                      : "草稿"
                    : "本地草稿"}
            </span>
            <span>·</span>
            <span>{wordStats.words} 字</span>
            <span>·</span>
            <span>約 {wordStats.readMin} 分鐘閱讀</span>
            {page > 1 && <span>· 第 {page} 頁</span>}
          </div>
        </div>

        {/* Editor & Preview split area */}
        <div className={`editor-stage mode-${layoutMode}`}>
          {postLoading ? (
            <div className="stage-loading">正在載入文章內容...</div>
          ) : (
            <>
              {(layoutMode === "split" || layoutMode === "editor") && (
                <div className="pane editor-pane">
                  <MarkdownEditor
                    ref={editorRef}
                    value={metaMode === "header" ? rawHeaderDoc : draft.content}
                    onChange={handleEditorChange}
                    onSaveShortcut={() => handleSavePost()}
                    theme={theme}
                  />
                </div>
              )}

              {(layoutMode === "split" || layoutMode === "preview") && (
                <div className="pane preview-pane">
                  <MarkdownPreview
                    title={draft.title}
                    content={draft.content}
                    publishedDate={draft.published_date}
                    tags={draft.tags}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </main>

      {metaOpen && (
        <MetadataPanel
          draft={draft}
          onChange={updateDraft}
          onDelete={handleDeletePost}
          deleting={deleting}
          onClose={() => setMetaOpen(false)}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          config={config}
          onSave={handleSaveConfig}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {pendingNav && (
        <div className="modal-backdrop" onClick={() => setPendingNav(null)}>
          <div className="modal-card modal-card-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>尚未儲存的變更</h2>
            </div>
            <div className="modal-body">
              <p className="modal-desc">
                目前文章有尚未儲存的修改，要如何處理？
              </p>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setPendingNav(null)}
                >
                  取消
                </button>
                <div className="modal-footer-right">
                  <button
                    type="button"
                    className="btn btn-danger-outline"
                    onClick={async () => {
                      const action = pendingNav;
                      setPendingNav(null);
                      if (action.type === "select") {
                        await openPostNow(action.post);
                      } else {
                        openNewPostNow();
                      }
                    }}
                  >
                    放棄變更並切換
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={async () => {
                      const action = pendingNav;
                      setPendingNav(null);
                      await handleSavePost();
                      if (action.type === "select") {
                        await openPostNow(action.post);
                      } else {
                        openNewPostNow();
                      }
                    }}
                  >
                    儲存並切換
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className={`toast toast-${toast.type}`} role="status">
          {toast.text}
        </div>
      )}
    </div>
  );
}
