import { useMemo, useState } from "react";
import { Hash, Inbox, Layers, Search, Tag } from "lucide-react";
import type { BearPost } from "../types/bear";

export type SelectedTag = null | "__untagged__" | string;

interface TagSidebarProps {
  posts: BearPost[];
  selectedTag: SelectedTag;
  onSelectTag: (tag: SelectedTag) => void;
}

interface TagEntry {
  name: string;
  count: number;
}

export function TagSidebar({
  posts,
  selectedTag,
  onSelectTag,
}: TagSidebarProps) {
  const [tagFilter, setTagFilter] = useState("");

  const { tags, untaggedCount } = useMemo(() => {
    const counts = new Map<string, number>();
    let untagged = 0;

    for (const post of posts) {
      const postTags = (post.tags || []).map((t) => t.trim()).filter(Boolean);
      if (postTags.length === 0) {
        untagged++;
        continue;
      }
      const unique = new Set(postTags);
      for (const tag of unique) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }

    const list: TagEntry[] = Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh-Hant"));

    return { tags: list, untaggedCount: untagged };
  }, [posts]);

  const visibleTags = useMemo(() => {
    const q = tagFilter.trim().toLowerCase();
    if (!q) return tags;
    return tags.filter((t) => t.name.toLowerCase().includes(q));
  }, [tags, tagFilter]);

  return (
    <nav className="tag-sidebar" aria-label="標籤分類">
      <div className="tag-sidebar-section">
        <button
          className={`tag-nav-item ${selectedTag === null ? "active" : ""}`}
          onClick={() => onSelectTag(null)}
        >
          <span className="tag-nav-label">
            <Layers size={14} className="tag-nav-icon" />
            <span>全部文章</span>
          </span>
          <span className="tag-nav-count">{posts.length}</span>
        </button>

        <button
          className={`tag-nav-item ${selectedTag === "__untagged__" ? "active" : ""}`}
          onClick={() =>
            onSelectTag(selectedTag === "__untagged__" ? null : "__untagged__")
          }
        >
          <span className="tag-nav-label">
            <Inbox size={14} className="tag-nav-icon" />
            <span>無標籤</span>
          </span>
          <span className="tag-nav-count">{untaggedCount}</span>
        </button>
      </div>

      <div className="tag-sidebar-divider">
        <span className="tag-section-title">
          <Tag size={12} />
          標籤 ({tags.length})
        </span>
      </div>

      {tags.length > 8 && (
        <div className="tag-search-box">
          <Search size={12} className="tag-search-icon" />
          <input
            type="text"
            placeholder="篩選標籤..."
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
          />
        </div>
      )}

      <div className="tag-list">
        {tags.length === 0 ? (
          <div className="tag-empty">尚無標籤</div>
        ) : visibleTags.length === 0 ? (
          <div className="tag-empty">找不到符合的標籤</div>
        ) : (
          visibleTags.map((item) => {
            const isActive = selectedTag === item.name;
            return (
              <button
                key={item.name}
                className={`tag-nav-item ${isActive ? "active" : ""}`}
                onClick={() => onSelectTag(isActive ? null : item.name)}
                title={`#${item.name}（${item.count} 篇）`}
              >
                <span className="tag-nav-label">
                  <Hash size={13} className="tag-hash-icon" />
                  <span className="tag-name-text">{item.name}</span>
                </span>
                <span className="tag-nav-count">{item.count}</span>
              </button>
            );
          })
        )}
      </div>
    </nav>
  );
}
