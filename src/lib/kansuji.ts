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
