// =============================================================================
// src/lib/mahjong/tiles.ts —— 牌面表示（纯函数，无 React / 无 I/O）
// -----------------------------------------------------------------------------
// 从 calc.tsx 抽出，供算分页与牌谱重放页共用，保证牌面渲染完全一致。
// 表示法（全项目统一）：1-9m万 / 1-9p筒 / 1-9s条 / 1-7z字(1东2南3西4北5白6發7中)，
// 赤5 = 0m/0p/0s。
// =============================================================================

export const CN = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
export const Z = ["", "东", "南", "西", "北", "白", "發", "中"];
const SUIT_ORDER: Record<string, number> = { m: 0, p: 1, s: 2, z: 3 };

export type Seat = "E" | "S" | "W" | "N";
export const SEATS: Seat[] = ["E", "S", "W", "N"];
export const SEAT_LABEL: Record<Seat, string> = { E: "东", S: "南", W: "西", N: "北" };

export interface ParsedTile {
  suit: string;
  rank: number;
  red: boolean;
}

export function parseTile(t: string): ParsedTile {
  const r = t[0], s = t[1];
  const red = r === "0";
  const rank = red ? 5 : parseInt(r, 10);
  return { suit: s, rank, red };
}

export function tileVal(t: string): number {
  const { suit, rank } = parseTile(t);
  return SUIT_ORDER[suit] * 10 + rank;
}

export function sortTiles(arr: string[]): string[] {
  return [...arr].sort((a, b) => tileVal(a) - tileVal(b));
}

export function tileClass(t: string): string {
  const { suit, rank, red } = parseTile(t);
  if (suit === "m") return "m" + (red ? " red5" : "");
  if (suit === "p") return "p" + (red ? " red5" : "");
  if (suit === "s") return "s" + (red ? " red5" : "");
  if (rank <= 4) return "zw";
  if (rank === 5) return "zh";
  if (rank === 6) return "zf";
  return "zc";
}

export function tileFace(t: string): { main: string; sub: string } {
  const { suit, rank } = parseTile(t);
  if (suit === "m") return { main: CN[rank], sub: "萬" };
  if (suit === "p") return { main: String(rank), sub: "筒" };
  if (suit === "s") return { main: String(rank), sub: "条" };
  return { main: Z[rank], sub: "" };
}

/** 把 CalcInput 还原成「暗手牌排序 + 副露 + 和牌张」的展示牌序（用于结果牌示/牌谱重放）。 */
export function assembleHandTiles(input: {
  concealedHand: string[];
  melds?: { tiles: string[] }[];
  winTile: string;
}): string[] {
  return [
    ...sortTiles(input.concealedHand),
    ...(input.melds ?? []).flatMap((m) => m.tiles),
    input.winTile,
  ];
}
