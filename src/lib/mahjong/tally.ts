// =============================================================================
// src/lib/mahjong/tally.ts —— 对局结算（纯函数，无 React / 无 I/O，可单测）
// -----------------------------------------------------------------------------
// 把引擎的单局 CalcResult 翻译成四家分差(point_deltas)，并据此聚合累计分与战绩。
//
// MVP 约定（蓝图把「对局逻辑」推迟到后续，这里只做能从快照精确得出的部分）：
//   · 座位不轮转：风位 E/S/W/N 直接对应玩家固定座位；庄家恒为 E。
//     连庄/换庄、uma/oka 属终局/对局层，后续再加（见蓝图 §7）。
//   · 立直棒：引擎的 winnerGain 已含「收取场上立直棒」；本局非和牌家的立直宣告
//     扣分属对局层，本快照未建模，故 standings 为引擎输出之忠实求和。
//   · 流局：听牌罚符（3000 总额按听牌人数分摊）在本层用 computeDrawDeltas 计算。
// =============================================================================

import type { CalcInput, CalcResult } from "./riichi";
import { SEATS, type Seat } from "./tiles";

export interface SeatDelta {
  seat: Seat;
  delta: number;
}

const zero = (): Record<Seat, number> => ({ E: 0, S: 0, W: 0, N: 0 });

/**
 * 和了局的四家分差。
 * @param input   该局 CalcInput（winType / seatWind=和牌者风位 / honba / sticks）
 * @param result  该局 CalcResult（winnerGain / pointsRon / pointsTsumo）
 * @param loserSeat 荣和的放铳者座位；自摸传 null
 */
export function computeWinDeltas(
  input: CalcInput,
  result: CalcResult,
  loserSeat: Seat | null
): SeatDelta[] {
  const d = zero();
  const winner = input.seatWind as Seat;
  d[winner] += result.winnerGain;

  if (input.winType === "ron") {
    if (loserSeat) d[loserSeat] -= result.pointsRon ?? 0;
  } else {
    // 自摸：每个非和牌家按庄(E)/子分摊；和牌者为庄时 pointsTsumo.dealer=0、三家均付 nonDealer
    const pt = result.pointsTsumo;
    if (pt) {
      for (const s of SEATS) {
        if (s === winner) continue;
        d[s] -= s === "E" ? pt.dealer : pt.nonDealer;
      }
    }
  }
  return SEATS.map((s) => ({ seat: s, delta: d[s] }));
}

/**
 * 流局听牌罚符。0 或 4 家听牌不罚；否则听牌家均分 3000、未听牌家均摊。
 * @param tenpai 各家是否听牌
 */
export function computeDrawDeltas(tenpai: Record<Seat, boolean>): SeatDelta[] {
  const tenpaiSeats = SEATS.filter((s) => tenpai[s]);
  const n = tenpaiSeats.length;
  const d = zero();
  if (n !== 0 && n !== 4) {
    const get = 3000 / n;
    const pay = 3000 / (4 - n);
    for (const s of SEATS) d[s] = tenpai[s] ? get : -pay;
  }
  return SEATS.map((s) => ({ seat: s, delta: d[s] }));
}

/** 把一局的 point_deltas 累加到现有分数上。 */
export function applyDeltas(
  scores: Record<Seat, number>,
  deltas: SeatDelta[]
): Record<Seat, number> {
  const next = { ...scores };
  for (const { seat, delta } of deltas) next[seat] += delta;
  return next;
}

export interface RoundLike {
  outcome: "win" | "draw";
  winner_seat: Seat | null;
  loser_seat: Seat | null;
  point_deltas: SeatDelta[];
  result_snapshot: CalcResult | null;
}

/** 从起点分 + 各局分差求当前累计分。 */
export function computeStandings(
  startPoints: number,
  rounds: RoundLike[]
): Record<Seat, number> {
  let scores: Record<Seat, number> = { E: startPoints, S: startPoints, W: startPoints, N: startPoints };
  for (const r of rounds) scores = applyDeltas(scores, r.point_deltas);
  return scores;
}

export interface SeatStats {
  seat: Seat;
  games: number;       // 总局数（含流局）
  wins: number;        // 和了局数
  tsumoWins: number;   // 自摸和了
  dealIns: number;     // 放铳局数
  winRate: number;     // 和了率 = wins / games
  dealInRate: number;  // 放铳率 = dealIns / games
  avgWinPoints: number;// 平均打点 = 和了 winnerGain 平均
  score: number;       // 累计分（起点 + Σdelta）
}

/**
 * 四家战绩聚合。仅统计能从快照精确得出的指标；
 * 立直率/真·自摸率等需要四家行为记录，属对局层，后续再补。
 */
export function computePlayerStats(startPoints: number, rounds: RoundLike[]): SeatStats[] {
  const games = rounds.length;
  const scores = computeStandings(startPoints, rounds);
  return SEATS.map((seat) => {
    let wins = 0, tsumoWins = 0, dealIns = 0, winPointSum = 0;
    for (const r of rounds) {
      if (r.outcome === "win" && r.winner_seat === seat) {
        wins++;
        const gain = r.result_snapshot?.winnerGain ?? 0;
        winPointSum += gain;
        // 自摸：荣和有放铳者，自摸无 → loser_seat 为空即自摸
        if (!r.loser_seat) tsumoWins++;
      }
      if (r.outcome === "win" && r.loser_seat === seat) dealIns++;
    }
    return {
      seat,
      games,
      wins,
      tsumoWins,
      dealIns,
      winRate: games ? wins / games : 0,
      dealInRate: games ? dealIns / games : 0,
      avgWinPoints: wins ? Math.round(winPointSum / wins) : 0,
      score: scores[seat],
    };
  });
}

/** 终局顺位（分高者列前；同分按 E>S>W>N 起家顺序）。结束本场时写入 final_standings。 */
export function computeFinalStandings(
  startPoints: number,
  rounds: RoundLike[]
): { seat: Seat; score: number; rank: number }[] {
  const scores = computeStandings(startPoints, rounds);
  const order: Record<Seat, number> = { E: 0, S: 1, W: 2, N: 3 };
  const sorted = SEATS.map((seat) => ({ seat, score: scores[seat] }))
    .sort((a, b) => b.score - a.score || order[a.seat] - order[b.seat]);
  return sorted.map((x, i) => ({ ...x, rank: i + 1 }));
}
