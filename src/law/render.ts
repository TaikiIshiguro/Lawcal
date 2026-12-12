// 法令 XML（法令標準XMLスキーマ）を表示用の HTML に変換する。
//
// - 本文は区分ごとに <section data-group="…"> にまとめる
//     toc（目次）/ preamble（前文）/ main（本則）/ suppl（附則）/ amend（改正附則）/ appdx（別表等）
// - 条・項・号などには data-path（XML 上の位置）を付ける。マーカーの位置特定に使う。
//     例: "MainProvision/Article[3]/Paragraph[2]/Item[1]"
// - 画面用に追加した文字（附則の改正法令番号など）には data-skip を付け、マーカーの文字数に含めない。
// - 条・項・号の番号には data-o（元の表記）と data-a（算用数字）を持たせ、設定で切り替えられるようにする。
//     号の番号は算用数字のとき「(1)」と半角カッコ書きにし、後ろの全角スペースも半角にする（項と区別するため）。
// - 項番号のない古い法律では、第2項以下に「②」「③」…を画面用に付ける（e-Gov 法令検索と同じ。data-skip）。

import { REF_IN_TEXT, REF_IN_TITLE, circledNumber, isKanjiNumber, kanjiToNumber, refsToArabic, toArabic, toHalfWidth } from "../lib/kansuji";
import { markRefs, resolveRefs } from "./refs";

/** アウトライン（目次）の1項目 */
export interface OutlineNode {
  /** 本文中の要素の id */
  id: string;
  label: string;
  /** 条番号など、算用数字に変換できる表示（無ければ label と同じ） */
  labelArabic: string;
  kind: "group" | "part" | "chapter" | "section" | "subsection" | "division" | "article" | "suppl" | "appdx" | "other";
  children: OutlineNode[];
}

export interface RenderResult {
  /** 本文の HTML 要素 */
  body: HTMLElement;
  outline: OutlineNode[];
}

/** 区分（本文を大きく分ける単位） */
export const GROUPS = [
  { key: "toc", label: "目次" },
  { key: "preamble", label: "前文" },
  { key: "main", label: "本則" },
  { key: "suppl", label: "附則" },
  { key: "amend", label: "改正附則" },
  { key: "appdx", label: "別表等" },
] as const;
export type GroupKey = (typeof GROUPS)[number]["key"];

/** マーカー位置の基準とする要素（条・項・号など） */
const ANCHOR_TAGS = new Set([
  "MainProvision", "SupplProvision", "Preamble", "EnactStatement",
  "Article", "Paragraph", "Item",
  "Subitem1", "Subitem2", "Subitem3", "Subitem4", "Subitem5", "Subitem6", "Subitem7", "Subitem8", "Subitem9", "Subitem10",
  "AppdxTable", "AppdxStyle", "AppdxFormat", "AppdxFig", "AppdxNote", "Appdx",
  "SupplProvisionAppdxTable", "SupplProvisionAppdxStyle", "SupplProvisionAppdx",
  "TableStruct", "TableRow", "TableColumn",
]);

/** 編・章・節・款・目 */
const DIVISIONS: Record<string, { title: string; heading: keyof HTMLElementTagNameMap; kind: OutlineNode["kind"] }> = {
  Part: { title: "PartTitle", heading: "h2", kind: "part" },
  Chapter: { title: "ChapterTitle", heading: "h3", kind: "chapter" },
  Section: { title: "SectionTitle", heading: "h4", kind: "section" },
  Subsection: { title: "SubsectionTitle", heading: "h5", kind: "subsection" },
  Division: { title: "DivisionTitle", heading: "h6", kind: "division" },
};

/** 別表・様式など（タイトル要素名） */
const APPENDIX: Record<string, string> = {
  AppdxTable: "AppdxTableTitle",
  AppdxStyle: "AppdxStyleTitle",
  AppdxFormat: "AppdxFormatTitle",
  AppdxFig: "AppdxFigTitle",
  AppdxNote: "AppdxNoteTitle",
  Appdx: "ArithFormulaNum",
  SupplProvisionAppdxTable: "SupplProvisionAppdxTableTitle",
  SupplProvisionAppdxStyle: "SupplProvisionAppdxStyleTitle",
  SupplProvisionAppdx: "ArithFormulaNum",
};

