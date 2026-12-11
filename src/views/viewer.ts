// 表示画面：タブと、左右2分割表示の管理。
//
// - 画面は最大2つの「ペイン」（左・右）に分かれ、それぞれにタブが並ぶ
// - タブはドラッグで別のペインへ移動できる。1ペインのときは右端にドロップすると左右に並ぶ
// - 新しいタブ（ホーム）には検索・ブックマークへのリンクと直近の履歴を表示する

import { app, type OpenOptions } from "../app";
import { formatDate, h, icon, uid } from "../lib/dom";
import { ICONS } from "../lib/icons";
import { LawTab } from "../law/lawtab";
import { data } from "../store";

/** 新しいタブ（ホーム画面） */
class HomeTab {
  readonly kind = "home";
  title = "新しいタブ";
  el: HTMLElement;
  constructor(readonly id: string) {
    this.el = h("div", { class: "home-view" });
    this.render();
  }
  render(): void {
    const recent = data.history.slice(0, 8);
    this.el.replaceChildren(
      h(
        "div",
        { class: "home-inner" },
        h("h1", { class: "home-title" }, "新しいタブ"),
        h(
          "div",
          { class: "home-links" },
          h("button", { class: "home-card", onclick: () => app.showView("search") }, icon(ICONS.search, 28), h("span", {}, "法令を検索")),
          h("button", { class: "home-card", onclick: () => app.showView("bookmarks") }, icon(ICONS.bookmark, 28), h("span", {}, "ブックマーク")),
          h("button", { class: "home-card", onclick: () => app.showView("history") }, icon(ICONS.history, 28), h("span", {}, "履歴")),
        ),
        h("h2", { class: "home-subtitle" }, "最近見た法令"),
        recent.length === 0
          ? h("p", { class: "muted" }, "まだ閲覧した法令はありません。")
          : h(
              "ul",
              { class: "link-list" },
              recent.map((r) =>
                h(
                  "li",
                  {},
                  h(
                    "button",
                    { class: "link-item", onclick: () => app.openLaw(r.lawId, { replaceTabId: this.id }) },
                    icon(ICONS.law, 18),
                    h("span", { class: "link-name" }, r.name),
                    h("span", { class: "link-meta" }, formatDate(r.at)),
                  ),
                ),
              ),
            ),
      ),
    );
  }
  dispose(): void {}
}

type Tab = LawTab | HomeTab;

interface Pane {
  el: HTMLElement;
  tabbar: HTMLElement;
  tabsEl: HTMLElement;
  content: HTMLElement;
  tabs: Tab[];
  active: Tab | null;
}

let root: HTMLElement;
let panes: Pane[] = [];
/** 操作中のペイン（法令を開くときの追加先） */
let focusedPane = 0;
let dropZone: HTMLElement;
/** ドラッグ中のタブ */
let dragging: { tab: Tab; from: Pane } | null = null;

export function initViewer(container: HTMLElement): void {
  root = h("div", { class: "panes" });
  dropZone = h("div", { class: "split-drop" }, icon(ICONS.split, 28), "ここにドロップして左右に並べる");
  dropZone.hidden = true;
  dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropZone.classList.add("over");
  });
  dropZone.addEventListener("dragleave", () => dropZone.classList.remove("over"));
  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    if (dragging) moveTab(dragging.tab, dragging.from, ensurePane(1), null);
    endDrag();
  });
  container.append(root, dropZone);
  addPane();
  addTab(panes[0], new HomeTab(uid()));
}

