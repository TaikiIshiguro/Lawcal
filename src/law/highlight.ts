// マーカー・メモの表示と操作。
//
// 表示には CSS Custom Highlight API（::highlight）を使う。本文の HTML を書き換えずに色を付けられるので、
// 文字数による位置がずれない。メモのある箇所には data-skip 付きの小さなアイコンを挿入する。

import { h, icon, uid } from "../lib/dom";
import { ICONS } from "../lib/icons";
import {
  MARKER_COLORS,
  addHighlight,
  highlightsOf,
  removeHighlight,
  updateHighlight,
  type Highlight,
  type MarkerColor,
} from "../store";
import { buildTextMap, offsetOf, rangeOf } from "./textmap";

// ---------- 色付け（全タブ共通の登録先） ----------

const tabMarkerRanges = new Map<string, { color: MarkerColor; range: Range }[]>();
const tabFindRanges = new Map<string, { all: Range[]; current: Range | null }>();

function refreshRegistry(): void {
  for (const { key } of MARKER_COLORS) {
    const ranges: Range[] = [];
    for (const list of tabMarkerRanges.values()) for (const r of list) if (r.color === key) ranges.push(r.range);
    CSS.highlights.set(`hl-${key}`, new Highlight(...ranges));
  }
  const all: Range[] = [];
  const current: Range[] = [];
  for (const f of tabFindRanges.values()) {
    all.push(...f.all);
    if (f.current) current.push(f.current);
  }
  CSS.highlights.set("find", new Highlight(...all));
  const cur = new Highlight(...current);
  cur.priority = 1;
  CSS.highlights.set("find-current", cur);
}

/** 本文内検索の一致箇所を登録する */
export function setFindRanges(tabId: string, all: Range[], current: Range | null): void {
  if (all.length === 0) tabFindRanges.delete(tabId);
  else tabFindRanges.set(tabId, { all, current });
  refreshRegistry();
}

/** タブを閉じたときに登録を消す */
export function forgetTab(tabId: string): void {
  tabMarkerRanges.delete(tabId);
  tabFindRanges.delete(tabId);
  refreshRegistry();
}

// ---------- 1つの法令タブのマーカー ----------

export interface MarkerHost {
  tabId: string;
  lawId: string;
  lawName: string;
  versionKey: string;
  /** 本文の要素 */
  body: HTMLElement;
  /** マーカーが変わったとき（一覧の更新用） */
  onMarkersChanged(): void;
}

export class Markers {
  /** 表示中のマーカーと、その画面上の範囲（見つからなければ null） */
  items: { hl: Highlight; range: Range | null; mismatch: boolean }[] = [];

  constructor(private host: MarkerHost) {
    host.body.addEventListener("mouseup", (e) => setTimeout(() => this.onMouseUp(e), 0));
  }

  /** マーカーを描画し直す */
  render(): void {
    const body = this.host.body;
    body.querySelectorAll(".memo-pin").forEach((p) => p.remove());
    this.items = highlightsOf(this.host.lawId).map((hl) => {
      const anchor = body.querySelector<HTMLElement>(`[data-path="${CSS.escape(hl.path)}"]`);
      const map = anchor ? buildTextMap(anchor) : null;
      const range = map ? rangeOf(map, hl.start, hl.end) : null;
      const mismatch = !range || map!.text.slice(hl.start, hl.end) !== hl.text;
      return { hl, range, mismatch };
    });
    // メモのアイコンを範囲の末尾に入れる
    for (const it of this.items) {
      if (!it.range || !it.hl.memo) continue;
      const end = it.range.cloneRange();
      end.collapse(false);
      const pin = h("span", { class: "memo-pin", "data-skip": "", title: it.hl.memo, role: "button", "aria-label": "メモ" }, icon(ICONS.memo, 14));
      pin.addEventListener("click", (e) => {
        e.stopPropagation();
        this.openEditor(it.hl, pin.getBoundingClientRect());
      });
      end.insertNode(pin);
    }
    tabMarkerRanges.set(
      this.host.tabId,
      this.items.filter((i) => i.range).map((i) => ({ color: i.hl.color, range: i.range! })),
    );
    refreshRegistry();
    this.host.onMarkersChanged();
  }

