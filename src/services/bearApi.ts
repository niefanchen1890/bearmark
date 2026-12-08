import { invoke } from "@tauri-apps/api/core";
import type {
  BearConfig,
  BearPost,
  BearPostListResponse,
  BearPostPayload,
  PostStatusFilter,
} from "../types/bear";

const LOCAL_STORAGE_KEY = "bearmark_config_v1";
export const DEFAULT_REQUEST_INTERVAL_MS = 1100;

interface BearHttpResponse {
  status: number;
  body: string;
  retry_after?: number | null;
}

export interface RequestControlOptions {
  signal?: AbortSignal;
  onRateLimitWait?: (seconds: number) => void;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("已取消同步", "AbortError"));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException("已取消同步", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

// Global serialized queue so all Bear Blog API calls respect the 60 req/min limit
let queueTail: Promise<unknown> = Promise.resolve();
let lastRequestAt = 0;

function enqueueThrottled<T>(
  intervalMs: number,
  signal: AbortSignal | undefined,
  task: () => Promise<T>
): Promise<T> {
  const run = async (): Promise<T> => {
    if (signal?.aborted) {
      throw new DOMException("已取消同步", "AbortError");
    }
    const safeInterval = Math.max(200, intervalMs || DEFAULT_REQUEST_INTERVAL_MS);
    const elapsed = Date.now() - lastRequestAt;
    if (lastRequestAt > 0 && elapsed < safeInterval) {
      await sleep(safeInterval - elapsed, signal);
    }
    lastRequestAt = Date.now();
    return task();
  };

  const next = queueTail.then(run, run);
  queueTail = next.catch(() => {});
  return next;
}

export async function loadConfig(): Promise<BearConfig> {
  if (isTauriRuntime()) {
    const cfg = await invoke<Partial<BearConfig>>("load_config");
    return {
      subdomain: cfg.subdomain ?? "",
      api_key: cfg.api_key ?? "",
      sync_dir: cfg.sync_dir ?? "",
      auto_sync_on_save: cfg.auto_sync_on_save ?? true,
      sync_format: cfg.sync_format === "yaml" ? "yaml" : "bear",
      request_interval_ms:
        typeof cfg.request_interval_ms === "number" && cfg.request_interval_ms >= 200
          ? cfg.request_interval_ms
          : DEFAULT_REQUEST_INTERVAL_MS,
    };
  }
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) {
      return {
        subdomain: "",
        api_key: "",
        sync_dir: "",
        auto_sync_on_save: true,
        sync_format: "bear",
        request_interval_ms: DEFAULT_REQUEST_INTERVAL_MS,
      };
    }
    const parsed = JSON.parse(raw) as Partial<BearConfig>;
    return {
      subdomain: parsed.subdomain ?? "",
      api_key: parsed.api_key ?? "",
      sync_dir: parsed.sync_dir ?? "",
      auto_sync_on_save: parsed.auto_sync_on_save ?? true,
      sync_format: parsed.sync_format === "yaml" ? "yaml" : "bear",
      request_interval_ms:
        typeof parsed.request_interval_ms === "number" && parsed.request_interval_ms >= 200
          ? parsed.request_interval_ms
          : DEFAULT_REQUEST_INTERVAL_MS,
    };
  } catch {
    return {
      subdomain: "",
      api_key: "",
      sync_dir: "",
      auto_sync_on_save: true,
      sync_format: "bear",
      request_interval_ms: DEFAULT_REQUEST_INTERVAL_MS,
    };
  }
}

export async function saveConfig(config: BearConfig): Promise<void> {
  const interval = Number(config.request_interval_ms);
  const clean: BearConfig = {
    subdomain: config.subdomain
      .trim()
      .replace(/^https?:\/\//, "")
      .replace(/\.bearblog\.dev.*$/, "")
      .replace(/^\/+|\/+$/g, ""),
    api_key: config.api_key.trim(),
    sync_dir: (config.sync_dir ?? "").trim(),
    auto_sync_on_save: Boolean(config.auto_sync_on_save),
    sync_format: config.sync_format === "yaml" ? "yaml" : "bear",
    request_interval_ms:
      Number.isFinite(interval) && interval >= 200
        ? Math.round(interval)
        : DEFAULT_REQUEST_INTERVAL_MS,
  };
  if (isTauriRuntime()) {
    await invoke("save_config", { config: clean });
    return;
  }
  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(clean));
}