/** 文中に入る（改行しない）要素 */
const INLINE = new Set(["Sentence", "Ruby", "Sup", "Sub", "Line", "ArticleRange", "RelatedArticleNum"]);

interface Ctx {
  /** 現在の data-path */
  path: string;
  /** 同じ親の中での同名要素の数（path の重複回避） */
  seen: Map<string, number>;
  /** アウトラインの追加先 */
  outline: OutlineNode[];
}

class Renderer {
  private n = 0;
  constructor(private prefix: string) {}

  newId(): string {
    return `${this.prefix}-${++this.n}`;
  }

  /** 子要素の data-path を決める */
  childPath(el: Element, ctx: Ctx): string {
    const tag = el.tagName;
    let key = el.getAttribute("Num") ?? "";
    if (tag === "SupplProvision") key = el.getAttribute("AmendLawNum") ?? "";
    const base = `${tag}[${key}]`;
    const count = ctx.seen.get(base) ?? 0;
    ctx.seen.set(base, count + 1);
    const seg = count === 0 ? base : `${base}#${count + 1}`;
    return ctx.path ? `${ctx.path}/${seg}` : seg;
  }

  /** 要素を変換する（変換結果を返す。不要な要素は null） */
  node(el: Element, ctx: Ctx): HTMLElement | null {
    const tag = el.tagName;
    // 条・項・号などは data-path を付け、子の path の基準にする
    let inner = ctx;
    let path: string | null = null;
    if (ANCHOR_TAGS.has(tag)) {
      path = this.childPath(el, ctx);
      inner = { ...ctx, path, seen: new Map() };
    }
    const out = this.element(el, inner);
    if (out && path) out.dataset.path = path;
    return out;
  }

  element(el: Element, ctx: Ctx): HTMLElement | null {
    const tag = el.tagName;
    if (DIVISIONS[tag]) return this.division(el, ctx);
    if (APPENDIX[tag]) return this.appendix(el, ctx);
    if (/^Subitem\d+$/.test(tag)) return this.item(el, ctx, tag);
    switch (tag) {
      case "Article": return this.article(el, ctx);
      case "Paragraph": return this.paragraph(el, ctx, null);
      case "Item": return this.item(el, ctx, "Item");
      case "Ruby": {
        const r = document.createElement("ruby");
        this.children(el, r, ctx);
        return r;
      }
      case "Rt": {
        const rt = document.createElement("rt");
        rt.textContent = el.textContent;
        return rt;
      }
      case "Sup":
      case "Sub": {
        const e = document.createElement(tag === "Sup" ? "sup" : "sub");
        this.children(el, e, ctx);
        return e;
      }
      case "Line": {
        const e = span("line");
        this.children(el, e, ctx);
        return e;
      }
      case "Sentence": {
        const e = span("sentence");
        this.children(el, e, ctx);
        markParens(e);
        markRefs(e, ctx.path); // 同じ法令の条・項・号への参照をリンクにする
        markKansuji(e, REF_IN_TEXT); // 本文中の「第七条」などの参照
        return e;
      }
      case "Column": {
        const e = span("column");
        this.children(el, e, ctx);
        return e;
      }
      case "Fig": {
        const e = span("fig");
        e.dataset.skip = "";
        e.textContent = "［図］（画像は法令データ（XMLのみ）に含まれていません）";
        return e;
      }
      case "Table": return this.table(el, ctx);
      case "TableRow":
      case "TableHeaderRow": {
        const tr = document.createElement("tr");
        this.children(el, tr, ctx);
        return tr;
      }
      case "TableColumn":
      case "TableHeaderColumn": return this.tableCell(el, ctx);
      case "SupplProvisionLabel":
      case "RemarksLabel":
      case "TOCLabel":
      case "ArticleCaption":
      case "ParagraphCaption": {
        const e = div(camel(tag));
        this.children(el, e, ctx);
        return e;
      }
      case "TableStructTitle":
      case "FigStructTitle":
      case "StyleStructTitle":
      case "FormatStructTitle":
      case "NoteStructTitle":
      case "ClassTitle": {
        const e = div("struct-title");
        this.children(el, e, ctx);
        return e;
      }
      case "ArticleRange":
      case "RelatedArticleNum": {
        const e = span(camel(tag));
        this.children(el, e, ctx);
        return e;
      }
    }
    // その他の要素：ブロックまたは文中要素としてそのまま中身を表示
    const e = INLINE.has(tag) ? span(camel(tag)) : div(camel(tag));
    this.children(el, e, ctx);
    return e;
  }

