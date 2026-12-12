// 設定画面：表示設定、法令データの登録、バックアップと復元。

import { listen } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import { api, errorText, type FontInfo, type ImportProgress, type Status } from "../api";
import { confirmDialog, h, icon, toast } from "../lib/dom";
import { ICONS } from "../lib/icons";
import { changed, data, hasUserContent, replaceData, saveNow, type Theme } from "../store";

const SIZES = [12, 13, 14, 15, 16, 17, 18, 20, 22, 24, 28];
const THEMES: { value: Theme; label: string }[] = [
  { value: "light", label: "標準（白）" },
  { value: "paper", label: "ペーパー風" },
  { value: "dark", label: "ダークモード" },
];

/** 設定を画面全体に反映する */
export function applySettings(): void {
  const s = data.settings;
  const root = document.documentElement;
  root.style.setProperty("--law-font", `"${s.fontFamily}", "Noto Sans JP", "BIZ UDPGothic", "Yu Gothic", sans-serif`);
  root.style.setProperty("--law-size", `${s.fontSize}px`);
  root.dataset.theme = s.theme;
  root.classList.toggle("dim-parens", s.dimParens);
  root.classList.toggle("no-ref-links", !s.refLinks);
  root.style.setProperty("--outline-width", `${s.outlineWidth}px`);
}

