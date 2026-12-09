// ブックマーク画面：フォルダ（多階層）と法令のツリー。
// ドラッグ＆ドロップで並べ替え・フォルダへの移動ができる。

import { app } from "../app";
import { confirmDialog, h, icon, promptDialog } from "../lib/dom";
import { ICONS } from "../lib/icons";
import {
  addFolder,
  data,
  findNode,
  moveNode,
  removeNode,
  changed,
  type BookmarkFolder,
  type BookmarkNode,
} from "../store";

/** 折り畳んだフォルダ（画面上の状態のみ。保存しない） */
const collapsed = new Set<string>();
let tree: HTMLElement;
let draggingId: string | null = null;

export function initBookmarks(container: HTMLElement): { render(): void } {
  tree = h("ul", { class: "bm-tree", role: "tree" });
  const rootDrop = h("div", { class: "bm-root-drop" }, "ここにドロップすると最上位に移動します");
  rootDrop.addEventListener("dragover", (e) => {
    if (draggingId) {
      e.preventDefault();
      rootDrop.classList.add("over");
    }
  });
  rootDrop.addEventListener("dragleave", () => rootDrop.classList.remove("over"));
  rootDrop.addEventListener("drop", (e) => {
    e.preventDefault();
    rootDrop.classList.remove("over");
    if (draggingId) moveNode(draggingId, "root", "inside");
  });

  container.append(
    h(
      "div",
      { class: "view-header" },
      h("h1", {}, "ブックマーク"),
      h("span", { class: "spacer" }),
      h(
        "button",
        {
          class: "btn",
          onclick: async () => {
            const name = await promptDialog("新しいフォルダ", "フォルダ名");
            if (name) addFolder(data.bookmarks, name);
          },
        },
        icon(ICONS.folderAdd, 18),
        "新しいフォルダ",
      ),
    ),
    h(
      "div",
      { class: "bm-view" },
      h("p", { class: "hint" }, "ドラッグ＆ドロップで並べ替えやフォルダへの移動ができます。法令は、表示画面や検索結果のブックマークボタンから追加できます。"),
      tree,
      rootDrop,
    ),
  );
  render();
  return { render };
}

function render(): void {
  if (!tree) return;
  if (data.bookmarks.children.length === 0) {
    tree.replaceChildren(h("li", { class: "muted bm-empty" }, "ブックマークはまだありません。"));
    return;
  }
  tree.replaceChildren(...data.bookmarks.children.map((n) => renderNode(n, 0)));
}

function renderNode(node: BookmarkNode, depth: number): HTMLElement {
  const isFolder = node.type === "folder";
  const open = isFolder && !collapsed.has(node.id);
  const row = h(
    "div",
    { class: `bm-row ${isFolder ? "bm-folder" : "bm-law"}`, draggable: "true", style: `padding-left:${depth * 20 + 8}px` },
    h("span", { class: "bm-drag", title: "ドラッグで移動" }, icon(ICONS.drag, 16)),
    isFolder
      ? h(
          "button",
          {
            class: "bm-toggle",
            "aria-label": open ? "折り畳む" : "展開する",
            onclick: () => {
              if (open) collapsed.add(node.id);
              else collapsed.delete(node.id);
              render();
            },
          },
          icon(open ? ICONS.chevronDown : ICONS.chevronRight, 16),
        )
      : null,
    h(
      "button",
      {
        class: "bm-name",
        onclick: () => {
          if (node.type === "law") app.openLaw(node.lawId);
          else {
            if (open) collapsed.add(node.id);
            else collapsed.delete(node.id);
            render();
          }
        },
      },
      icon(isFolder ? ICONS.folder : ICONS.law, 18),
      h("span", {}, node.name),
      isFolder ? h("span", { class: "muted bm-count" }, `${(node as BookmarkFolder).children.length}`) : null,
    ),
    h("span", { class: "spacer" }),
    isFolder
      ? h(
          "button",
          {
            class: "icon-btn",
            title: "この中にフォルダを作成",
            "aria-label": "この中にフォルダを作成",
            onclick: async () => {
              const name = await promptDialog("新しいフォルダ", "フォルダ名");
              if (name) {
                collapsed.delete(node.id);
                addFolder(node as BookmarkFolder, name);
              }
            },
          },
          icon(ICONS.folderAdd, 18),
        )
      : null,
    h(
      "button",
      {
        class: "icon-btn",
        title: "名前を変更",
        "aria-label": "名前を変更",
        onclick: async () => {
          const name = await promptDialog("名前を変更", "名前", node.name);
          if (name) {
            node.name = name;
            changed("bookmarks");
          }
        },
      },
      icon(ICONS.edit, 18),
    ),
    h(
      "button",
      {
        class: "icon-btn",
        title: "削除",
        "aria-label": "削除",
        onclick: async () => {
          const msg = isFolder
            ? `フォルダ「${node.name}」と、その中のブックマークをすべて削除しますか？`
            : `「${node.name}」をブックマークから削除しますか？`;
          if (await confirmDialog("削除の確認", msg, "削除", true)) removeNode(node.id);
        },
      },
      icon(ICONS.trash, 18),
    ),
  );

  // ---- ドラッグ＆ドロップ ----
  row.addEventListener("dragstart", (e) => {
    draggingId = node.id;
    e.dataTransfer?.setData("text/plain", node.id);
    row.classList.add("dragging");
  });
  row.addEventListener("dragend", () => {
    draggingId = null;
    row.classList.remove("dragging");
  });
  // ドロップ位置：行の上部＝前、下部＝後、フォルダの中央＝フォルダの中
  const position = (e: DragEvent): "before" | "after" | "inside" => {
    const r = row.getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    if (isFolder && y > 0.25 && y < 0.75) return "inside";
    return y < 0.5 ? "before" : "after";
  };
  row.addEventListener("dragover", (e) => {
    if (!draggingId || draggingId === node.id) return;
    e.preventDefault();
    row.classList.remove("drop-before", "drop-after", "drop-inside");
    row.classList.add(`drop-${position(e)}`);
  });
  row.addEventListener("dragleave", () => row.classList.remove("drop-before", "drop-after", "drop-inside"));
  row.addEventListener("drop", (e) => {
    e.preventDefault();
    row.classList.remove("drop-before", "drop-after", "drop-inside");
    if (!draggingId || !findNode(draggingId)) return;
    const pos = position(e);
    if (pos === "inside") collapsed.delete(node.id);
    moveNode(draggingId, node.id, pos);
  });

  const li = h("li", { role: "treeitem" }, row);
  if (isFolder && open && node.children.length > 0) {
    li.appendChild(h("ul", { role: "group" }, node.children.map((c) => renderNode(c, depth + 1))));
  }
  return li;
}
