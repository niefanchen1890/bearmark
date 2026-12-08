export type SyncFormat = "yaml" | "bear";

export interface BearConfig {
  subdomain: string;
  api_key: string;
  sync_dir: string;
  auto_sync_on_save: boolean;
  sync_format: SyncFormat;
  request_interval_ms: number;
}

export type MetaEditorMode = "header" | "panel";

export type PostStatus = "draft" | "published" | "scheduled";
export type PostStatusFilter = "all" | PostStatus;
export type LayoutMode = "split" | "editor" | "preview";
export type DataSourceMode = "local" | "online";

export interface BearPost {
  uid: string;
  title: string;
  content?: string;
  slug: string;
  publish?: boolean;
  status?: PostStatus;
  published_date?: string | null;
  tags: string[];
  is_page: boolean;
  discoverable: boolean;
  alias?: string;
  canonical_url?: string;
  meta_description?: string;
  meta_image?: string;
  class_name?: string;
  lang?: string;
  url?: string;
  last_modified?: string;
  local_path?: string;
}

export interface BearPostListResponse {
  posts: BearPost[];
  count: number;
  page: number;
  page_size: number;
  next_page: number | null;
}

export interface BearPostPayload {
  title?: string;
  content?: string;
  slug?: string;
  publish?: boolean;
  published_date?: string | null;
  tags?: string[];
  is_page?: boolean;
  discoverable?: boolean;
  alias?: string;
  canonical_url?: string;
  meta_description?: string;
  meta_image?: string;
  class_name?: string;
  lang?: string;
}

export interface PostDraftState {
  uid: string | null; // null = unsaved new post
  title: string;
  content: string;
  slug: string;
  publish: boolean;
  status?: PostStatus;
  published_date: string;
  tags: string[];
  is_page: boolean;
  discoverable: boolean;
  alias: string;
  canonical_url: string;
  meta_description: string;
  meta_image: string;
  class_name: string;
  lang: string;
  url?: string;
  last_modified?: string;
  local_path?: string;
}
