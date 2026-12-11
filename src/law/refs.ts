// 本文中の、同じ法令の条・項・号への参照（「第七条第二項」「前条」「前項第三号」「別表第一」など）を見つけてリンクにする。
//
// 法令XMLには参照先の情報が無いため、本文の文字列から見つける。
// 処理は2段階：
//   1. markRefs：文（Sentence）を変換するときに、参照の文字列を <span class="law-ref"> で囲み、
//      「どこから」（data-from = その文の data-path）と「何を指すか」（data-ref）を記録する
//   2. resolveRefs：法令全体の変換後に、参照先の data-path（data-target）を決める。
//      「前条」の前の条など、並び順が必要なものはここで決まる。参照先が無ければリンクを外す。
//
// 他の法令の参照（「民法第七百九条」「法第二条」など）はリンクにしない。
// 「同条」「同項」（直前に出た条などを指す）も、誤りやすいのでリンクにしない。
// 改正附則の中では、相対的な参照（前条・前項・前号など）だけをリンクにする
// （「第〇条」「第〇項」は改正される法令の条・項を指すことが多いため）。
// 「第三条第一項及び第二項」「第三条（第一項を除く。）」のように、接続語やカッコで続く項・号は、
// 直前の参照の条・項を受け継ぐ（直前が他の法令の参照なら、続くものもリンクにしない）。
//
// 文字は増減しない（span で囲むだけ）ので、マーカーの文字位置には影響しない。

import { BRANCH_NEXT_CHARS, N, kanjiToNumber } from "../lib/kansuji";

/** 枝番号（「の二」「ノ二」）。古い法令のカタカナ書きの助詞も直後に来てよい文字に含める */
const BR = `(?:[のノ]${N}(?=[${BRANCH_NEXT_CHARS}ニノハヲガトモヘヤ]|$))*`;

const RE = new RegExp(
  "(?<pre>附則)?(?:" +
    // 第〇条（第〇項）（第〇号）
    `第(?<art>${N}条${BR})(?:第(?<artP>${N})項)?(?:第(?<artI>${N}号${BR}))?` +
    // 前条・次条・前二条（第〇項）（第〇号）
    `|(?<relA>[前次])(?<relAn>${N})?条(?:第(?<relAP>${N})項)?(?:第(?<relAI>${N}号${BR}))?` +
    // 第〇項（第〇号）
    `|第(?<para>${N})項(?:第(?<paraI>${N}号${BR}))?` +
    // 前各項
    `|(?<allP>前各項)` +
    // 前項・次項・前二項（第〇号）
    `|(?<relP>[前次])(?<relPn>${N})?項(?:第(?<relPI>${N}号${BR}))?` +
    // 前各号
    `|(?<allI>前各号)` +
    // 前号・次号・前二号
    `|(?<relI>[前次])(?<relIn>${N})?号` +
    // 第〇号
    `|第(?<item>${N}号${BR})` +
    // 別表・別表第〇
    `|(?<tbl>別表(?:第${N}(?:の${N})*)?)` +
    ")",
  "g",
);

/** 参照の内容（data-ref に JSON で入れる）。数値は相対位置（-1 = 前）、文字列は番号（XML の Num 属性の形） */
interface RefSpec {
  /** 条・項の親（"MainProvision[]" など）。無ければ参照元から決める */
  c?: string;
  a?: string | number;
  p?: string | number | "first";
  i?: string | number | "first";
  /** 別表の名前（「別表第一」） */
  t?: string;
}

/** 他の法令や「同条」などに続く参照を除くための、直前の文字 */
const LAW_END = "法令則約律程例示";
/** 「本法第三条」「この法律第三条」は自分自身の参照 */
const SELF_LAW = /(本法|本令|この(法律|政令|省令|府令|規則|命令|条例|告示|訓令))$/;
/** 直前のカッコ書きが法令番号（「民法（明治二十九年法律第八十九号）第七百九条」） */
const LAW_NUM_PAREN = /法律|政令|省令|府令|勅令|規則|条約|告示|条例|太政官|第[〇一二三四五六七八九十百千]+号/;

/** 漢数字の番号を XML の Num 属性の形にする（二十八条の二 → 28_2） */
function num(s: string): string {
  return s
    .replace(/[条項号]/, "")
    .split(/[のノ]/)
    .map((x) => String(kanjiToNumber(x)))
    .join("_");
}

/** 文の data-path から、その文がある区分の種類を調べる */
function scopeOf(from: string): { main: string; suppl: string; amend: boolean } {
  const top = from.split("/")[0];
  const amend = /^SupplProvision\[.+\]/.test(top);
  const ownSuppl = top.startsWith("SupplProvision[") && !amend;
  return {
    main: "MainProvision[]",
    suppl: ownSuppl ? top : "SupplProvision[]",
    amend,
  };
}

