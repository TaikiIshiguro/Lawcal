// 本文の「文字数による位置」と、画面上の位置（DOM の Range）を相互に変換する。
// マーカー（位置を文字数で保存）と本文内検索で使う。
//
// 数え方:
// - テキストをそのまま数える
// - ルビの読み（<rt>）と data-skip の付いた要素（画面用の補足）は数えない
// - data-o の付いた要素（算用数字に切り替えられる条番号）は元の漢数字の文字数で、1つのかたまりとして数える
//   → 表示設定を変えても位置が変わらない

export interface Segment {
  node: Node;
  /** 先頭からの文字位置 */
  start: number;
  len: number;
  /** かたまりとして扱う要素（途中で区切れない） */
  atomic: boolean;
  /** 数える文字列 */
  text: string;
}

export interface TextMap {
  segments: Segment[];
  text: string;
}

/** 要素の中のテキストを数え上げる。skipHidden なら非表示の区分・条を除く */
export function buildTextMap(root: Node, skipHidden = false): TextMap {
  const segments: Segment[] = [];
  let pos = 0;
  const parts: string[] = [];
  const walk = (n: Node) => {
    for (let c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === Node.TEXT_NODE) {
        const t = (c as Text).data;
        segments.push({ node: c, start: pos, len: t.length, atomic: false, text: t });
        parts.push(t);
        pos += t.length;
      } else if (c instanceof HTMLElement) {
        if (c.tagName === "RT" || c.dataset.skip !== undefined) continue;
        if (skipHidden && c.classList.contains("is-hidden")) continue;
        if (c.dataset.o !== undefined) {
          const t = c.dataset.o;
          segments.push({ node: c, start: pos, len: t.length, atomic: true, text: t });
          parts.push(t);
          pos += t.length;
          continue;
        }
        walk(c);
      }
    }
  };
  walk(root);
  return { segments, text: parts.join("") };
}

/** DOM 上の位置（container, offset）を、root の先頭からの文字数に変換する */
export function offsetOf(map: TextMap, container: Node, offset: number): number {
  const point = document.createRange();
  point.setStart(container, offset);
  for (const s of map.segments) {
    if (!s.atomic && s.node === container) return s.start + offset;
    if (s.atomic && s.node.contains(container)) return s.start + (offset > 0 ? s.len : 0);
    // この区間が指定位置より後ろにある → 指定位置はこの区間の先頭
    if (point.comparePoint(s.node, 0) > 0) return s.start;
  }
  return map.text.length;
}

/** 文字位置 start〜end を DOM の Range に変換する（範囲外なら null） */
export function rangeOf(map: TextMap, start: number, end: number): Range | null {
  if (start >= end || end > map.text.length) return null;
  const range = document.createRange();
  let startSet = false;
  for (const s of map.segments) {
    if (s.len === 0) continue;
    const segEnd = s.start + s.len;
    if (!startSet && start < segEnd) {
      if (s.atomic) range.setStartBefore(s.node);
      else range.setStart(s.node, start - s.start);
      startSet = true;
    }
    if (startSet && end <= segEnd) {
      if (s.atomic) range.setEndAfter(s.node);
      else range.setEnd(s.node, end - s.start);
      return range;
    }
  }
  return null;
}
