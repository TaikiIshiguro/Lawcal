// 画面全体の組み立て：左側のメニューと各画面の切り替え。
//
// 画面（views フォルダ）
//   search.ts    … 検索
//   bookmarks.ts … ブックマーク
//   viewer.ts    … 表示（タブ・左右分割）
//   history.ts   … 履歴
//   settings.ts  … 設定

import "./styles/app.css";
import "./styles/law.css";
import { api } from "./api";
import { app, type ViewName } from "./app";
import { h, icon } from "./lib/dom";
import { ICONS } from "./lib/icons";
import { loadData, onChange } from "./store";
import { initBookmarks } from "./views/bookmarks";
import { initHistory } from "./views/history";
import { initSearch } from "./views/search";
import { applySettings, initSettings } from "./views/settings";
import { initViewer, lawTabs, openLawTab, refreshHomeTabs, viewerKeydown } from "./views/viewer";

const MENU: { name: ViewName; label: string; icon: string }[] = [
  { name: "search", label: "検索", icon: ICONS.search },
  { name: "bookmarks", label: "ブックマーク", icon: ICONS.bookmark },
  { name: "viewer", label: "表示", icon: ICONS.view },
  { name: "history", label: "履歴", icon: ICONS.history },
  { name: "settings", label: "設定", icon: ICONS.settings },
];

let current: ViewName = "search";

async function main(): Promise<void> {
  await loadData();
  applySettings();

  // ---- 左側のメニュー ----
  const nav = h("nav", { class: "rail", "aria-label": "メインメニュー" });
  const buttons = new Map<ViewName, HTMLButtonElement>();
  for (const m of MENU) {
    const b = h(
      "button",
      { class: "rail-btn", "aria-label": m.label, "data-tooltip": m.label, onclick: () => app.showView(m.name) },
      icon(m.icon, 24),
    );
    buttons.set(m.name, b);
    nav.appendChild(b);
  }
  nav.prepend(h("div", { class: "rail-logo", "aria-hidden": "true", title: "Lawcal" }, "法"));

  // ---- 各画面 ----
  const views = new Map<ViewName, HTMLElement>();
  for (const m of MENU) views.set(m.name, h("main", { class: `view view-${m.name}`, "aria-label": m.label }));
  const search = initSearch(views.get("search")!);
  const bookmarks = initBookmarks(views.get("bookmarks")!);
  initViewer(views.get("viewer")!);
  const history = initHistory(views.get("history")!);
  const settings = initSettings(views.get("settings")!, () => {
    // 法令データを登録し直したら、開いている法令は読み込み直す
    for (const t of lawTabs()) {
      t.meta = null;
      t.load();
    }
  });

  document.getElementById("app")!.replaceChildren(nav, ...views.values());

  app.showView = (name) => {
    current = name;
    for (const [n, el] of views) el.hidden = n !== name;
    for (const [n, b] of buttons) {
      b.classList.toggle("active", n === name);
      if (n === name) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    }
    if (name === "search") search.focus();
    if (name === "viewer") refreshHomeTabs();
  };
  app.openLaw = (lawId, opts) => {
    openLawTab(lawId, opts);
    app.showView("viewer");
  };

  // データ変更時の再描画
  onChange((what) => {
    if (what === "settings" || what === "all") {
      applySettings();
      for (const t of lawTabs()) t.applySettings();
    }
    if (what === "bookmarks" || what === "all") {
      bookmarks.render();
      for (const t of lawTabs()) t.updateBookmarkButton();
    }
    if (what === "history" || what === "highlights" || what === "all") history.render();
    if (what === "all") {
      settings.render();
      for (const t of lawTabs()) t.refreshMarkers();
      refreshHomeTabs();
    }
  });

  // キーボードショートカット
  document.addEventListener("keydown", (e) => {
    if (current === "viewer") viewerKeydown(e);
    // Ctrl+1〜5 でメニュー切替
    if (e.ctrlKey && /^[1-5]$/.test(e.key)) {
      e.preventDefault();
      app.showView(MENU[Number(e.key) - 1].name);
    }
  });
  // 右クリックメニュー（ブラウザ標準）は入力欄以外では出さない
  document.addEventListener("contextmenu", (e) => {
    const t = e.target as HTMLElement;
    if (!t.closest("input, textarea") && !window.getSelection()?.toString()) e.preventDefault();
  });

  // 法令データが未登録なら設定画面を開く
  const status = await api.getStatus().catch(() => null);
  app.showView(status?.loaded ? "search" : "settings");
}

main();
