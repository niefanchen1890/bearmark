import { useEffect, useState } from "react";
import { CheckCircle2, Eye, EyeOff, Folder, X } from "lucide-react";
import type { BearConfig, SyncFormat } from "../types/bear";
import { testConnection } from "../services/bearApi";
import { getDefaultSyncDir } from "../services/localSync";

interface SettingsModalProps {
  config: BearConfig;
  onSave: (config: BearConfig) => Promise<void>;
  onClose: () => void;
}

export function SettingsModal({ config, onSave, onClose }: SettingsModalProps) {
  const [subdomain, setSubdomain] = useState(config.subdomain);
  const [apiKey, setApiKey] = useState(config.api_key);
  const [syncDir, setSyncDir] = useState(config.sync_dir);
  const [autoSyncOnSave, setAutoSyncOnSave] = useState(config.auto_sync_on_save);
  const [syncFormat, setSyncFormat] = useState<SyncFormat>(config.sync_format || "bear");
  const [requestIntervalMs, setRequestIntervalMs] = useState(
    String(config.request_interval_ms || 1100)
  );
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!syncDir) {
      getDefaultSyncDir()
        .then((dir) => setSyncDir((prev) => prev || dir))
        .catch(() => {});
    }
  }, [syncDir]);

  const normalizedConfig = (): BearConfig => ({
    subdomain: subdomain
      .trim()
      .replace(/^https?:\/\//, "")
      .replace(/\.bearblog\.dev.*$/, "")
      .replace(/^\/+|\/+$/g, ""),
    api_key: apiKey.trim(),
    sync_dir: syncDir.trim(),
    auto_sync_on_save: autoSyncOnSave,
    sync_format: syncFormat,
    request_interval_ms: Math.max(200, Number.parseInt(requestIntervalMs, 10) || 1100),
  });

  const handleTest = async () => {
    setTesting(true);
    setStatusMsg(null);
    try {
      const cfg = normalizedConfig();
      const count = await testConnection(cfg);
      setStatusMsg({
        type: "ok",
        text: `連線成功！偵測到 ${count} 篇文章。`,
      });
    } catch (err) {
      setStatusMsg({
        type: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    try {
      await onSave(normalizedConfig());
      onClose();
    } catch (err) {
      setStatusMsg({
        type: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Bear Blog API 設定</h2>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSave} className="modal-body">
          <p className="modal-desc">
            請在 Bear Blog 後台的{" "}
            <strong>Settings → API</strong> 產生 API Key。即使你使用自訂網域，
            Subdomain 欄位仍須填寫你的 Bear 原始子網域。
          </p>

          <div className="field">
            <label>Bear Subdomain</label>
            <div className="input-affix">
              <span className="affix-prefix">https://bearblog.dev/</span>
              <input
                type="text"
                placeholder="your-blog"
                value={subdomain}
                onChange={(e) => setSubdomain(e.target.value)}
                required
              />
              <span className="affix-suffix">/api/v1/</span>
            </div>
          </div>

          <div className="field">
            <label>API Key (Bearer Token)</label>
            <div className="input-password">
              <input
                type={showKey ? "text" : "password"}
                placeholder="貼上你的 Bear Blog API Key"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                required
              />
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowKey((s) => !s)}
                title={showKey ? "隱藏" : "顯示"}
              >
                {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
            <span className="field-hint">
              金鑰僅儲存在本機設定檔（權限 0600），不會傳送至第三方伺服器。
            </span>
          </div>

          <div className="field">
            <label>本地同步資料夾（匯出含 YAML Frontmatter 的 .md 檔案）</label>
            <div className="input-password">
              <input
                type="text"
                placeholder="~/Documents/BearMark"
                value={syncDir}
                onChange={(e) => setSyncDir(e.target.value)}
              />
              <button
                type="button"
                className="icon-btn"
                onClick={async () => {
                  try {
                    const dir = await getDefaultSyncDir();
                    setSyncDir(dir);
                  } catch {
                    setSyncDir("~/Documents/BearMark");
                  }
                }}
                title="填入預設資料夾"
              >
                <Folder size={15} />
              </button>
            </div>
            <span className="field-hint">
              文章會儲存在 <code>posts/</code>，頁面會儲存在 <code>pages/</code>，支援 <code>~</code> 路徑。
            </span>
          </div>

          <div className="field">
            <label>本地同步 .md 檔頭格式</label>
            <div className="segmented-format">
              <button
                type="button"
                className={syncFormat === "bear" ? "active" : ""}
                onClick={() => setSyncFormat("bear")}
              >
                Bear 原生檔頭（title: / link: / tags:）
              </button>
              <button
                type="button"
                className={syncFormat === "yaml" ? "active" : ""}
                onClick={() => setSyncFormat("yaml")}
              >
                YAML Frontmatter（---）
              </button>
            </div>
          </div>

          <div className="field">
            <label>API 請求間隔時間（毫秒，防止 429 限流）</label>
            <input
              type="number"
              min={200}
              step={100}
              value={requestIntervalMs}
              onChange={(e) => setRequestIntervalMs(e.target.value)}
            />
            <span className="field-hint">
              Bear Blog 限制每分鐘 60 次請求（約 1 次/秒），建議設定 <code>1100</code> ms 以上。若仍遇到 429 會自動依 <code>Retry-After</code> 等待並重試。
            </span>
          </div>

          <label className="toggle-row">
            <div>
              <strong>儲存 / 發布時自動同步到本地</strong>
              <span>每次更新文章後，自動將最新內容寫入本地 .md 檔案</span>
            </div>
            <input
              type="checkbox"
              checked={autoSyncOnSave}
              onChange={(e) => setAutoSyncOnSave(e.target.checked)}
            />
          </label>

          {statusMsg && (
            <div className={`status-banner ${statusMsg.type}`}>
              {statusMsg.type === "ok" && <CheckCircle2 size={15} />}
              <span>{statusMsg.text}</span>
            </div>
          )}

          <div className="modal-footer">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleTest}
              disabled={testing || !subdomain.trim() || !apiKey.trim()}
            >
              {testing ? "測試連線中..." : "測試連線"}
            </button>
            <div className="modal-footer-right">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                取消
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={saving || !subdomain.trim() || !apiKey.trim()}
              >
                {saving ? "儲存中..." : "儲存並連線"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
