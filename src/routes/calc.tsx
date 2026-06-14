// =============================================================================
// src/routes/calc.tsx —— P1.2 手动输入 + P1.3 结果展示 +（接 session 时）P1.4 记录
// -----------------------------------------------------------------------------
// 纯 UI 层：组装 CalcInput → 调引擎 calculate() → 渲染结果。
// 算分/规则判断全部交给引擎(纯函数)，本层不碰任何算分逻辑。
// 牌面/结果牌示复用 src/lib/mahjong/ui.tsx，与牌谱重放页视觉一致。
// 传入 sessionId 时，「记入本局」直接写 Supabase（recordWinRound）。
// =============================================================================

import { useState, useMemo } from "react";
import { calculate } from "../lib/mahjong/riichi";
import type { CalcInput, Meld, RuleConfig, CalcResult, Wind } from "../lib/mahjong/riichi";
import { sortTiles, parseTile, assembleHandTiles, SEATS, SEAT_LABEL, type Seat } from "../lib/mahjong/tiles";
import { Tile, Picker, Seg, Chip, Stepper, ResultView, MahjongStyle } from "../lib/mahjong/ui";
import { recordWinRound } from "../lib/mahjong/records";

type MeldKindUI = "chi" | "pon" | "minkan" | "ankan";
function meldToTiles(kind: MeldKindUI, t: string): string[] {
  if (kind === "chi") { const { suit, rank } = parseTile(t); return [rank + suit, rank + 1 + suit, rank + 2 + suit]; }
  if (kind === "pon") return [t, t, t];
  return [t, t, t, t];
}

interface Status {
  riichi: boolean; doubleRiichi: boolean; ippatsu: boolean;
  haitei: boolean; houtei: boolean; rinshan: boolean; chankan: boolean;
}
const EMPTY_STATUS: Status = { riichi: false, doubleRiichi: false, ippatsu: false, haitei: false, houtei: false, rinshan: false, chankan: false };

interface RuleUI extends RuleConfig { kuitan: boolean; kiriageMangan: boolean; doubleWindFu: boolean; kazoeYakuman: boolean; doubleYakuman: boolean; perPoint: number; }

export interface RiichiCalcProps {
  /** 传入则「记入本局」写入该场；不传则为独立算分器（示例记录）。 */
  sessionId?: string | null;
  /** 成功写入一局后回调（用于跳回战绩/局列表）。 */
  onRecorded?: () => void;
  /** 独立模式下的记录钩子（预览/演示用）。 */
  onRecord?: (snap: { input: CalcInput; result: CalcResult | null }) => void;
}

