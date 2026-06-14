// =============================================================================
// src/lib/mahjong/records.ts —— P1.4 数据层（sessions / rounds 的增删查）
// -----------------------------------------------------------------------------
// 唯一与 Supabase 打交道的地方；UI 只调这里的函数，不直接拼 SQL/查询。
// 写入时把完整 CalcInput / CalcResult 冻结进快照，保证牌谱可重放、算分不漂移。
// 分差(point_deltas)由纯函数 tally.computeWinDeltas / computeDrawDeltas 算出。
// =============================================================================

import { supabase, currentUserId } from "../supabase/client";
import type { CalcInput, CalcResult } from "./riichi";
import type { Seat } from "./tiles";
import {
  computeWinDeltas,
  computeDrawDeltas,
  computeFinalStandings,
  type SeatDelta,
  type RoundLike,
} from "./tally";

// ---------------------------------------------------------------------------
// 行类型（与 0001_init.sql 一一对应）
// ---------------------------------------------------------------------------
export interface PlayerSeat {
  seat: Seat;
  name: string;
}

export interface SessionRow {
  id: string;
  user_id: string;
  rule_id: string;
  start_points: number;
  players: PlayerSeat[];
  status: "ongoing" | "finished";
  final_standings: { seat: Seat; score: number; rank: number }[] | null;
  created_at: string;
  updated_at: string;
  finished_at: string | null;
}

export interface RoundRow {
  id: string;
  session_id: string;
  user_id: string;
  idx: number;
  round_wind: Seat;
  dealer_seat: Seat;
  honba: number;
  outcome: "win" | "draw";
  winner_seat: Seat | null;
  loser_seat: Seat | null;
  input_snapshot: CalcInput | null;
  result_snapshot: CalcResult | null;
  point_deltas: SeatDelta[];
  created_at: string;
}

// RoundRow 满足 tally 需要的 RoundLike 形状（编译期校验）
const _roundLikeCheck: (r: RoundRow) => RoundLike = (r) => r;
void _roundLikeCheck;

function fail(ctx: string, error: { message: string } | null): never {
  throw new Error(`[records] ${ctx}: ${error?.message ?? "未知错误"}`);
}

// ---------------------------------------------------------------------------
// sessions
// ---------------------------------------------------------------------------
export interface CreateSessionInput {
  players: PlayerSeat[];
  ruleId?: string;
  startPoints?: number;
}

export async function createSession(opts: CreateSessionInput): Promise<SessionRow> {
  const user_id = await currentUserId();
  const { data, error } = await supabase
    .from("sessions")
    .insert({
      user_id: user_id ?? undefined, // 未登录时交给 DB 默认值 auth.uid()
      rule_id: opts.ruleId ?? "mahjong-soul-gold",
      start_points: opts.startPoints ?? 25000,
      players: opts.players,
    })
    .select()
    .single();
  if (error) fail("createSession", error);
  return data as SessionRow;
}

export async function listSessions(): Promise<SessionRow[]> {
  const { data, error } = await supabase
    .from("sessions")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) fail("listSessions", error);
  return (data ?? []) as SessionRow[];
}

export async function getSession(id: string): Promise<SessionRow | null> {
  const { data, error } = await supabase.from("sessions").select("*").eq("id", id).maybeSingle();
  if (error) fail("getSession", error);
  return (data as SessionRow) ?? null;
}

export async function deleteSession(id: string): Promise<void> {
  const { error } = await supabase.from("sessions").delete().eq("id", id);
  if (error) fail("deleteSession", error);
}

/** 结束本场：算终局顺位并冻结进 final_standings，状态置 finished。 */
export async function finishSession(session: SessionRow, rounds: RoundRow[]): Promise<SessionRow> {
  const final_standings = computeFinalStandings(session.start_points, rounds);
  const { data, error } = await supabase
    .from("sessions")
    .update({ status: "finished", final_standings, finished_at: new Date().toISOString() })
    .eq("id", session.id)
    .select()
    .single();
  if (error) fail("finishSession", error);
  return data as SessionRow;
}

export async function reopenSession(id: string): Promise<SessionRow> {
  const { data, error } = await supabase
    .from("sessions")
    .update({ status: "ongoing", final_standings: null, finished_at: null })
    .eq("id", id)
    .select()
    .single();
  if (error) fail("reopenSession", error);
  return data as SessionRow;
}

// ---------------------------------------------------------------------------
// rounds
// ---------------------------------------------------------------------------
export async function listRounds(sessionId: string): Promise<RoundRow[]> {
  const { data, error } = await supabase
    .from("rounds")
    .select("*")
    .eq("session_id", sessionId)
    .order("idx", { ascending: true });
  if (error) fail("listRounds", error);
  return (data ?? []) as RoundRow[];
}

export async function getRound(id: string): Promise<RoundRow | null> {
  const { data, error } = await supabase.from("rounds").select("*").eq("id", id).maybeSingle();
  if (error) fail("getRound", error);
  return (data as RoundRow) ?? null;
}

export async function deleteRound(id: string): Promise<void> {
  const { error } = await supabase.from("rounds").delete().eq("id", id);
  if (error) fail("deleteRound", error);
}

async function nextIdx(sessionId: string): Promise<number> {
  const { data, error } = await supabase
    .from("rounds")
    .select("idx")
    .eq("session_id", sessionId)
    .order("idx", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) fail("nextIdx", error);
  return ((data?.idx as number | undefined) ?? 0) + 1;
}

export interface RecordWinInput {
  sessionId: string;
  input: CalcInput;
  result: CalcResult;
  /** 荣和的放铳者座位；自摸传 null */
  loserSeat: Seat | null;
}

/** 记录一局「和了」。idx 自动取本场内下一个序号。 */
export async function recordWinRound(opts: RecordWinInput): Promise<RoundRow> {
  const { sessionId, input, result, loserSeat } = opts;
  const user_id = await currentUserId();
  const idx = await nextIdx(sessionId);
  const point_deltas = computeWinDeltas(input, result, loserSeat);

  const { data, error } = await supabase
    .from("rounds")
    .insert({
      session_id: sessionId,
      user_id: user_id ?? undefined,
      idx,
      round_wind: input.roundWind,
      dealer_seat: "E", // MVP：座位不轮转，庄家恒为 E（连庄/换庄属后续对局层）
      honba: input.honba ?? 0,
      outcome: "win",
      winner_seat: input.seatWind,
      loser_seat: input.winType === "ron" ? loserSeat : null,
      input_snapshot: input,
      result_snapshot: result,
      point_deltas,
    })
    .select()
    .single();
  if (error) fail("recordWinRound", error);
  return data as RoundRow;
}

export interface RecordDrawInput {
  sessionId: string;
  roundWind: Seat;
  honba: number;
  tenpai: Record<Seat, boolean>;
}

/** 记录一局「流局」（听牌罚符）。 */
export async function recordDrawRound(opts: RecordDrawInput): Promise<RoundRow> {
  const { sessionId, roundWind, honba, tenpai } = opts;
  const user_id = await currentUserId();
  const idx = await nextIdx(sessionId);
  const point_deltas = computeDrawDeltas(tenpai);

  const { data, error } = await supabase
    .from("rounds")
    .insert({
      session_id: sessionId,
      user_id: user_id ?? undefined,
      idx,
      round_wind: roundWind,
      dealer_seat: "E",
      honba,
      outcome: "draw",
      winner_seat: null,
      loser_seat: null,
      input_snapshot: null,
      result_snapshot: null,
      point_deltas,
    })
    .select()
    .single();
  if (error) fail("recordDrawRound", error);
  return data as RoundRow;
}
