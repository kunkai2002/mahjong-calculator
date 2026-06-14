// =============================================================================
// src/lib/mahjong/ui.tsx —— 共享表现层（牌桌视觉，算分页 + 牌谱重放共用）
// -----------------------------------------------------------------------------
// 牌面用纯 CSS 画（不依赖 Unicode 麻将块，Windows 浏览器稳定）。
// 这里只放「展示」组件；输入态/交互逻辑留在各路由里。
// =============================================================================

import type { ReactNode } from "react";
import type { CalcResult, Wind } from "./riichi";
import { tileClass, tileFace, parseTile } from "./tiles";

export type TileSize = "lg" | "md" | "sm";

export function Tile({ t, size = "md", onClick, removable, dim, glow }:
  { t: string; size?: TileSize; onClick?: () => void; removable?: boolean; dim?: boolean; glow?: boolean }) {
  const f = tileFace(t);
  const cls = ["rc-tile", "rc-" + size, tileClass(t)];
  if (onClick) cls.push("rc-click");
  if (dim) cls.push("rc-dim");
  if (glow) cls.push("rc-glow");
  return (
    <span className={cls.join(" ")} onClick={onClick} role={onClick ? "button" : undefined}>
      <span className="rc-main">{f.main}</span>
      {f.sub ? <span className="rc-sub">{f.sub}</span> : null}
      {parseTile(t).red ? <span className="rc-aka" /> : null}
      {removable ? <span className="rc-x">×</span> : null}
    </span>
  );
}

const PICK_ROWS: string[][] = [
  ["1m", "2m", "3m", "4m", "5m", "0m", "6m", "7m", "8m", "9m"],
  ["1p", "2p", "3p", "4p", "5p", "0p", "6p", "7p", "8p", "9p"],
  ["1s", "2s", "3s", "4s", "5s", "0s", "6s", "7s", "8s", "9s"],
  ["1z", "2z", "3z", "4z", "5z", "6z", "7z"],
];
export function Picker({ onPick, size = "md" }: { onPick: (t: string) => void; size?: TileSize }) {
  return (
    <div className="rc-picker">
      {PICK_ROWS.map((row, i) => (
        <div className="rc-prow" key={i}>
          {row.map((t) => <Tile key={t} t={t} size={size} onClick={() => onPick(t)} />)}
        </div>
      ))}
    </div>
  );
}