async function rawRequestOnce(
  config: BearConfig,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  payload?: unknown,
  signal?: AbortSignal
): Promise<BearHttpResponse> {
  const body = payload !== undefined ? JSON.stringify(payload) : undefined;

  if (isTauriRuntime()) {
    return invoke<BearHttpResponse>("bear_request", {
      subdomain: config.subdomain,
      apiKey: config.api_key,
      method,
      path,
      body: body ?? null,
    });
  }

  const res = await fetch(`/__bear_proxy/${path.replace(/^\//, "")}`, {
    method,
    headers: {
      "x-bear-subdomain": config.subdomain,
      "x-bear-api-key": config.api_key,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body,
    signal,
  });

  const retryHeader = res.headers.get("retry-after");
  const retryParsed = retryHeader ? Number.parseInt(retryHeader, 10) : NaN;

  return {
    status: res.status,
    body: await res.text(),
    retry_after: Number.isFinite(retryParsed) ? retryParsed : null,
  };
}

/**
 * Throttled Bear Blog API request with automatic 429 Retry-After backoff.
 */
async function rawRequest(
  config: BearConfig,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  payload?: unknown,
  ctrl?: RequestControlOptions
): Promise<BearHttpResponse> {
  const maxRetries = 3;
  const intervalMs = config.request_interval_ms || DEFAULT_REQUEST_INTERVAL_MS;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const resp = await enqueueThrottled(intervalMs, ctrl?.signal, () =>
      rawRequestOnce(config, method, path, payload, ctrl?.signal)
    );

    if (resp.status !== 429 || attempt === maxRetries) {
      return resp;
    }

    const waitSec =
      resp.retry_after && resp.retry_after > 0
        ? resp.retry_after
        : Math.min(60, 5 * (attempt + 1));

    ctrl?.onRateLimitWait?.(waitSec);
    await sleep((waitSec + 1) * 1000, ctrl?.signal);
    lastRequestAt = Date.now();
  }

  throw new Error("Bear Blog API 達到速率限制（429），請稍後再試");
}

function parseError(status: number, body: string): Error {
  let detail = body;
  try {
    const json = JSON.parse(body);
    detail = json.error || json.detail || json.message || JSON.stringify(json);
  } catch {
    // keep raw text
  }
  if (status === 429) {
    return new Error(`Bear Blog API 限流 (429): ${detail || "請求過快，請調高請求間隔時間"}`);
  }
  return new Error(`Bear Blog API 錯誤 (${status}): ${detail || "未知錯誤"}`);
}

export async function listPosts(
  config: BearConfig,
  options: {
    page?: number;
    status?: PostStatusFilter;
    isPage?: "all" | "posts" | "pages";
  } = {},
  ctrl?: RequestControlOptions
): Promise<BearPostListResponse> {
  const params = new URLSearchParams();
  if (options.page && options.page > 1) {
    params.set("page", String(options.page));
  }
  if (options.status && options.status !== "all") {
    params.set("status", options.status);
  }
  if (options.isPage === "posts") {
    params.set("is_page", "false");
  } else if (options.isPage === "pages") {
    params.set("is_page", "true");
  }

  const qs = params.toString();
  const path = qs ? `post/?${qs}` : "post/";
  const resp = await rawRequest(config, "GET", path, undefined, ctrl);

  if (resp.status < 200 || resp.status >= 300) {
    throw parseError(resp.status, resp.body);
  }

  const data = JSON.parse(resp.body) as Partial<BearPostListResponse> & {
    results?: BearPost[];
  };

  return {
    posts: data.posts ?? data.results ?? [],
    count: data.count ?? 0,
    page: data.page ?? options.page ?? 1,
    page_size: data.page_size ?? 20,
    next_page: data.next_page ?? null,
  };
}

export async function getPost(
  config: BearConfig,
  uid: string,
  ctrl?: RequestControlOptions
): Promise<BearPost> {
  const resp = await rawRequest(
    config,
    "GET",
    `post/${encodeURIComponent(uid)}/`,
    undefined,
    ctrl
  );
  if (resp.status < 200 || resp.status >= 300) {
    throw parseError(resp.status, resp.body);
  }
  return JSON.parse(resp.body) as BearPost;
}

export async function createPost(
  config: BearConfig,
  payload: BearPostPayload,
  ctrl?: RequestControlOptions
): Promise<BearPost> {
  const resp = await rawRequest(config, "POST", "post/", payload, ctrl);
  if (resp.status < 200 || resp.status >= 300) {
    throw parseError(resp.status, resp.body);
  }
  return JSON.parse(resp.body) as BearPost;
}

export async function updatePost(
  config: BearConfig,
  uid: string,
  payload: BearPostPayload,
  ctrl?: RequestControlOptions
): Promise<BearPost> {
  const resp = await rawRequest(
    config,
    "PATCH",
    `post/${encodeURIComponent(uid)}/`,
    payload,
    ctrl
  );
  if (resp.status < 200 || resp.status >= 300) {
    throw parseError(resp.status, resp.body);
  }
  return JSON.parse(resp.body) as BearPost;
}

export async function deletePost(
  config: BearConfig,
  uid: string,
  ctrl?: RequestControlOptions
): Promise<void> {
  const resp = await rawRequest(
    config,
    "DELETE",
    `post/${encodeURIComponent(uid)}/`,
    undefined,
    ctrl
  );
  if (resp.status < 200 || resp.status >= 300) {
    throw parseError(resp.status, resp.body);
  }
}

export async function testConnection(config: BearConfig): Promise<number> {
  const result = await listPosts(config, { page: 1 });
  return result.count;
}
