// =============================================================================
// src/routes/round.$roundId.tsx —— P1.5 牌谱重放（点开一局看详情）
// -----------------------------------------------------------------------------
// 用 input_snapshot 还原手牌/副露/和牌/宝牌，用 result_snapshot 展示当时番符/役/
// 点数（冻结值，不重算 → 历史永不随引擎升级漂移）。流局则显示听牌罚符分差。
// =============================================================================

import { useEffect, useState } from "react";
import { MahjongStyle, RecordsStyle, ResultView } from "../lib/mahjong/ui";
import { assembleHandTiles, SEATS, SEAT_LABEL, type Seat } from "../lib/mahjong/tiles";
import { getRound, getSession, type RoundRow, type SessionRow } from "../lib/mahjong/records";

export interface RoundDetailProps {
  roundId: string;
  onBack: () => void;
}

export function RoundDetail({ roundId, onBack }: RoundDetailProps) {
  const [round, setRound] = useState<RoundRow | null>(null);
  const [session, setSession] = useState<SessionRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true); setErr(null);
      try {
        const r = await getRound(roundId);
        if (!alive) return;
        setRound(r);
        if (r) setSession(await getSession(r.session_id));
      } catch (e) {
        if (alive) setErr(e instanceof Error ? e.message : "读取失败");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [roundId]);

  const nameOf = (seat: Seat) =>
    session?.players.find((p) => p.seat === seat)?.name ?? SEAT_LABEL[seat];

  return (
    <div className="rc-root">
      <MahjongStyle />
      <RecordsStyle />
      <div className="rc-wrap">
        <div className="rc-bar">
          <button className="rc-back" onClick={onBack}>← 返回</button>
        </div>

        {loading ? <div className="rc-loading">读取中…</div>
          : err ? <div className="rc-err">{err}</div>
          : !round ? <div className="rc-err">找不到这一局</div>
          : <Body round={round} nameOf={nameOf} />}
      </div>
    </div>
  );
}

function Body({ round, nameOf }: { round: RoundRow; nameOf: (s: Seat) => string }) {
  const isWin = round.outcome === "win";
  const input = round.input_snapshot;
  const result = round.result_snapshot;

  return (
    <>
      <div className="rc-meta">
        <span>第 <b>{round.idx}</b> 局</span>
        <span>场风 <b>{SEAT_LABEL[round.round_wind]}</b></span>
        <span>本场 <b>{round.honba}</b></span>
        {isWin
          ? <>
              <span>和牌 <b>{round.winner_seat ? nameOf(round.winner_seat) : "?"}</b></span>
              <span>{round.loser_seat ? <>放铳 <b>{nameOf(round.loser_seat)}</b></> : <b>自摸</b>}</span>
            </>
          : <span><b>流局</b></span>}
      </div>

      {isWin && input && result ? (
        <ResultView
          result={result}
          tiles={assembleHandTiles(input)}
          winTile={input.winTile}
          winType={input.winType}
          seatWind={input.seatWind}
          perPoint={result.money != null && result.winnerGain ? result.money / result.winnerGain : undefined}
        />
      ) : (
        <div className="rc-panel">
          <p className="rc-paneltitle">流局 · 听牌罚符</p>
          <p className="rc-sub2">无和牌；按听牌人数分摊 ±3000。</p>
        </div>
      )}

      {/* 四家分差 */}
      <div className="rc-panel" style={{ marginTop: 14 }}>
        <p className="rc-paneltitle">本局分差</p>
        <table className="rc-table">
          <thead><tr><th>家</th><th>玩家</th><th>分差</th></tr></thead>
          <tbody>
            {SEATS.map((s) => {
              const d = round.point_deltas.find((x) => x.seat === s)?.delta ?? 0;
              return (
                <tr key={s}>
                  <td>{SEAT_LABEL[s]}</td>
                  <td>{nameOf(s)}</td>
                  <td className={"rc-delta " + (d > 0 ? "pos" : d < 0 ? "neg" : "zero")}>{d > 0 ? "+" + d : d}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

export default RoundDetail;

// -----------------------------------------------------------------------------
// TanStack Start 路由注册
// -----------------------------------------------------------------------------
import { createFileRoute, useRouter } from "@tanstack/react-router";

export const Route = createFileRoute("/round/$roundId")({
  component: function RoundRoute() {
    const { roundId } = Route.useParams();
    const router = useRouter();
    return <RoundDetail roundId={roundId} onBack={() => router.history.back()} />;
  },
});
