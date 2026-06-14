// =============================================================================
// src/routes/session.$sessionId.tsx —— P1.5 局列表 / 记分（一场之内）
// -----------------------------------------------------------------------------
// 进某场：看四家累计分 + 逐局明细，去算分记一局 / 记流局 / 结束本场，
// 点开某局进入牌谱重放。读写走 records.ts，分差/累计/顺位走 tally.ts(纯函数)。
// =============================================================================

import { useEffect, useState } from "react";
import { MahjongStyle, RecordsStyle, Chip } from "../lib/mahjong/ui";
import { SEATS, SEAT_LABEL, type Seat } from "../lib/mahjong/tiles";
import { computeFinalStandings } from "../lib/mahjong/tally";
import {
  getSession, listRounds, finishSession, reopenSession, deleteRound, recordDrawRound,
  type SessionRow, type RoundRow,
} from "../lib/mahjong/records";

export interface SessionDetailProps {
  sessionId: string;
  onBack: () => void;
  /** 打开某局 → 牌谱重放（路由层导航到 /round/$id）。 */
  onOpenRound: (roundId: string) => void;
  /** 去算分页记一局（路由层导航到 /calc?session=id）。 */
  onRecordRound: () => void;
}

const NO_TENPAI: Record<Seat, boolean> = { E: false, S: false, W: false, N: false };

