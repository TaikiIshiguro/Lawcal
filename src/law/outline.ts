// アウトライン（左側の目次）の表示。
// - 項目をクリックすると本文の該当箇所へ移動
// - ▸ で折り畳み／展開
// - 目のボタンで本文中の表示・非表示を切り替え

import { h, icon } from "../lib/dom";
import { ICONS } from "../lib/icons";
import type { OutlineNode } from "./render";

export interface OutlineHandlers {
  jump(id: string): void;
  setVisible(id: string, visible: boolean): void;
  isVisible(id: string): boolean;
  /** 条番号を算用数字で表示するか */
  arabic(): boolean;
}

export function renderOutline(nodes: OutlineNode[], handlers: OutlineHandlers): HTMLElement {
  const root = h("ul", { class: "ol-list", role: "tree" });
  for (const n of nodes) root.appendChild(renderNode(n, 0, handlers));
  return root;
}

function renderNode(n: OutlineNode, depth: number, handlers: OutlineHandlers): HTMLElement {
  const hasChildren = n.children.length > 0;
  // 区分（本則など）と編は最初から展開しておく。ただし改正附則は件数が多いので閉じておく
  const expanded = hasChildren && (n.kind === "group" ? n.label !== "改正附則" : n.kind === "part");
  const li = h("li", { class: `ol-node ol-${n.kind}`, role: "treeitem", "aria-expanded": hasChildren ? String(expanded) : undefined });
  const label = h("span", { class: "ol-text" }, handlers.arabic() ? n.labelArabic : n.label);
  if (n.labelArabic !== n.label) {
    label.dataset.o = n.label;
    label.dataset.a = n.labelArabic;
  }
  const childList = h("ul", { class: "ol-list", role: "group" });
  childList.hidden = !expanded;

  const toggle = hasChildren
    ? h("button", { class: "ol-toggle", "aria-label": "折り畳み／展開", tabindex: "-1" }, icon(ICONS.chevronRight, 14))
    : h("span", { class: "ol-toggle-space" });
  toggle.addEventListener("click", (e) => {
    e.stopPropagation();
    const open = childList.hidden;
    childList.hidden = !open;
    li.setAttribute("aria-expanded", String(open));
  });

  const eye = h("button", { class: "ol-eye", "aria-label": "本文での表示・非表示を切り替え", title: "本文での表示・非表示" });
  const updateEye = () => {
    const visible = handlers.isVisible(n.id);
    eye.replaceChildren(icon(visible ? ICONS.eye : ICONS.eyeOff, 15));
    li.classList.toggle("ol-hidden", !visible);
  };
  eye.addEventListener("click", (e) => {
    e.stopPropagation();
    handlers.setVisible(n.id, !handlers.isVisible(n.id));
  });
  (li as HTMLElement & { updateEye?: () => void }).updateEye = updateEye;
  li.dataset.id = n.id;

  const row = h(
    "div",
    { class: "ol-row", style: `padding-left:${depth * 14 + 4}px`, title: n.label },
    toggle,
    h("button", { class: "ol-label", onclick: () => handlers.jump(n.id) }, label),
    eye,
  );
  li.append(row, childList);
  updateEye();
  // 子要素は展開時に初めて作る（大きな法令でも表示を速くするため）
  let built = false;
  const build = () => {
    if (built) return;
    built = true;
    for (const c of n.children) childList.appendChild(renderNode(c, depth + 1, handlers));
  };
  if (expanded) build();
  else toggle.addEventListener("click", build, { once: true });
  return li;
}

/** 表示・非表示の変更後に、目のアイコンを更新する */
export function refreshOutlineEyes(root: HTMLElement): void {
  for (const li of Array.from(root.querySelectorAll<HTMLElement>(".ol-node"))) {
    (li as HTMLElement & { updateEye?: () => void }).updateEye?.();
  }
}

/** 指定した項目が見えるように親を展開してスクロールする */
export function revealOutline(root: HTMLElement, id: string): void {
  const li = root.querySelector<HTMLElement>(`.ol-node[data-id="${CSS.escape(id)}"]`);
  if (!li) return;
  root.querySelectorAll(".ol-row.current").forEach((e) => e.classList.remove("current"));
  li.querySelector(".ol-row")?.classList.add("current");
  li.querySelector(".ol-row")?.scrollIntoView({ block: "nearest" });
}
