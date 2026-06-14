// =============================================================================
// src/routes/history.tsx —— P1.5 战绩首页：场列表 + 新建一场
// -----------------------------------------------------------------------------
// 列出所有「场」，可新建（四家姓名 + 起点分 + 规则预设），点开进入局列表。
// 纯展示/交互；所有读写走 records.ts。路由 props 由下方 createFileRoute 注入。
// =============================================================================

import { useEffect, useState } from "react";
import { MahjongStyle, RecordsStyle } from "../lib/mahjong/ui";
import { SEATS, SEAT_LABEL, type Seat } from "../lib/mahjong/tiles";
import {
  listSessions, createSession, deleteSession,
  type SessionRow, type PlayerSeat,
} from "../lib/mahjong/records";

export interface HistoryPageProps {
  /** 打开某场 → 进入局列表（由路由层导航到 /session/$id）。 */
  onOpenSession: (id: string) => void;
}

const DEFAULT_NAMES: Record<Seat, string> = { E: "我", S: "友A", W: "友B", N: "友C" };

export function HistoryPage({ onOpenSession }: HistoryPageProps) {
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [names, setNames] = useState<Record<Seat, string>>({ ...DEFAULT_NAMES });
  const [startPoints, setStartPoints] = useState(25000);

  async function load() {
    setErr(null);
    try { setSessions(await listSessions()); }
    catch (e) { setErr(e instanceof Error ? e.message : "读取失败"); setSessions([]); }
  }
  useEffect(() => { load(); }, []);

  async function create() {
    setCreating(true); setErr(null);
    try {
      const players: PlayerSeat[] = SEATS.map((s) => ({ seat: s, name: names[s].trim() || SEAT_LABEL[s] }));
      const row = await createSession({ players, startPoints });
      onOpenSession(row.id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "创建失败");
    } finally { setCreating(false); }
  }

  async function remove(id: string, ev: React.MouseEvent) {
    ev.stopPropagation();
    if (!confirm("删除这一场？所有局记录一并删除，不可恢复。")) return;
    try { await deleteSession(id); setSessions((s) => (s ?? []).filter((x) => x.id !== id)); }
    catch (e) { setErr(e instanceof Error ? e.message : "删除失败"); }
  }

  return (
    <div className="rc-root">
      <MahjongStyle />
      <RecordsStyle />
      <div className="rc-wrap">
        <div className="rc-bar">
          <div>
            <h1 className="rc-h1">战绩</h1>
            <p className="rc-sub2">日麻 / 雀魂 · 一场一场记录</p>
          </div>
        </div>

        {err ? <div className="rc-err">{err}</div> : null}

        <div className="rc-panel">
          <p className="rc-paneltitle">新建一场</p>
          <div className="rc-new">
            {SEATS.map((s) => (
              <div className="rc-seatrow" key={s}>
                <span className="rc-seatbadge">{SEAT_LABEL[s]}</span>
                <input
                  className="rc-input"
                  value={names[s]}
                  placeholder={`${SEAT_LABEL[s]}家姓名`}
                  onChange={(e) => setNames((n) => ({ ...n, [s]: e.target.value }))}
                />
              </div>
            ))}
            <div className="rc-newfoot">
              <label className="rc-sub2">起点分</label>
              <input
                className="rc-input rc-numin"
                type="number"
                value={startPoints}
                onChange={(e) => setStartPoints(parseInt(e.target.value, 10) || 0)}
              />
              <span className="rc-sub2">规则：雀魂金之间</span>
              <div className="rc-spacer" />
              <button className="rc-btn primary" disabled={creating} onClick={create}>
                {creating ? "创建中…" : "开始记录 →"}
              </button>
            </div>
          </div>
        </div>

        {sessions === null ? (
          <div className="rc-loading">读取中…</div>
        ) : sessions.length === 0 ? (
          <div className="rc-empty">还没有记录。新建一场，开始记牌谱吧。</div>
        ) : (
          <div className="rc-cards">
            {sessions.map((s) => (
              <div className="rc-scard" key={s.id} onClick={() => onOpenSession(s.id)}>
                <div className="rc-scol">
                  <div className="rc-snames">{s.players.map((p) => p.name).join("　")}</div>
                  <div className="rc-smeta">
                    {fmtDate(s.created_at)}
                    {s.status === "finished" && s.final_standings
                      ? ` · 冠军 ${nameOf(s, s.final_standings[0].seat)}（${s.final_standings[0].score}）`
                      : ` · 起点 ${s.start_points}`}
                  </div>
                </div>
                <span className={"rc-pill " + (s.status === "ongoing" ? "on" : "off")}>
                  {s.status === "ongoing" ? "进行中" : "已结束"}
                </span>
                <button className="rc-rowdel" title="删除" onClick={(e) => remove(s.id, e)}>×</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function nameOf(s: SessionRow, seat: Seat): string {
  return s.players.find((p) => p.seat === seat)?.name ?? SEAT_LABEL[seat];
}
function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export default HistoryPage;

// -----------------------------------------------------------------------------
// TanStack Start 路由注册
// -----------------------------------------------------------------------------
import { createFileRoute, useNavigate } from "@tanstack/react-router";

export const Route = createFileRoute("/history")({
  component: function HistoryRoute() {
    const nav = useNavigate();
    return <HistoryPage onOpenSession={(id) => nav({ to: "/session/$sessionId", params: { sessionId: id } })} />;
  },
});
