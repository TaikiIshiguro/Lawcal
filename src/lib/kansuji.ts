// 漢数字 → 算用数字の変換（条・項・号の番号の表示用）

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

/**
 * 「第〇条」「第〇章の二」などの番号付きの見出し・参照を探す正規表現を作る。
 * 「第〇号」は、直前が「法律」「政令」「規則」「告示」「条例」「条約」など（法令番号の「法律第八十九号」）なら対象外。
 * 法令番号の年（「平成十七年」）は変換しないので、号だけ算用数字になるのを避けるため。
 */
function numberedRef(units: string): RegExp {
  return new RegExp(`(?:第${N}[${units}]|(?<![律令則示例約])第${N}号)(?:の${N}${BRANCH_NEXT})*`, "g");
}

/** 本文中の参照（第〇条・第〇編・第〇章・第〇節・第〇款・第〇項・第〇号） */
export const REF_IN_TEXT = numberedRef("条編章節款項");
/** 見出し・目次の番号（上記に「目」を加えたもの。本文中の「目」は「第一目的」等と紛れるため見出しのみ） */
export const REF_IN_TITLE = numberedRef("条編章節款項目");

/** 漢数字だけの文字列か（号の番号「一」「十二」などの判定） */
export function isKanjiNumber(s: string): boolean {
  return new RegExp(`^${N}$`).test(s);
}

/** 全角数字を半角にする（項番号「２」→「2」） */
export function toHalfWidth(s: string): string {
  return s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}

/**
 * 項番号のない古い法律で、第2項以下に便宜的に付ける丸数字（e-Gov 法令検索と同じ）。
 * ②〜⑳・㉑〜㉟・㊱〜㊿。51以上は丸数字が無いので「(51)」とする。
 */
export function circledNumber(n: number): string {
  if (n >= 1 && n <= 20) return String.fromCharCode(0x2460 + n - 1);
  if (n >= 21 && n <= 35) return String.fromCharCode(0x3251 + n - 21);
  if (n >= 36 && n <= 50) return String.fromCharCode(0x32b1 + n - 36);
  return `(${n})`;
}

/** 文字列中の番号付き参照だけを算用数字にする（例: 第一章　総則（第一条―第三条） → 第1章　総則（第1条―第3条）） */
export function refsToArabic(s: string, re: RegExp = REF_IN_TITLE): string {
  return s.replace(re, (m) => toArabic(m));
}