export function RiichiCalc({ sessionId, onRecorded, onRecord }: RiichiCalcProps = {}) {
  const [hand, setHand] = useState<string[]>([]);
  const [melds, setMelds] = useState<Meld[]>([]);
  const [winTile, setWinTile] = useState<string | null>(null);
  const [active, setActive] = useState<"hand" | "win">("hand");

  const [seatWind, setSeatWind] = useState<Wind>("E");
  const [roundWind, setRoundWind] = useState<Wind>("E");
  const [winType, setWinType] = useState<"ron" | "tsumo">("ron");
  const [loserSeat, setLoserSeat] = useState<Seat | null>(null);
  const [st, setSt] = useState<Status>(EMPTY_STATUS);
  const [dora, setDora] = useState<string[]>([]);
  const [ura, setUra] = useState<string[]>([]);
  const [honba, setHonba] = useState(0);
  const [sticks, setSticks] = useState(0);

  const [rule, setRule] = useState<RuleUI>({ kuitan: true, kiriageMangan: false, doubleWindFu: false, kazoeYakuman: true, doubleYakuman: true, perPoint: 0.001 });
  const [showRule, setShowRule] = useState(false);

  const [meldOpen, setMeldOpen] = useState(false);
  const [meldKind, setMeldKind] = useState<MeldKindUI>("chi");
  const [indFor, setIndFor] = useState<null | "dora" | "ura">(null);
  const [toast, setToast] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const riichiAny = st.riichi || st.doubleRiichi;
  const requiredConcealed = 13 - 3 * melds.length;
  const handOk = hand.length === requiredConcealed;
  const ready = handOk && !!winTile;

  const needLoser = !!sessionId && winType === "ron";

  let toastTimer: ReturnType<typeof setTimeout>;
  function flash(msg: string) { setToast(msg); clearTimeout(toastTimer); toastTimer = setTimeout(() => setToast(null), 1800); }

  function changeSeat(v: Wind) { setSeatWind(v); if (loserSeat === v) setLoserSeat(null); }

  function addToActive(t: string) {
    if (active === "win") { setWinTile(t); return; }
    const usedSame = hand.filter((x) => parseTile(x).suit === parseTile(t).suit && parseTile(x).rank === parseTile(t).rank).length;
    if (usedSame >= 4) { flash("同一张牌最多 4 枚"); return; }
    if (hand.length >= requiredConcealed) { flash(`暗手牌已满 ${requiredConcealed} 张（先减副露或删牌）`); return; }
    setHand((h) => sortTiles([...h, t]));
  }
  function pick(t: string) {
    if (indFor === "dora") { setDora((d) => [...d, t]); return; }
    if (indFor === "ura") { setUra((u) => [...u, t]); return; }
    if (meldOpen) { addMeld(t); return; }
    addToActive(t);
  }
  function addMeld(t: string) {
    const { suit, rank } = parseTile(t);
    if (meldKind === "chi" && (suit === "z" || rank > 7)) { flash("吃：点该顺子最小的一张（数牌 1～7）"); return; }
    const tiles = meldToTiles(meldKind, t);
    const meld: Meld = meldKind === "chi" ? { kind: "chi", tiles }
      : meldKind === "pon" ? { kind: "pon", tiles }
        : meldKind === "minkan" ? { kind: "kan", tiles, concealed: false }
          : { kind: "kan", tiles, concealed: true };
    setMelds((m) => [...m, meld]);
    setHand((h) => {
      const need = 13 - 3 * (melds.length + 1);
      if (h.length > need) { flash("已自动减少多出的暗手牌"); return h.slice(0, need); }
      return h;
    });
    setMeldOpen(false);
  }

  function reset() {
    setHand([]); setMelds([]); setWinTile(null); setActive("hand");
    setSt(EMPTY_STATUS); setDora([]); setUra([]); setHonba(0); setSticks(0); setLoserSeat(null);
  }
  function example() {
    setMelds([]); setHand(sortTiles(["2m", "3m", "4m", "5m", "6m", "7m", "2p", "3p", "4p", "6p", "7p", "5s", "5s"]));
    setWinTile("8p"); setActive("win");
    setSeatWind("S"); setRoundWind("E"); setWinType("ron"); setLoserSeat("E");
    setSt({ ...EMPTY_STATUS, riichi: true });
    setDora(["4s"]); setUra([]); setHonba(0); setSticks(0);
  }

  const input: CalcInput = {
    concealedHand: hand,
    melds,
    winTile: winTile || "1m",
    winType,
    seatWind, roundWind,
    riichi: st.riichi, doubleRiichi: st.doubleRiichi, ippatsu: st.ippatsu,
    haitei: st.haitei, houtei: st.houtei, rinshan: st.rinshan, chankan: st.chankan,
    doraIndicators: dora, uraIndicators: ura,
    honba, riichiSticks: sticks,
  };
  const cfg: RuleConfig = { ...rule, perPoint: rule.perPoint || undefined };

  const result = useMemo<CalcResult | null>(() => {
    if (!ready) return null;
    try { return calculate(input, cfg); }
    catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return { agari: false, error: msg, yaku: [], yakuman: [], han: 0, fu: 0, dora: 0, ura: 0, aka: 0, base: 0, winnerGain: 0 };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(input), JSON.stringify(cfg), ready]);

  async function record() {
    if (!result || !result.agari) return;
    if (sessionId) {
      if (needLoser && !loserSeat) { flash("先选放铳者"); return; }
      setSaving(true);
      try {
        await recordWinRound({ sessionId, input, result, loserSeat: winType === "ron" ? loserSeat : null });
        flash("已记入本局");
        reset();
        onRecorded?.();
      } catch (e) {
        flash(e instanceof Error ? e.message : "记录失败");
      } finally {
        setSaving(false);
      }
    } else if (onRecord) {
      onRecord({ input, result });
    } else {
      flash("已记入（示例）· 接入 session 后写 Supabase");
    }
  }

  const allTiles = ready && winTile ? assembleHandTiles({ concealedHand: hand, melds, winTile }) : [];
  const left = requiredConcealed - hand.length;
  const recordDisabled = saving || (needLoser && !loserSeat);

  return (
    <div className="rc-root">
      <MahjongStyle />
      <div className="rc-grid">
        <section className="rc-build">
          <header className="rc-head">
            <div>
              <div className="rc-eyebrow">日麻 / 雀魂 · 和了计算{sessionId ? " · 记录中" : ""}</div>
              <h1 className="rc-title">手动录入算分</h1>
            </div>
            <div className="rc-headbtns">
              <button className="rc-ghost" onClick={example}>示例</button>
              <button className="rc-ghost" onClick={reset}>清空</button>
            </div>
          </header>

          <div className="rc-zones">
            <div className={"rc-zone" + (active === "hand" ? " act" : "")} onClick={() => setActive("hand")}>
              <div className="rc-zonehead">
                <span>暗手牌</span>
                <span className={"rc-count" + (handOk ? " ok" : " bad")}>{hand.length} / {requiredConcealed}</span>
              </div>
              <div className="rc-zonebody">
                {hand.length === 0 ? <span className="rc-hint">从下方点牌加入</span>
                  : hand.map((t, i) => <Tile key={t + i} t={t} size="sm" removable onClick={() => setHand((h) => h.filter((_, j) => j !== i))} />)}
              </div>
            </div>

            <div className="rc-zone">
              <div className="rc-zonehead">
                <span>副露 / 暗杠</span>
                <button className="rc-mini" onClick={() => { setMeldOpen((v) => !v); setIndFor(null); }}>{meldOpen ? "取消" : "＋ 加副露"}</button>
              </div>
              <div className="rc-zonebody rc-melds">
                {melds.length === 0 && !meldOpen ? <span className="rc-hint">门清可留空</span> : null}
                {melds.map((m, i) => (
                  <div className="rc-meldgrp" key={i}>
                    <span className="rc-meldtag">{m.kind === "kan" ? (m.concealed ? "暗杠" : "明杠") : m.kind === "chi" ? "吃" : "碰"}</span>
                    {m.tiles.map((t, j) => <Tile key={j} t={t} size="sm" dim={m.kind === "kan" && !!m.concealed && (j === 0 || j === 3)} />)}
                    <span className="rc-meldx" onClick={() => setMelds((a) => a.filter((_, k) => k !== i))}>×</span>
                  </div>
                ))}
              </div>
              {meldOpen ? (
                <div className="rc-meldbuilder">
                  <Seg<MeldKindUI> value={meldKind} onChange={setMeldKind} options={[{ v: "chi", label: "吃" }, { v: "pon", label: "碰" }, { v: "minkan", label: "明杠" }, { v: "ankan", label: "暗杠" }]} />
                  <p className="rc-buildhint">{meldKind === "chi" ? "点顺子最小的一张（如 3万 → 3-4-5万）" : "点要" + (meldKind === "pon" ? "碰" : "杠") + "的那张牌"}</p>
                  <Picker onPick={pick} size="sm" />
                </div>
              ) : null}
            </div>

            <div className={"rc-zone rc-winzone" + (active === "win" ? " act" : "")} onClick={() => setActive("win")}>
              <div className="rc-zonehead"><span>和牌张</span>{winTile ? <button className="rc-mini" onClick={(e) => { e.stopPropagation(); setWinTile(null); }}>清除</button> : null}</div>
              <div className="rc-zonebody">
                {winTile ? <Tile t={winTile} size="md" glow /> : <span className="rc-hint">点此再选一张牌</span>}
              </div>
            </div>
          </div>

          {!meldOpen && indFor === null ? (
            <div className="rc-pickwrap">
              <div className="rc-picklab">点牌加入 <b>{active === "hand" ? "暗手牌" : "和牌张"}</b></div>
              <Picker onPick={pick} />
            </div>
          ) : null}

          {indFor !== null ? (
            <div className="rc-pickwrap rc-indpick">
              <div className="rc-picklab">选 <b>{indFor === "dora" ? "宝牌" : "里宝"}指示牌</b>（翻出来那张，下一张才算宝牌） <button className="rc-mini" onClick={() => setIndFor(null)}>完成</button></div>
              <Picker onPick={pick} size="sm" />
            </div>
          ) : null}

          <div className="rc-form">
            <div className="rc-field"><label>自风</label><Seg<Wind> value={seatWind} onChange={changeSeat} options={[{ v: "E", label: "东(庄)" }, { v: "S", label: "南" }, { v: "W", label: "西" }, { v: "N", label: "北" }]} /></div>
            <div className="rc-field"><label>场风</label><Seg<Wind> value={roundWind} onChange={setRoundWind} options={[{ v: "E", label: "东" }, { v: "S", label: "南" }, { v: "W", label: "西" }, { v: "N", label: "北" }]} /></div>
            <div className="rc-field"><label>和法</label><Seg<"ron" | "tsumo"> value={winType} onChange={setWinType} options={[{ v: "ron", label: "荣和" }, { v: "tsumo", label: "自摸" }]} /></div>

            {needLoser ? (
              <div className="rc-field"><label>放铳者</label>
                <div className="rc-chips">
                  {SEATS.filter((s) => s !== seatWind).map((s) => (
                    <Chip key={s} on={loserSeat === s} onClick={() => setLoserSeat(s)}>{SEAT_LABEL[s]}</Chip>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="rc-field rc-wide"><label>状态</label>
              <div className="rc-chips">
                <Chip on={st.riichi} onClick={() => setSt((s) => ({ ...s, riichi: !s.riichi, doubleRiichi: false }))}>立直</Chip>
                <Chip on={st.doubleRiichi} onClick={() => setSt((s) => ({ ...s, doubleRiichi: !s.doubleRiichi, riichi: false }))}>两立直</Chip>
                <Chip on={st.ippatsu} disabled={!riichiAny} onClick={() => setSt((s) => ({ ...s, ippatsu: !s.ippatsu }))}>一发</Chip>
                <Chip on={st.haitei} disabled={winType !== "tsumo"} onClick={() => setSt((s) => ({ ...s, haitei: !s.haitei }))}>海底</Chip>
                <Chip on={st.houtei} disabled={winType !== "ron"} onClick={() => setSt((s) => ({ ...s, houtei: !s.houtei }))}>河底</Chip>
                <Chip on={st.rinshan} disabled={winType !== "tsumo"} onClick={() => setSt((s) => ({ ...s, rinshan: !s.rinshan }))}>岭上</Chip>
                <Chip on={st.chankan} disabled={winType !== "ron"} onClick={() => setSt((s) => ({ ...s, chankan: !s.chankan }))}>抢杠</Chip>
              </div>
            </div>

            <div className="rc-field rc-wide"><label>宝牌指示牌</label>
              <div className="rc-indrow">
                {dora.map((t, i) => <Tile key={i} t={t} size="sm" removable onClick={() => setDora((d) => d.filter((_, j) => j !== i))} />)}
                <button className="rc-mini" onClick={() => { setIndFor("dora"); setMeldOpen(false); }}>＋ 指示牌</button>
              </div>
            </div>
            {riichiAny ? (
              <div className="rc-field rc-wide"><label>里宝指示牌</label>
                <div className="rc-indrow">
                  {ura.map((t, i) => <Tile key={i} t={t} size="sm" removable onClick={() => setUra((u) => u.filter((_, j) => j !== i))} />)}
                  <button className="rc-mini" onClick={() => { setIndFor("ura"); setMeldOpen(false); }}>＋ 里宝</button>
                </div>
              </div>
            ) : null}

            <div className="rc-field"><Stepper label="本场" value={honba} onChange={setHonba} max={20} /></div>
            <div className="rc-field"><Stepper label="立直棒" value={sticks} onChange={setSticks} max={20} /></div>
          </div>

          <div className="rc-rule">
            <button className="rc-rulehead" onClick={() => setShowRule((v) => !v)}>
              <span>规则预设 · <b>雀魂金之间</b></span><span className="rc-caret">{showRule ? "收起" : "展开"}</span>
            </button>
            {showRule ? (
              <div className="rc-rulebody">
                <Chip on={rule.kuitan} onClick={() => setRule((r) => ({ ...r, kuitan: !r.kuitan }))}>食断</Chip>
                <Chip on={rule.kiriageMangan} onClick={() => setRule((r) => ({ ...r, kiriageMangan: !r.kiriageMangan }))}>切上满贯</Chip>
                <Chip on={rule.doubleWindFu} onClick={() => setRule((r) => ({ ...r, doubleWindFu: !r.doubleWindFu }))}>连风雀头+4符</Chip>
                <Chip on={rule.kazoeYakuman} onClick={() => setRule((r) => ({ ...r, kazoeYakuman: !r.kazoeYakuman }))}>累计役满</Chip>
                <Chip on={rule.doubleYakuman} onClick={() => setRule((r) => ({ ...r, doubleYakuman: !r.doubleYakuman }))}>双倍役满</Chip>
                <label className="rc-perpoint">点→钱 <input type="number" step="0.0001" value={rule.perPoint} onChange={(e) => setRule((r) => ({ ...r, perPoint: parseFloat(e.target.value) || 0 }))} /></label>
              </div>
            ) : null}
          </div>
        </section>

        <aside className="rc-plaque-wrap">
          {!ready || !result ? (
            <div className="rc-plaque empty">
              <div className="rc-seal ghost">和</div>
              <p className="rc-emptybig">{!winTile && left > 0 ? `再选 ${left} 张暗手牌 + 和牌张` : !winTile ? "再选 1 张和牌张" : left > 0 ? `暗手牌还差 ${left} 张` : "暗手牌多了，删几张"}</p>
              <p className="rc-emptysub">凑齐 14 张（13 暗手 + 和牌张，每个副露顶 3 张）即时算分</p>
            </div>
          ) : (
            <ResultView
              result={result}
              tiles={allTiles}
              winTile={winTile}
              winType={winType}
              seatWind={seatWind}
              perPoint={rule.perPoint}
              footer={result.agari ? (
                <button className="rc-record" disabled={recordDisabled} onClick={record}>
                  {saving ? "记入中…" : sessionId ? "记入本局" : "记入本局（示例）"}
                </button>
              ) : null}
            />
          )}
        </aside>
      </div>
      {toast ? <div className="rc-toast">{toast}</div> : null}
    </div>
  );
}

export default RiichiCalc;

// -----------------------------------------------------------------------------
// TanStack Start 路由注册：读取 ?session=<id> 作为当前记录的场；写入成功后跳回该场局列表。
// -----------------------------------------------------------------------------
import { createFileRoute, useNavigate } from "@tanstack/react-router";

export const Route = createFileRoute("/calc")({
  validateSearch: (s: Record<string, unknown>) => ({ session: (s.session as string) || undefined }),
  component: function CalcRoute() {
    const { session } = Route.useSearch();
    const nav = useNavigate();
    return (
      <RiichiCalc
        sessionId={session ?? null}
        onRecorded={() => session && nav({ to: "/session/$sessionId", params: { sessionId: session } })}
      />
    );
  },
});
