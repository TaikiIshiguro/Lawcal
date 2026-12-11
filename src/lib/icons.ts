// アイコン（24×24 の SVG。線のみのシンプルな自作アイコン）
// 使い方: icon(ICONS.search)

const s = (d: string) =>
  `<path d="${d}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;

/**
 * 歯車（設定）アイコンの形を計算で作る。中心 (12,12) に対して上下左右対称になる。
 * 歯 8 枚：歯先の半径 9.5、歯の根元の半径 7、中央の穴の半径 3
 */
function gearPath(): string {
  const cx = 12, cy = 12, teeth = 8, rOut = 9.5, rIn = 7, hole = 3;
  const tip = 0.2; // 歯先の半分の角度（ラジアン）
  const base = 0.3; // 歯の根元の半分の角度
  const pt = (r: number, a: number) => `${(cx + r * Math.sin(a)).toFixed(2)} ${(cy - r * Math.cos(a)).toFixed(2)}`;
  let d = "";
  for (let i = 0; i < teeth; i++) {
    const a = (i * 2 * Math.PI) / teeth;
    d += `${i === 0 ? "M" : "L"}${pt(rIn, a - base)}L${pt(rOut, a - tip)}L${pt(rOut, a + tip)}L${pt(rIn, a + base)}`;
    // 次の歯までは根元の円に沿って進む
    const next = ((i + 1) * 2 * Math.PI) / teeth;
    d += `A${rIn} ${rIn} 0 0 1 ${pt(rIn, next - base)}`;
  }
  d += "Z";
  d += `M${cx} ${cy - hole}a${hole} ${hole} 0 1 1 0 ${hole * 2}a${hole} ${hole} 0 1 1 0 -${hole * 2}z`;
  return d;
}

export const ICONS = {
  search: s("M10.5 4a6.5 6.5 0 1 1 0 13a6.5 6.5 0 0 1 0-13zM15.5 15.5L20 20"),
  bookmark: s("M6 3.5h12v17l-6-4.5l-6 4.5z"),
  bookmarkAdd: s("M6 3.5h12v17l-6-4.5l-6 4.5zM12 7v6M9 10h6"),
  view: s("M5 3.5h10l4 4v13H5zM15 3.5v4h4M8 11h8M8 14.5h8M8 18h5"),
  history: s("M3.5 12a8.5 8.5 0 1 0 2.5-6M3.5 4v4h4M12 7.5V12l3 2"),
  settings: s(gearPath()),
  folder: s("M3.5 6.5h6l2 2h9v10h-17z"),
  folderAdd: s("M3.5 6.5h6l2 2h9v10h-17zM12 11v5M9.5 13.5h5"),
  law: s("M6 3.5h12v17H6zM9 8h6M9 11.5h6M9 15h4"),
  close: s("M6 6l12 12M18 6L6 18"),
  plus: s("M12 5v14M5 12h14"),
  chevronRight: s("M9.5 6l6 6l-6 6"),
  chevronDown: s("M6 9.5l6 6l6-6"),
  chevronUp: s("M6 14.5l6-6l6 6"),
  outline: s("M4 6h16M4 12h10M4 18h13"),
  split: s("M3.5 4.5h17v15h-17zM12 4.5v15"),
  eye: s("M2.5 12s3.5-6.5 9.5-6.5s9.5 6.5 9.5 6.5s-3.5 6.5-9.5 6.5s-9.5-6.5-9.5-6.5zM12 9.5a2.5 2.5 0 1 1 0 5a2.5 2.5 0 0 1 0-5z"),
  eyeOff: s("M4 4l16 16M9.9 5.8A9 9 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.6 3.4M6.3 7.3C3.9 9 2.5 12 2.5 12s3.5 6.5 9.5 6.5c1.6 0 3-.4 4.2-1.1M10 10.2a2.5 2.5 0 0 0 3.6 3.5"),
  edit: s("M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"),
  trash: s("M4.5 6.5h15M9.5 6.5V4h5v2.5M6.5 6.5l1 14h9l1-14M10 10.5v6M14 10.5v6"),
  memo: s("M4.5 4.5h15v11h-6l-4 4v-4h-5z"),
  marker: s("M14.5 4.5l5 5l-8 8h-5v-5zM4 20.5h16"),
  find: s("M10.5 4a6.5 6.5 0 1 1 0 13a6.5 6.5 0 0 1 0-13zM15.5 15.5L20 20M8 10.5h5"),
  drag: s("M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"),
  external: s("M14 4.5h5.5V10M19.5 4.5L11 13M18 14v5.5H4.5V6H10"),
  download: s("M12 4v11M7.5 10.5L12 15l4.5-4.5M4.5 19.5h15"),
  upload: s("M12 15V4M7.5 8.5L12 4l4.5 4.5M4.5 19.5h15"),
  back: s("M19.5 12h-15M10.5 6l-6 6l6 6"),
  home: s("M4 11l8-7l8 7M6 9.5v10h12v-10"),
};
