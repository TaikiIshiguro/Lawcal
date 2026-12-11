// 参照リンクにマウスを乗せたときに、参照先の条文を小さな枠で表示する（e-Gov 法令検索のポップアップに相当）。
// 本文の該当要素を複製して表示するだけで、本文やマーカーには影響しない。

import { h } from "../lib/dom";

let popup: HTMLElement | null = null;
let timer = 0;
/** 表示中（または表示待ち）のリンク */
let current: HTMLElement | null = null;

const SHOW_DELAY = 450;
const HIDE_DELAY = 250;

/**
 * リンクにマウスが乗ったら少し待って表示し、離れたら少し待って閉じる。
 * ref が null なら閉じる予約（枠の上にマウスが移った場合は閉じない）。
 */
export function scheduleRefPreview(ref: HTMLElement | null, target: () => HTMLElement | null): void {
  clearTimeout(timer);
  if (!ref) {
    timer = window.setTimeout(hideRefPreview, HIDE_DELAY);
    return;
  }
  if (ref === current && popup) return;
  current = ref;
  timer = window.setTimeout(() => {
    const el = target();
    if (el && ref.isConnected) show(ref, el);
  }, SHOW_DELAY);
}

export function hideRefPreview(): void {
  clearTimeout(timer);
  popup?.remove();
  popup = null;
  current = null;
}

function show(ref: HTMLElement, target: HTMLElement): void {
  popup?.remove();
  const clone = target.cloneNode(true) as HTMLElement;
  // 複製では id・位置情報・メモのアイコン・リンクを外す（本文の要素と取り違えないように）
  for (const e of [clone, ...Array.from(clone.querySelectorAll<HTMLElement>("*"))]) {
    e.removeAttribute("id");
    e.removeAttribute("data-path");
    e.removeAttribute("data-target");
    e.classList.remove("is-hidden", "ref-flash");
  }
  clone.querySelectorAll(".memo-pin").forEach((e) => e.remove());

  // 項・号を指す場合は、どの条かが分かるよう条名を添える
  let head: HTMLElement | null = null;
  const article = target.closest<HTMLElement>(".article");
  if (article && article !== target) {
    const caption = article.querySelector(":scope > .article-caption")?.textContent ?? "";
    const title = article.querySelector(".article-title")?.textContent ?? "";
    head = h("div", { class: "ref-preview-head" }, `${title}${caption}`);
  }
  popup = h("div", { class: "ref-preview law-body", role: "tooltip" }, head, clone);
  popup.addEventListener("mouseenter", () => clearTimeout(timer));
  popup.addEventListener("mouseleave", () => {
    timer = window.setTimeout(hideRefPreview, HIDE_DELAY);
  });
  document.body.appendChild(popup);

  // リンクの下に出す（入らなければ上に出す）
  const r = ref.getClientRects()[0] ?? ref.getBoundingClientRect();
  const w = popup.offsetWidth;
  const ht = popup.offsetHeight;
  const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
  let top = r.bottom + 6;
  if (top + ht > window.innerHeight - 8) top = Math.max(8, r.top - ht - 6);
  popup.style.left = `${left}px`;
  popup.style.top = `${top}px`;
}
