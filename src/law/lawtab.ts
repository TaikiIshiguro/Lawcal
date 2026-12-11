// 法令を表示する1つのタブ。
// ツールバー・アウトライン・本文・マーカー一覧・本文内検索をまとめて管理する。

import { api, errorText, type LawMeta } from "../api";
import { app, type OpenOptions } from "../app";
import { formatDate, h, icon, modal, toast } from "../lib/dom";
import { ICONS } from "../lib/icons";
import {
  MARKER_COLORS,
  addBookmark,
  addFolder,
  addHistory,
  allFolders,
  changed,
  data,
  isBookmarked,
  type BookmarkFolder,
} from "../store";
import { FindBar } from "./findbar";
import { Markers, forgetTab } from "./highlight";
import { refreshOutlineEyes, renderOutline, revealOutline } from "./outline";
import { GROUPS, applyArabic, renderLaw, type GroupKey } from "./render";
import { hideRefPreview, scheduleRefPreview } from "./refpreview";

export class LawTab {
  readonly kind = "law";
  el: HTMLElement;
  title = "読み込み中…";
  meta: LawMeta | null = null;
  versionKey = "";

  private scroll: HTMLElement;
  private bodyHost: HTMLElement;
  private body: HTMLElement = document.createElement("div");
  private outlineHost: HTMLElement;
  private outlineTree: HTMLElement | null = null;
  private sidePanel: HTMLElement;
  private toolbarTitle: HTMLElement;
  private versionSelect: HTMLSelectElement;
  private bookmarkBtn: HTMLButtonElement;
  private groupMenuBtn: HTMLButtonElement;
  private findbar: FindBar;
  private markers: Markers | null = null;
  /** 参照リンクで移動する前のスクロール位置（「戻る」用） */
  private backStack: number[] = [];
  private backBtn: HTMLButtonElement;
  /** タイトルが決まったときに呼ばれる（タブ名の更新用） */
  onTitle: () => void = () => {};

  constructor(
    readonly id: string,
    readonly lawId: string,
    private opts: OpenOptions = {},
  ) {
    this.toolbarTitle = h("div", { class: "law-toolbar-title" });
    this.versionSelect = h("select", { class: "select select-small", "aria-label": "表示する版" });
    this.versionSelect.addEventListener("change", () => this.load(this.versionSelect.value));
    this.bookmarkBtn = h("button", { class: "icon-btn", title: "ブックマークに追加", "aria-label": "ブックマークに追加", onclick: () => this.bookmark() });
    this.groupMenuBtn = h("button", { class: "btn btn-small", "aria-haspopup": "true", onclick: () => this.groupMenu() }, icon(ICONS.eye, 16), "区分の表示");
    this.findbar = new FindBar(id, () => this.body);
    this.outlineHost = h("aside", { class: "law-outline", "aria-label": "アウトライン" });
    this.sidePanel = h("aside", { class: "law-side", "aria-label": "マーカー・メモ一覧" });
    this.sidePanel.hidden = true;
    this.bodyHost = h("div", { class: "law-body-host" });
    this.scroll = h("div", { class: "law-scroll", tabindex: "-1" }, this.bodyHost);
    this.backBtn = h("button", { class: "icon-btn", title: "参照リンクで移動する前の位置に戻る（Alt+←）", "aria-label": "戻る", onclick: () => this.goBack() }, icon(ICONS.back));
    this.backBtn.hidden = true;

    const outlineBtn = h("button", { class: "icon-btn", title: "アウトラインの表示／非表示", "aria-label": "アウトラインの表示／非表示", onclick: () => this.el.classList.toggle("outline-collapsed") }, icon(ICONS.outline));
    this.el = h(
      "div",
      { class: "law-view" },
      h(
        "div",
        { class: "law-toolbar" },
        outlineBtn,
        this.backBtn,
        this.toolbarTitle,
        h("span", { class: "spacer" }),
        this.versionSelect,
        this.groupMenuBtn,
        h("button", { class: "icon-btn", title: "本文内を検索（Ctrl+F）", "aria-label": "本文内を検索", onclick: () => this.findbar.open() }, icon(ICONS.find)),
        h("button", { class: "icon-btn", title: "マーカー・メモの一覧", "aria-label": "マーカー・メモの一覧", onclick: () => this.toggleSide() }, icon(ICONS.marker)),
        this.bookmarkBtn,
      ),
      h("div", { class: "law-main" }, this.outlineHost, outlineSplitter(this.outlineHost), h("div", { class: "law-center" }, this.findbar.el, this.scroll), this.sidePanel),
    );
    this.updateBookmarkButton();
    this.listenRefs();
  }