  /** 本文の選択・クリックの処理 */
  private onMouseUp(e: MouseEvent): void {
    if ((e.target as HTMLElement).closest(".memo-pin")) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.rangeCount > 0 && this.host.body.contains(sel.anchorNode)) {
      showSelectionToolbar(sel.getRangeAt(0), this);
      return;
    }
    hideSelectionToolbar();
    // 参照リンクのクリックは移動に使うので、マーカーの編集画面は開かない
    if (!document.documentElement.classList.contains("no-ref-links") && (e.target as HTMLElement).closest(".law-ref[data-target]")) return;
    // マーカーの上をクリックしたら編集画面を開く
    const caret = document.caretRangeFromPoint(e.clientX, e.clientY);
    if (!caret) return;
    const hit = this.items.find((i) => i.range && i.range.isPointInRange(caret.startContainer, caret.startOffset));
    if (hit) this.openEditor(hit.hl, new DOMRect(e.clientX, e.clientY, 0, 0));
  }

  /** 選択範囲にマーカーを付ける */
  add(range: Range, color: MarkerColor, withMemo: boolean): void {
    // 選択範囲全体を含む、最も内側の条・項・号などを基準にする
    let anchor: HTMLElement | null =
      (range.commonAncestorContainer instanceof HTMLElement
        ? range.commonAncestorContainer
        : range.commonAncestorContainer.parentElement
      )?.closest<HTMLElement>("[data-path]") ?? null;
    if (!anchor || !this.host.body.contains(anchor)) {
      alertBox("条・項・号などの中の文字を選択してください。");
      return;
    }
    const map = buildTextMap(anchor);
    const start = offsetOf(map, range.startContainer, range.startOffset);
    const end = offsetOf(map, range.endContainer, range.endOffset);
    if (end <= start) return;
    const hl: Highlight = {
      id: uid(),
      path: anchor.dataset.path!,
      start,
      end,
      color,
      memo: "",
      text: map.text.slice(start, end),
      versionKey: this.host.versionKey,
      created: Date.now(),
    };
    addHighlight(this.host.lawId, this.host.lawName, hl);
    window.getSelection()?.removeAllRanges();
    this.render();
    if (withMemo) {
      const rect = this.items.find((i) => i.hl.id === hl.id)?.range?.getBoundingClientRect();
      this.openEditor(hl, rect ?? new DOMRect(200, 200, 0, 0));
    }
  }

  /** マーカーの編集（色・メモ・削除） */
  openEditor(hl: Highlight, rect: DOMRect): void {
    closeEditor();
    hideSelectionToolbar();
    const textarea = h("textarea", { class: "input memo-input", rows: "4", placeholder: "メモを入力", "aria-label": "メモ" });
    textarea.value = hl.memo;
    let color = hl.color;
    const swatches = colorButtons((c) => {
      color = c;
      swatches.querySelectorAll(".swatch").forEach((s) => s.classList.toggle("selected", (s as HTMLElement).dataset.color === c));
    }, color);
    const save = () => {
      updateHighlight(this.host.lawId, hl.id, { memo: textarea.value.trim(), color });
      closeEditor();
      this.render();
    };
    const del = () => {
      removeHighlight(this.host.lawId, hl.id);
      closeEditor();
      this.render();
    };
    const box = h(
      "div",
      { class: "popover memo-editor", role: "dialog", "aria-label": "マーカーとメモ" },
      h("div", { class: "memo-quote" }, `「${hl.text.length > 60 ? hl.text.slice(0, 60) + "…" : hl.text}」`),
      swatches,
      textarea,
      h(
        "div",
        { class: "popover-buttons" },
        h("button", { class: "btn btn-danger-text", onclick: del }, icon(ICONS.trash, 16), "マーカーを削除"),
        h("span", { class: "spacer" }),
        h("button", { class: "btn", onclick: closeEditor }, "閉じる"),
        h("button", { class: "btn btn-primary", onclick: save }, "保存"),
      ),
    );
    textarea.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && e.ctrlKey) save();
      if (e.key === "Escape") closeEditor();
    });
    placePopover(box, rect);
    editor = box;
    textarea.focus();
  }

  /** マーカーの位置へスクロールする */
  scrollTo(id: string): void {
    const it = this.items.find((i) => i.hl.id === id);
    const el = it?.range?.startContainer.parentElement;
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    // 一時的に強調
    if (it?.range) {
      const flash = new Highlight(it.range);
      CSS.highlights.set("flash", flash);
      setTimeout(() => CSS.highlights.delete("flash"), 1200);
    }
  }
}

