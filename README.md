# BearMark

專為 [Bear Blog API](https://docs.bearblog.dev/api/) 打造的本地桌面 Markdown 編輯器，基於 **Tauri 2 + React + TypeScript + CodeMirror 6** 開發。

## 功能特色

- **CodeMirror 6 分屏編輯器**：100% 保留原始 Markdown、內嵌 HTML 與 LaTeX 語法，支援即時預覽（KaTeX 數學公式 + GFM 表格 + 程式碼區塊），可切換分屏 / 純編輯 / 純預覽模式與深淺主題。
- **兩種 Metadata 編輯模式**：
  - **Bear 原生檔頭模式**（預設）：與 Bear Blog 官方編輯器一致，直接在文章最前面編輯 `title:`、`link:`、`published_date:`、`lang:`、`tags:` 等欄位。
  - **表單面板模式**：使用右側視覺化表單管理所有文章與 SEO 欄位。
- **熊掌記風格 `#` 標籤分類側邊欄**：最左側自動彙整所有 `#標籤`，支援多標籤共享同一篇文章、無標籤分類與快速篩選。
- **完整 Bear Blog API v1 整合與限流保護**：
  - 文章 CRUD：列表篩選（全部 / 已發布 / 草稿 / 排程、文章 / 頁面）、讀取全文、建立、更新、刪除。
  - **60 次/分鐘限流保護**：全域序列節流（預設間隔 `1100 ms`，可在設定調整），遇到 HTTP `429` 時自動讀取 `Retry-After` 標頭等待並重試。
- **Bear Blog 本地優先（Local-First）同步**：
  - 支援一鍵將全站文章與頁面同步為本地 `.md` 檔案（可選 **Bear 原生檔頭** 或 **YAML Frontmatter** 格式，自動分類至 `posts/` 與 `pages/`，並可隨時停止同步）。
  - 同步完成後自動切換為 **本地模式**（左側可自由切換 `本地` / `線上 API`），瀏覽列表、標籤分類與開檔皆零 API 消耗；儲存或發布時先存本地再自動推送更新到 Bear Blog 線上。
  - 支援一鍵在 Finder 開啟同步目錄，刪除文章時同步清理線上與本地檔案。
- **安全與零 CORS 問題**：在 Tauri 桌面模式下，所有 Bear Blog API 請求皆透過 Rust (`reqwest`) 發送，API Key 以 `0600` 權限儲存於本機系統設定目錄。

---

## 技術棧與開源套件清單

> **維護規範**：以後專案每新增一個外部開源套件或使用到的專案，必須同步更新本區塊，記錄其名稱、版本、授權與用途說明。

### 1. 桌面應用框架與後端（Rust）

| 技術 / 開源專案 | 版本 | 授權 | 用途說明 |
| :--- | :--- | :--- | :--- |
| **Tauri 2** (`tauri`, `tauri-build`, `@tauri-apps/api`, `@tauri-apps/cli`) | `2.x` | MIT / Apache-2.0 | 跨平台原生桌面外殼，使用系統 WebView 取代 Electron |
| **Rust** | Edition `2021` | MIT / Apache-2.0 | 後端原生邏輯（本機設定檔讀寫、本地 `.md` 同步寫入、開啟 Finder） |
| **reqwest** (`rustls-tls`, `json`) | `0.12` | MIT / Apache-2.0 | 發送 Bear Blog API v1 HTTP 請求並讀取 `Retry-After` 標頭（零 CORS 問題） |
| **serde** / **serde_json** | `1.x` | MIT / Apache-2.0 | Rust 與前端之間的設定檔與 API JSON 序列化 |

### 2. 前端框架與建置工具（TypeScript / Web）

| 技術 / 開源專案 | 版本 | 授權 | 用途說明 |
| :--- | :--- | :--- | :--- |
| **React** (`react`, `react-dom`) | `19.x` | MIT | 使用者介面元件與狀態管理 |
| **TypeScript** | `5.7` | Apache-2.0 | 靜態型別檢查與 Bear Blog API 資料結構定義 |
| **Vite** (`vite`, `@vitejs/plugin-react`) | `6.x` | MIT | 前端開發伺服器、打包建置，以及瀏覽器開發模式的本地 API/同步代理 |
| **Lucide React** (`lucide-react`) | `0.475` | ISC | 介面圖示庫（側邊欄、格式化工具列、`#` 標籤分類等） |

### 3. 開源 Markdown 編輯器核心（CodeMirror 6）

| 開源套件 | 版本 | 授權 | 用途說明 |
| :--- | :--- | :--- | :--- |
| **CodeMirror 6** (`@codemirror/view`, `@codemirror/state`, `@codemirror/commands`) | `6.x` | MIT | 核心文字編輯器、游標、復原/重做歷史、快捷鍵綁定 |
| **@codemirror/lang-markdown** | `6.3` | MIT | Markdown 語法解析 |
| **@codemirror/language** / **@codemirror/language-data** | `6.x` | MIT | Fenced code blocks 多語言程式碼高亮 |
| **@codemirror/search** | `6.5` | MIT | 編輯器內搜尋與選取匹配高亮 |
| **@codemirror/autocomplete** | `6.18` | MIT | 編輯器自動補全基礎支援 |
| **@lezer/highlight** | `1.2` | MIT | 語法樹高亮標籤定義（支援深淺主題動態切換） |

### 4. Markdown 預覽、數學公式與安全過濾

| 開源套件 | 版本 | 授權 | 用途說明 |
| :--- | :--- | :--- | :--- |
| **Marked** (`marked`) | `15.x` | MIT | 將 Markdown 即時渲染為 HTML（支援 GFM 表格與換行） |
| **KaTeX** (`katex`) + **marked-katex-extension** | `0.16` / `5.1` | MIT | 渲染 Bear Blog 支援的 LaTeX 數學公式（`$...$`、`$$...$$`） |
| **DOMPurify** (`dompurify`) | `3.2` | Apache-2.0 / MPL-2.0 | 過濾預覽區 HTML，兼顧 Bear Blog 內嵌 HTML 與 XSS 防護 |

### 5. 專案自研核心模組

- `src/services/bearApi.ts`：Bear Blog API v1 客戶端、全域請求節流排隊器與 `429 Retry-After` 自動重試機制
- `src/services/localSync.ts` 與 `src-tauri/src/lib.rs`：全站/單篇本地 `.md` 同步引擎（支援 Bear 原生檔頭與 YAML Frontmatter）
- `src/utils/bearHeader.ts`：Bear Blog 原生檔頭（`title:`、`link:`、`published_date:`、`tags:` 等）雙向解析與序列化工具
- `src/components/TagSidebar.tsx`：熊掌記風格 `#` 標籤分類側邊欄

---

## 快速開始

### 1. 安裝依賴
```bash
npm install
```

### 2. 以 Tauri 原生桌面 App 啟動（需安裝 Rust）
若本機尚未安裝 Rust，請先執行：
```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```
安裝完成後載入環境變數並啟動桌面版：
```bash
source "$HOME/.cargo/env"
npm run tauri dev
```
打包 macOS `.app` / `.dmg` 安裝檔：
```bash
npm run tauri build
```

### 3. （免安裝 Rust）先在本地瀏覽器試用
```bash
npm run dev
```
打開 `http://localhost:1420` 即可使用全部功能。

## 快捷鍵

- `Cmd/Ctrl + S`：儲存到本地並自動同步更新到 Bear Blog 線上
- `Cmd/Ctrl + B`：粗體
- `Cmd/Ctrl + I`：斜體
- `Cmd/Ctrl + K`：插入連結

---

## 開發日記（Development Log）

### 2026-11-21

1. **技術選型與專案初始化（BearMark v0.1）**
   - 調研 Bear Blog API v1 規格（`https://bearblog.dev/{subdomain}/api/v1/`，Bearer Token 驗證、`post/` CRUD 與完整 Metadata 欄位）。
   - 選定 **Tauri 2 + React 19 + TypeScript + Vite 6 + CodeMirror 6** 架構，確保 100% 保留原始 Markdown、內嵌 HTML 與 LaTeX 語法，並以 Rust (`reqwest`) 解決 CORS 與金鑰本機 `0600` 權限儲存問題。
   - 建立專案骨架、Tauri 2 後端（`src-tauri/src/lib.rs`）、CodeMirror 6 分屏編輯器與 KaTeX / DOMPurify 即時預覽、文章側邊欄、Metadata 面板與設定視窗，並補上應用程式圖示（`src-tauri/icons/icon.png`）。
   - 同時在 `vite.config.ts` 加入本地開發代理，讓純瀏覽器模式（`npm run dev`）也能無 CORS 測試。

2. **Bear Blog 內容同步到本地（`.md` 備份）**
   - 在 Rust 後端新增 `get_default_sync_dir`、`write_local_post`、`open_sync_dir` 指令，支援 `~` 路徑展開與依 `uid` 自動清理改名後的舊檔。
   - 新增 `src/services/localSync.ts`，實作一鍵全站分頁抓取、進度條顯示、單篇即時匯出、儲存自動同步與 Finder 一鍵開啟同步目錄。

3. **Bear 原生檔頭編輯模式**
   - 新增 `src/utils/bearHeader.ts`，支援與 Bear Blog 官方一致的文章頂部 `key: value` 檔頭格式（`title:`、`link:`、`published_date:`、`lang:`、`tags:` 等），空一行接正文。
   - 上方工具列新增 **`原生檔頭` | `表單面板`** 雙模式切換；即時預覽自動分離檔頭與正文，儲存時自動將 `YYYY-MM-DD HH:mm` 轉成帶本機時區的 ISO-8601 格式送交 API。
   - 本地同步檔案亦支援選擇 **Bear 原生檔頭** 或 **YAML Frontmatter (`---`)** 格式。

4. **API 限流保護（429 + `Retry-After`）**
   - 針對 Bear Blog 每分鐘 60 次請求限制，在 Rust 後端與 Vite 代理回傳 HTTP `Retry-After` 標頭。
   - 在 `src/services/bearApi.ts` 加入全域序列節流排隊器（預設請求間隔 `1100 ms`，可在設定調整），遇到 `429` 自動依 `Retry-After` 等待並重試最多 3 次。
   - 全站同步改為嚴格序列下載並新增 **「停止同步」** 按鈕，可隨時安全中斷。

5. **熊掌記風格 `#` 標籤分類側邊欄**
   - 新增 `src/components/TagSidebar.tsx`，在最左側建立獨立的 `#` 標籤導覽欄（含 `全部文章`、`無標籤`、自動彙整 `#標籤` 與篇數統計、標籤搜尋框）。
   - 支援多標籤共享同一篇文章，點選側邊欄 `#標籤` 或文章卡片上的標籤膠囊即可即時篩選。

6. **本地優先（Local-First）與自動推送線上**
   - 在 Rust 後端新增 `list_local_posts` 與 `delete_local_post`，並以 `.bearmark-index.json` 維護本地 `.md` 與 Bear Blog `uid` / 狀態 / 網址的對應關係。
   - 一鍵同步完成或重新啟動軟體時，若本地已有檔案會自動切換為 **`本地`** 模式（左側可自由切換 `本地` / `線上 API`），瀏覽、篩選與開檔完全零 API 消耗。
   - 編輯後儲存/發布會先即時寫入本地 `.md`，再自動推送更新到 Bear Blog 線上並回寫最新索引；刪除文章時亦同步清理線上與本地檔案。

7. **文件維護**
   - 在 `README.md` 補齊完整技術棧、開源套件授權清單與維護規範，並新增本開發日記。

### 2026-11-22

8. **圖片同步到本地 + 內建 Bear Blog 媒體庫上傳視窗**
   - 因 Bear Blog API v1 無圖片上傳接口，實作雙向圖片方案（無需新增外部套件）：
     - **線上圖片下載備份**：Rust 後端新增 `download_image_to_local`，掃描文章內的 Markdown/HTML 圖片與 `meta_image` 連結，自動下載備份到 `{同步資料夾}/images/` 並以 `.bearmark-images.json` 去重快取（不消耗 Bear Blog 每分鐘 60 次 API 額度）；側邊欄新增一鍵備份圖片按鈕，且每次儲存文章時自動備份該篇新圖片。
     - **登入上傳到 Bear Blog 本身**：Rust 後端新增 `open_bear_media_window`，在編輯器工具列點擊 **「Bear 媒體庫」** 會開啟 Tauri 內建原生視窗直連 `https://bearblog.dev/{subdomain}/dashboard/media/`，透過 Bear Blog 官方頁面登入一次（WKWebView 自動持久保存登入狀態）即可直接上傳本地圖片到 Bear Blog 並複製連結貼回編輯器。

9. **修復本地文章狀態顯示與防止重複發布**
   - Rust 後端新增 `update_local_index`，並新增 `reconcileLocalIndexWithOnline` 與 `findExistingOnlinePost`：
     - 啟動或點擊重新整理時，自動以線上清單（每頁 20 篇、極省 API 次數）比對本地 `.md` 的 `uid` / `slug` / `title`，補齊 `.bearmark-index.json`，讓本地文章正確顯示 `已發布` / `草稿` / `排程` 狀態。
     - 全站同步時合併清單與詳情欄位，避免遺失 `status` 與 `publish`。
     - 儲存或發布本地文章前，若尚未綁定遠端 `uid`，會先自動比對線上是否已有相同 `slug` 或標題的文章，有的話直接走 `PATCH` 覆蓋原文章，不再產生重複文章。

10. **原地修正 `link` 防重複草稿、右鍵刪除與雙指滑動三段式側邊欄手勢**
    - **原地覆蓋修正後的 `link`**：`write_local_post` 支援傳入 `previous_relative_path`，當 Bear Blog 自動修正 `link`（slug）造成檔名變更時，直接替換原本的本地草稿檔案與索引，不再殘留重複草稿。
    - **右鍵快速刪除**：在文章列表項目上按右鍵可彈出選單直接刪除文章（改用內建兩段式確認取代 Tauri WebView 不支援的 `window.confirm`，並提供「僅刪除此本地檔案」與「永久刪除（線上 + 本地）」兩種選項，同時在線上回傳 404 時仍可正常清理本地殘留重複檔）。
    - **雙指左右滑動手勢（三段式專注切換）**：雙指往左滑第一次隱藏標籤欄、第二次隱藏文章列表進入純編輯器；在純編輯器畫面雙指往右滑第一次恢復文章列表、第二次恢復標籤欄（具備慣性防誤觸冷卻，且不干擾程式碼區塊與表格水平捲動）。

### 2026-11-23

11. **雙指滑動平滑過渡動畫 + 覆盤修復「發布後文章消失」問題**
    - **平滑滑動過渡**：將標籤欄與文章列表改為常駐 DOM 搭配 CSS `width` / `opacity` / `translateX` 緩動過渡（`0.26s cubic-bezier(0.22, 1, 0.36, 1)`），雙指左右滑動收合與展開不再突兀跳動。
    - **防 macOS 大小寫檔名誤刪**：`src-tauri/src/lib.rs` 的 `write_local_post` 與 `cleanup_stale_uid_files` 改為「先寫入新檔、成功後再清理舊檔」，並加上大小寫不敏感比對（避免 macOS APFS 下 `slug` 大小寫修正時把剛寫入的檔案刪掉）。
    - **安全合併 API 回傳欄位**：`handleSavePost` 完整保留 `nextDraft` 作為回退值，避免 Bear Blog API 局部回傳（缺少或空字串的 `content` / `tags` / `title` / `published_date`）覆蓋並清空本地文章。
    - **發布後篩選與排程提示**：發布文章導致狀態改變（例如從「草稿」變為「已發布」或「排程」）時，自動切換回「全部」視圖並明確提示排程狀態，避免文章因篩選條件突然從列表中隱藏。

12. **新建文章秒速儲存/發布 + 輸入即時自動存檔 + 標籤分類智慧聯動**
    - **修復新建文章儲存/發布耗時 ~20 秒的瓶頸**：原本新建文章送出前會呼叫 `findExistingOnlinePost` 逐頁掃描全站線上清單（354 篇 = 18 頁 × 1.1 秒 ≈ 20 秒）；改為直接在記憶體中比對 `localPosts`（0 毫秒、0 次 API 請求），新建儲存與發布皆恢復為單次 API 請求（< 0.5 秒）。
    - **輸入即時自動儲存本地**：編輯時停止輸入 600ms 即自動寫入本地 `.md` 並即時更新清單，切換文章自動落盤、不須手動點擊「儲存」。
    - **新建文章與 `#標籤` / `無標籤` 聯動**：在「全部文章」或「無標籤」新建文章時立即出現在「無標籤」分類，輸入標籤後自動跳轉至對應 `#標籤`；在特定 `#標籤` 分類下新建文章時，自動於文章檔頭填入該標籤。
    - **根治編輯與發布時產生多餘草稿**：本地自動儲存改為全程原地覆寫同一個固定檔名並序列排隊（不再因打字過程中標題變動而反覆改名產生多個草稿）；按下發布時會立即取消待觸發的自動儲存計時器，並在線上發布成功後一併清理臨時 `local-*` 草稿檔。