  /** 法令を読み込んで表示する（versionKey 省略時は現行版） */
  async load(versionKey?: string): Promise<void> {
    this.bodyHost.replaceChildren(h("div", { class: "loading" }, "読み込み中…"));
    hideRefPreview();
    this.backStack = [];
    this.updateBackButton();
    try {
      if (!this.meta) {
        this.meta = await api.getLaw(this.lawId);
        this.title = this.meta.name;
        this.onTitle();
        addHistory(this.lawId, this.meta.name);
        this.fillVersions();
      }
      const meta = this.meta;
      const key = versionKey ?? this.opts.versionKey ?? meta.versions[meta.primary].key;
      const version = meta.versions.find((v) => v.key === key) ?? meta.versions[meta.primary];
      this.versionKey = version.key;
      this.versionSelect.value = version.key;
      const xml = await api.getLawXml(version.key);
      const { body, outline } = renderLaw(xml, this.id);
      this.body = body;

      // 施行日などの情報（画面用の補足なので data-skip）
      const info = h(
        "div",
        { class: "law-info", "data-skip": "" },
        h("span", { class: "badge" }, meta.kind),
        meta.abbrev ? h("span", {}, `略称：${meta.abbrev}`) : null,
        h("span", {}, `施行日：${version.enforce}${version.pending ? "（未施行）" : ""}`),
        version.amend_num ? h("span", {}, `最終改正：${version.amend_num}`) : null,
        version.enforce_note ? h("span", {}, version.enforce_note) : null,
      );
      body.querySelector(".law-head")?.prepend(info);

      // 改正附則は最初は非表示
      body.querySelector<HTMLElement>('[data-group="amend"]')?.classList.add("is-hidden");
      applyArabic(body, data.settings.arabicNumbers);
      this.bodyHost.replaceChildren(body);

      // アウトライン
      this.outlineTree = renderOutline(outline, {
        jump: (id) => this.jump(id),
        setVisible: (id, v) => this.setVisible(id, v),
        isVisible: (id) => !document.getElementById(id)?.classList.contains("is-hidden"),
        arabic: () => data.settings.arabicNumbers,
      });
      this.outlineHost.replaceChildren(h("div", { class: "law-outline-head" }, "アウトライン"), this.outlineTree);

      // マーカー
      this.markers = new Markers({
        tabId: this.id,
        lawId: this.lawId,
        lawName: meta.name,
        versionKey: version.key,
        body,
        onMarkersChanged: () => this.renderSide(),
      });
      this.markers.render();

      this.toolbarTitle.replaceChildren(h("span", { class: "law-toolbar-name" }, meta.name), h("span", { class: "law-toolbar-num" }, meta.num));
      this.scroll.scrollTop = 0;

      // 開くときの指定（検索語の強調・位置）
      if (this.opts.find) {
        this.findbar.open(this.opts.find, true);
        this.opts.find = undefined;
      }
      if (this.opts.path) {
        this.scrollToPath(this.opts.path);
        this.opts.path = undefined;
      }
    } catch (e) {
      this.bodyHost.replaceChildren(h("div", { class: "error-box" }, errorText(e)));
      if (!this.meta) {
        this.title = "表示できません";
        this.onTitle();
      }
    }
  }