// ---------- 選択時のツールバー・編集ポップアップ（画面に1つ） ----------

let toolbar: HTMLElement | null = null;
let editor: HTMLElement | null = null;

function colorButtons(onPick: (c: MarkerColor) => void, selected?: MarkerColor): HTMLElement {
  return h(
    "div",
    { class: "swatches" },
    MARKER_COLORS.map((c) =>
      h(
        "button",
        {
          class: `swatch swatch-${c.key} ${c.key === selected ? "selected" : ""}`,
          "data-color": c.key,
          title: `マーカー（${c.label}）`,
          "aria-label": `マーカー（${c.label}）`,
          onmousedown: (e: Event) => e.preventDefault(), // 選択範囲を消さない
          onclick: () => onPick(c.key),
        },
      ),
    ),
  );
}

function showSelectionToolbar(range: Range, markers: Markers): void {
  hideSelectionToolbar();
  const r = range.cloneRange();
  toolbar = h(
    "div",
    { class: "popover sel-toolbar", role: "toolbar", "aria-label": "マーカー" },
    colorButtons((c) => {
      markers.add(r, c, false);
      hideSelectionToolbar();
    }),
    h(
      "button",
      {
        class: "btn btn-small",
        onmousedown: (e: Event) => e.preventDefault(),
        onclick: () => {
          markers.add(r, "yellow", true);
          hideSelectionToolbar();
        },
      },
      icon(ICONS.memo, 16),
      "メモ",
    ),
  );
  placePopover(toolbar, r.getBoundingClientRect());
}

function hideSelectionToolbar(): void {
  toolbar?.remove();
  toolbar = null;
}

function closeEditor(): void {
  editor?.remove();
  editor = null;
}

/** ポップアップを対象の近く（下側、入らなければ上側）に置く */
function placePopover(el: HTMLElement, rect: DOMRect): void {
  el.style.visibility = "hidden";
  document.body.appendChild(el);
  const w = el.offsetWidth;
  const hgt = el.offsetHeight;
  let top = rect.bottom + 8;
  if (top + hgt > window.innerHeight - 8) top = Math.max(8, rect.top - hgt - 8);
  const left = Math.min(Math.max(8, rect.left), window.innerWidth - w - 8);
  el.style.top = `${top}px`;
  el.style.left = `${left}px`;
  el.style.visibility = "";
}

function alertBox(msg: string): void {
  const el = h("div", { class: "toast toast-info show" }, msg);
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2500);
}

// ポップアップの外をクリックしたら閉じる
document.addEventListener("mousedown", (e) => {
  const t = e.target as HTMLElement;
  if (toolbar && !toolbar.contains(t)) hideSelectionToolbar();
  if (editor && !editor.contains(t) && !t.closest(".memo-pin")) closeEditor();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    hideSelectionToolbar();
    closeEditor();
  }
});