function addPane(): Pane {
  const tabsEl = h("div", { class: "tabs", role: "tablist" });
  const pane: Pane = {
    el: h("div", { class: "pane" }),
    tabbar: h("div", { class: "tabbar" }),
    tabsEl,
    content: h("div", { class: "pane-content" }),
    tabs: [],
    active: null,
  };
  pane.tabbar.append(
    tabsEl,
    h("button", { class: "icon-btn tab-new", title: "新しいタブ（Ctrl+T）", "aria-label": "新しいタブ", onclick: () => addTab(pane, new HomeTab(uid())) }, icon(ICONS.plus, 18)),
    h("span", { class: "spacer" }),
    h("button", { class: "icon-btn", title: "選択中のタブをもう一方に移動（左右に並べる）", "aria-label": "左右に並べる", onclick: () => splitActive(pane) }, icon(ICONS.split, 18)),
  );
  // タブバーへのドロップ（末尾に移動）
  pane.tabbar.addEventListener("dragover", (e) => {
    if (dragging) e.preventDefault();
  });
  pane.tabbar.addEventListener("drop", (e) => {
    e.preventDefault();
    if (dragging && !(e.target as HTMLElement).closest(".tab")) moveTab(dragging.tab, dragging.from, pane, null);
    endDrag();
  });
  pane.el.addEventListener("mousedown", () => (focusedPane = panes.indexOf(pane)), true);
  pane.el.append(pane.tabbar, pane.content);
  panes.push(pane);
  root.appendChild(pane.el);
  root.classList.toggle("split", panes.length > 1);
  return pane;
}

function ensurePane(i: number): Pane {
  while (panes.length <= i) addPane();
  return panes[i];
}

function removePane(pane: Pane): void {
  panes = panes.filter((p) => p !== pane);
  pane.el.remove();
  focusedPane = 0;
  root.classList.toggle("split", panes.length > 1);
}

function addTab(pane: Pane, tab: Tab, index?: number): void {
  if (index === undefined) {
    // 現在のタブの右隣に追加する
    const cur = pane.active ? pane.tabs.indexOf(pane.active) : -1;
    index = cur >= 0 ? cur + 1 : pane.tabs.length;
  }
  pane.tabs.splice(index, 0, tab);
  pane.content.appendChild(tab.el);
  if (tab instanceof LawTab) tab.onTitle = () => renderTabs(pane);
  activate(pane, tab);
}

function activate(pane: Pane, tab: Tab): void {
  pane.active = tab;
  for (const t of pane.tabs) t.el.hidden = t !== tab;
  if (tab instanceof HomeTab) tab.render();
  focusedPane = panes.indexOf(pane);
  renderTabs(pane);
}

function closeTab(pane: Pane, tab: Tab): void {
  const i = pane.tabs.indexOf(tab);
  pane.tabs.splice(i, 1);
  tab.el.remove();
  tab.dispose();
  if (pane.tabs.length === 0) {
    if (panes.length > 1) {
      removePane(pane);
      return;
    }
    addTab(pane, new HomeTab(uid()));
    return;
  }
  if (pane.active === tab) activate(pane, pane.tabs[Math.min(i, pane.tabs.length - 1)]);
  else renderTabs(pane);
}

/** タブを別のペイン（または同じペインの別の位置）へ移動する */
function moveTab(tab: Tab, from: Pane, to: Pane, before: Tab | null): void {
  if (from === to && before === tab) return;
  from.tabs.splice(from.tabs.indexOf(tab), 1);
  const index = before ? to.tabs.indexOf(before) : to.tabs.length;
  to.tabs.splice(index < 0 ? to.tabs.length : index, 0, tab);
  // DOM を移動するとスクロール位置が失われるので、覚えておいて戻す
  const scrolls = Array.from(tab.el.querySelectorAll<HTMLElement>(".law-scroll, .law-outline")).map((e) => [e, e.scrollTop] as const);
  to.content.appendChild(tab.el);
  activate(to, tab);
  for (const [e, top] of scrolls) e.scrollTop = top;
  if (from !== to) {
    if (from.tabs.length === 0) removePane(from);
    else {
      if (from.active === tab) activate(from, from.tabs[0]);
      renderTabs(from);
    }
  }
}

/** 選択中のタブをもう一方のペインへ移す（1ペインなら左右に分割） */
function splitActive(pane: Pane): void {
  if (!pane.active) return;
  const other = panes.length > 1 ? panes[1 - panes.indexOf(pane)] : null;
  if (other) {
    moveTab(pane.active, pane, other, null);
  } else {
    if (pane.tabs.length < 2) {
      // タブが1つだけなら新しいタブを残して分割する
      addTab(pane, new HomeTab(uid()));
      moveTab(pane.tabs[pane.tabs.indexOf(pane.active) - 1] ?? pane.tabs[0], pane, ensurePane(1), null);
      return;
    }
    moveTab(pane.active, pane, ensurePane(1), null);
  }
}