export function SessionDetail({ sessionId, onBack, onOpenRound, onRecordRound }: SessionDetailProps) {
  const [session, setSession] = useState<SessionRow | null>(null);
  const [rounds, setRounds] = useState<RoundRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [drawMode, setDrawMode] = useState(false);
  const [tenpai, setTenpai] = useState<Record<Seat, boolean>>({ ...NO_TENPAI });

  async function load() {
    setLoading(true); setErr(null);
    try {
      const [s, r] = await Promise.all([getSession(sessionId), listRounds(sessionId)]);
      setSession(s); setRounds(r);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "读取失败");
    } finally { setLoading(false); }
  }
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [sessionId]);

  if (loading) return <Shell onBack={onBack}><div className="rc-loading">读取中…</div></Shell>;
  if (!session) return <Shell onBack={onBack}><div className="rc-err">{err || "找不到这一场"}</div></Shell>;

  const standings = computeFinalStandings(session.start_points, rounds);
  const rankBySeat: Record<Seat, { score: number; rank: number }> =
    Object.fromEntries(standings.map((x) => [x.seat, { score: x.score, rank: x.rank }])) as Record<Seat, { score: number; rank: number }>;
  const nameOf = (seat: Seat) => session.players.find((p) => p.seat === seat)?.name ?? SEAT_LABEL[seat];
  const finished = session.status === "finished";

  async function doFinish() {
    setBusy(true); setErr(null);
    try { setSession(await finishSession(session!, rounds)); }
    catch (e) { setErr(e instanceof Error ? e.message : "结算失败"); }
    finally { setBusy(false); }
  }
  async function doReopen() {
    setBusy(true); setErr(null);
    try { setSession(await reopenSession(session!.id)); }
    catch (e) { setErr(e instanceof Error ? e.message : "重开失败"); }
    finally { setBusy(false); }
  }
  async function doRecordDraw() {
    setBusy(true); setErr(null);
    try {
      await recordDrawRound({ sessionId, roundWind: "E", honba: 0, tenpai });
      setDrawMode(false); setTenpai({ ...NO_TENPAI });
      await load();
    } catch (e) { setErr(e instanceof Error ? e.message : "记录失败"); }
    finally { setBusy(false); }
  }
  async function removeRound(id: string, ev: React.MouseEvent) {
    ev.stopPropagation();
    if (!confirm("删除这一局？")) return;
    try { await deleteRound(id); await load(); }
    catch (e) { setErr(e instanceof Error ? e.message : "删除失败"); }
  }

  return (
    <Shell onBack={onBack}>
      <div className="rc-bar">
        <div>
          <h1 className="rc-h1">{session.players.map((p) => p.name).join("　")}</h1>
          <p className="rc-sub2">起点 {session.start_points} · 共 {rounds.length} 局 · {finished ? "已结束" : "进行中"}</p>
        </div>
        <div className="rc-spacer" />
        {finished
          ? <button className="rc-btn ghost" disabled={busy} onClick={doReopen}>重开</button>
          : <button className="rc-btn ghost" disabled={busy || rounds.length === 0} onClick={doFinish}>结束本场</button>}
      </div>

      {err ? <div className="rc-err">{err}</div> : null}

      {/* 累计分 */}
      <div className="rc-panel">
        <p className="rc-paneltitle">{finished ? "终局顺位" : "当前分数"}</p>
        <div className="rc-stand">
          {SEATS.map((s) => (
            <div key={s} className={"rc-standcell" + (rankBySeat[s].rank === 1 ? " rank1" : "")}>
              <div className="rc-standseat">{SEAT_LABEL[s]}</div>
              <div className="rc-standname">{nameOf(s)}</div>
              <div className="rc-standscore">{rankBySeat[s].score.toLocaleString()}</div>
              <div className="rc-standrank">第 {rankBySeat[s].rank} 位</div>
            </div>
          ))}
        </div>
      </div>

      {/* 记录动作 */}
      {!finished ? (
        <div className="rc-panel">
          <div className="rc-bar" style={{ marginBottom: drawMode ? 8 : 0 }}>
            <button className="rc-btn gold" onClick={onRecordRound}>＋ 去算分记一局</button>
            <button className="rc-btn ghost" onClick={() => setDrawMode((v) => !v)}>{drawMode ? "取消流局" : "记一局流局"}</button>
          </div>
          {drawMode ? (
            <>
              <p className="rc-sub2">勾选听牌的家（按听牌罚符 ±3000 分摊）：</p>
              <div className="rc-tenpai">
                {SEATS.map((s) => (
                  <Chip key={s} on={tenpai[s]} onClick={() => setTenpai((t) => ({ ...t, [s]: !t[s] }))}>
                    {SEAT_LABEL[s]}·{nameOf(s)}
                  </Chip>
                ))}
                <div className="rc-spacer" />
                <button className="rc-btn primary" disabled={busy} onClick={doRecordDraw}>记入流局</button>
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      {/* 局列表 */}
      <div className="rc-panel">
        <p className="rc-paneltitle">局明细</p>
        {rounds.length === 0 ? (
          <div className="rc-empty">还没有局。点「去算分记一局」开始。</div>
        ) : (
          <table className="rc-table">
            <thead>
              <tr>
                <th>#</th><th>结果</th>
                {SEATS.map((s) => <th key={s}>{SEAT_LABEL[s]}</th>)}
                <th />
              </tr>
            </thead>
            <tbody>
              {rounds.map((r) => (
                <tr key={r.id} className="click" onClick={() => onOpenRound(r.id)}>
                  <td>{r.idx}</td>
                  <td>{describeRound(r, nameOf)}</td>
                  {SEATS.map((s) => {
                    const d = r.point_deltas.find((x) => x.seat === s)?.delta ?? 0;
                    return <td key={s} className={"rc-delta " + (d > 0 ? "pos" : d < 0 ? "neg" : "zero")}>{d > 0 ? "+" + d : d}</td>;
                  })}
                  <td><button className="rc-rowdel" title="删除" onClick={(e) => removeRound(r.id, e)}>×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Shell>
  );
}

function describeRound(r: RoundRow, nameOf: (s: Seat) => string): React.ReactNode {
  if (r.outcome === "draw") return <span className="rc-draw">流局</span>;
  const res = r.result_snapshot;
  const score = res?.limitName ? res.limitName : res ? `${res.han}番${res.fu}符` : "";
  const how = r.loser_seat ? `荣 ${nameOf(r.loser_seat)}` : "自摸";
  return <span className="rc-win">{r.winner_seat ? nameOf(r.winner_seat) : "?"} · {score} · {how}</span>;
}

function Shell({ onBack, children }: { onBack: () => void; children: React.ReactNode }) {
  return (
    <div className="rc-root">
      <MahjongStyle />
      <RecordsStyle />
      <div className="rc-wrap">
        <div className="rc-bar">
          <button className="rc-back" onClick={onBack}>← 战绩</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export default SessionDetail;

// -----------------------------------------------------------------------------
// TanStack Start 路由注册
// -----------------------------------------------------------------------------
import { createFileRoute, useNavigate } from "@tanstack/react-router";

export const Route = createFileRoute("/session/$sessionId")({
  component: function SessionRoute() {
    const { sessionId } = Route.useParams();
    const nav = useNavigate();
    return (
      <SessionDetail
        sessionId={sessionId}
        onBack={() => nav({ to: "/history" })}
        onOpenRound={(id) => nav({ to: "/round/$roundId", params: { roundId: id } })}
        onRecordRound={() => nav({ to: "/calc", search: { session: sessionId } })}
      />
    );
  },
});