  /** 子ノードを順に変換して追加する */
  children(el: Element, into: HTMLElement, ctx: Ctx, skip?: Set<string>): void {
    for (const c of Array.from(el.childNodes)) {
      if (c.nodeType === Node.TEXT_NODE) {
        const t = c.textContent ?? "";
        // 字下げ用の空白・改行だけのテキストは無視
        if (/^\s*$/.test(t) && t.includes("\n")) continue;
        into.appendChild(document.createTextNode(t));
      } else if (c.nodeType === Node.ELEMENT_NODE) {
        const ce = c as Element;
        if (skip?.has(ce.tagName)) continue;
        const r = this.node(ce, ctx);
        if (r) into.appendChild(r);
      }
    }
  }

  /** 編・章・節・款・目 */
  division(el: Element, ctx: Ctx): HTMLElement {
    const def = DIVISIONS[el.tagName];
    const id = this.newId();
    const box = div(camel(el.tagName));
    box.id = id;
    const titleEl = child(el, def.title);
    const heading = document.createElement(def.heading);
    heading.className = "division-title";
    if (titleEl) this.children(titleEl, heading, ctx);
    markKansuji(heading, REF_IN_TITLE); // 「第一章」→「第1章」に切り替えられるようにする
    box.appendChild(heading);
    const label = text(titleEl);
    const node: OutlineNode = { id, label, labelArabic: refsToArabic(label), kind: def.kind, children: [] };
    ctx.outline.push(node);
    this.children(el, box, { ...ctx, outline: node.children }, new Set([def.title]));
    return box;
  }

  /** 条 */
  article(el: Element, ctx: Ctx): HTMLElement {
    const id = this.newId();
    const box = div("article");
    box.id = id;
    const captionEl = child(el, "ArticleCaption");
    const titleEl = child(el, "ArticleTitle");
    if (captionEl) {
      const c = div("article-caption");
      this.children(captionEl, c, ctx);
      box.appendChild(c);
    }
    const title = titleEl ? numberSpan("article-title", text(titleEl)) : null;
    const caption = text(captionEl);
    const label = text(titleEl);
    ctx.outline.push({
      id,
      label: label + caption,
      labelArabic: refsToArabic(label) + caption,
      kind: "article",
      children: [],
    });
    // 条名（第一条）は第1項の先頭に続けて表示する（e-Gov 法令検索と同じ）
    let lead: HTMLElement | null = title;
    for (const c of Array.from(el.children)) {
      if (c.tagName === "ArticleCaption" || c.tagName === "ArticleTitle") continue;
      if (c.tagName === "Paragraph") {
        const path = this.childPath(c, ctx);
        const p = this.paragraph(c, { ...ctx, path, seen: new Map() }, lead);
        p.dataset.path = path;
        box.appendChild(p);
        lead = null;
      } else {
        const r = this.node(c, ctx);
        if (r) box.appendChild(r);
      }
    }
    if (lead) box.appendChild(div("p-line", lead)); // 項が無い条（「削除」など）
    return box;
  }