/** 一致した文字列から参照の内容を作る（リンクにしないものは null） */
function specOf(g: Record<string, string | undefined>, from: string, standalone: { v: boolean }): RefSpec | null {
  const sc = scopeOf(from);
  const pre = !!g.pre;
  if (g.art) {
    if (sc.amend) return null;
    const s: RefSpec = { c: pre ? sc.suppl : sc.main, a: num(g.art) };
    if (g.artP) s.p = num(g.artP);
    if (g.artI) s.i = num(g.artI);
    return s;
  }
  if (pre && !g.para) return null; // 「附則前条」「附則別表」などは扱わない
  if (g.relA) {
    const s: RefSpec = { a: (g.relA === "前" ? -1 : 1) * (g.relAn ? kanjiToNumber(g.relAn) : 1) };
    if (g.relAP) s.p = num(g.relAP);
    if (g.relAI) s.i = num(g.relAI);
    return s;
  }
  if (g.para) {
    if (sc.amend) return null;
    standalone.v = !pre;
    const s: RefSpec = { p: num(g.para) };
    if (pre) s.c = sc.suppl;
    if (g.paraI) s.i = num(g.paraI);
    return s;
  }
  if (g.allP) return { p: "first" };
  if (g.relP) {
    const s: RefSpec = { p: (g.relP === "前" ? -1 : 1) * (g.relPn ? kanjiToNumber(g.relPn) : 1) };
    if (g.relPI) s.i = num(g.relPI);
    return s;
  }
  if (g.allI) return { i: "first" };
  if (g.relI) return { i: (g.relI === "前" ? -1 : 1) * (g.relIn ? kanjiToNumber(g.relIn) : 1) };
  if (g.item) {
    if (sc.amend) return null;
    standalone.v = true;
    return { i: num(g.item) };
  }
  if (g.tbl) return sc.amend ? null : { t: g.tbl };
  return null;
}

/** 直前の参照に続いていると見なす、間の文字列（「及び」「、」「（」など） */
const CONNECT = /^(?:各号|各項|まで)?(?:、|，|,|・|（)?(?:及び|並びに|又は|若しくは|から|ないし)?$/;

/** 直前の参照に続く項・号に、直前の参照の条・項を受け継がせる（「第三条第一項及び第二項」の「第二項」） */
function inherit(cur: RefSpec, prev: RefSpec): void {
  if (cur.a !== undefined || cur.t) return;
  if (typeof cur.p === "string" && cur.p !== "first" && !cur.c) {
    // 第〇項：直前の条を受け継ぐ
    if (prev.a !== undefined) cur.a = prev.a;
    if (prev.c) cur.c = prev.c;
  } else if (cur.p === undefined && typeof cur.i === "string" && cur.i !== "first") {
    // 第〇号：直前の条・項を受け継ぐ
    if (prev.a !== undefined) cur.a = prev.a;
    if (prev.c) cur.c = prev.c;
    if (prev.p !== undefined && prev.p !== "first") cur.p = prev.p;
  }
}

/** 直前の文字から、他の法令への参照などリンクにしないものかを判定する */
function excludedByContext(full: string, start: number, end: number, standalone: boolean, isItem: boolean): boolean {
  // 文の先頭・末尾は "\u0000"（"".includes で常に一致してしまうのを避ける）
  const prev = full[start - 1] ?? "\u0000";
  const next = full[end] ?? "\u0000";
  if ("旧新同各".includes(prev)) return true;
  if (LAW_END.includes(prev) && !SELF_LAW.test(full.slice(Math.max(0, start - 6), start))) return true;
  if (prev === "）" || prev === ")") {
    // 直前のカッコ書きの中身を取り出す
    let depth = 0;
    let i = start - 1;
    for (; i >= 0; i--) {
      const ch = full[i];
      if (ch === "）" || ch === ")") depth++;
      else if (ch === "（" || ch === "(") {
        depth--;
        if (depth === 0) break;
      }
    }
    if (i >= 0 && LAW_NUM_PAREN.test(full.slice(i + 1, start - 1))) return true;
  }
  // 「同条第二項」「各条第一号」など、条・項の後に続く項・号は、その条・項を特定できないので除く
  if (standalone && "条項号".includes(prev)) return true;
  // 「次項の表の第二号」など、表の中の号
  if (standalone && /[表欄]の?$/.test(full.slice(Math.max(0, start - 2), start))) return true;
  // 「第一号様式」「第二号書式」
  if (isItem && "様書".includes(next)) return true;
  return false;
}

