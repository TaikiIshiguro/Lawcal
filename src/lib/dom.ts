// 画面部品を作るための小さな補助関数。

type Attrs = Record<string, string | number | boolean | EventListener | undefined | null>;
type Child = Node | string | null | undefined | false;

/**
 * HTML 要素を作る。
 * 例: h("button", { class: "btn", onclick: () => … }, "保存")
 * - "on" で始まる属性はイベント登録になる
 * - 値が false / null / undefined の属性は付けない
 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") {
      el.addEventListener(k.slice(2), v as EventListener);
    } else if (v === true) {
      el.setAttribute(k, "");
    } else {
      el.setAttribute(k, String(v));
    }
  }
  append(el, ...children);
  return el;
}

/** 子要素を追加する（文字列はテキストとして追加） */
export function append(el: Node, ...children: (Child | Child[])[]): void {
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
  }
}

/** SVG アイコンを作る（icons.ts のパスデータを使う） */
export function icon(path: string, size = 20): SVGSVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("icon");
  svg.innerHTML = path;
  return svg;
}

/** 一意な ID を作る */
export function uid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** 日時を「2026/12/09 19:30」の形式にする */
export function formatDate(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 簡単なお知らせ（画面下部に数秒表示） */
export function toast(message: string, kind: "info" | "error" = "info"): void {
  const el = h("div", { class: `toast toast-${kind}`, role: "status" }, message);
  document.body.appendChild(el);
  setTimeout(() => el.classList.add("show"), 10);
  setTimeout(() => {
    el.classList.remove("show");
    setTimeout(() => el.remove(), 300);
  }, kind === "error" ? 6000 : 3000);
}

/**
 * モーダルダイアログを表示する。
 * `body` に入力欄などを入れ、ボタンが押されると押されたボタンの値で解決する（Esc・閉じるは null）。
 */
export function modal(
  title: string,
  body: Node,
  buttons: { label: string; value: string; primary?: boolean; danger?: boolean }[],
): Promise<string | null> {
  return new Promise((resolve) => {
    const close = (v: string | null) => {
      overlay.remove();
      document.removeEventListener("keydown", onKey, true);
      resolve(v);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close(null);
      }
    };
    const dialog = h(
      "div",
      { class: "modal", role: "dialog", "aria-modal": "true", "aria-label": title },
      h("h2", { class: "modal-title" }, title),
      h("div", { class: "modal-body" }, body),
      h(
        "div",
        { class: "modal-buttons" },
        buttons.map((b) =>
          h(
            "button",
            {
              class: `btn ${b.primary ? "btn-primary" : ""} ${b.danger ? "btn-danger" : ""}`,
              onclick: () => close(b.value),
            },
            b.label,
          ),
        ),
      ),
    );
    const overlay = h("div", { class: "modal-overlay", onmousedown: (e: Event) => e.target === overlay && close(null) }, dialog);
    document.body.appendChild(overlay);
    document.addEventListener("keydown", onKey, true);
    // 最初の入力欄、なければ主ボタンにフォーカス
    const first = dialog.querySelector<HTMLElement>("input, textarea, select") ?? dialog.querySelector<HTMLElement>(".btn-primary");
    first?.focus();
  });
}

/** 確認ダイアログ */
export async function confirmDialog(title: string, message: string, okLabel = "OK", danger = false): Promise<boolean> {
  const r = await modal(title, h("p", { class: "pre-line" }, message), [
    { label: "キャンセル", value: "cancel" },
    { label: okLabel, value: "ok", primary: !danger, danger },
  ]);
  return r === "ok";
}

/** 文字列入力ダイアログ */
export async function promptDialog(title: string, label: string, value = ""): Promise<string | null> {
  const input = h("input", { class: "input", type: "text", value, "aria-label": label });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") (input.closest(".modal")?.querySelector(".btn-primary") as HTMLElement)?.click();
  });
  const body = h("label", { class: "field" }, h("span", { class: "field-label" }, label), input);
  setTimeout(() => input.select(), 0);
  const r = await modal(title, body, [
    { label: "キャンセル", value: "cancel" },
    { label: "OK", value: "ok", primary: true },
  ]);
  return r === "ok" ? input.value.trim() : null;
}