  /** 項（lead があれば項番号の代わりに先頭へ置く） */
  paragraph(el: Element, ctx: Ctx, lead: HTMLElement | null): HTMLElement {
    const box = div("paragraph");
    const captionEl = child(el, "ParagraphCaption");
    if (captionEl) {
      const c = div("paragraph-caption");
      this.children(captionEl, c, ctx);
      box.appendChild(c);
    }
    const line = div("p-line");
    const numEl = child(el, "ParagraphNum");
    const numText = text(numEl);
    if (lead) {
      line.append(lead, "　");
    } else if (numText) {
      // 項番号（全角の「２」）。算用数字表示のときは半角「2」にする
      line.append(numberSpan("paragraph-num", numText, toHalfWidth(numText)), "　");
    } else {
      // 項番号のない古い法律：第2項以下に「②」などを便宜的に付ける（本文の文字としては数えない）
      const n = Number(el.getAttribute("Num"));
      if (n >= 2) {
        const mark = span("paragraph-num", circledNumber(n) + "　");
        mark.dataset.skip = "";
        mark.title = "項番号のない法令のため、便宜的に付けた番号です";
        line.append(mark);
      }
    }
    const sentence = child(el, "ParagraphSentence");
    if (sentence) this.sentenceBlock(sentence, line, ctx);
    box.appendChild(line);
    this.children(el, box, ctx, new Set(["ParagraphCaption", "ParagraphNum", "ParagraphSentence"]));
    return box;
  }

  /** 号・号の細分（イ、ロ…） */
  item(el: Element, ctx: Ctx, tag: string): HTMLElement {
    const level = tag === "Item" ? 0 : Number(tag.slice(7));
    const box = div(`item level-${level}`);
    const titleTag = `${tag}Title`;
    const sentenceTag = `${tag}Sentence`;
    const line = div("p-line");
    const titleEl = child(el, titleTag);
    const title = text(titleEl);
    if (tag === "Item" && isKanjiNumber(title)) {
      // 号の番号（一、二…）。算用数字表示のときは「(1)」とし、続く全角スペースも半角にする
      const space = span("item-space", "　");
      space.dataset.o = "　";
      space.dataset.a = " ";
      line.append(numberSpan("item-title", title, `(${kanjiToNumber(title)})`), space);
    } else if (titleEl && title) {
      const t = span("item-title");
      this.children(titleEl, t, ctx);
      line.append(t, "　");
    }
    const sentence = child(el, sentenceTag);
    if (sentence) this.sentenceBlock(sentence, line, ctx);
    box.appendChild(line);
    this.children(el, box, ctx, new Set([titleTag, sentenceTag]));
    return box;
  }

  /** 文（Sentence）や欄（Column）の並び。欄どうしは全角スペースで区切る */
  sentenceBlock(el: Element, into: HTMLElement, ctx: Ctx): void {
    let first = true;
    for (const c of Array.from(el.children)) {
      if (c.tagName === "Column" && !first) into.append("　");
      const r = this.node(c, ctx);
      if (r) into.appendChild(r);
      first = false;
    }
  }

  /** 別表・様式など */
  appendix(el: Element, ctx: Ctx): HTMLElement {
    const id = this.newId();
    const box = div("appendix");
    box.id = id;
    const titleTag = APPENDIX[el.tagName];
    const titleEl = child(el, titleTag);
    const related = child(el, "RelatedArticleNum");
    const head = div("appendix-title");
    if (titleEl) this.children(titleEl, head, ctx);
    if (related) {
      const r = span("related-article-num");
      this.children(related, r, ctx);
      head.append(r);
    }
    markRefs(head, ctx.path); // 「（第三条関係）」の参照をリンクにする
    markKansuji(head, REF_IN_TITLE); // 「（第三条関係）」など
    if (titleEl || related) box.appendChild(head);
    const label = (text(titleEl) || tagLabel(el.tagName)) + (related ? text(related) : "");
    ctx.outline.push({ id, label, labelArabic: refsToArabic(label), kind: "appdx", children: [] });
    this.children(el, box, ctx, new Set([titleTag, "RelatedArticleNum"]));
    return box;
  }