function endDrag(): void {
  dragging = null;
  dropZone.hidden = true;
  dropZone.classList.remove("over");
}

function renderTabs(pane: Pane): void {
  pane.tabsEl.replaceChildren(
    ...pane.tabs.map((tab) => {
      const el = h(
        "div",
        {
          class: `tab ${tab === pane.active ? "active" : ""}`,
          role: "tab",
          "aria-selected": String(tab === pane.active),
          title: tab.title,
          draggable: "true",
          tabindex: "0",
        },
        icon(tab instanceof LawTab ? ICONS.law : ICONS.home, 16),
        h("span", { class: "tab-title" }, tab.title),
        h(
          "button",
          {
            class: "tab-close",
            title: "閉じる（Ctrl+W）",
            "aria-label": "タブを閉じる",
            onclick: (e: Event) => {
              e.stopPropagation();
              closeTab(pane, tab);
            },
          },
          icon(ICONS.close, 14),
        ),
      );
      el.addEventListener("click", () => activate(pane, tab));
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") activate(pane, tab);
      });
      // 中クリックで閉じる
      el.addEventListener("auxclick", (e) => {
        if (e.button === 1) closeTab(pane, tab);
      });
      el.addEventListener("dragstart", (e) => {
        dragging = { tab, from: pane };
        e.dataTransfer?.setData("text/plain", tab.id);
        if (panes.length === 1) dropZone.hidden = false;
      });
      el.addEventListener("dragend", endDrag);
      el.addEventListener("dragover", (e) => {
        if (dragging) e.preventDefault();
      });
      el.addEventListener("drop", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (dragging) moveTab(dragging.tab, dragging.from, pane, tab);
        endDrag();
      });
      return el;
    }),
  );
}

/** 法令を開く（新しいタブ、または指定されたホームタブを置き換える） */
export function openLawTab(lawId: string, opts: OpenOptions = {}): void {
  let pane = panes[focusedPane] ?? panes[0];
  let index: number | undefined;
  if (opts.replaceTabId) {
    for (const p of panes) {
      const old = p.tabs.find((t) => t.id === opts.replaceTabId);
      if (old) {
        pane = p;
        index = p.tabs.indexOf(old);
        p.tabs.splice(index, 1);
        old.el.remove();
        old.dispose();
      }
    }
  }
  const tab = new LawTab(uid(), lawId, opts);
  addTab(pane, tab, index);
  tab.load();
}

/** 表示中のすべての法令タブ */
export function lawTabs(): LawTab[] {
  return panes.flatMap((p) => p.tabs.filter((t): t is LawTab => t instanceof LawTab));
}

/** 現在操作中の法令タブ */
export function activeLawTab(): LawTab | null {
  const t = panes[focusedPane]?.active;
  return t instanceof LawTab ? t : null;
}

/** キーボードショートカット（表示画面のとき） */
export function viewerKeydown(e: KeyboardEvent): void {
  const pane = panes[focusedPane] ?? panes[0];
  // Alt+← で参照リンクの移動前の位置に戻る
  if (e.altKey && e.key === "ArrowLeft") {
    e.preventDefault();
    activeLawTab()?.goBack();
    return;
  }
  if (!e.ctrlKey) return;
  const k = e.key.toLowerCase();
  if (k === "w" && pane.active) {
    e.preventDefault();
    closeTab(pane, pane.active);
  } else if (k === "t") {
    e.preventDefault();
    addTab(pane, new HomeTab(uid()));
  } else if (k === "tab" && pane.tabs.length > 1 && pane.active) {
    e.preventDefault();
    const i = pane.tabs.indexOf(pane.active);
    activate(pane, pane.tabs[(i + (e.shiftKey ? -1 : 1) + pane.tabs.length) % pane.tabs.length]);
  } else if (k === "f") {
    e.preventDefault();
    activeLawTab()?.openFind();
  }
}

/** 履歴などが変わったときに新しいタブの表示を更新 */
export function refreshHomeTabs(): void {
  for (const p of panes) for (const t of p.tabs) if (t instanceof HomeTab && t === p.active) t.render();
}
