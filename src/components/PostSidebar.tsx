import { useEffect, useState } from "react";
import {
  Cloud,
  DownloadCloud,
  FileText,
  FolderOpen,
  HardDrive,
  Hash,
  ImageDown,
  Plus,
  RefreshCw,
  Search,
  Settings,
  FileCode2,
  Trash2,
  X,
} from "lucide-react";
import type { BearPost, DataSourceMode, PostStatusFilter } from "../types/bear";
import type { SyncProgress } from "../services/localSync";
import type { SelectedTag } from "./TagSidebar";

interface PostSidebarProps {
  posts: BearPost[];
  totalCount: number;
  selectedUid: string | null;
  selectedLocalPath?: string;
  selectedTag: SelectedTag;
  dataSource: DataSourceMode;
  localCount: number;
  statusFilter: PostStatusFilter;
  typeFilter: "all" | "posts" | "pages";
  searchQuery: string;
  loading: boolean;
  hasMore: boolean;
  configured: boolean;
  subdomain: string;
  syncing: boolean;
  syncProgress: SyncProgress | null;
  hasSyncDir: boolean;
  onSelectPost: (post: BearPost) => void;
  onDeletePost: (post: BearPost, mode: "both" | "local-only") => void;
  onSelectTag: (tag: SelectedTag) => void;
  onDataSourceChange: (mode: DataSourceMode) => void;
  onNewPost: () => void;
  onRefresh: () => void;
  onSyncAllLocal: () => void;
  onSyncImagesLocal: () => void;
  onCancelSync: () => void;
  onOpenSyncDir: () => void;
  onLoadMore: () => void;
  onStatusFilterChange: (filter: PostStatusFilter) => void;
  onTypeFilterChange: (filter: "all" | "posts" | "pages") => void;
  onSearchChange: (q: string) => void;
  onOpenSettings: () => void;
}

const STATUS_TABS: { id: PostStatusFilter; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "published", label: "已發布" },
  { id: "draft", label: "草稿" },
  { id: "scheduled", label: "排程" },
];

function getStatusBadge(post: BearPost): { label: string; className: string } {
  if (post.status === "scheduled") {
    return { label: "排程", className: "badge badge-scheduled" };
  }
  if (post.status === "published" || post.publish === true) {
    return { label: "已發布", className: "badge badge-published" };
  }
  return { label: "草稿", className: "badge badge-draft" };
}