  table(el: Element, ctx: Ctx): HTMLElement {
    const t = document.createElement("table");
    t.className = "law-table";
    const tbody = document.createElement("tbody");
    this.children(el, tbody, ctx);
    t.appendChild(tbody);
    return t;
  }

  tableCell(el: Element, ctx: Ctx): HTMLElement {
    const td = document.createElement(el.tagName === "TableHeaderColumn" ? "th" : "td");
    const rs = el.getAttribute("rowspan");
    const cs = el.getAttribute("colspan");
    if (rs) td.rowSpan = Number(rs);
    if (cs) td.colSpan = Number(cs);
    // 罫線の有無（BorderTop="none" など）
    for (const side of ["Top", "Bottom", "Left", "Right"]) {
      const v = el.getAttribute(`Border${side}`);
      if (v) td.style.setProperty(`border-${side.toLowerCase()}-style`, v === "none" ? "none" : v);
    }
    const align = el.getAttribute("Align");
    if (align) td.style.textAlign = align === "justify" ? "justify" : align;
    const valign = el.getAttribute("Valign");
    if (valign) td.style.verticalAlign = valign;
    this.children(el, td, ctx);
    return td;
  }

  /** 附則 */
  suppl(el: Element, ctx: Ctx, outline: OutlineNode[]): HTMLElement {
    const id = this.newId();
    const amend = el.getAttribute("AmendLawNum");
    const box = div(amend ? "suppl amend" : "suppl");
    box.id = id;
    const labelEl = child(el, "SupplProvisionLabel");
    const head = document.createElement("h2");
    head.className = "suppl-label";
    const labelText = text(labelEl) || "附則";
    head.textContent = labelText;
    // 改正法令番号・「抄」は画面用の補足として表示する
    let extra = "";
    if (amend) extra += `　（${amend}）`;
    if (el.getAttribute("Extract") === "true") extra += "　抄";
    if (extra) {
      const s = span("suppl-extra", extra);
      s.dataset.skip = "";
      head.appendChild(s);
    }
    box.appendChild(head);
    const node: OutlineNode = {
      id,
      label: amend ? `附則（${amend}）` : labelText.replace(/\s|　/g, ""),
      labelArabic: "",
      kind: "suppl",
      children: [],
    };
    node.labelArabic = node.label;
    outline.push(node);
    this.children(el, box, { ...ctx, outline: node.children }, new Set(["SupplProvisionLabel"]));
    return box;
  }

  /** 目次 */
  toc(el: Element): HTMLElement {
    const box = div("toc");
    const walk = (e: Element, into: HTMLElement) => {
      for (const c of Array.from(e.children)) {
        if (c.tagName === "TOCLabel") {
          into.appendChild(div("toc-label", text(c)));
        } else if (c.tagName.startsWith("TOC")) {
          const level = { TOCPart: 1, TOCChapter: 2, TOCSection: 3, TOCSubsection: 4, TOCDivision: 5 }[c.tagName] ?? 1;
          const line = div(`toc-item toc-level-${level}`);
          for (const t of Array.from(c.children)) {
            if (t.tagName.endsWith("Title") || t.tagName === "ArticleRange" || t.tagName.endsWith("Label") || t.tagName === "TOCPreambleLabel") {
              line.append(text(t));
            }
          }
          if (!line.textContent) line.textContent = text(c);
          into.appendChild(line);
          walk(c, into);
        }
      }
    };
    walk(el, box);
    markKansuji(box, REF_IN_TITLE); // 目次の「第一章」「（第一条―第三条）」
    return box;
  }
}

