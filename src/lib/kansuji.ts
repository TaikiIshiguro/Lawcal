// 漢数字 → 算用数字の変換（条番号の表示用）

const DIGITS: Record<string, number> = { 〇: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const UNITS: Record<string, number> = { 十: 10, 百: 100, 千: 1000 };

/** 漢数字の列を数値にする（例: 三百二十五 → 325、一〇 → 10） */
export function kanjiToNumber(s: string): number {
  let total = 0;
  let digit = -1; // 直前の数字（無ければ -1）
  for (const ch of s) {
    if (ch in DIGITS) {
      digit = (digit < 0 ? 0 : digit) * 10 + DIGITS[ch];
    } else if (ch in UNITS) {
      total += (digit < 0 ? 1 : digit) * UNITS[ch];
      digit = -1;
    }
  }
  return total + (digit < 0 ? 0 : digit);
}

/** 文字列中の漢数字をすべて算用数字に置き換える（例: 第三十二条の二 → 第32条の2） */
export function toArabic(s: string): string {
  return s.replace(/[〇一二三四五六七八九十百千]+/g, (m) => String(kanjiToNumber(m)));
}

/** 漢数字の並び（正規表現の部品） */
export const N = "[〇一二三四五六七八九十百千]+";
/**
 * 枝番号（「第三条の二」の「の二」）の直後に来てよい文字。
 * 「第一条の一部」の「の一」のように、枝番号ではないものを変換しないための条件。
 */
export const BRANCH_NEXT_CHARS = "第、。，,かまで及又並にのをはがでとも（）「」『』・―～中各本た前後や\\s";
const BRANCH_NEXT = `(?=[${BRANCH_NEXT_CHARS}]|$)`;

/** 「第〇条」「第〇章の二」などの番号付きの見出し・参照を探す正規表現を作る */
function numberedRef(units: string): RegExp {
  return new RegExp(`第${N}[${units}](?:の${N}${BRANCH_NEXT})*`, "g");
}

/** 本文中の参照（第〇条・第〇編・第〇章・第〇節・第〇款） */
export const REF_IN_TEXT = numberedRef("条編章節款");
/** 見出し・目次の番号（上記に「目」を加えたもの。本文中の「目」は「第一目的」等と紛れるため見出しのみ） */
export const REF_IN_TITLE = numberedRef("条編章節款目");

/** 文字列中の番号付き参照だけを算用数字にする（例: 第一章　総則（第一条―第三条） → 第1章　総則（第1条―第3条）） */
export function refsToArabic(s: string, re: RegExp = REF_IN_TITLE): string {
  return s.replace(re, (m) => toArabic(m));
}
