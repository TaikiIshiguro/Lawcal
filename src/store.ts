// ユーザーデータ（設定・ブックマーク・マーカー/メモ・履歴）の管理。
// データは data\userdata.json（単一の JSON ファイル）に保存する。

import { api, errorText } from "./api";
import { toast, uid } from "./lib/dom";

export type Theme = "light" | "paper" | "dark";

export interface Settings {
  /** 本文のフォント */
  fontFamily: string;
  /** 本文の文字サイズ（px） */
  fontSize: number;
  theme: Theme;
  /** 本文中のカッコ書き（（…））を薄く表示 */
  dimParens: boolean;
  /** 条番号・編章節などの番号と、本文中の「第〇条」等の参照を算用数字で表示 */
  arabicNumbers: boolean;
  /** アウトラインの幅（px） */
  outlineWidth: number;
  /** 本文中の同じ法令の条・項・号への参照（「第七条」「前項」など）をリンクにする */
  refLinks: boolean;
}

/** ブックマークのフォルダ */
export interface BookmarkFolder {
  type: "folder";
  id: string;
  name: string;
  children: BookmarkNode[];
}

/** ブックマークした法令 */
export interface BookmarkLaw {
  type: "law";
  id: string;
  lawId: string;
  name: string;
}

export type BookmarkNode = BookmarkFolder | BookmarkLaw;

/** マーカーの色 */
export const MARKER_COLORS = [
  { key: "yellow", label: "黄" },
  { key: "green", label: "緑" },
  { key: "blue", label: "青" },
  { key: "pink", label: "ピンク" },
  { key: "orange", label: "橙" },
] as const;
export type MarkerColor = (typeof MARKER_COLORS)[number]["key"];

/**
 * マーカー・メモ。
 * 位置は「法令 XML の構造上の場所（条・項・号など）」と「その中での文字数」で表す。
 * 例: path = "MainProvision/Article[3]/Paragraph[2]/Item[1]", start = 10, end = 25
 */
export interface Highlight {
  id: string;
  path: string;
  start: number;
  end: number;
  color: MarkerColor;
  memo: string;
  /** 付けた時点の文字列（位置がずれていないかの確認と一覧表示に使う） */
  text: string;
  /** 付けたときの版 */
  versionKey: string;
  created: number;
}

export interface HistoryEntry {
  lawId: string;
  name: string;
  at: number;
}

export interface UserData {
  app: "Lawcal";
  version: 1;
  settings: Settings;
  bookmarks: BookmarkFolder;
  /** 法令ID → マーカー・メモの一覧 */
  highlights: Record<string, Highlight[]>;
  /** 法令ID → 法令名（マーカー一覧の表示用） */
  highlightLawNames: Record<string, string>;
  history: HistoryEntry[];
}

export const DEFAULT_SETTINGS: Settings = {
  fontFamily: "Noto Sans JP",
  fontSize: 16,
  theme: "light",
  dimParens: false,
  arabicNumbers: false,
  outlineWidth: 280,
  refLinks: true,
};

const HISTORY_LIMIT = 200;

function emptyData(): UserData {
  return {
    app: "Lawcal",
    version: 1,
    settings: { ...DEFAULT_SETTINGS },
    bookmarks: { type: "folder", id: "root", name: "ブックマーク", children: [] },
    highlights: {},
    highlightLawNames: {},
    history: [],
  };
}

/** 読み込んだ JSON を補正する（古い・欠けたデータでも動くように） */
function normalize(raw: unknown): UserData {
  const d = emptyData();
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Partial<UserData>;
  d.settings = { ...DEFAULT_SETTINGS, ...(r.settings ?? {}) };
  // 旧版の設定項目（本文全体のグレー表示）は廃止したので取り除く
  delete (d.settings as Partial<Settings> & { grayBody?: boolean }).grayBody;
  if (r.bookmarks?.type === "folder") d.bookmarks = r.bookmarks;
  d.highlights = r.highlights ?? {};
  d.highlightLawNames = r.highlightLawNames ?? {};
  d.history = Array.isArray(r.history) ? r.history : [];
  return d;
}

/** 現在のユーザーデータ（アプリ全体で共有） */
export let data: UserData = emptyData();

/** データ変更時に呼ばれる関数（画面の再描画用） */
const listeners = new Set<(what: string) => void>();
export function onChange(fn: (what: string) => void): void {
  listeners.add(fn);
}

let saveTimer: number | undefined;

/** データが変わったことを知らせ、少し待ってから保存する */
export function changed(what: "settings" | "bookmarks" | "highlights" | "history" | "all"): void {
  for (const fn of listeners) fn(what);
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(saveNow, 400);
}

/** すぐに保存する */
export async function saveNow(): Promise<void> {
  clearTimeout(saveTimer);
  try {
    await api.saveUserdata(JSON.stringify(data, null, 1));
  } catch (e) {
    toast(errorText(e), "error");
  }
}