  private fillVersions(): void {
    const meta = this.meta!;
    this.versionSelect.replaceChildren(
      ...meta.versions.map((v, i) =>
        h("option", { value: v.key }, `${i === meta.primary ? "現行" : v.pending ? "未施行" : "過去"}（${v.enforce}施行）`),
      ),
    );
    this.versionSelect.hidden = meta.versions.length < 2;
  }

  /** 本文の該当箇所へ移動（非表示なら表示する） */
  private jump(id: string): void {
    const el = document.getElementById(id);
    if (!el) return;
    this.reveal(el);
    el.scrollIntoView({ block: "start" });
    if (this.outlineTree) revealOutline(this.outlineTree, id);
  }

  /** 要素を含む区分・条が非表示なら表示する */
  private reveal(el: HTMLElement): void {
    for (let p: HTMLElement | null = el; p && p !== this.body; p = p.parentElement) {
      if (p.classList.contains("is-hidden")) this.setVisible(p.id, true);
    }
  }

  /** data-path の位置（条・項・号など）へ移動し、少しの間その部分を色付けする */
  scrollToPath(path: string): void {
    const el = this.body.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`);
    if (!el) return;
    this.reveal(el);
    el.classList.remove("ref-flash");
    void el.offsetWidth; // アニメーションをやり直すため
    el.classList.add("ref-flash");
    setTimeout(() => el.classList.remove("ref-flash"), 1800);
    el.scrollIntoView({ block: "start" });
    // 条の高さは表示されるまで仮の値（content-visibility）なので、描画後にもう一度合わせる
    requestAnimationFrame(() => el.scrollIntoView({ block: "start" }));
  }

  // ---------- 参照リンク ----------

  /** マウス位置の参照リンク（設定で無効なら null） */
  private refAt(e: Event): HTMLElement | null {
    if (!data.settings.refLinks) return null;
    return (e.target as HTMLElement).closest<HTMLElement>(".law-ref[data-target]");
  }

  private listenRefs(): void {
    const follow = (e: MouseEvent, newTab: boolean) => {
      const ref = this.refAt(e);
      if (!ref) return;
      // 文字を選択した（マーカーを付けようとしている）ときは移動しない
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) return;
      e.preventDefault();
      hideRefPreview();
      const path = ref.dataset.target!;
      if (newTab) {
        app.openLaw(this.lawId, { path, versionKey: this.versionKey });
        return;
      }
      this.backStack.push(this.scroll.scrollTop);
      this.updateBackButton();
      this.scrollToPath(path);
    };
    // クリックで移動、Ctrl+クリック・中ボタンで新しいタブ
    this.bodyHost.addEventListener("click", (e) => follow(e, e.ctrlKey));
    this.bodyHost.addEventListener("auxclick", (e) => {
      if (e.button === 1) follow(e, true);
    });
    this.bodyHost.addEventListener("mousedown", (e) => {
      if (e.button === 1 && this.refAt(e)) e.preventDefault(); // 中ボタンの自動スクロールを出さない
    });
    // マウスの「戻る」ボタン
    this.el.addEventListener("mouseup", (e) => {
      if (e.button === 3) {
        e.preventDefault();
        this.goBack();
      }
    });
    // マウスを乗せると参照先の条文を小さく表示する
    this.bodyHost.addEventListener("mouseover", (e) => {
      const ref = this.refAt(e);
      if (ref) scheduleRefPreview(ref, () => this.body.querySelector<HTMLElement>(`[data-path="${CSS.escape(ref.dataset.target!)}"]`));
    });
    this.bodyHost.addEventListener("mouseout", (e) => {
      if (this.refAt(e)) scheduleRefPreview(null, () => null);
    });
    // スクロールしたら閉じる（リンクから離れた位置に残らないように）
    this.scroll.addEventListener("scroll", () => hideRefPreview(), { passive: true });
  }

  /** 参照リンクで移動する前の位置に戻る */
  goBack(): void {
    const top = this.backStack.pop();
    if (top === undefined) return;
    hideRefPreview();
    this.scroll.scrollTop = top;
    this.updateBackButton();
  }

  private updateBackButton(): void {
    this.backBtn.hidden = this.backStack.length === 0;
  }

  /** 区分・条などの表示／非表示 */
  private setVisible(id: string, visible: boolean): void {
    document.getElementById(id)?.classList.toggle("is-hidden", !visible);
    if (this.outlineTree) refreshOutlineEyes(this.outlineTree);
    this.findbar.refresh();
  }

  /** 区分の表示メニュー */
  private groupMenu(): void {
    const sections = Array.from(this.body.querySelectorAll<HTMLElement>("section[data-group]"));
    const list = h(
      "div",
      { class: "check-list" },
      sections.map((s) => {
        const label = GROUPS.find((g) => g.key === (s.dataset.group as GroupKey))?.label ?? "";
        const cb = h("input", { type: "checkbox" });
        cb.checked = !s.classList.contains("is-hidden");
        cb.addEventListener("change", () => this.setVisible(s.id, cb.checked));
        return h("label", { class: "check" }, cb, label);
      }),
    );
    modal("区分の表示", h("div", {}, h("p", { class: "muted" }, "本文に表示する区分を選択します。条ごとの表示・非表示はアウトラインの目のボタンで切り替えられます。"), list), [
      { label: "閉じる", value: "close", primary: true },
    ]);
  }

  // ---------- ブックマーク ----------

  updateBookmarkButton(): void {
    const on = isBookmarked(this.lawId);
    this.bookmarkBtn.replaceChildren(icon(on ? ICONS.bookmark : ICONS.bookmarkAdd));
    this.bookmarkBtn.classList.toggle("active", on);
    this.bookmarkBtn.title = on ? "ブックマーク済み（別のフォルダにも追加できます）" : "ブックマークに追加";
  }

  private async bookmark(): Promise<void> {
    if (!this.meta) return;
    await chooseFolderAndAdd(this.lawId, this.meta.name);
    this.updateBookmarkButton();
  }

  // ---------- マーカー一覧 ----------

  private toggleSide(): void {
    this.sidePanel.hidden = !this.sidePanel.hidden;
    this.renderSide();
  }

  private renderSide(): void {
    if (this.sidePanel.hidden || !this.markers) return;
    const items = this.markers.items;
    this.sidePanel.replaceChildren(
      h("div", { class: "law-side-head" }, "マーカー・メモ", h("span", { class: "muted" }, `${items.length}件`)),
      items.length === 0
        ? h("p", { class: "muted side-empty" }, "本文の文字を選択すると、マーカーやメモを付けられます。")
        : h(
            "ul",
            { class: "marker-list" },
            items.map((it) =>
              h(
                "li",
                {},
                h(
                  "button",
                  { class: "marker-item", onclick: () => this.markers!.scrollTo(it.hl.id) },
                  h("span", { class: `swatch-dot swatch-${it.hl.color}`, title: MARKER_COLORS.find((c) => c.key === it.hl.color)?.label }),
                  h(
                    "span",
                    { class: "marker-body" },
                    h("span", { class: "marker-text" }, it.hl.text),
                    it.hl.memo ? h("span", { class: "marker-memo" }, it.hl.memo) : null,
                    it.mismatch
                      ? h("span", { class: "marker-warn" }, "法令の改正等により、本文中の位置を特定できません")
                      : null,
                    h("span", { class: "marker-date" }, formatDate(it.hl.created)),
                  ),
                ),
              ),
            ),
          ),
    );
  }

  // ---------- 表示設定 ----------

  applySettings(): void {
    applyArabic(this.body, data.settings.arabicNumbers);
    if (this.outlineTree) applyArabic(this.outlineTree, data.settings.arabicNumbers);
  }

  /** マーカーが外部（バックアップ復元など）で変わったとき */
  refreshMarkers(): void {
    this.markers?.render();
  }

  openFind(): void {
    this.findbar.open();
  }

  dispose(): void {
    hideRefPreview();
    forgetTab(this.id);
  }
}

/** アウトラインの幅の範囲（px） */
const OUTLINE_MIN = 160;
const OUTLINE_MAX = 640;
export const OUTLINE_DEFAULT = 280;

/**
 * アウトラインと本文の境目。ドラッグで幅を変えられる（ダブルクリックで元の幅に戻す）。
 * 幅は設定として保存し、すべてのタブで共通にする。
 */
function outlineSplitter(outline: HTMLElement): HTMLElement {
  const bar = h("div", {
    class: "law-splitter",
    role: "separator",
    "aria-orientation": "vertical",
    "aria-label": "アウトラインの幅（ドラッグで変更、ダブルクリックで元に戻す）",
    title: "ドラッグで幅を変更（ダブルクリックで元に戻す）",
    tabindex: "0",
  });
  const setWidth = (w: number, save: boolean) => {
    const max = Math.min(OUTLINE_MAX, window.innerWidth * 0.6);
    const width = Math.round(Math.max(OUTLINE_MIN, Math.min(max, w)));
    document.documentElement.style.setProperty("--outline-width", `${width}px`);
    if (save) {
      data.settings.outlineWidth = width;
      changed("settings");
    }
  };
  bar.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    bar.setPointerCapture(e.pointerId);
    bar.classList.add("dragging");
    const left = outline.getBoundingClientRect().left;
    const move = (ev: PointerEvent) => setWidth(ev.clientX - left, false);
    const up = (ev: PointerEvent) => {
      bar.removeEventListener("pointermove", move);
      bar.removeEventListener("pointerup", up);
      bar.classList.remove("dragging");
      setWidth(ev.clientX - left, true);
    };
    bar.addEventListener("pointermove", move);
    bar.addEventListener("pointerup", up);
  });
  bar.addEventListener("dblclick", () => setWidth(OUTLINE_DEFAULT, true));
  // キーボードでも調整できるようにする（← →）
  bar.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      setWidth(outline.offsetWidth + (e.key === "ArrowLeft" ? -16 : 16), true);
    }
  });
  return bar;
}

/** フォルダを選んでブックマークに追加する */
export async function chooseFolderAndAdd(lawId: string, name: string): Promise<boolean> {
  const select = h("select", { class: "select", "aria-label": "追加先フォルダ" });
  const fill = (selectedId?: string) => {
    select.replaceChildren(
      ...allFolders().map(({ folder, depth }) =>
        h("option", { value: folder.id }, `${"　".repeat(depth)}${depth === 0 ? "（最上位）" : folder.name}`),
      ),
    );
    if (selectedId) select.value = selectedId;
  };
  fill();
  const newName = h("input", { class: "input", type: "text", placeholder: "新しいフォルダ名（任意）", "aria-label": "新しいフォルダ名" });
  const body = h(
    "div",
    { class: "form" },
    h("p", {}, name),
    h("label", { class: "field" }, h("span", { class: "field-label" }, "追加先フォルダ"), select),
    h("label", { class: "field" }, h("span", { class: "field-label" }, "選択したフォルダの中に新しいフォルダを作って追加する"), newName),
  );
  const r = await modal("ブックマークに追加", body, [
    { label: "キャンセル", value: "cancel" },
    { label: "追加", value: "ok", primary: true },
  ]);
  if (r !== "ok") return false;
  let folder = allFolders().find((f) => f.folder.id === select.value)?.folder as BookmarkFolder;
  if (newName.value.trim()) folder = addFolder(folder, newName.value.trim());
  addBookmark(folder, lawId, name);
  toast("ブックマークに追加しました");
  return true;
}
