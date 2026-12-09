// 画面どうしの連携（メニュー切替・法令を開く）のための窓口。
// 実際の処理は main.ts / viewer.ts で登録される。

export type ViewName = "search" | "bookmarks" | "viewer" | "history" | "settings";

export interface OpenOptions {
  /** 開いた後に本文内検索で強調する語（検索結果から開いた場合） */
  find?: string;
  /** 開いた後に移動する位置（マーカーの path） */
  path?: string;
  /** 表示する版（省略時は現行版） */
  versionKey?: string;
  /** 新しいタブではなく、現在の「新しいタブ」ページで開く */
  replaceTabId?: string;
}

export const app = {
  /** メニューを切り替える */
  showView: (_name: ViewName): void => {},
  /** 法令を表示画面の新しいタブで開く */
  openLaw: (_lawId: string, _opts?: OpenOptions): void => {},
};
