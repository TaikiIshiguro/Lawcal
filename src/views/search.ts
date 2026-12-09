// 検索画面：法令名・本文の検索。
// 検索結果は別のメニューへ移っても保持される。

import { LAW_KINDS, api, errorText, type SearchHit, type SearchQuery } from "../api";
import { app } from "../app";
import { h, icon } from "../lib/dom";
import { ICONS } from "../lib/icons";
import { chooseFolderAndAdd } from "../law/lawtab";

export function initSearch(container: HTMLElement): { focus(): void } {
  const input = h("input", {
    class: "input search-input",
    type: "search",
    placeholder: "例：個人情報　第三者提供",
    "aria-label": "検索語",
    autocomplete: "off",
  });
  const targetTitle = h("input", { type: "radio", name: "search-target", value: "title", checked: true });
  const targetBody = h("input", { type: "radio", name: "search-target", value: "body" });
  const kindBoxes = LAW_KINDS.map((k) => ({ kind: k, box: h("input", { type: "checkbox", checked: true }) }));
  const amendBox = h("input", { type: "checkbox" });
  const amendLabel = h("label", { class: "check" }, amendBox, "改正附則も検索する");
  const status = h("div", { class: "search-status", "aria-live": "polite" });
  const results = h("ul", { class: "result-list" });
  const button = h("button", { class: "btn btn-primary", type: "submit" }, icon(ICONS.search, 18), "検索");

  const updateAmend = () => (amendLabel.hidden = !targetBody.checked);
  targetTitle.addEventListener("change", updateAmend);
  targetBody.addEventListener("change", updateAmend);
  updateAmend();

  const allKinds = h("button", {
    class: "btn-link",
    type: "button",
    onclick: () => {
      const all = kindBoxes.every((k) => k.box.checked);
      kindBoxes.forEach((k) => (k.box.checked = !all));
    },
  }, "すべて選択／解除");

  let lastQuery: SearchQuery | null = null;
  let seq = 0;

  const run = async () => {
    const query: SearchQuery = {
      text: input.value.trim(),
      target: targetBody.checked ? "body" : "title",
      kinds: kindBoxes.filter((k) => k.box.checked).map((k) => k.kind),
      include_amend: amendBox.checked,
    };
    if (!query.text) {
      status.textContent = "検索語を入力してください。";
      return;
    }
    if (query.kinds.length === 0) {
      status.textContent = "法令種別を1つ以上選択してください。";
      return;
    }
    const my = ++seq;
    status.textContent = "検索しています…";
    button.disabled = true;
    try {
      const r = await api.search(query);
      if (my !== seq) return;
      lastQuery = query;
      status.textContent =
        r.total === 0
          ? "該当する法令はありません。"
          : `${r.total}件の法令が見つかりました${r.total > r.hits.length ? `（先頭の${r.hits.length}件を表示）` : ""}。（${(r.elapsed_ms / 1000).toFixed(2)}秒）`;
      results.replaceChildren(...r.hits.map(renderHit));
      results.scrollTop = 0;
    } catch (e) {
      if (my === seq) status.textContent = errorText(e);
    } finally {
      button.disabled = false;
    }
  };

  const renderHit = (hit: SearchHit) => {
    const open = () =>
      app.openLaw(hit.id, lastQuery?.target === "body" ? { find: lastQuery.text } : {});
    return h(
      "li",
      { class: "result" },
      h(
        "div",
        { class: "result-head" },
        h("button", { class: "result-name", onclick: open }, hit.name),
        h(
          "button",
          { class: "icon-btn", title: "ブックマークに追加", "aria-label": "ブックマークに追加", onclick: () => chooseFolderAndAdd(hit.id, hit.name) },
          icon(ICONS.bookmarkAdd, 18),
        ),
      ),
      h(
        "div",
        { class: "result-meta" },
        h("span", { class: "badge" }, hit.kind),
        h("span", {}, hit.num),
        hit.abbrev ? h("span", {}, `略称：${hit.abbrev}`) : null,
        hit.count ? h("span", {}, `${hit.count}箇所`) : null,
      ),
      hit.snippets.length
        ? h(
            "div",
            { class: "snippets" },
            hit.snippets.map((s) =>
              h("button", { class: "snippet", onclick: open }, "…", s.before, h("mark", {}, s.hit), s.after, "…"),
            ),
          )
        : null,
    );
  };

  const form = h(
    "form",
    { class: "search-form", role: "search" },
    h("div", { class: "search-row" }, input, button),
    h(
      "div",
      { class: "search-options" },
      h(
        "fieldset",
        { class: "option-group" },
        h("legend", {}, "検索対象"),
        h("label", { class: "check" }, targetTitle, "法令名"),
        h("label", { class: "check" }, targetBody, "本文（全文）"),
        amendLabel,
      ),
      h(
        "fieldset",
        { class: "option-group" },
        h("legend", {}, "法令種別"),
        kindBoxes.map((k) => h("label", { class: "check" }, k.box, k.kind)),
        allKinds,
      ),
    ),
    h(
      "p",
      { class: "hint" },
      "スペース（全角・半角）で区切るとすべての語を含む法令を検索します（AND検索）。各語には正規表現を使えます（例：第[一二三]条、損害(賠償|補償)）。法令名検索では略称・読み・法令番号も対象です。",
    ),
  );
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    run();
  });

  container.append(
    h("div", { class: "view-header" }, h("h1", {}, "法令検索")),
    h("div", { class: "search-view" }, form, status, results),
  );
  return { focus: () => input.focus() };
}