/**
 * 文の中の参照を <span class="law-ref"> で囲む。from はその文の data-path。
 * markParens の後、markKansuji の前に呼ぶ（算用数字化の span はリンクの中に作られる）。
 */
export function markRefs(root: HTMLElement, from: string): void {
  // 文の中のテキストノードを集め、つないだ文字列の中の位置を記録する
  const nodes: { node: Text; start: number }[] = [];
  let full = "";
  const walk = (parent: Node) => {
    for (const n of Array.from(parent.childNodes)) {
      if (n.nodeType === Node.TEXT_NODE) {
        nodes.push({ node: n as Text, start: full.length });
        full += (n as Text).data;
      } else if (n instanceof HTMLElement) {
        // ルビの読み・入れ子の文（処理済み）・画面用の補足は対象外（境目として扱う）
        if (n.tagName === "RT" || n.classList.contains("sentence") || n.classList.contains("law-ref") || n.dataset.skip !== undefined) {
          full += "\u0000";
          continue;
        }
        walk(n);
      }
    }
  };
  walk(root);
  if (!/[第前次別]/.test(full)) return;

  const found: { start: number; end: number; spec: RefSpec }[] = [];
  /** 直前の参照（リンクにしないものは spec が null） */
  let last: { end: number; spec: RefSpec | null } | null = null;
  for (const m of full.matchAll(RE)) {
    const start = m.index!;
    const end = start + m[0].length;
    const g = m.groups ?? {};
    const standalone = { v: false };
    let spec = specOf(g, from, standalone);
    const isItem = !!(g.item || g.artI || g.relAI || g.paraI || g.relPI);
    if (last && CONNECT.test(full.slice(last.end, start))) {
      // 直前の参照に続くもの
      if (!last.spec) spec = null;
      else if (spec) inherit(spec, last.spec);
      if (isItem && "様書".includes(full[end] ?? "\u0000")) spec = null;
    } else if (spec && excludedByContext(full, start, end, standalone.v, isItem)) {
      spec = null;
    }
    last = { end, spec };
    if (spec) found.push({ start, end, spec });
  }
  // 後ろから囲む（前のテキストノードの位置がずれないように）
  for (const f of found.reverse()) {
    const host = nodes.find((x) => x.start <= f.start && f.end <= x.start + x.node.data.length);
    if (!host) continue; // ルビなどで分かれている参照は扱わない
    let t = host.node;
    const offset = f.start - host.start;
    if (offset > 0) t = t.splitText(offset);
    if (f.end - f.start < t.data.length) t.splitText(f.end - f.start);
    const a = document.createElement("span");
    a.className = "law-ref";
    a.dataset.from = from;
    a.dataset.ref = JSON.stringify(f.spec);
    t.replaceWith(a);
    a.appendChild(t);
  }
}

/** 法令全体の data-path の索引 */
class PathIndex {
  private paths = new Set<string>();
  /** 親の path と要素名ごとの、子の path の並び */
  private kids = new Map<string, string[]>();
  /** 別表の名前 → path */
  tables = new Map<string, string>();

  constructor(body: HTMLElement) {
    for (const el of Array.from(body.querySelectorAll<HTMLElement>("[data-path]"))) {
      const p = el.dataset.path!;
      this.paths.add(p);
      const k = this.key(p);
      const list = this.kids.get(k);
      if (list) list.push(p);
      else this.kids.set(k, [p]);
      // 本則の別表（附則の中の別表は除く）
      if (el.classList.contains("appendix") && !p.includes("/")) {
        const title = el.querySelector(".appendix-title");
        if (!title) continue;
        let s = "";
        for (const n of Array.from(title.childNodes)) if (!(n instanceof HTMLElement && n.classList.contains("related-article-num"))) s += n.textContent;
        // 「別表第一（第三条関係）」「別表第二　〇〇表」などから「別表第一」の部分を取り出す
        const name = s.replace(/[\s　]/g, "").match(new RegExp(`^別表(?:第${N}(?:の${N})*)?`))?.[0];
        if (name && !this.tables.has(name)) this.tables.set(name, p);
      }
    }
  }

  private key(p: string): string {
    const i = p.lastIndexOf("/");
    const tag = p.slice(i + 1).split("[")[0];
    return `${i < 0 ? "" : p.slice(0, i)}|${tag}`;
  }

  children(parent: string, tag: string): string[] {
    return this.kids.get(`${parent}|${tag}`) ?? [];
  }

