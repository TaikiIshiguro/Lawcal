// 本文内検索（Ctrl+F）。
// スペース（半角・全角）で区切った語はいずれも強調する。正規表現にも対応。

import { h, icon } from "../lib/dom";
import { ICONS } from "../lib/icons";
import { setFindRanges } from "./highlight";
import { buildTextMap, rangeOf } from "./textmap";

export class FindBar {
  el: HTMLElement;
  private input: HTMLInputElement;
  private regexBox: HTMLInputElement;
  private countEl: HTMLElement;
  private ranges: Range[] = [];
  private index = -1;
  private timer: number | undefined;

  constructor(
    private tabId: string,
    private getBody: () => HTMLElement,
  ) {
    this.input = h("input", { class: "input find-input", type: "search", placeholder: "本文内を検索", "aria-label": "本文内を検索" });
    this.regexBox = h("input", { type: "checkbox", "aria-label": "正規表現" });
    this.countEl = h("span", { class: "find-count", "aria-live": "polite" });
    this.el = h(
      "div",
      { class: "findbar", role: "search" },
      icon(ICONS.find, 18),
      this.input,
      h("label", { class: "find-regex", title: "正規表現で検索" }, this.regexBox, ".*"),
      this.countEl,
      h("button", { class: "icon-btn", title: "前へ（Shift+Enter）", "aria-label": "前へ", onclick: () => this.step(-1) }, icon(ICONS.chevronUp, 18)),
      h("button", { class: "icon-btn", title: "次へ（Enter）", "aria-label": "次へ", onclick: () => this.step(1) }, icon(ICONS.chevronDown, 18)),
      h("button", { class: "icon-btn", title: "閉じる（Esc）", "aria-label": "閉じる", onclick: () => this.close() }, icon(ICONS.close, 18)),
    );
    this.el.hidden = true;
    this.input.addEventListener("input", () => {
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.run(), 250);
    });
    this.regexBox.addEventListener("change", () => this.run());
    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (this.timer) {
          clearTimeout(this.timer);
          this.timer = undefined;
          this.run();
        } else this.step(e.shiftKey ? -1 : 1);
      } else if (e.key === "Escape") {
        this.close();
      }
    });
  }

  open(text?: string, regex?: boolean): void {
    this.el.hidden = false;
    if (text !== undefined) {
      this.input.value = text;
      if (regex !== undefined) this.regexBox.checked = regex;
      this.run();
    }
    this.input.focus();
    this.input.select();
  }

  close(): void {
    this.el.hidden = true;
    this.ranges = [];
    this.index = -1;
    setFindRanges(this.tabId, [], null);
  }

  /** 表示・非表示の切替などで本文が変わったときに検索し直す */
  refresh(): void {
    if (!this.el.hidden && this.input.value) this.run(false);
  }

  /** 検索を実行する */
  run(scroll = true): void {
    this.timer = undefined;
    const q = this.input.value;
    const terms = q.split(/[ 　]+/).filter(Boolean);
    this.ranges = [];
    this.index = -1;
    this.countEl.textContent = "";
    this.input.classList.remove("invalid");
    if (terms.length === 0) {
      setFindRanges(this.tabId, [], null);
      return;
    }
    let re: RegExp;
    try {
      const parts = terms.map((t) => (this.regexBox.checked ? `(?:${t})` : t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
      re = new RegExp(parts.join("|"), "g");
    } catch {
      this.input.classList.add("invalid");
      this.countEl.textContent = "正規表現が正しくありません";
      setFindRanges(this.tabId, [], null);
      return;
    }
    const map = buildTextMap(this.getBody(), true);
    for (const m of map.text.matchAll(re)) {
      if (m[0].length === 0) continue;
      const r = rangeOf(map, m.index!, m.index! + m[0].length);
      if (r) this.ranges.push(r);
      if (this.ranges.length >= 10000) break;
    }
    if (this.ranges.length === 0) {
      this.countEl.textContent = "0件";
      setFindRanges(this.tabId, [], null);
      return;
    }
    this.index = 0;
    this.show(scroll);
  }

  private step(d: number): void {
    if (this.ranges.length === 0) return;
    this.index = (this.index + d + this.ranges.length) % this.ranges.length;
    this.show(true);
  }

  private show(scroll: boolean): void {
    const cur = this.ranges[this.index];
    this.countEl.textContent = `${this.index + 1} / ${this.ranges.length}件`;
    setFindRanges(this.tabId, this.ranges, cur);
    if (scroll) cur.startContainer.parentElement?.scrollIntoView({ block: "center" });
  }
}