function formatDate(dateStr?: string | null): string {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("zh-TW", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

export function PostSidebar({
  posts,
  totalCount,
  selectedUid,
  selectedLocalPath,
  selectedTag,
  dataSource,
  localCount,
  statusFilter,
  typeFilter,
  searchQuery,
  loading,
  hasMore,
  configured,
  subdomain,
  syncing,
  syncProgress,
  hasSyncDir,
  onSelectPost,
  onDeletePost,
  onSelectTag,
  onDataSourceChange,
  onNewPost,
  onRefresh,
  onSyncAllLocal,
  onSyncImagesLocal,
  onCancelSync,
  onOpenSyncDir,
  onLoadMore,
  onStatusFilterChange,
  onTypeFilterChange,
  onSearchChange,
  onOpenSettings,
}: PostSidebarProps) {
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    post: BearPost;
    confirmMode: null | "both" | "local-only";
  } | null>(null);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setContextMenu(null);
    };
    window.addEventListener("click", close);
    window.addEventListener("contextmenu", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("contextmenu", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [contextMenu]);

  const tagFilteredPosts =
    selectedTag === null
      ? posts
      : selectedTag === "__untagged__"
        ? posts.filter((p) => !p.tags || p.tags.filter((t) => t.trim()).length === 0)
        : posts.filter((p) =>
            (p.tags || []).some((t) => t.trim() === selectedTag)
          );

  const filteredPosts = searchQuery.trim()
    ? tagFilteredPosts.filter((p) => {
        const q = searchQuery.toLowerCase();
        return (
          p.title.toLowerCase().includes(q) ||
          (p.slug || "").toLowerCase().includes(q) ||
          (p.tags || []).some((tag) => tag.toLowerCase().includes(q))
        );
      })
    : tagFilteredPosts;

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <div className="brand">
          <span className="brand-dot" />
          <div className="brand-text">
            <strong>BearMark</strong>
            <span className="brand-sub">
              {configured ? `${subdomain}.bearblog.dev` : "未連線"}
            </span>
          </div>
        </div>
        <div className="sidebar-actions">
          <button
            className="icon-btn"
            onClick={onRefresh}
            disabled={(dataSource === "online" && !configured) || loading}
            title={
              dataSource === "local"
                ? "重新讀取本地資料夾 .md 檔案"
                : "重新整理線上文章列表"
            }
          >
            <RefreshCw size={15} className={loading ? "spin" : ""} />
          </button>
          <button
            className="icon-btn"
            onClick={onOpenSettings}
            title="Bear Blog API 與同步設定"
          >
            <Settings size={15} />
          </button>
        </div>
      </div>

      <div className="source-switcher-row">
        <div className="source-switcher" role="group" aria-label="資料來源">
          <button
            className={dataSource === "local" ? "active" : ""}
            onClick={() => onDataSourceChange("local")}
            title="使用本地已同步的 .md 檔案（免耗 API 次數，儲存自動更新線上）"
          >
            <HardDrive size={12} />
            本地 ({localCount})
          </button>
          <button
            className={dataSource === "online" ? "active" : ""}
            onClick={() => onDataSourceChange("online")}
            title="直接讀取 Bear Blog 線上 API"
          >
            <Cloud size={12} />
            線上 API
          </button>
        </div>
      </div>

      <div className="sidebar-new-row">
        <button className="btn btn-primary btn-full" onClick={onNewPost}>
          <Plus size={15} />
          新增文章
        </button>
        <div className="sidebar-sync-row">
          {syncing ? (
            <button
              className="btn btn-danger-outline btn-sync"
              onClick={onCancelSync}
              title="停止目前的同步作業"
            >
              停止同步 ({syncProgress?.done ?? 0}/{syncProgress?.total || "?"})
            </button>
          ) : (
            <button
              className="btn btn-secondary btn-sync"
              onClick={onSyncAllLocal}
              disabled={!configured}
              title="依序將 Bear Blog 上所有文章與頁面下載同步為本地 .md 檔案（自動節流防 429）"
            >
              <DownloadCloud size={14} />
              同步全部到本地
            </button>
          )}
          <button
            className="icon-btn sync-folder-btn"
            onClick={onSyncImagesLocal}
            disabled={!hasSyncDir || syncing}
            title="掃描本地文章內的圖片並下載備份到 images/ 資料夾（不耗 Bear Blog API 次數）"
          >
            <ImageDown size={15} />
          </button>
          <button
            className="icon-btn sync-folder-btn"
            onClick={onOpenSyncDir}
            disabled={!hasSyncDir}
            title="在 Finder 開啟本地同步資料夾"
          >
            <FolderOpen size={15} />
          </button>
        </div>
        {syncing && syncProgress && syncProgress.total > 0 && (
          <div className="sync-progress-wrap">
            <div className="sync-progress-bar">
              <div
                className="sync-progress-fill"
                style={{
                  width: `${Math.round((syncProgress.done / syncProgress.total) * 100)}%`,
                }}
              />
            </div>
            <span className="sync-progress-text">{syncProgress.currentTitle}</span>
          </div>
        )}
      </div>

      <div className="sidebar-search">
        <Search size={14} className="search-icon" />
        <input
          type="text"
          placeholder="搜尋標題、slug 或標籤..."
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
        />
      </div>

      <div className="filter-tabs">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab.id}
            className={`filter-tab ${statusFilter === tab.id ? "active" : ""}`}
            onClick={() => onStatusFilterChange(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="type-filter-row">
        <span className="post-count">
          {selectedTag !== null
            ? `篩選 ${filteredPosts.length} 篇`
            : `共 ${totalCount} 篇`}
        </span>
        <div className="segmented-mini">
          <button
            className={typeFilter === "all" ? "active" : ""}
            onClick={() => onTypeFilterChange("all")}
          >
            全部
          </button>
          <button
            className={typeFilter === "posts" ? "active" : ""}
            onClick={() => onTypeFilterChange("posts")}
          >
            文章
          </button>
          <button
            className={typeFilter === "pages" ? "active" : ""}
            onClick={() => onTypeFilterChange("pages")}
          >
            頁面
          </button>
        </div>
      </div>

      {selectedTag !== null && (
        <div className="active-tag-banner">
          <span className="active-tag-label">
            <Hash size={12} />
            {selectedTag === "__untagged__" ? "無標籤" : selectedTag}
          </span>
          <button
            className="active-tag-clear"
            onClick={() => onSelectTag(null)}
            title="清除標籤篩選"
          >
            <X size={12} />
          </button>
        </div>
      )}

      <div className="post-list">
        {dataSource === "online" && !configured ? (
          <div className="sidebar-empty">
            <p>尚未設定 Bear Blog API。</p>
            <button className="btn btn-secondary" onClick={onOpenSettings}>
              前往設定 API Key
            </button>
          </div>
        ) : dataSource === "local" && localCount === 0 ? (
          <div className="sidebar-empty">
            <p>本地同步資料夾尚無文章。</p>
            <button
              className="btn btn-secondary"
              onClick={onSyncAllLocal}
              disabled={!configured || syncing}
            >
              立即一鍵同步到本地
            </button>
          </div>
        ) : loading && posts.length === 0 ? (
          <div className="sidebar-empty">載入文章中...</div>
        ) : filteredPosts.length === 0 ? (
          <div className="sidebar-empty">沒有符合條件的文章</div>
        ) : (
          <>
            {filteredPosts.map((post) => {
              const badge = getStatusBadge(post);
              const isActive =
                selectedLocalPath && post.local_path
                  ? selectedLocalPath === post.local_path
                  : selectedUid !== null && selectedUid === post.uid;
              return (
                <button
                  type="button"
                  key={post.local_path || post.uid}
                  className={`post-item ${isActive ? "active" : ""}`}
                  onClick={() => onSelectPost(post)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const x = Math.min(e.clientX, window.innerWidth - 230);
                    const y = Math.min(e.clientY, window.innerHeight - 120);
                    setContextMenu({ x, y, post, confirmMode: null });
                  }}
                >
                  <div className="post-item-top">
                    <span className="post-item-title">
                      {post.is_page ? (
                        <FileCode2 size={13} className="post-item-icon" />
                      ) : (
                        <FileText size={13} className="post-item-icon" />
                      )}
                      {post.title || "(無標題)"}
                    </span>
                  </div>
                  <div className="post-item-meta">
                    <span className={badge.className}>{badge.label}</span>
                    {post.is_page && <span className="badge badge-page">頁面</span>}
                    <span className="post-item-date">
                      {formatDate(post.published_date || post.last_modified)}
                    </span>
                  </div>
                  {post.tags && post.tags.length > 0 && (
                    <div className="post-item-tags">
                      {post.tags.slice(0, 4).map((tag) => (
                        <span
                          key={tag}
                          className={`mini-tag ${selectedTag === tag ? "active" : ""}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectTag(selectedTag === tag ? null : tag);
                          }}
                          title={`篩選標籤 #${tag}`}
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}
                </button>
              );
            })}

            {hasMore && (
              <button
                className="btn btn-secondary btn-full load-more-btn"
                onClick={onLoadMore}
                disabled={loading}
              >
                {loading ? "載入中..." : "載入更多"}
              </button>
            )}
          </>
        )}
      </div>

      {contextMenu && (
        <div
          className="context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          {contextMenu.post.local_path && (
            <div className="context-menu-caption" title={contextMenu.post.local_path}>
              {contextMenu.post.local_path}
            </div>
          )}

          {contextMenu.confirmMode === null ? (
            <>
              {contextMenu.post.local_path && (
                <button
                  className="context-menu-item"
                  onClick={() =>
                    setContextMenu((m) => (m ? { ...m, confirmMode: "local-only" } : null))
                  }
                >
                  <Trash2 size={14} />
                  僅刪除此本地檔案
                </button>
              )}
              <button
                className="context-menu-item danger"
                onClick={() =>
                  setContextMenu((m) => (m ? { ...m, confirmMode: "both" } : null))
                }
              >
                <Trash2 size={14} />
                永久刪除（線上 + 本地）
              </button>
            </>
          ) : (
            <div className="context-menu-confirm">
              <p>
                {contextMenu.confirmMode === "local-only"
                  ? "確定只移除這個本地 .md 檔案？（不影響 Bear Blog 線上文章）"
                  : "確定永久刪除線上與本地文章？此操作無法復原。"}
              </p>
              <div className="context-menu-confirm-actions">
                <button
                  className="btn btn-secondary"
                  onClick={() =>
                    setContextMenu((m) => (m ? { ...m, confirmMode: null } : null))
                  }
                >
                  取消
                </button>
                <button
                  className="btn btn-danger"
                  onClick={() => {
                    const target = contextMenu.post;
                    const mode = contextMenu.confirmMode!;
                    setContextMenu(null);
                    onDeletePost(target, mode);
                  }}
                >
                  確認刪除
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