  /**
   * 同じ親・同じ種類の中で off 個前後の要素。
   * 抄録された附則（第一条と第十三条だけ、など）で離れた条を指さないよう、番号が off の範囲内のものに限る。
   */
  sibling(p: string, off: number): string | null {
    const list = this.kids.get(this.key(p)) ?? [];
    const i = list.indexOf(p);
    const t = i < 0 ? null : (list[i + off] ?? null);
    if (!t) return null;
    const a = baseNum(p);
    const b = baseNum(t);
    if (Number.isNaN(a) || Number.isNaN(b)) return t;
    return (off < 0 ? b >= a + off && b <= a : b >= a && b <= a + off) ? t : null;
  }

  /** 実在する path ならそのまま返す（無ければ null。誤ったリンクを作らないよう、近い位置で代用しない） */
  existing(p: string): string | null {
    return this.paths.has(p) ? p : null;
  }
}

/** path の末尾の番号の本体（Article[13_2] → 13。番号が無ければ NaN） */
function baseNum(p: string): number {
  const m = /\[(\d+)(?:_[\d_]+)?\](?:#\d+)?$/.exec(p);
  return m ? Number(m[1]) : NaN;
}

function parentOf(p: string): string {
  return p.slice(0, Math.max(0, p.lastIndexOf("/")));
}

/** 参照元 from と参照の内容 spec から、参照先の data-path を決める */
function resolve(spec: RefSpec, from: string, ix: PathIndex): string | null {
  if (spec.t) return ix.tables.get(spec.t) ?? null;
  const segs = from.split("/");
  const upto = (tag: string) => {
    const k = segs.findIndex((s) => s.startsWith(`${tag}[`));
    return k < 0 ? null : segs.slice(0, k + 1).join("/");
  };
  const curArt = upto("Article");
  const curPara = upto("Paragraph");
  const curItem = upto("Item");
  const inSubitem = from.includes("/Subitem");

  let path: string | null;
  if (spec.a !== undefined) {
    // 条を指す参照
    path = typeof spec.a === "string" ? `${spec.c}/Article[${spec.a}]` : curArt ? ix.sibling(curArt, spec.a) : null;
    if (!path) return null;
    if (typeof spec.p === "string") path += `/Paragraph[${spec.p}]`;
    else if (typeof spec.i === "string") path += "/Paragraph[1]"; // 「第三条第二号」（項が1つだけの条）
    if (typeof spec.i === "string") path += `/Item[${spec.i}]`;
  } else if (spec.p !== undefined) {
    // 項を指す参照（同じ条の中）
    if (spec.p === "first") {
      if (!curPara) return null;
      path = ix.children(parentOf(curPara), "Paragraph")[0] ?? null;
      if (path === curPara || (path && baseNum(path) !== 1)) return null;
    } else if (typeof spec.p === "string") {
      const host = spec.c ?? curArt ?? (curPara ? parentOf(curPara) : null);
      if (!host) return null;
      path = `${host}/Paragraph[${spec.p}]`;
    } else if (!curPara) {
      return null;
    } else {
      path = ix.sibling(curPara, spec.p);
    }
    if (!path) return null;
    if (typeof spec.i === "string") path += `/Item[${spec.i}]`;
  } else if (spec.i !== undefined) {
    // 号を指す参照（同じ項の中）
    if (!curPara) return null;
    if (spec.i === "first" || typeof spec.i === "number") {
      if (!curItem || inSubitem) return null;
      path = spec.i === "first" ? (ix.children(curPara, "Item")[0] ?? null) : ix.sibling(curItem, spec.i);
      if (path === curItem || (spec.i === "first" && path && baseNum(path) !== 1)) return null;
    } else {
      path = `${curPara}/Item[${spec.i}]`;
    }
  } else {
    return null;
  }
  return path ? ix.existing(path) : null;
}

/**
 * 法令全体の変換後に、各参照の参照先（data-target）を決める。
 * 参照先が見つからないものは、リンクを外して普通の文字に戻す。
 */
export function resolveRefs(body: HTMLElement): void {
  const refs = Array.from(body.querySelectorAll<HTMLElement>(".law-ref"));
  if (refs.length === 0) return;
  const ix = new PathIndex(body);
  for (const r of refs) {
    let target: string | null = null;
    try {
      target = resolve(JSON.parse(r.dataset.ref!) as RefSpec, r.dataset.from!, ix);
    } catch {
      target = null;
    }
    if (target) {
      r.dataset.target = target;
      r.removeAttribute("data-ref");
      r.removeAttribute("data-from");
    } else {
      r.replaceWith(...Array.from(r.childNodes));
    }
  }
}
