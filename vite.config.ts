import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

function expandTilde(p: string): string {
  const trimmed = p.trim();
  if (trimmed === "~" || trimmed.startsWith("~/")) {
    return path.join(os.homedir(), trimmed.slice(1));
  }
  return trimmed;
}

/**
 * Local dev proxy plugin so the app can also be tested via `npm run dev`
 * in a regular browser without CORS errors when Tauri runtime is not active.
 * In Tauri desktop mode, all requests & file sync go through Rust directly.
 */
function bearBlogDevProxy(): Plugin {
  return {
    name: "bearblog-dev-proxy",
    configureServer(server) {
      server.middlewares.use("/__bear_proxy", async (req, res) => {
        try {
          const subdomain = req.headers["x-bear-subdomain"] as string;
          const apiKey = req.headers["x-bear-api-key"] as string;
          if (!subdomain || !apiKey) {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: "Missing Bear Blog subdomain or API key" }));
            return;
          }

          const targetPath = (req.url || "/").replace(/^\//, "");
          const targetUrl = `https://bearblog.dev/${encodeURIComponent(subdomain)}/api/v1/${targetPath}`;

          let body: string | undefined;
          if (req.method && !["GET", "HEAD"].includes(req.method)) {
            body = await new Promise<string>((resolve, reject) => {
              const chunks: Buffer[] = [];
              req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
              req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
              req.on("error", reject);
            });
          }

          const upstream = await fetch(targetUrl, {
            method: req.method,
            headers: {
              Authorization: `Bearer ${apiKey}`,
              ...(body ? { "Content-Type": "application/json" } : {}),
            },
            body: body || undefined,
          });

          res.statusCode = upstream.status;
          const contentType = upstream.headers.get("content-type");
          if (contentType) res.setHeader("Content-Type", contentType);
          const retryAfter = upstream.headers.get("retry-after");
          if (retryAfter) res.setHeader("Retry-After", retryAfter);
          const text = await upstream.text();
          res.end(text);
        } catch (err) {
          res.statusCode = 502;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: String(err) }));
        }
      });

      server.middlewares.use("/__local_sync", async (req, res) => {
        try {
          res.setHeader("Content-Type", "application/json");
          const urlObj = new URL(req.url || "/", "http://localhost");
          if (urlObj.pathname === "/default-dir" && req.method === "GET") {
            res.end(JSON.stringify({ dir: path.join(os.homedir(), "Documents", "BearMark") }));
            return;
          }
          if (urlObj.pathname === "/list" && req.method === "GET") {
            const syncDir = urlObj.searchParams.get("syncDir") || "";
            if (!syncDir.trim()) {
              res.end(JSON.stringify({ files: [], index: {} }));
              return;
            }
            const base = expandTilde(syncDir);
            let index: Record<string, unknown> = {};
            try {
              const rawIdx = await fs.readFile(path.join(base, ".bearmark-index.json"), "utf-8");
              index = JSON.parse(rawIdx);
            } catch {
              index = {};
            }
            const files: Array<{
              relative_path: string;
              subdir: string;
              filename: string;
              content: string;
              modified_ms: number;
            }> = [];
            for (const sub of ["posts", "pages"]) {
              const dir = path.join(base, sub);
              try {
                const entries = await fs.readdir(dir, { withFileTypes: true });
                for (const entry of entries) {
                  if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
                  const full = path.join(dir, entry.name);
                  const [content, stat] = await Promise.all([
                    fs.readFile(full, "utf-8"),
                    fs.stat(full),
                  ]);
                  files.push({
                    relative_path: `${sub}/${entry.name}`,
                    subdir: sub,
                    filename: entry.name,
                    content,
                    modified_ms: Math.round(stat.mtimeMs),
                  });
                }
              } catch {
                // subdir may not exist yet
              }
            }
            res.end(JSON.stringify({ files, index }));
            return;
          }
          if (urlObj.pathname === "/write" && req.method === "POST") {
            const raw = await new Promise<string>((resolve, reject) => {
              const chunks: Buffer[] = [];
              req.on("data", (c) => chunks.push(Buffer.from(c)));
              req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
              req.on("error", reject);
            });
            const { syncDir, subdir, filename, uid, content, metaJson, previousRelativePath } = JSON.parse(raw) as {
              syncDir: string;
              subdir: string;
              filename: string;
              uid?: string;
              content: string;
              metaJson?: string;
              previousRelativePath?: string;
            };
            const base = expandTilde(syncDir);
            const safeSub = subdir === "pages" ? "pages" : "posts";
            const dir = path.join(base, safeSub);
            await fs.mkdir(dir, { recursive: true });
            const safeName = filename.replace(/[/\\:*?"<>|]/g, "");
            const finalName = safeName.endsWith(".md") ? safeName : `${safeName}.md`;
            const relPath = `${safeSub}/${finalName}`;
            const filePath = path.join(dir, finalName);

            const idxPath = path.join(base, ".bearmark-index.json");
            let index: Record<string, { uid?: string }> = {};
            try {
              index = JSON.parse(await fs.readFile(idxPath, "utf-8"));
            } catch {
              index = {};
            }
            if (
              previousRelativePath &&
              !previousRelativePath.includes("..") &&
              previousRelativePath !== relPath
            ) {
              delete index[previousRelativePath];
              await fs.unlink(path.join(base, previousRelativePath)).catch(() => {});
            }
            if (uid) {
              for (const [k, v] of Object.entries(index)) {
                if (k !== relPath && v?.uid === uid) {
                  delete index[k];
                  await fs.unlink(path.join(base, k)).catch(() => {});
                }
              }
            }
            await fs.writeFile(filePath, content, "utf-8");
            if (metaJson) {
              try {
                index[relPath] = JSON.parse(metaJson);
                await fs.writeFile(idxPath, JSON.stringify(index, null, 2), "utf-8");
              } catch {
                // ignore
              }
            }
            res.end(JSON.stringify({ path: filePath }));
            return;
          }
          if (urlObj.pathname === "/delete" && req.method === "POST") {
            const raw = await new Promise<string>((resolve, reject) => {
              const chunks: Buffer[] = [];
              req.on("data", (c) => chunks.push(Buffer.from(c)));
              req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
              req.on("error", reject);
            });
            const { syncDir, relativePath, uid } = JSON.parse(raw) as {
              syncDir: string;
              relativePath?: string;
              uid?: string;
            };
            const base = expandTilde(syncDir);
            const idxPath = path.join(base, ".bearmark-index.json");
            let index: Record<string, { uid?: string }> = {};
            try {
              index = JSON.parse(await fs.readFile(idxPath, "utf-8"));
            } catch {
              index = {};
            }
            if (relativePath && !relativePath.includes("..")) {
              await fs.unlink(path.join(base, relativePath)).catch(() => {});
              delete index[relativePath];
            }
            if (uid) {
              for (const [k, v] of Object.entries(index)) {
                if (v?.uid === uid) {
                  delete index[k];
                  await fs.unlink(path.join(base, k)).catch(() => {});
                }
              }
            }
            await fs.writeFile(idxPath, JSON.stringify(index, null, 2), "utf-8").catch(() => {});
            res.end(JSON.stringify({ ok: true }));
            return;
          }
          if (urlObj.pathname === "/update-index" && req.method === "POST") {
            const raw = await new Promise<string>((resolve, reject) => {
              const chunks: Buffer[] = [];
              req.on("data", (c) => chunks.push(Buffer.from(c)));
              req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
              req.on("error", reject);
            });
            const { syncDir, entries } = JSON.parse(raw) as {
              syncDir: string;
              entries: Record<string, unknown>;
            };
            const base = expandTilde(syncDir);
            await fs.mkdir(base, { recursive: true });
            const idxPath = path.join(base, ".bearmark-index.json");
            let index: Record<string, unknown> = {};
            try {
              index = JSON.parse(await fs.readFile(idxPath, "utf-8"));
            } catch {
              index = {};
            }
            let updated = 0;
            for (const [k, v] of Object.entries(entries || {})) {
              index[k] = v;
              updated++;
            }
            await fs.writeFile(idxPath, JSON.stringify(index, null, 2), "utf-8");
            res.end(JSON.stringify({ updated }));
            return;
          }
          if (urlObj.pathname === "/download-image" && req.method === "POST") {
            const raw = await new Promise<string>((resolve, reject) => {
              const chunks: Buffer[] = [];
              req.on("data", (c) => chunks.push(Buffer.from(c)));
              req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
              req.on("error", reject);
            });
            const { syncDir, url } = JSON.parse(raw) as { syncDir: string; url: string };
            const base = expandTilde(syncDir);
            const imagesDir = path.join(base, "images");
            await fs.mkdir(imagesDir, { recursive: true });
            const mapPath = path.join(base, ".bearmark-images.json");
            let imgMap: Record<string, string> = {};
            try {
              imgMap = JSON.parse(await fs.readFile(mapPath, "utf-8"));
            } catch {
              imgMap = {};
            }
            if (imgMap[url]) {
              try {
                await fs.access(path.join(base, imgMap[url]));
                res.end(JSON.stringify({ relative_path: imgMap[url], skipped: true }));
                return;
              } catch {
                // re-download if missing
              }
            }
            const upstream = await fetch(url);
            if (!upstream.ok) {
              res.statusCode = 502;
              res.end(JSON.stringify({ error: `HTTP ${upstream.status}` }));
              return;
            }
            const buf = Buffer.from(await upstream.arrayBuffer());
            const cleanUrl = url.split("?")[0];
            const extMatch = cleanUrl.match(/\.([a-zA-Z0-9]{2,5})$/);
            const ext = extMatch ? extMatch[1].toLowerCase() : "png";
            const stem = path
              .basename(cleanUrl, extMatch ? extMatch[0] : "")
              .replace(/[^a-zA-Z0-9_-]/g, "")
              .slice(0, 48) || "img";
            const hash = Math.abs(
              Array.from(url).reduce((acc, ch) => ((acc << 5) - acc + ch.charCodeAt(0)) | 0, 0)
            ).toString(16).slice(0, 8);
            const filename = `${stem}-${hash}.${ext}`;
            const relPath = `images/${filename}`;
            await fs.writeFile(path.join(imagesDir, filename), buf);
            imgMap[url] = relPath;
            await fs.writeFile(mapPath, JSON.stringify(imgMap, null, 2), "utf-8");
            res.end(JSON.stringify({ relative_path: relPath, skipped: false }));
            return;
          }
          res.statusCode = 404;
          res.end(JSON.stringify({ error: "Not found" }));
        } catch (err) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String(err) }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), bearBlogDevProxy()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
});