export function initSettings(
  container: HTMLElement,
  onDataImported: () => void,
): { render(): void } {
  // ---- 表示設定 ----
  // 表示フォント：端末にインストールされている日本語フォントをすべて選択肢にする
  const font = h("select", { class: "select", "aria-label": "表示フォント" });
  let fontList: FontInfo[] = [];
  const fillFonts = (fonts: FontInfo[]) => {
    fontList = fonts;
    const current = data.settings.fontFamily;
    const options = fonts.map((f) => h("option", { value: f.family }, f.label));
    // 選択中のフォントが端末に無い場合も、設定値は残しておく
    if (!fonts.some((f) => f.family === current)) {
      options.unshift(h("option", { value: current }, `${current}（この端末にはありません）`));
    }
    font.replaceChildren(...options);
    font.value = current;
  };
  fillFonts([{ family: data.settings.fontFamily, label: data.settings.fontFamily }]);
  api
    .listFonts()
    .then(fillFonts)
    .catch((e) => toast(errorText(e), "error"));
  const size = h("select", { class: "select", "aria-label": "文字サイズ" }, SIZES.map((n) => h("option", { value: String(n) }, `${n}px`)));
  const themeRadios = THEMES.map((t) => ({ t, input: h("input", { type: "radio", name: "theme", value: t.value }) }));
  const dimParens = h("input", { type: "checkbox" });
  const arabic = h("input", { type: "checkbox" });
  const refLinks = h("input", { type: "checkbox" });
  // 見本の中で漢数字/算用数字を切り替える部分（data-o：漢数字、data-a：算用数字）
  const num = (cls: string, o: string, a: string) => h("span", { class: cls, "data-o": o, "data-a": a }, o);
  const preview = h(
    "div",
    { class: "settings-preview law-body" },
    h("div", { class: "article-caption" }, "（目的）"),
    h(
      "div",
      { class: "p-line" },
      num("article-title", "第一条", "第1条"),
      "　この法律は、表示の見本",
      h("span", { class: "paren" }, "（設定画面に表示するものをいう。以下同じ。）"),
      "を示すものとする。",
    ),
    h(
      "div",
      { class: "p-line" },
      num("paragraph-num", "２", "2"),
      "　表示の見本には、次に掲げる事項を含むものとする。",
    ),
    h(
      "div",
      { class: "item level-0" },
      h("div", { class: "p-line" }, num("item-title", "一", "(1)"), num("item-space", "　", " "), "前項", num("num-ref", "第一号", "第1号"), "に規定する事項"),
    ),
  );
  /** 見本の番号を設定に合わせて切り替える */
  const updatePreview = (arabicOn: boolean) => {
    for (const e of Array.from(preview.querySelectorAll<HTMLElement>("[data-o]"))) e.textContent = arabicOn ? e.dataset.a! : e.dataset.o!;
  };

  const update = () => {
    data.settings.fontFamily = font.value;
    data.settings.fontSize = Number(size.value);
    data.settings.theme = (themeRadios.find((r) => r.input.checked)?.t.value ?? "light") as Theme;
    data.settings.dimParens = dimParens.checked;
    data.settings.arabicNumbers = arabic.checked;
    data.settings.refLinks = refLinks.checked;
    updatePreview(arabic.checked);
    changed("settings");
  };
  for (const el of [font, size, dimParens, arabic, refLinks, ...themeRadios.map((r) => r.input)]) el.addEventListener("change", update);

  // ---- 法令データ ----
  const statusBox = h("div", { class: "data-status" });
  const progressBar = h("progress", { class: "progress", max: "1", value: "0" });
  const progressText = h("div", { class: "muted" });
  const progressBox = h("div", { class: "progress-box" }, progressBar, progressText);
  progressBox.hidden = true;
  const importBtn = h("button", { class: "btn btn-primary" }, icon(ICONS.upload, 18), "Zipファイルを選択して登録");
  let lastStatus: Status | null = null;

  const refreshStatus = async () => {
    try {
      lastStatus = await api.getStatus();
      const s = lastStatus;
      statusBox.replaceChildren(
        s.loaded
          ? h("p", {}, `登録済み：${s.count.toLocaleString()}法令（登録日時 ${s.imported_at}）`)
          : h("p", { class: "warn" }, s.error || "法令データが登録されていません。"),
        h("p", { class: "muted small" }, `データの保存先：${s.data_dir}`),
      );
    } catch (e) {
      statusBox.textContent = errorText(e);
    }
  };

  importBtn.addEventListener("click", async () => {
    const path = await open({
      title: "e-Gov法令検索の「すべての法令データ（XMLのみ）」のZipファイルを選択",
      filters: [{ name: "Zipファイル", extensions: ["zip"] }],
      multiple: false,
      directory: false,
    });
    if (!path || Array.isArray(path)) return;
    if (lastStatus?.loaded && !(await confirmDialog("法令データの登録", "現在の法令データを、選択したデータで上書きします。よろしいですか？\n（ブックマーク・マーカー・メモ・履歴はそのまま残ります）", "上書きして登録"))) return;
    importBtn.disabled = true;
    progressBox.hidden = false;
    progressBar.removeAttribute("value");
    progressText.textContent = "準備しています…";
    const unlisten = await listen<ImportProgress>("import-progress", (e) => {
      const p = e.payload;
      progressText.textContent = p.total ? `${p.message}（${p.done.toLocaleString()} / ${p.total.toLocaleString()}）` : p.message;
      if (p.total) {
        progressBar.max = p.total;
        progressBar.value = p.done;
      }
    });
    try {
      const n = await api.importLaws(path);
      toast(`${n.toLocaleString()}法令を登録しました`);
      onDataImported();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      unlisten();
      importBtn.disabled = false;
      progressBox.hidden = true;
      refreshStatus();
    }
  });

  // ---- バックアップ ----
  const exportBtn = h("button", { class: "btn" }, icon(ICONS.download, 18), "バックアップを保存");
  const restoreBtn = h("button", { class: "btn" }, icon(ICONS.upload, 18), "バックアップから復元");
  exportBtn.addEventListener("click", async () => {
    const d = new Date();
    const name = `lawcal-backup-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}.json`;
    const path = await save({ title: "バックアップの保存先", defaultPath: name, filters: [{ name: "Lawcal バックアップ", extensions: ["json"] }] });
    if (!path) return;
    try {
      await saveNow();
      await api.exportBackup(path, JSON.stringify(data, null, 1));
      toast("バックアップを保存しました");
    } catch (e) {
      toast(errorText(e), "error");
    }
  });
  restoreBtn.addEventListener("click", async () => {
    const path = await open({ title: "バックアップファイルを選択", filters: [{ name: "Lawcal バックアップ", extensions: ["json"] }], multiple: false });
    if (!path || Array.isArray(path)) return;
    try {
      const json = await api.readBackup(path);
      if (
        hasUserContent() &&
        !(await confirmDialog(
          "復元の確認",
          "現在のブックマーク・マーカー・メモ・履歴・設定は、バックアップの内容で上書きされ、元に戻せません。\n復元してよろしいですか？",
          "上書きして復元",
          true,
        ))
      )
        return;
      replaceData(json);
      await saveNow();
      render();
      toast("バックアップから復元しました");
    } catch (e) {
      toast(errorText(e), "error");
    }
  });

  const section = (title: string, ...children: (Node | null)[]) =>
    h("section", { class: "settings-section" }, h("h2", { class: "section-title" }, title), ...children);
  const row = (label: string, control: Node) => h("label", { class: "settings-row" }, h("span", { class: "settings-label" }, label), control);

  container.append(
    h("div", { class: "view-header" }, h("h1", {}, "設定")),
    h(
      "div",
      { class: "settings-view" },
      section(
        "表示",
        row("表示フォント", font),
        row("文字サイズ", size),
        h("fieldset", { class: "settings-row" }, h("legend", { class: "settings-label" }, "背景色"), h("div", { class: "radio-row" }, themeRadios.map((r) => h("label", { class: "check" }, r.input, r.t.label)))),
        h("label", { class: "check settings-check" }, dimParens, "本文中のカッコ書き（（…）の部分）を薄く表示して読みやすくする"),
        h("label", { class: "check settings-check" }, arabic, "条・項・号の番号、編章節などの番号と、本文中の「第〇条」「第〇項」「第〇号」などを算用数字で表示する（例：第三十二条 → 第32条、第一章 → 第1章、号の「一」→「(1)」）"),
        h("label", { class: "check settings-check" }, refLinks, "本文中の同じ法令の条・項・号の参照（「第七条第二項」「前条」「前項」など）をリンクにする（クリックで移動、Ctrl+クリックで新しいタブ、Alt+←で戻る）"),
        h("div", { class: "settings-label" }, "見本"),
        preview,
      ),
      section(
        "法令データの登録",
        h(
          "p",
          { class: "muted" },
          "e-Gov法令検索（https://laws.e-gov.go.jp/）の「法令データ一括ダウンロード」から入手した「すべての法令データ（XMLのみ）」のZipファイルを選択してください。登録済みのデータは上書きされます。",
        ),
        statusBox,
        importBtn,
        progressBox,
      ),
      section(
        "バックアップと復元",
        h("p", { class: "muted" }, "ブックマーク・マーカー・メモ・履歴・設定を1つのファイルに保存し、そのファイルから復元できます。"),
        h("div", { class: "button-row" }, exportBtn, restoreBtn),
      ),
      section(
        "このアプリについて",
        h("p", {}, "Lawcal オフライン法令検索　バージョン 1.2.0"),
        h(
          "ul",
          { class: "muted small about-notes" },
          h("li", {}, "すべての機能はオフラインで動作し、外部へのデータ送信は一切行いません。"),
          h("li", {}, "法令データの出典：e-Gov法令検索（デジタル庁）。"),
          h("li", {}, "項番号のない古い法律では、読みやすさの観点から、条文表示において第2項以下の項に「②」や「③」などの番号を便宜的に付与しています（e-Gov法令検索と同様）。"),
          h("li", {}, "本アプリの表示内容の正確性は保証されません。"),
        ),
      ),
    ),
  );

  function render(): void {
    const s = data.settings;
    fillFonts(fontList);
    size.value = String(s.fontSize);
    themeRadios.forEach((r) => (r.input.checked = r.t.value === s.theme));
    dimParens.checked = s.dimParens;
    arabic.checked = s.arabicNumbers;
    refLinks.checked = s.refLinks;
    updatePreview(s.arabicNumbers);
  }
  render();
  refreshStatus();
  return { render };
}