export async function loadData(): Promise<void> {
  try {
    const json = await api.loadUserdata();
    data = normalize(json ? JSON.parse(json) : null);
  } catch (e) {
    toast("ユーザーデータを読み込めませんでした: " + errorText(e), "error");
    data = emptyData();
  }
}

/** バックアップから復元する */
export function replaceData(json: string): void {
  data = normalize(JSON.parse(json));
  changed("all");
}

/** ユーザーデータが空でないか（復元時の警告用） */
export function hasUserContent(): boolean {
  return (
    data.bookmarks.children.length > 0 ||
    Object.values(data.highlights).some((l) => l.length > 0) ||
    data.history.length > 0
  );
}

// ---------- 履歴 ----------

export function addHistory(lawId: string, name: string): void {
  data.history = data.history.filter((h) => h.lawId !== lawId);
  data.history.unshift({ lawId, name, at: Date.now() });
  data.history.length = Math.min(data.history.length, HISTORY_LIMIT);
  changed("history");
}

// ---------- ブックマーク ----------

/** すべてのフォルダを（深さ付きで）列挙する */
export function allFolders(folder = data.bookmarks, depth = 0, out: { folder: BookmarkFolder; depth: number }[] = []) {
  out.push({ folder, depth });
  for (const c of folder.children) if (c.type === "folder") allFolders(c, depth + 1, out);
  return out;
}

/** ノードとその親フォルダを探す */
export function findNode(id: string, folder = data.bookmarks): { node: BookmarkNode; parent: BookmarkFolder } | null {
  for (const c of folder.children) {
    if (c.id === id) return { node: c, parent: folder };
    if (c.type === "folder") {
      const r = findNode(id, c);
      if (r) return r;
    }
  }
  return null;
}

/** 法令がブックマークされているか */
export function isBookmarked(lawId: string, folder = data.bookmarks): boolean {
  return folder.children.some((c) => (c.type === "law" ? c.lawId === lawId : isBookmarked(lawId, c)));
}

export function addBookmark(folder: BookmarkFolder, lawId: string, name: string): void {
  folder.children.push({ type: "law", id: uid(), lawId, name });
  changed("bookmarks");
}

export function addFolder(parent: BookmarkFolder, name: string): BookmarkFolder {
  const f: BookmarkFolder = { type: "folder", id: uid(), name, children: [] };
  parent.children.push(f);
  changed("bookmarks");
  return f;
}

export function removeNode(id: string): void {
  const r = findNode(id);
  if (!r) return;
  r.parent.children.splice(r.parent.children.indexOf(r.node), 1);
  changed("bookmarks");
}

/** フォルダ `a` が `b` の中（または同じ）か */
function contains(a: BookmarkNode, b: BookmarkNode): boolean {
  if (a === b) return true;
  return a.type === "folder" && a.children.some((c) => contains(c, b));
}

/**
 * ノードを移動する。
 * position: "before" / "after" = target の前後へ、"inside" = target フォルダの末尾へ
 */
export function moveNode(id: string, targetId: string, position: "before" | "after" | "inside"): void {
  const src = findNode(id);
  if (!src || id === targetId) return;
  const targetInfo = targetId === "root" ? { node: data.bookmarks, parent: data.bookmarks } : findNode(targetId);
  if (!targetInfo) return;
  // フォルダを自分自身の中へは移動できない
  if (contains(src.node, targetInfo.node)) return;
  src.parent.children.splice(src.parent.children.indexOf(src.node), 1);
  if (position === "inside" && targetInfo.node.type === "folder") {
    targetInfo.node.children.push(src.node);
  } else {
    const list = targetInfo.parent.children;
    const i = list.indexOf(targetInfo.node);
    list.splice(position === "before" ? i : i + 1, 0, src.node);
  }
  changed("bookmarks");
}

// ---------- マーカー・メモ ----------

export function highlightsOf(lawId: string): Highlight[] {
  return data.highlights[lawId] ?? [];
}

export function addHighlight(lawId: string, lawName: string, h: Highlight): void {
  (data.highlights[lawId] ??= []).push(h);
  data.highlightLawNames[lawId] = lawName;
  changed("highlights");
}

export function updateHighlight(lawId: string, id: string, patch: Partial<Highlight>): void {
  const h = highlightsOf(lawId).find((x) => x.id === id);
  if (h) Object.assign(h, patch);
  changed("highlights");
}

export function removeHighlight(lawId: string, id: string): void {
  data.highlights[lawId] = highlightsOf(lawId).filter((x) => x.id !== id);
  if (data.highlights[lawId].length === 0) {
    delete data.highlights[lawId];
    delete data.highlightLawNames[lawId];
  }
  changed("highlights");
}
