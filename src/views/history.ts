// 履歴画面：閲覧した法令の一覧（新しい順）と、マーカー・メモを付けた法令の一覧。

import { app } from "../app";
import { confirmDialog, formatDate, h, icon } from "../lib/dom";
import { ICONS } from "../lib/icons";
import { changed, data } from "../store";

let list: HTMLElement;
let markerList: HTMLElement;
let filter: HTMLInputElement;

export function initHistory(container: HTMLElement): { render(): void } {
  list = h("ul", { class: "link-list" });
  markerList = h("ul", { class: "link-list" });
  filter = h("input", { class: "input", type: "search", placeholder: "法令名で絞り込み", "aria-label": "法令名で絞り込み" });
  filter.addEventListener("input", render);
  container.append(
    h(
      "div",
      { class: "view-header" },
      h("h1", {}, "履歴"),
      h("span", { class: "spacer" }),
      h(
        "button",
        {
          class: "btn",
          onclick: async () => {
            if (await confirmDialog("履歴の消去", "閲覧履歴をすべて消去しますか？", "消去", true)) {
              data.history = [];
              changed("history");
            }
          },
        },
        icon(ICONS.trash, 18),
        "履歴を消去",
      ),
    ),
    h(
      "div",
      { class: "history-view" },
      filter,
      h("h2", { class: "section-title" }, "閲覧した法令"),
      list,
      h("h2", { class: "section-title" }, "マーカー・メモを付けた法令"),
      markerList,
    ),
  );
  render();
  return { render };
}

function render(): void {
  if (!list) return;
  const q = filter.value.trim();
  const items = data.history.filter((r) => !q || r.name.includes(q));
  list.replaceChildren(
    ...(items.length === 0
      ? [h("li", { class: "muted" }, "履歴はありません。")]
      : items.map((r) =>
          h(
            "li",
            {},
            h(
              "button",
              { class: "link-item", onclick: () => app.openLaw(r.lawId) },
              icon(ICONS.law, 18),
              h("span", { class: "link-name" }, r.name),
              h("span", { class: "link-meta" }, formatDate(r.at)),
            ),
          ),
        )),
  );
  const marked = Object.entries(data.highlights).filter(
    ([id, hs]) => hs.length > 0 && (!q || (data.highlightLawNames[id] ?? "").includes(q)),
  );
  markerList.replaceChildren(
    ...(marked.length === 0
      ? [h("li", { class: "muted" }, "マーカー・メモを付けた法令はありません。")]
      : marked.map(([id, hs]) =>
          h(
            "li",
            {},
            h(
              "button",
              { class: "link-item", onclick: () => app.openLaw(id) },
              icon(ICONS.marker, 18),
              h("span", { class: "link-name" }, data.highlightLawNames[id] ?? id),
              h("span", { class: "link-meta" }, `${hs.length}件（うちメモ${hs.filter((x) => x.memo).length}件）`),
            ),
          ),
        )),
  );
}
