import { useState } from "react";
import { ExternalLink, Trash2, X } from "lucide-react";
import type { PostDraftState } from "../types/bear";

interface MetadataPanelProps {
  draft: PostDraftState;
  onChange: (patch: Partial<PostDraftState>) => void;
  onDelete?: () => void;
  deleting: boolean;
  onClose: () => void;
}

/**
 * Convert ISO timestamp (e.g. 2026-09-11T12:00:00Z) to local datetime-local input value
 */
function toDatetimeLocalValue(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

/**
 * Convert datetime-local value back to ISO string with local timezone offset
 */
function fromDatetimeLocalValue(val: string): string {
  if (!val) return "";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return val;
  const offsetMin = -d.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const absMin = Math.abs(offsetMin);
  const hh = String(Math.floor(absMin / 60)).padStart(2, "0");
  const mm = String(absMin % 60).padStart(2, "0");
  return `${val}:00${sign}${hh}:${mm}`;
}

export function MetadataPanel({
  draft,
  onChange,
  onDelete,
  deleting,
  onClose,
}: MetadataPanelProps) {
  const [tagInput, setTagInput] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const addTagsFromInput = (raw: string) => {
    const newTags = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (newTags.length === 0) return;
    const merged = Array.from(new Set([...draft.tags, ...newTags]));
    onChange({ tags: merged });
    setTagInput("");
  };

  const removeTag = (tag: string) => {
    onChange({ tags: draft.tags.filter((t) => t !== tag) });
  };

  return (
    <aside className="meta-panel">
      <div className="meta-panel-header">
        <h3>文章 Metadata</h3>
        <button className="icon-btn" onClick={onClose} title="收合 Metadata 面板">
          <X size={16} />
        </button>
      </div>

      <div className="meta-panel-body">
        {/* Publish & Core switches */}
        <div className="meta-section">
          <label className="toggle-row">
            <div>
              <strong>發布狀態 (publish)</strong>
              <span>開啟即發布，關閉為草稿</span>
            </div>
            <input
              type="checkbox"
              checked={draft.publish}
              onChange={(e) => onChange({ publish: e.target.checked })}
            />
          </label>

          <label className="toggle-row">
            <div>
              <strong>靜態頁面 (is_page)</strong>
              <span>勾選後會作為獨立頁面而非文章</span>
            </div>
            <input
              type="checkbox"
              checked={draft.is_page}
              onChange={(e) => onChange({ is_page: e.target.checked })}
            />
          </label>

          <label className="toggle-row">
            <div>
              <strong>公開探索 (discoverable)</strong>
              <span>是否顯示在 Bear Blog Discovery Feed</span>
            </div>
            <input
              type="checkbox"
              checked={draft.discoverable}
              onChange={(e) => onChange({ discoverable: e.target.checked })}
            />
          </label>
        </div>

        {/* Slug & Date */}
        <div className="meta-section">
          <div className="field">
            <label>網址代稱 (slug)</label>
            <input
              type="text"
              placeholder="留空則由標題自動產生"
              value={draft.slug}
              onChange={(e) => onChange({ slug: e.target.value })}
            />
          </div>

          <div className="field">
            <label>發布 / 排程時間 (published_date)</label>
            <input
              type="datetime-local"
              value={toDatetimeLocalValue(draft.published_date)}
              onChange={(e) =>
                onChange({ published_date: fromDatetimeLocalValue(e.target.value) })
              }
            />
            <span className="field-hint">設定未來時間並勾選發布即可排程</span>
          </div>

          <div className="field">
            <label>標籤 (tags)</label>
            <div className="tag-pills">
              {draft.tags.map((tag) => (
                <span key={tag} className="tag-pill">
                  #{tag}
                  <button
                    type="button"
                    onClick={() => removeTag(tag)}
                    aria-label={`移除標籤 ${tag}`}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <input
              type="text"
              placeholder="輸入標籤後按 Enter 或逗號新增"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === ",") {
                  e.preventDefault();
                  addTagsFromInput(tagInput);
                }
              }}
              onBlur={() => {
                if (tagInput.trim()) addTagsFromInput(tagInput);
              }}
            />
          </div>
        </div>

        {/* SEO & Advanced */}
        <div className="meta-section">
          <div className="meta-section-title">SEO 與進階欄位</div>

          <div className="field">
            <label>Meta Description</label>
            <textarea
              rows={3}
              placeholder="文章摘要描述..."
              value={draft.meta_description}
              onChange={(e) => onChange({ meta_description: e.target.value })}
            />
          </div>

          <div className="field">
            <label>Meta Image URL</label>
            <input
              type="url"
              placeholder="https://..."
              value={draft.meta_image}
              onChange={(e) => onChange({ meta_image: e.target.value })}
            />
          </div>

          <div className="field">
            <label>Canonical URL</label>
            <input
              type="url"
              placeholder="https://..."
              value={draft.canonical_url}
              onChange={(e) => onChange({ canonical_url: e.target.value })}
            />
          </div>

          <div className="field">
            <label>別名轉址 (alias)</label>
            <input
              type="text"
              placeholder="例如 2024/old-slug"
              value={draft.alias}
              onChange={(e) => onChange({ alias: e.target.value })}
            />
          </div>

          <div className="field-row">
            <div className="field">
              <label>語系 (lang)</label>
              <input
                type="text"
                placeholder="zh-Hant"
                value={draft.lang}
                onChange={(e) => onChange({ lang: e.target.value })}
              />
            </div>
            <div className="field">
              <label>CSS Class (class_name)</label>
              <input
                type="text"
                placeholder="custom-post"
                value={draft.class_name}
                onChange={(e) => onChange({ class_name: e.target.value })}
              />
            </div>
          </div>
        </div>

        {/* Read-only Info */}
        {draft.uid && (
          <div className="meta-section meta-info">
            <div className="meta-info-row">
              <span>UID</span>
              <code>{draft.uid}</code>
            </div>
            {draft.last_modified && (
              <div className="meta-info-row">
                <span>最後修改</span>
                <span>{new Date(draft.last_modified).toLocaleString("zh-TW")}</span>
              </div>
            )}
            {draft.url && (
              <a
                href={draft.url}
                target="_blank"
                rel="noreferrer"
                className="meta-link"
              >
                <ExternalLink size={13} />
                在瀏覽器檢視文章
              </a>
            )}
          </div>
        )}

        {/* Delete danger zone */}
        {draft.uid && onDelete && (
          <div className="meta-section danger-zone">
            {!confirmDelete ? (
              <button
                className="btn btn-danger-outline btn-full"
                onClick={() => setConfirmDelete(true)}
                disabled={deleting}
              >
                <Trash2 size={14} />
                永久刪除這篇文章
              </button>
            ) : (
              <div className="confirm-delete-box">
                <p>確定要從 Bear Blog 永久刪除嗎？此操作無法復原。</p>
                <div className="confirm-delete-actions">
                  <button
                    className="btn btn-secondary"
                    onClick={() => setConfirmDelete(false)}
                    disabled={deleting}
                  >
                    取消
                  </button>
                  <button
                    className="btn btn-danger"
                    onClick={() => {
                      setConfirmDelete(false);
                      onDelete();
                    }}
                    disabled={deleting}
                  >
                    {deleting ? "刪除中..." : "確認刪除"}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