/** 法令 XML を変換する。prefix はタブごとに異なる値（要素 id の重複防止） */
export function renderLaw(xmlText: string, prefix: string): RenderResult {
  const doc = new DOMParser().parseFromString(xmlText, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("法令XMLを解析できませんでした");
  const law = doc.documentElement;
  const lawBody = child(law, "LawBody");
  const r = new Renderer(prefix);
  const body = div("law-body");
  const outline: OutlineNode[] = [];
  const groups = new Map<GroupKey, { section: HTMLElement; node: OutlineNode }>();
  const group = (key: GroupKey) => {
    let g = groups.get(key);
    if (!g) {
      const section = document.createElement("section");
      section.className = `group group-${key}`;
      section.dataset.group = key;
      section.id = r.newId();
      const label = GROUPS.find((x) => x.key === key)!.label;
      g = { section, node: { id: section.id, label, labelArabic: label, kind: "group", children: [] } };
      groups.set(key, g);
    }
    return g;
  };

  // 表題部（法令名・法令番号・制定文）
  const head = div("law-head");
  const titleEl = lawBody ? child(lawBody, "LawTitle") : null;
  const h1 = document.createElement("h1");
  h1.className = "law-title";
  if (titleEl) r.children(titleEl, h1, { path: "", seen: new Map(), outline: [] });
  head.appendChild(h1);
  const lawNum = child(law, "LawNum");
  if (lawNum) head.appendChild(div("law-num", `（${text(lawNum)}）`));
  body.appendChild(head);

  const root: Ctx = { path: "", seen: new Map(), outline: [] };
  for (const c of lawBody ? Array.from(lawBody.children) : []) {
    const tag = c.tagName;
    if (tag === "LawTitle") continue;
    if (tag === "EnactStatement") {
      const e = r.node(c, root);
      if (e) head.appendChild(e);
    } else if (tag === "TOC") {
      group("toc").section.appendChild(r.toc(c));
    } else if (tag === "Preamble") {
      const g = group("preamble");
      const e = r.node(c, { ...root, outline: g.node.children });
      if (e) g.section.appendChild(e);
    } else if (tag === "MainProvision") {
      const g = group("main");
      const e = r.node(c, { ...root, outline: g.node.children });
      if (e) g.section.appendChild(e);
    } else if (tag === "SupplProvision") {
      const g = group(c.getAttribute("AmendLawNum") ? "amend" : "suppl");
      const path = r.childPath(c, root);
      const e = r.suppl(c, { ...root, path, seen: new Map() }, g.node.children);
      e.dataset.path = path;
      g.section.appendChild(e);
    } else {
      const g = group("appdx");
      const e = r.node(c, { ...root, outline: g.node.children });
      if (e) g.section.appendChild(e);
    }
  }

  // 区分を決まった順に並べる
  for (const { key } of GROUPS) {
    const g = groups.get(key);
    if (!g) continue;
    body.appendChild(g.section);
    // 附則が1つだけならアウトラインの階層を1段浅くする
    if (key === "suppl" && g.node.children.length === 1) {
      g.node.children = g.node.children[0].children;
    }
    outline.push(g.node);
  }
  resolveRefs(body); // 参照リンクの参照先を決める
  return { body, outline };
}

// ---------- 補助関数 ----------

function div(cls: string, ...content: (Node | string)[]): HTMLElement {
  const e = document.createElement("div");
  e.className = cls;
  e.append(...content);
  return e;
}

function span(cls: string, content?: string): HTMLElement {
  const e = document.createElement("span");
  e.className = cls;
  if (content) e.textContent = content;
  return e;
}

/**
 * 文中のカッコ書き（「（」から対応する「）」まで。入れ子も含む）を <span class="paren"> で囲む。
 * 設定「本文中のカッコ書きを薄く表示する」で、この部分の文字色を薄くする。
 * 文字は増減しないので、マーカーの文字位置には影響しない。
 */
function markParens(sentence: HTMLElement): void {
  let depth = 0;
  const walk = (parent: Node) => {
    for (const node of Array.from(parent.childNodes)) {
      if (node instanceof HTMLElement) {
        // ルビの読みと、処理済みの部分（入れ子の文など）は対象外
        if (node.tagName === "RT" || node.classList.contains("paren") || node.classList.contains("sentence")) continue;
        walk(node);
        continue;
      }
      if (node.nodeType !== Node.TEXT_NODE) continue;
      const text = (node as Text).data;
      if (depth === 0 && !/[（(]/.test(text)) continue;
      // カッコの内側かどうかで文字列を区切り、内側を span で囲む
      const frag = document.createDocumentFragment();
      let buf = "";
      let inParen = depth > 0;
      const flush = () => {
        if (buf) frag.append(inParen ? span("paren", buf) : document.createTextNode(buf));
        buf = "";
      };
      for (const ch of text) {
        if (ch === "（" || ch === "(") {
          if (depth === 0) {
            flush();
            inParen = true;
          }
          depth++;
          buf += ch;
        } else if ((ch === "）" || ch === ")") && depth > 0) {
          buf += ch;
          depth--;
          if (depth === 0) {
            flush();
            inParen = false;
          }
        } else {
          buf += ch;
        }
      }
      flush();
      node.parentNode!.replaceChild(frag, node);
    }
  };
  walk(sentence);
}

/**
 * root 内のテキストから正規表現 re に一致する部分（「第七条」など）を探し、
 * 漢数字/算用数字を切り替えられる要素（data-o / data-a 付きの span）で囲む。
 * 表示は applyArabic で切り替える。マーカー等の文字数は元の漢数字で数えるので位置はずれない。
 */
function markKansuji(root: HTMLElement, re: RegExp): void {
  const walk = (parent: Node) => {
    for (const node of Array.from(parent.childNodes)) {
      if (node instanceof HTMLElement) {
        if (node.tagName === "RT" || node.dataset.o !== undefined) continue;
        walk(node);
        continue;
      }
      if (node.nodeType !== Node.TEXT_NODE) continue;
      const text = (node as Text).data;
      if (!text.includes("第")) continue;
      re.lastIndex = 0;
      const frag = document.createDocumentFragment();
      let last = 0;
      for (const m of text.matchAll(re)) {
        if (m.index! > last) frag.append(text.slice(last, m.index));
        frag.append(numberSpan("num-ref", m[0]));
        last = m.index! + m[0].length;
      }
      if (last === 0) continue; // 一致なし
      if (last < text.length) frag.append(text.slice(last));
      node.parentNode!.replaceChild(frag, node);
    }
  };
  walk(root);
}

/** 条番号など、漢数字/算用数字を切り替えられる表示（arabic を省くと漢数字を算用数字にしたもの） */
function numberSpan(cls: string, original: string, arabic = toArabic(original)): HTMLElement {
  const e = span(cls, original);
  if (arabic !== original) {
    e.dataset.o = original;
    e.dataset.a = arabic;
  }
  return e;
}

/** 直下の子要素を名前で探す */
function child(el: Element, tag: string): Element | null {
  for (const c of Array.from(el.children)) if (c.tagName === tag) return c;
  return null;
}

/** 要素の文字列（ルビの読みを除く） */
function text(el: Element | null): string {
  if (!el) return "";
  let s = "";
  for (const c of Array.from(el.childNodes)) {
    if (c.nodeType === Node.TEXT_NODE) s += c.textContent;
    else if (c.nodeType === Node.ELEMENT_NODE && (c as Element).tagName !== "Rt") s += text(c as Element);
  }
  return s.trim();
}

/** "ArticleCaption" → "article-caption" */
function camel(tag: string): string {
  return tag.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

function tagLabel(tag: string): string {
  if (tag.includes("Table")) return "別表";
  if (tag.includes("Style")) return "様式";
  if (tag.includes("Format")) return "書式";
  if (tag.includes("Fig")) return "別図";
  if (tag.includes("Note")) return "別記";
  return "付録";
}

/** 条・項・号の番号の表示を漢数字/算用数字に切り替える */
export function applyArabic(root: HTMLElement, arabic: boolean): void {
  for (const e of Array.from(root.querySelectorAll<HTMLElement>("[data-o]"))) {
    e.textContent = arabic ? e.dataset.a! : e.dataset.o!;
  }
}
