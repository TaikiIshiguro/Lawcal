// バックエンド（Rust）の処理を呼び出す関数と、受け渡すデータの型。
import { invoke } from "@tauri-apps/api/core";

export interface LawVersion {
  key: string;
  enforce: string;
  enforce_note: string;
  amend_name: string;
  amend_num: string;
  pending: boolean;
}

export interface LawMeta {
  id: string;
  kind: string;
  num: string;
  name: string;
  kana: string;
  abbrev: string;
  old_name: string;
  promulgate: string;
  versions: LawVersion[];
  primary: number;
}

export interface Status {
  loaded: boolean;
  count: number;
  imported_at: string;
  data_dir: string;
  error: string;
}

export interface SearchQuery {
  text: string;
  target: "title" | "body";
  kinds: string[];
  include_amend: boolean;
}

export interface Snippet {
  before: string;
  hit: string;
  after: string;
}

export interface SearchHit {
  id: string;
  name: string;
  kind: string;
  num: string;
  abbrev: string;
  count: number;
  snippets: Snippet[];
}

export interface SearchResult {
  hits: SearchHit[];
  total: number;
  elapsed_ms: number;
}

/** 端末の日本語フォント（family は CSS 用の名前、label は表示名） */
export interface FontInfo {
  family: string;
  label: string;
}

export interface ImportProgress {
  message: string;
  done: number;
  total: number;
}

/** 法令種別（表示順） */
export const LAW_KINDS = ["憲法", "法律", "政令", "勅令", "府省令", "規則"];

export const api = {
  getStatus: () => invoke<Status>("get_status"),
  importLaws: (path: string) => invoke<number>("import_laws", { path }),
  search: (query: SearchQuery) => invoke<SearchResult>("search_laws", { query }),
  getLaw: (id: string) => invoke<LawMeta>("get_law", { id }),
  getLawXml: (key: string) => invoke<string>("get_law_xml", { key }),
  listFonts: () => invoke<FontInfo[]>("list_fonts"),
  loadUserdata: () => invoke<string>("load_userdata"),
  saveUserdata: (json: string) => invoke<void>("save_userdata", { json }),
  exportBackup: (path: string, json: string) => invoke<void>("export_backup", { path, json }),
  readBackup: (path: string) => invoke<string>("read_backup", { path }),
};

/** エラーを表示用の文字列にする */
export function errorText(e: unknown): string {
  return typeof e === "string" ? e : e instanceof Error ? e.message : String(e);
}