export function Seg<T extends string>({ value, onChange, options }:
  { value: T; onChange: (v: T) => void; options: { v: T; label: string }[] }) {
  return (
    <div className="rc-seg">
      {options.map((o) => (
        <button key={o.v} className={"rc-segbtn" + (value === o.v ? " on" : "")} onClick={() => onChange(o.v)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Chip({ on, onClick, disabled, children }:
  { on?: boolean; onClick?: () => void; disabled?: boolean; children: ReactNode }) {
  return <button className={"rc-chip" + (on ? " on" : "") + (disabled ? " dis" : "")} disabled={disabled} onClick={onClick}>{children}</button>;
}

export function Stepper({ value, onChange, min = 0, max = 99, label }:
  { value: number; onChange: (v: number) => void; min?: number; max?: number; label: string }) {
  return (
    <div className="rc-step">
      <span className="rc-steplab">{label}</span>
      <button onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min}>−</button>
      <span className="rc-stepval">{value}</span>
      <button onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max}>＋</button>
    </div>
  );
}

/** 一排和了牌（暗手 + 副露 + 和牌张已在外部用 assembleHandTiles 排好）。 */
export function HandStrip({ tiles, winTile }: { tiles: string[]; winTile?: string | null }) {
  return (
    <div className="rc-handstrip">
      {tiles.map((t, i) => <Tile key={i} t={t} size="sm" glow={!!winTile && t === winTile && i === tiles.length - 1} />)}
    </div>
  );
}

export function ExtraTally({ d, u, a }: { d: number; u: number; a: number }) {
  if (!d && !u && !a) return null;
  return <div className="rc-tally">{d ? <span>宝牌 {d}</span> : null}{u ? <span>里宝 {u}</span> : null}{a ? <span>赤 {a}</span> : null}</div>;
}

/**
 * 和了结果牌示（绿毡牌示）。result 必须非空：
 *  · agari=true → 番符/役满 + 点数 + 役种列表，footer 处可挂「记入本局」等动作
 *  · agari=false → 无役/不能和
 * 「尚未凑齐手牌」的待机态由调用方自己渲染（属输入态）。
 */
export function ResultView({ result, tiles, winTile, winType, seatWind, perPoint, footer }:
  {
    result: CalcResult;
    tiles: string[];
    winTile?: string | null;
    winType: "ron" | "tsumo";
    seatWind: Wind;
    perPoint?: number;
    footer?: ReactNode;
  }) {
  if (!result.agari) {
    return (
      <div className="rc-plaque noyaku">
        <div className="rc-seal grey">无役</div>
        <p className="rc-emptybig">不能和</p>
        <p className="rc-emptysub">{result.error || "牌型成立但没有役 —— 宝牌/赤不能单独构成役"}</p>
        <ExtraTally d={result.dora} u={result.ura} a={result.aka} />
      </div>
    );
  }

  const r = result;
  const isYakuman = r.yakuman.length > 0;
  const dealer = seatWind === "E";

  let payLine: string;
  if (winType === "ron") payLine = `放铳者付 ${r.pointsRon}（含本场）`;
  else if (dealer) payLine = `三家各付 ${r.pointsTsumo!.nonDealer}（含本场）`;
  else payLine = `庄 ${r.pointsTsumo!.dealer} / 子 ${r.pointsTsumo!.nonDealer}（含本场）`;

  return (
    <div className="rc-plaque">
      <HandStrip tiles={tiles} winTile={winTile} />

      <div className="rc-scoreband">
        <div className="rc-scoremain">
          {isYakuman ? <span className="rc-yakuman">{r.limitName}</span>
            : <><span className="rc-num">{r.han}</span><span className="rc-unit">番</span><span className="rc-num rc-fu">{r.fu}</span><span className="rc-unit">符</span></>}
        </div>
        {r.limitName ? <div className={"rc-seal" + (isYakuman ? " gold" : "")}>{r.limitName}</div> : null}
      </div>

      <div className="rc-gain">
        <span className="rc-gainnum">{r.winnerGain.toLocaleString()}</span><span className="rc-gainunit">点</span>
        {perPoint ? <span className="rc-money">≈ {r.money}元</span> : null}
      </div>
      <div className="rc-payline">{payLine}</div>

      <div className="rc-yakulist">
        {r.yakuman.map((y, i) => <div className="rc-yrow ym" key={i}><span>{y.name}</span><span>役满{y.times > 1 ? " ×" + y.times : ""}</span></div>)}
        {r.yaku.map((y, i) => <div className="rc-yrow" key={i}><span>{y.name}</span><span>{y.han}番</span></div>)}
        {r.dora ? <div className="rc-yrow extra"><span>宝牌</span><span>{r.dora}番</span></div> : null}
        {r.ura ? <div className="rc-yrow extra"><span>里宝</span><span>{r.ura}番</span></div> : null}
        {r.aka ? <div className="rc-yrow extra"><span>赤宝牌</span><span>{r.aka}番</span></div> : null}
      </div>

      {footer}
    </div>
  );
}

export function MahjongStyle() {
  return (
    <style>{`
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@500;700;900&family=Noto+Sans+SC:wght@400;500;700&display=swap');
.rc-root{
  --felt:#0E4A37; --felt-deep:#0A382A; --felt-line:#1C5C46;
  --ivory:#F4ECD8; --ivory-2:#E7D9BC; --ivory-edge:#C8B790;
  --ink:#26333B; --ink-soft:#5b6b73;
  --paper:#FBF7EE; --paper-line:#EBE2CE;
  --red:#B5392C; --blue:#1E4E79; --green:#1E7A45; --gold:#C0902C; --gold-soft:#E7CB84;
  --sans:"Noto Sans SC","PingFang SC","Microsoft YaHei",system-ui,sans-serif;
  --serif:"Noto Serif SC","Songti SC",serif;
  font-family:var(--sans); color:var(--ink);
  background:radial-gradient(120% 100% at 50% -10%,#f6f1e6,#efe7d5); padding:18px; border-radius:14px;
}
.rc-grid{display:grid;grid-template-columns:1fr 360px;gap:18px;align-items:start;max-width:1080px;margin:0 auto}
@media(max-width:860px){.rc-grid{grid-template-columns:1fr}}

.rc-build{background:var(--paper);border:1px solid var(--paper-line);border-radius:14px;padding:18px;box-shadow:0 1px 2px rgba(40,30,10,.05)}
.rc-head{display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:14px}
.rc-eyebrow{font-size:12px;letter-spacing:.18em;color:var(--gold);font-weight:700}
.rc-title{font-family:var(--serif);font-weight:900;font-size:26px;margin:2px 0 0;color:var(--felt-deep)}
.rc-headbtns{display:flex;gap:8px}
.rc-ghost{font:inherit;font-size:13px;background:#fff;border:1px solid var(--paper-line);border-radius:8px;padding:6px 12px;cursor:pointer;color:var(--ink-soft)}
.rc-ghost:hover{border-color:var(--gold);color:var(--gold)}

.rc-zones{display:flex;flex-direction:column;gap:10px;margin-bottom:14px}
.rc-zone{background:#fff;border:1.5px solid var(--paper-line);border-radius:12px;padding:10px 12px;cursor:pointer;transition:border-color .15s}
.rc-zone.act{border-color:var(--gold);box-shadow:0 0 0 3px rgba(192,144,44,.12)}
.rc-winzone .rc-zonebody{min-height:56px;display:flex;align-items:center}
.rc-zonehead{display:flex;justify-content:space-between;align-items:center;font-size:13px;font-weight:700;color:var(--ink-soft);margin-bottom:8px}
.rc-zonebody{display:flex;flex-wrap:wrap;gap:5px;min-height:30px}
.rc-count{font-variant-numeric:tabular-nums;font-weight:800;padding:1px 8px;border-radius:20px;font-size:12px}
.rc-count.ok{color:var(--green);background:#e7f3eb}
.rc-count.bad{color:var(--red);background:#fbeae8}
.rc-hint{color:#a99e84;font-size:13px;align-self:center}

.rc-melds{gap:10px}
.rc-meldgrp{display:inline-flex;align-items:center;gap:3px;background:#faf6ec;border:1px solid var(--paper-line);border-radius:9px;padding:4px 6px 4px 4px;position:relative}
.rc-meldtag{font-size:11px;font-weight:700;color:var(--gold);writing-mode:vertical-rl;letter-spacing:.05em;margin-right:2px}
.rc-meldx,.rc-mini{cursor:pointer}
.rc-meldx{color:#c4b89a;font-weight:700;padding-left:2px}
.rc-meldx:hover{color:var(--red)}
.rc-mini{font:inherit;font-size:12px;font-weight:700;background:none;border:1px dashed var(--gold);color:var(--gold);border-radius:7px;padding:3px 9px;cursor:pointer}
.rc-mini:hover{background:#fbf2dc}
.rc-meldbuilder{margin-top:10px;padding-top:10px;border-top:1px dashed var(--paper-line)}
.rc-buildhint{font-size:12px;color:var(--ink-soft);margin:8px 0}

.rc-pickwrap{background:var(--felt);background-image:linear-gradient(0deg,var(--felt-deep),var(--felt));border-radius:12px;padding:12px;margin-bottom:14px}
.rc-picklab{color:#cfe6da;font-size:12.5px;margin-bottom:8px}.rc-picklab b{color:#fff}
.rc-indpick{background:var(--paper);border:1px solid var(--paper-line)}
.rc-indpick .rc-picklab{color:var(--ink-soft)}.rc-indpick .rc-picklab b{color:var(--ink)}
.rc-picker{display:flex;flex-direction:column;gap:6px}
.rc-prow{display:flex;gap:5px;flex-wrap:wrap}

.rc-form{display:grid;grid-template-columns:1fr 1fr;gap:12px 16px;margin-bottom:14px}
.rc-field{display:flex;flex-direction:column;gap:6px}
.rc-field>label{font-size:12px;font-weight:700;color:var(--ink-soft)}
.rc-wide{grid-column:1/-1}
.rc-chips{display:flex;flex-wrap:wrap;gap:6px}
.rc-indrow{display:flex;flex-wrap:wrap;gap:6px;align-items:center}

.rc-seg{display:inline-flex;background:#f0ead9;border-radius:9px;padding:3px;gap:2px;flex-wrap:wrap}
.rc-segbtn{font:inherit;font-size:13px;border:none;background:none;border-radius:7px;padding:6px 12px;cursor:pointer;color:var(--ink-soft);font-weight:600}
.rc-segbtn.on{background:#fff;color:var(--felt-deep);box-shadow:0 1px 2px rgba(0,0,0,.12)}
.rc-chip{font:inherit;font-size:13px;border:1px solid var(--paper-line);background:#fff;border-radius:20px;padding:6px 13px;cursor:pointer;color:var(--ink-soft);font-weight:600}
.rc-chip.on{background:var(--felt);border-color:var(--felt);color:#fff}
.rc-chip.dis{opacity:.4;cursor:not-allowed}
.rc-step{display:inline-flex;align-items:center;gap:8px}
.rc-steplab{font-size:12px;font-weight:700;color:var(--ink-soft);min-width:42px}
.rc-step button{width:30px;height:30px;border-radius:8px;border:1px solid var(--paper-line);background:#fff;font-size:17px;cursor:pointer;color:var(--ink)}
.rc-step button:disabled{opacity:.35;cursor:not-allowed}
.rc-stepval{font-variant-numeric:tabular-nums;font-weight:800;min-width:20px;text-align:center}

.rc-rule{border-top:1px solid var(--paper-line);padding-top:12px}
.rc-rulehead{width:100%;display:flex;justify-content:space-between;align-items:center;font:inherit;background:none;border:none;cursor:pointer;font-size:13px;color:var(--ink-soft);padding:0}
.rc-rulehead b{color:var(--felt-deep)}
.rc-caret{color:var(--gold);font-weight:700}
.rc-rulebody{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;align-items:center}
.rc-perpoint{font-size:12.5px;color:var(--ink-soft);display:inline-flex;align-items:center;gap:6px}
.rc-perpoint input{width:78px;font:inherit;border:1px solid var(--paper-line);border-radius:7px;padding:5px 8px}

.rc-tile{position:relative;display:inline-flex;flex-direction:column;align-items:center;justify-content:center;
  background:linear-gradient(158deg,#FBF6E7 0%,#F1E7CC 60%,#E7D9B8 100%);
  border:1px solid var(--ivory-edge);border-radius:7px;font-family:var(--serif);line-height:.95;
  box-shadow:0 1px 0 rgba(255,255,255,.8) inset,0 -2px 2px rgba(120,95,45,.18) inset,0 2px 2px rgba(20,40,30,.16);
  user-select:none;flex:0 0 auto}
.rc-tile .rc-main{font-weight:900}
.rc-tile .rc-sub{font-size:.46em;margin-top:.12em;font-weight:700;opacity:.9}
.rc-lg{width:42px;height:56px;font-size:25px}
.rc-md{width:36px;height:48px;font-size:22px}
.rc-sm{width:29px;height:39px;font-size:18px}
.rc-tile.m .rc-main,.rc-tile.m .rc-sub{color:var(--red)}
.rc-tile.p .rc-main,.rc-tile.p .rc-sub{color:var(--blue)}
.rc-tile.s .rc-main,.rc-tile.s .rc-sub{color:var(--green)}
.rc-tile.zw .rc-main{color:var(--ink)}
.rc-tile.zh .rc-main{color:var(--blue)}
.rc-tile.zf .rc-main{color:var(--green)}
.rc-tile.zc .rc-main{color:var(--red)}
.rc-tile.red5{background:linear-gradient(158deg,#FBEFE0 0%,#F4DDC8 60%,#EBCDB2 100%)}
.rc-aka{position:absolute;top:3px;right:3px;width:6px;height:6px;border-radius:50%;background:var(--red);box-shadow:0 0 0 1.5px #fff}
.rc-click{cursor:pointer;transition:transform .08s,box-shadow .08s;animation:rc-pop .14s ease}
.rc-click:hover{transform:translateY(-2px);box-shadow:0 1px 0 rgba(255,255,255,.8) inset,0 -2px 2px rgba(120,95,45,.18) inset,0 5px 8px rgba(20,40,30,.22)}
.rc-click:active{transform:translateY(0)}
.rc-dim{opacity:.42}
.rc-glow{box-shadow:0 0 0 2px var(--gold),0 2px 6px rgba(192,144,44,.4);animation:rc-pop .16s ease}
.rc-x{position:absolute;top:-6px;right:-6px;width:16px;height:16px;border-radius:50%;background:#fff;border:1px solid var(--paper-line);color:#c4b89a;font-size:11px;display:none;align-items:center;justify-content:center;font-family:var(--sans);font-weight:700}
.rc-tile.rc-click:hover .rc-x{display:flex;color:var(--red)}
@keyframes rc-pop{from{transform:scale(.7);opacity:0}to{transform:scale(1);opacity:1}}

.rc-plaque-wrap{position:sticky;top:18px}
.rc-plaque{background:linear-gradient(168deg,var(--felt) 0%,var(--felt-deep) 100%);border-radius:16px;padding:20px;color:#eaf3ee;
  box-shadow:inset 0 0 0 1px rgba(255,255,255,.06),inset 0 1px 0 rgba(255,255,255,.08),0 10px 30px rgba(10,40,28,.28);position:relative;overflow:hidden}
.rc-plaque::before{content:"";position:absolute;inset:0;background:repeating-linear-gradient(135deg,rgba(255,255,255,.02) 0 6px,transparent 6px 12px);pointer-events:none}
.rc-plaque.empty,.rc-plaque.noyaku{text-align:center;padding:46px 22px}
.rc-handstrip{display:flex;flex-wrap:wrap;gap:3px;justify-content:center;margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid var(--felt-line)}
.rc-scoreband{display:flex;align-items:center;justify-content:space-between;gap:10px}
.rc-scoremain{font-family:var(--serif);display:flex;align-items:baseline;gap:3px;color:#fff}
.rc-num{font-size:46px;font-weight:900;line-height:1}
.rc-fu{font-size:34px;margin-left:8px}
.rc-unit{font-size:16px;opacity:.85;margin-right:2px}
.rc-yakuman{font-family:var(--serif);font-size:34px;font-weight:900;color:var(--gold-soft)}
.rc-seal{font-family:var(--serif);font-weight:900;font-size:15px;color:#fff;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.2);border-radius:9px;padding:6px 10px;writing-mode:vertical-rl;letter-spacing:.1em}
.rc-seal.gold{background:radial-gradient(120% 120% at 30% 20%,#f3d98b,#c0902c);color:#3a2606;border-color:#e7cb84;box-shadow:0 2px 8px rgba(192,144,44,.5)}
.rc-seal.ghost,.rc-seal.grey{writing-mode:horizontal-tb;display:inline-block;width:54px;height:54px;line-height:42px;text-align:center;font-size:24px;border-radius:50%;margin:0 auto 14px;padding:6px}
.rc-seal.grey{color:#b9cabf}
.rc-gain{margin-top:14px;display:flex;align-items:baseline;gap:8px}
.rc-gainnum{font-family:var(--serif);font-size:36px;font-weight:900;color:#fff;font-variant-numeric:tabular-nums}
.rc-gainunit{opacity:.8}
.rc-money{margin-left:auto;color:var(--gold-soft);font-weight:700}
.rc-payline{font-size:13px;color:#bcd6c9;margin-top:4px}
.rc-yakulist{margin-top:16px;border-top:1px solid var(--felt-line);padding-top:12px;display:flex;flex-direction:column;gap:7px}
.rc-yrow{display:flex;justify-content:space-between;font-size:14px;color:#dcebe2}
.rc-yrow span:last-child{font-variant-numeric:tabular-nums;color:#fff;font-weight:600}
.rc-yrow.ym span{color:var(--gold-soft);font-weight:800}
.rc-yrow.extra span{color:#9fc0b0}
.rc-record{margin-top:18px;width:100%;font:inherit;font-weight:800;font-size:15px;background:linear-gradient(180deg,#f3d98b,#c0902c);color:#3a2606;border:none;border-radius:11px;padding:13px;cursor:pointer;box-shadow:0 3px 10px rgba(192,144,44,.4)}
.rc-record:hover{filter:brightness(1.05)}
.rc-record:disabled{opacity:.5;cursor:not-allowed;filter:grayscale(.3)}
.rc-emptybig{font-family:var(--serif);font-size:21px;font-weight:700;color:#fff;margin:0 0 6px}
.rc-emptysub{font-size:13px;color:#a9c6ba;margin:0;line-height:1.6}
.rc-tally{display:flex;gap:10px;justify-content:center;margin-top:14px;font-size:13px;color:var(--gold-soft)}
.rc-tally span{background:rgba(255,255,255,.08);padding:4px 10px;border-radius:20px}

.rc-toast{position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#26333B;color:#fff;font-size:13px;padding:9px 16px;border-radius:10px;box-shadow:0 6px 20px rgba(0,0,0,.25);z-index:50;animation:rc-pop .14s ease}
@media(prefers-reduced-motion:reduce){.rc-click,.rc-glow,.rc-toast{animation:none}.rc-click{transition:none}}
`}</style>
  );
}

/** 战绩页（history / session / round）共用的列表·表格·记分牌样式。与 .rc-root 令牌配合使用。 */
export function RecordsStyle() {
  return (
    <style>{`
.rc-wrap{max-width:880px;margin:0 auto}
.rc-bar{display:flex;align-items:center;gap:10px;margin-bottom:16px}
.rc-bar .rc-spacer{flex:1}
.rc-back{font:inherit;font-size:13px;background:#fff;border:1px solid var(--paper-line);border-radius:8px;padding:6px 12px;cursor:pointer;color:var(--ink-soft)}
.rc-back:hover{border-color:var(--gold);color:var(--gold)}
.rc-btn{font:inherit;font-size:13px;font-weight:700;border:none;border-radius:9px;padding:8px 16px;cursor:pointer}
.rc-btn.primary{background:linear-gradient(180deg,#13654a,#0b4030);color:#fff}
.rc-btn.gold{background:linear-gradient(180deg,#f3d98b,#c0902c);color:#3a2606}
.rc-btn.ghost{background:#fff;border:1px solid var(--paper-line);color:var(--ink-soft)}
.rc-btn:disabled{opacity:.5;cursor:not-allowed}
.rc-btn.danger{background:#fff;border:1px solid #e7c9c4;color:var(--red)}

.rc-h1{font-family:var(--serif);font-weight:900;font-size:24px;margin:0;color:var(--felt-deep)}
.rc-sub2{font-size:13px;color:var(--ink-soft);margin:2px 0 0}
.rc-panel{background:var(--paper);border:1px solid var(--paper-line);border-radius:14px;padding:16px;margin-bottom:14px;box-shadow:0 1px 2px rgba(40,30,10,.05)}
.rc-paneltitle{font-size:13px;font-weight:800;color:var(--ink-soft);margin:0 0 10px}

.rc-new{display:grid;grid-template-columns:repeat(2,1fr);gap:10px 14px}
.rc-seatrow{display:flex;align-items:center;gap:8px}
.rc-seatbadge{width:26px;height:26px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-family:var(--serif);font-weight:900;font-size:14px;color:#fff;background:var(--felt);flex:0 0 auto}
.rc-input{flex:1;font:inherit;font-size:14px;border:1px solid var(--paper-line);border-radius:8px;padding:8px 10px;background:#fff;color:var(--ink)}
.rc-input:focus{outline:none;border-color:var(--gold)}
.rc-numin{width:96px}
.rc-newfoot{grid-column:1/-1;display:flex;align-items:center;gap:12px;margin-top:4px}

.rc-cards{display:flex;flex-direction:column;gap:10px}
.rc-scard{display:flex;align-items:center;gap:12px;background:var(--paper);border:1px solid var(--paper-line);border-radius:12px;padding:12px 14px;cursor:pointer;transition:border-color .15s,box-shadow .15s}
.rc-scard:hover{border-color:var(--gold);box-shadow:0 2px 10px rgba(192,144,44,.12)}
.rc-scard .rc-scol{flex:1;min-width:0}
.rc-snames{font-weight:700;color:var(--ink);font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rc-smeta{font-size:12px;color:var(--ink-soft);margin-top:3px;font-variant-numeric:tabular-nums}
.rc-pill{font-size:11px;font-weight:800;padding:3px 9px;border-radius:20px;flex:0 0 auto}
.rc-pill.on{background:#e7f3eb;color:var(--green)}
.rc-pill.off{background:#f0ead9;color:var(--ink-soft)}
.rc-empty{text-align:center;color:var(--ink-soft);padding:40px 16px;font-size:14px}
.rc-loading{text-align:center;color:var(--ink-soft);padding:30px;font-size:14px}
.rc-err{background:#fbeae8;border:1px solid #e7c9c4;color:var(--red);border-radius:10px;padding:10px 12px;font-size:13px;margin-bottom:12px}

.rc-stand{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.rc-standcell{background:#fff;border:1px solid var(--paper-line);border-radius:10px;padding:10px;text-align:center}
.rc-standcell.rank1{border-color:var(--gold);box-shadow:0 0 0 2px rgba(192,144,44,.18)}
.rc-standseat{font-size:12px;color:var(--ink-soft);font-weight:700}
.rc-standname{font-size:13px;font-weight:700;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rc-standscore{font-family:var(--serif);font-size:22px;font-weight:900;color:var(--felt-deep);font-variant-numeric:tabular-nums;margin-top:2px}
.rc-standrank{font-size:11px;color:var(--gold);font-weight:800}

.rc-table{width:100%;border-collapse:collapse;font-size:13px}
.rc-table th{text-align:left;font-size:11px;color:var(--ink-soft);font-weight:700;padding:6px 8px;border-bottom:1px solid var(--paper-line)}
.rc-table td{padding:8px;border-bottom:1px solid var(--paper-line);font-variant-numeric:tabular-nums}
.rc-table tr.click{cursor:pointer}
.rc-table tr.click:hover td{background:#faf6ec}
.rc-delta{font-weight:700}.rc-delta.pos{color:var(--green)}.rc-delta.neg{color:var(--red)}.rc-delta.zero{color:#b6ad97}
.rc-win{color:var(--felt-deep);font-weight:700}.rc-draw{color:var(--ink-soft)}
.rc-rowdel{background:none;border:none;color:#c4b89a;cursor:pointer;font-size:15px;padding:0 4px}
.rc-rowdel:hover{color:var(--red)}
.rc-tenpai{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:6px}

.rc-meta{display:flex;flex-wrap:wrap;gap:8px 18px;font-size:13px;color:var(--ink-soft);margin-bottom:14px}
.rc-meta b{color:var(--ink)}
`}</style>
  );
}
