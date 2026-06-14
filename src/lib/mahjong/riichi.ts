// =============================================================================
// 日麻 / 雀魂 计分引擎 —— 纯函数、确定性、可单测、可离线
// -----------------------------------------------------------------------------
// 牌编码(字符串):
//   "1m".."9m" 万 / "1p".."9p" 筒 / "1s".."9s" 条 / "1z".."7z" 字
//   字牌: 1z=东 2z=南 3z=西 4z=北 5z=白 6z=發 7z=中
//   赤宝牌(红5)用 "0m"/"0p"/"0s" 表示(等价于 5,计 1 个赤)
// -----------------------------------------------------------------------------
// 设计原则: 这一层绝不接触 AI。识别出的牌经人工确认后,由本引擎确定性算分。
// =============================================================================

export type Wind = 'E' | 'S' | 'W' | 'N';
const WIND_INT: Record<Wind, number> = { E: 27, S: 28, W: 29, N: 30 };
const WIND_NAME: Record<number, string> = { 27: '东', 28: '南', 29: '西', 30: '北' };
const DRAGON_NAME: Record<number, string> = { 31: '白', 32: '發', 33: '中' };

export type MeldKind = 'chi' | 'pon' | 'kan';
export interface Meld {
  kind: MeldKind;
  tiles: string[];      // chi/pon: 3 张;kan: 4 张
  concealed?: boolean;  // 仅 kan 用: true=暗杠 / false=明杠。chi、pon 一律算副露
}

export interface RuleConfig {
  kuitan?: boolean;        // 食断(开放断幺九)是否允许。默认 true
  kiriageMangan?: boolean; // 切上满贯(30符4番 / 60符3番 进位满贯)。默认 false
  doubleWindFu?: boolean;  // 连风雀头是否 +4 符。默认 false(即 +2)
  kazoeYakuman?: boolean;  // 累计役满(≥13番算役满)。默认 true
  doubleYakuman?: boolean; // 是否承认双倍役满(国士13面 / 四暗刻单骑 / 纯正九莲 / 大四喜)。默认 true
  perPoint?: number;       // 点数 → 钱 倍率。如 0.001 表示 1000 点 = 1 元
}

export interface CalcInput {
  concealedHand: string[];   // 手里暗的牌,不含和牌张
  melds?: Meld[];            // 副露 / 暗杠
  winTile: string;           // 和牌张(第 14 张)
  winType: 'ron' | 'tsumo';
  seatWind: Wind;            // 自风(门风)
  roundWind: Wind;           // 场风
  riichi?: boolean;
  doubleRiichi?: boolean;
  ippatsu?: boolean;
  haitei?: boolean;          // 海底摸月(自摸最后一张)
  houtei?: boolean;          // 河底捞鱼(荣和最后一张)
  rinshan?: boolean;         // 岭上开花(杠后自摸)
  chankan?: boolean;         // 抢杠
  doraIndicators?: string[]; // 宝牌指示牌
  uraIndicators?: string[];  // 里宝牌指示牌(仅立直计入)
  honba?: number;            // 本场数
  riichiSticks?: number;     // 场上立直棒数(和牌者收取)
}

export interface YakuHit { name: string; han: number }
export interface CalcResult {
  agari: boolean;                  // 是否成立(有役)
  error?: string;
  yaku: YakuHit[];                 // 普通役(役满时为空)
  yakuman: { name: string; times: number }[];
  han: number;                     // 总番(含宝牌;役满时为 0)
  fu: number;                      // 符(役满时为 0)
  dora: number; ura: number; aka: number;
  limitName?: string;              // 满贯/跳满/倍满/三倍满/役满
  base: number;                    // 基本点
  pointsRon?: number;              // 荣和: 放铳者支付(含本场)
  pointsTsumo?: { dealer: number; nonDealer: number }; // 自摸: 各家支付(含本场)
  winnerGain: number;              // 和牌者净收(含本场 + 立直棒)
  money?: number;                  // winnerGain × perPoint
}

// ---------- 牌 <-> 整数 ----------
// 0..8 = 1m..9m, 9..17 = 1p..9p, 18..26 = 1s..9s, 27..33 = 1z..7z
function tileToInt(t: string): number {
  const r = t[0], s = t[1];
  const rank = r === '0' ? 5 : parseInt(r, 10);
  if (s === 'm') return rank - 1;
  if (s === 'p') return 9 + rank - 1;
  if (s === 's') return 18 + rank - 1;
  if (s === 'z') return 27 + rank - 1;
  throw new Error('非法牌: ' + t);
}
function intToTile(i: number): string {
  if (i < 9) return (i + 1) + 'm';
  if (i < 18) return (i - 9 + 1) + 'p';
  if (i < 27) return (i - 18 + 1) + 's';
  return (i - 27 + 1) + 'z';
}
const isHonor = (i: number) => i >= 27;
const suitOf = (i: number) => (i < 9 ? 0 : i < 18 ? 1 : i < 27 ? 2 : 3); // 0m 1p 2s 3z
const isTerminal = (i: number) => i < 27 && (i % 9 === 0 || i % 9 === 8);
const isYaochuu = (i: number) => isHonor(i) || isTerminal(i);
const DRAGONS = new Set([31, 32, 33]);
const WINDS = new Set([27, 28, 29, 30]);
const GREEN = new Set([19, 20, 21, 23, 25, 32]); // 2s3s4s6s8s 發
function nextDora(i: number): number {
  if (i < 27) { const base = Math.floor(i / 9) * 9, rank = i % 9; return base + (rank === 8 ? 0 : rank + 1); }
  if (i <= 30) return i === 30 ? 27 : i + 1; // 风牌循环
  return i === 33 ? 31 : i + 1;              // 三元牌循环
}

// ---------- 拆解用的"组" ----------
interface Grp { kind: 'seq' | 'trip' | 'pair'; start: number; open: boolean; kan: boolean }
interface StdDecomp { melds: Grp[]; pairStart: number }

// 把一组已知可完整拆解的牌(无雀头)拆成面子。counts: 长度 34 的计数。
function parseMelds(counts: number[]): Grp[][] {
  let i = 0;
  while (i < 34 && counts[i] === 0) i++;
  if (i === 34) return [[]];
  const res: Grp[][] = [];
  if (counts[i] >= 3) {
    counts[i] -= 3;
    for (const sub of parseMelds(counts)) res.push([{ kind: 'trip', start: i, open: false, kan: false }, ...sub]);
    counts[i] += 3;
  }
  if (i < 27 && i % 9 <= 6 && counts[i + 1] > 0 && counts[i + 2] > 0) {
    counts[i]--; counts[i + 1]--; counts[i + 2]--;
    for (const sub of parseMelds(counts)) res.push([{ kind: 'seq', start: i, open: false, kan: false }, ...sub]);
    counts[i]++; counts[i + 1]++; counts[i + 2]++;
  }
  return res;
}

function decomposeStandard(counts: number[]): StdDecomp[] {
  const out: StdDecomp[] = [];
  for (let i = 0; i < 34; i++) {
    if (counts[i] >= 2) {
      counts[i] -= 2;
      for (const melds of parseMelds(counts.slice())) out.push({ melds, pairStart: i });
      counts[i] += 2;
    }
  }
  return out;
}

function isChiitoitsu(counts: number[]): boolean {
  let pairs = 0;
  for (let i = 0; i < 34; i++) {
    if (counts[i] === 0) continue;
    if (counts[i] === 2) pairs++; else return false;
  }
  return pairs === 7;
}

const KOKUSHI = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
function isKokushi(counts: number[]): boolean {
  let total = 0;
  for (let i = 0; i < 34; i++) {
    if (counts[i] > 0 && !KOKUSHI.includes(i)) return false;
    total += counts[i];
  }
  if (total !== 14) return false;
  return KOKUSHI.every(k => counts[k] >= 1);
}

// ---------- 役判定(标准形) ----------
type Wait = 'ryanmen' | 'kanchan' | 'penchan' | 'shanpon' | 'tanki';
interface Ctx {
  roundWind: number; seatWind: number;
  isMenzen: boolean; isRon: boolean; isTsumo: boolean;
  riichi: boolean; doubleRiichi: boolean; ippatsu: boolean;
  haitei: boolean; houtei: boolean; rinshan: boolean; chankan: boolean;
  config: RuleConfig;
}

function analyzeStandard(melds: Grp[], pairStart: number, wait: Wait, ctx: Ctx) {
  const yaku: YakuHit[] = [];
  const yakuman: { name: string; times: number }[] = [];
  const seqs = melds.filter(m => m.kind === 'seq');
  const trips = melds.filter(m => m.kind === 'trip');
  const allStarts = [...melds.map(m => m.start), pairStart];
  const allTiles: number[] = [];
  for (const m of melds) {
    if (m.kind === 'seq') allTiles.push(m.start, m.start + 1, m.start + 2);
    else allTiles.push(m.start, m.start, m.start);
  }
  allTiles.push(pairStart, pairStart);
  const isYakuhaiPair = DRAGONS.has(pairStart) || pairStart === ctx.roundWind || pairStart === ctx.seatWind;

  // ---- 役满 ----
  const dragonTrips = trips.filter(t => DRAGONS.has(t.start));
  const windTrips = trips.filter(t => WINDS.has(t.start));
  const ankouCount = trips.filter(t => !t.open).length;
  if (dragonTrips.length === 3) yakuman.push({ name: '大三元', times: 1 });
  if (windTrips.length === 4) yakuman.push({ name: '大四喜', times: ctx.config.doubleYakuman !== false ? 2 : 1 });
  else if (windTrips.length === 3 && WINDS.has(pairStart)) yakuman.push({ name: '小四喜', times: 1 });
  if (allStarts.every(s => isHonor(s))) yakuman.push({ name: '字一色', times: 1 });
  if (allTiles.every(t => isTerminal(t))) yakuman.push({ name: '清老头', times: 1 });
  if (allTiles.every(t => GREEN.has(t))) yakuman.push({ name: '绿一色', times: 1 });
  if (melds.filter(m => m.kan).length === 4) yakuman.push({ name: '四杠子', times: 1 });
  if (ankouCount === 4) {
    const dbl = wait === 'tanki' && ctx.config.doubleYakuman !== false;
    yakuman.push({ name: dbl ? '四暗刻单骑' : '四暗刻', times: dbl ? 2 : 1 });
  }
  if (yakuman.length > 0) return { yaku, yakuman, isPinfu: false };

  // ---- 立直系 / 状况役 ----
  if (ctx.doubleRiichi) yaku.push({ name: '两立直', han: 2 });
  else if (ctx.riichi) yaku.push({ name: '立直', han: 1 });
  if (ctx.ippatsu && (ctx.riichi || ctx.doubleRiichi)) yaku.push({ name: '一发', han: 1 });
  if (ctx.isMenzen && ctx.isTsumo) yaku.push({ name: '门前清自摸', han: 1 });
  if (ctx.haitei) yaku.push({ name: '海底摸月', han: 1 });
  if (ctx.houtei) yaku.push({ name: '河底捞鱼', han: 1 });
  if (ctx.rinshan) yaku.push({ name: '岭上开花', han: 1 });
  if (ctx.chankan) yaku.push({ name: '抢杠', han: 1 });

  // ---- 平和 ----
  const isPinfu = ctx.isMenzen && seqs.length === 4 && !isYakuhaiPair && wait === 'ryanmen';
  if (isPinfu) yaku.push({ name: '平和', han: 1 });

  // ---- 断幺九 ----
  if (allTiles.every(t => !isYaochuu(t))) {
    if (ctx.isMenzen || ctx.config.kuitan !== false) yaku.push({ name: '断幺九', han: 1 });
  }

  // ---- 役牌 ----
  for (const t of trips) {
    if (DRAGONS.has(t.start)) yaku.push({ name: '役牌 ' + DRAGON_NAME[t.start], han: 1 });
    if (t.start === ctx.roundWind) yaku.push({ name: '场风 ' + WIND_NAME[t.start], han: 1 });
    if (t.start === ctx.seatWind) yaku.push({ name: '自风 ' + WIND_NAME[t.start], han: 1 });
  }
  // 小三元
  if (dragonTrips.length === 2 && DRAGONS.has(pairStart)) yaku.push({ name: '小三元', han: 2 });

  // ---- 一杯口 / 二杯口(门前) ----
  if (ctx.isMenzen) {
    const seqCount = new Map<number, number>();
    for (const s of seqs) seqCount.set(s.start, (seqCount.get(s.start) || 0) + 1);
    let pairsOfSeq = 0;
    for (const c of seqCount.values()) pairsOfSeq += Math.floor(c / 2);
    if (pairsOfSeq >= 2) yaku.push({ name: '二杯口', han: 3 });
    else if (pairsOfSeq === 1) yaku.push({ name: '一杯口', han: 1 });
  }

  // ---- 三色同顺 / 三色同刻 ----
  const seqStartSet = new Set(seqs.map(s => s.start));
  for (let r = 0; r <= 6; r++) {
    if (seqStartSet.has(r) && seqStartSet.has(9 + r) && seqStartSet.has(18 + r)) {
      yaku.push({ name: '三色同顺', han: ctx.isMenzen ? 2 : 1 }); break;
    }
  }
  const tripStartSet = new Set(trips.map(t => t.start));
  for (let r = 0; r <= 8; r++) {
    if (tripStartSet.has(r) && tripStartSet.has(9 + r) && tripStartSet.has(18 + r)) {
      yaku.push({ name: '三色同刻', han: 2 }); break;
    }
  }

  // ---- 一气通贯 ----
  for (const base of [0, 9, 18]) {
    if (seqStartSet.has(base) && seqStartSet.has(base + 3) && seqStartSet.has(base + 6)) {
      yaku.push({ name: '一气通贯', han: ctx.isMenzen ? 2 : 1 }); break;
    }
  }

  // ---- 对对和 / 三暗刻 / 三杠子 ----
  if (trips.length === 4) yaku.push({ name: '对对和', han: 2 });
  if (ankouCount === 3) yaku.push({ name: '三暗刻', han: 2 });
  if (melds.filter(m => m.kan).length === 3) yaku.push({ name: '三杠子', han: 2 });

  // ---- 全带 / 纯全带 / 混老头 ----
  const groupHasYaochuu = (g: Grp) => g.kind === 'seq'
    ? (g.start % 9 === 0 || g.start % 9 === 6)
    : isYaochuu(g.start);
  const groups: Grp[] = [...melds, { kind: 'pair', start: pairStart, open: false, kan: false }];
  const allGroupsYaochuu = groups.every(groupHasYaochuu);
  if (allTiles.every(t => isYaochuu(t))) {
    yaku.push({ name: '混老头', han: 2 }); // 全是幺九牌(配合对对和/七对)
  } else if (allGroupsYaochuu && seqs.length > 0) {
    const hasHonor = allTiles.some(t => isHonor(t));
    yaku.push(hasHonor
      ? { name: '混全带幺九', han: ctx.isMenzen ? 2 : 1 }
      : { name: '纯全带幺九', han: ctx.isMenzen ? 3 : 2 });
  }

  // ---- 混一色 / 清一色 ----
  const suits = new Set(allTiles.filter(t => !isHonor(t)).map(suitOf));
  const hasHonorTile = allTiles.some(isHonor);
  if (suits.size === 1) {
    yaku.push(hasHonorTile
      ? { name: '混一色', han: ctx.isMenzen ? 3 : 2 }
      : { name: '清一色', han: ctx.isMenzen ? 6 : 5 });
  }

  return { yaku, yakuman, isPinfu };
}

// ---------- 符计算 ----------
function computeFu(melds: Grp[], pairStart: number, wait: Wait, ctx: Ctx, isPinfu: boolean): number {
  if (isPinfu) return ctx.isRon ? 30 : 20; // 门前平和: 荣 30 / 自摸 20
  let fu = 20;
  if (ctx.isMenzen && ctx.isRon) fu += 10; // 门前清荣和
  if (ctx.isTsumo) fu += 2;                // 自摸符
  // 雀头符
  if (DRAGONS.has(pairStart)) fu += 2;
  else {
    let m = 0;
    if (pairStart === ctx.roundWind) m++;
    if (pairStart === ctx.seatWind) m++;
    if (m >= 1) fu += 2;
    if (m === 2 && ctx.config.doubleWindFu) fu += 2;
  }
  // 面子符
  for (const g of melds) {
    if (g.kind === 'seq') continue;
    const yh = isYaochuu(g.start);
    let base: number;
    if (g.kan) { base = yh ? 16 : 8; if (!g.open) base *= 2; }      // 明杠 / 暗杠
    else { base = yh ? 4 : 2; if (!g.open) base *= 2; }            // 明刻 / 暗刻
    fu += base;
  }
  // 听牌符
  if (wait === 'kanchan' || wait === 'penchan' || wait === 'tanki') fu += 2;
  // 食い平和形(开放门, 全顺, 两面荣和, 凑出 20 符)进位 30
  if (fu === 20) fu = 30;
  return Math.ceil(fu / 10) * 10;
}

// ---------- 点数 ----------
function ceil100(x: number) { return Math.ceil(x / 100) * 100; }
function computeBaseAndLimit(han: number, fu: number, yakumanTimes: number, cfg: RuleConfig) {
  if (yakumanTimes > 0) return { base: 8000 * yakumanTimes, limit: '役满' + (yakumanTimes > 1 ? '×' + yakumanTimes : '') };
  const kazoe = cfg.kazoeYakuman !== false;
  if (han >= 13) return { base: kazoe ? 8000 : 6000, limit: kazoe ? '累计役满' : '三倍满' };
  if (han >= 11) return { base: 6000, limit: '三倍满' };
  if (han >= 8) return { base: 4000, limit: '倍满' };
  if (han >= 6) return { base: 3000, limit: '跳满' };
  if (han >= 5) return { base: 2000, limit: '满贯' };
  let base = fu * Math.pow(2, 2 + han);
  if (base >= 2000) return { base: 2000, limit: '满贯' };
  if (cfg.kiriageMangan && ((han === 4 && fu === 30) || (han === 3 && fu === 60))) return { base: 2000, limit: '满贯(切上)' };
  return { base, limit: undefined as string | undefined };
}

// ---------- 主入口 ----------
export function calculate(input: CalcInput, config: RuleConfig = {}): CalcResult {
  const cfg = config;
  const melds = input.melds || [];
  const isMenzen = melds.every(m => m.kind === 'kan' && m.concealed === true);
  const winInt = tileToInt(input.winTile);

  // 全部牌(标准化整数,用于宝牌/赤统计)
  const rawAll = [...input.concealedHand, input.winTile, ...melds.flatMap(m => m.tiles)];
  const allInts = rawAll.map(tileToInt);
  const countAll = (target: number) => allInts.filter(i => i === target).length;
  const dora = (input.doraIndicators || []).reduce((s, ind) => s + countAll(nextDora(tileToInt(ind))), 0);
  const riichiAny = !!(input.riichi || input.doubleRiichi);
  const ura = riichiAny ? (input.uraIndicators || []).reduce((s, ind) => s + countAll(nextDora(tileToInt(ind))), 0) : 0;
  const aka = rawAll.filter(t => t[0] === '0').length;

  const ctx: Ctx = {
    roundWind: WIND_INT[input.roundWind], seatWind: WIND_INT[input.seatWind],
    isMenzen, isRon: input.winType === 'ron', isTsumo: input.winType === 'tsumo',
    riichi: !!input.riichi, doubleRiichi: !!input.doubleRiichi, ippatsu: !!input.ippatsu,
    haitei: !!input.haitei, houtei: !!input.houtei, rinshan: !!input.rinshan, chankan: !!input.chankan,
    config: cfg,
  };

  // 副露 → 组(用于标准形拼装)
  const calledGrps: Grp[] = melds.map(m => {
    const t0 = tileToInt(m.tiles[0]);
    if (m.kind === 'chi') {
      const sorted = m.tiles.map(tileToInt).sort((a, b) => a - b);
      return { kind: 'seq', start: sorted[0], open: true, kan: false };
    }
    if (m.kind === 'pon') return { kind: 'trip', start: t0, open: true, kan: false };
    return { kind: 'trip', start: t0, open: !m.concealed, kan: true }; // kan
  });

  // 暗的牌 + 和牌张 的计数
  const concealedInts = [...input.concealedHand, input.winTile].map(tileToInt);
  const counts = new Array(34).fill(0);
  for (const i of concealedInts) counts[i]++;

  type Cand = { result: ReturnType<typeof scoreOne> };
  const results: ReturnType<typeof scoreOne>[] = [];

  // --- 国士无双 ---
  if (melds.length === 0 && isKokushi(counts)) {
    const before = counts.slice(); before[winInt]--;
    const thirteenWait = KOKUSHI.every(k => before[k] === 1); // 十三面
    const dbl = thirteenWait && cfg.doubleYakuman !== false;
    results.push(scoreOne([], { name: dbl ? '国士无双十三面' : '国士无双', times: dbl ? 2 : 1 }, 0, 0, input, cfg, ctx, '役满'));
  }

  // --- 七对子 ---
  if (melds.length === 0 && isChiitoitsu(counts)) {
    const yaku: YakuHit[] = [{ name: '七对子', han: 2 }];
    if (ctx.doubleRiichi) yaku.push({ name: '两立直', han: 2 }); else if (ctx.riichi) yaku.push({ name: '立直', han: 1 });
    if (ctx.ippatsu && riichiAny) yaku.push({ name: '一发', han: 1 });
    if (ctx.isTsumo) yaku.push({ name: '门前清自摸', han: 1 });
    if (ctx.haitei) yaku.push({ name: '海底摸月', han: 1 });
    if (ctx.houtei) yaku.push({ name: '河底捞鱼', han: 1 });
    const pairTiles = concealedInts.slice();
    if (pairTiles.every(t => !isYaochuu(t)) && (isMenzen)) yaku.push({ name: '断幺九', han: 1 });
    const suits = new Set(pairTiles.filter(t => !isHonor(t)).map(suitOf));
    const hasHonorTile = pairTiles.some(isHonor);
    if (pairTiles.every(t => isYaochuu(t))) yaku.push({ name: '混老头', han: 2 });
    if (suits.size === 1) yaku.push(hasHonorTile ? { name: '混一色', han: 3 } : { name: '清一色', han: 6 });
    const han = yaku.reduce((s, y) => s + y.han, 0) + dora + ura + aka;
    results.push(finalize(yaku, [], han, 25, dora, ura, aka, input, cfg, ctx));
  }

  // --- 九莲宝灯 / 纯正九莲 ---
  if (melds.length === 0) {
    const s0 = suitOf(concealedInts[0]);
    if (s0 !== 3 && concealedInts.every(i => suitOf(i) === s0)) {
      const base = s0 * 9;
      const rankCounts = new Array(9).fill(0);
      for (const i of concealedInts) rankCounts[i - base]++;
      const pat = [3, 1, 1, 1, 1, 1, 1, 1, 3];
      if (rankCounts.every((c, k) => c >= pat[k]) && rankCounts.reduce((a, b) => a + b, 0) === 14) {
        const before = rankCounts.slice(); before[winInt - base]--;
        const junsei = before.every((c, k) => c === pat[k]) && cfg.doubleYakuman !== false;
        results.push(finalizeYakuman(
          [{ name: junsei ? '纯正九莲宝灯' : '九莲宝灯', times: junsei ? 2 : 1 }],
          junsei ? 2 : 1, input, cfg, ctx));
      }
    }
  }

  // --- 标准形(4 面子 + 雀头) ---
  for (const dec of decomposeStandard(counts)) {
    // 找出和牌张所在的组,逐种 wait 解释生成候选
    const cands: { winGroupIdx: number | 'pair'; wait: Wait; markRonOpen: boolean }[] = [];
    dec.melds.forEach((g, idx) => {
      if (g.kind === 'trip' && g.start === winInt) cands.push({ winGroupIdx: idx, wait: 'shanpon', markRonOpen: ctx.isRon });
      if (g.kind === 'seq' && suitOf(g.start) === suitOf(winInt) && winInt >= g.start && winInt <= g.start + 2) {
        let wait: Wait;
        if (winInt === g.start + 1) wait = 'kanchan';
        else if ((g.start % 9 === 0 && winInt === g.start + 2) || (g.start % 9 === 6 && winInt === g.start)) wait = 'penchan';
        else wait = 'ryanmen';
        cands.push({ winGroupIdx: idx, wait, markRonOpen: false });
      }
    });
    if (dec.pairStart === winInt) cands.push({ winGroupIdx: 'pair', wait: 'tanki', markRonOpen: false });

    for (const c of cands) {
      const allMelds: Grp[] = [...calledGrps, ...dec.melds.map(g => ({ ...g }))];
      if (typeof c.winGroupIdx === 'number' && c.markRonOpen) {
        allMelds[calledGrps.length + c.winGroupIdx].open = true; // 荣和完成的刻子算明刻
      }
      const { yaku, yakuman, isPinfu } = analyzeStandard(allMelds, dec.pairStart, c.wait, ctx);
      if (yakuman.length > 0) {
        const times = yakuman.reduce((s, y) => s + y.times, 0);
        results.push(finalizeYakuman(yakuman, times, input, cfg, ctx));
        continue;
      }
      if (yaku.length === 0) continue; // 无役不能和
      const fu = computeFu(allMelds, dec.pairStart, c.wait, ctx, isPinfu);
      const han = yaku.reduce((s, y) => s + y.han, 0) + dora + ura + aka;
      results.push(finalize(yaku, [], han, fu, dora, ura, aka, input, cfg, ctx));
    }
  }

  if (results.length === 0) {
    return { agari: false, error: '无役 / 牌型不成立', yaku: [], yakuman: [], han: 0, fu: 0, dora, ura, aka, base: 0, winnerGain: 0 };
  }
  // 取最高:先役满,再番,再符
  results.sort((a, b) => {
    const ay = a.yakuman.length, by = b.yakuman.length;
    if (ay !== by) return by - ay;
    if (a.base !== b.base) return b.base - a.base;
    if (a.han !== b.han) return b.han - a.han;
    return b.fu - a.fu;
  });
  return results[0];
}

// 役满候选的临时打分(标准形里调用)
function scoreOne(_m: Grp[], yakuman: { name: string; times: number }, _f: number, _h: number,
  input: CalcInput, cfg: RuleConfig, ctx: Ctx, _limit: string): CalcResult {
  return finalizeYakuman([yakuman], yakuman.times, input, cfg, ctx);
}

function distribute(base: number, isDealer: boolean, isTsumo: boolean, honba: number, sticks: number) {
  let pointsRon: number | undefined, pointsTsumo: { dealer: number; nonDealer: number } | undefined, winnerGain = 0;
  if (isTsumo) {
    if (isDealer) {
      const each = ceil100(base * 2) + 100 * honba;
      pointsTsumo = { dealer: 0, nonDealer: each };
      winnerGain = each * 3;
    } else {
      const d = ceil100(base * 2) + 100 * honba;
      const nd = ceil100(base * 1) + 100 * honba;
      pointsTsumo = { dealer: d, nonDealer: nd };
      winnerGain = d + nd * 2;
    }
  } else {
    const amt = ceil100(base * (isDealer ? 6 : 4)) + 300 * honba;
    pointsRon = amt;
    winnerGain = amt;
  }
  winnerGain += 1000 * sticks;
  return { pointsRon, pointsTsumo, winnerGain };
}

function finalize(yaku: YakuHit[], yakuman: { name: string; times: number }[], han: number, fu: number,
  dora: number, ura: number, aka: number, input: CalcInput, cfg: RuleConfig, ctx: Ctx): CalcResult {
  const isDealer = input.seatWind === 'E';
  const { base, limit } = computeBaseAndLimit(han, fu, 0, cfg);
  const dist = distribute(base, isDealer, ctx.isTsumo, input.honba || 0, input.riichiSticks || 0);
  return {
    agari: true, yaku, yakuman, han, fu, dora, ura, aka, limitName: limit, base,
    ...dist, money: cfg.perPoint ? dist.winnerGain * cfg.perPoint : undefined,
  };
}

function finalizeYakuman(yakuman: { name: string; times: number }[], times: number,
  input: CalcInput, cfg: RuleConfig, ctx: Ctx): CalcResult {
  const isDealer = input.seatWind === 'E';
  const { base, limit } = computeBaseAndLimit(0, 0, times, cfg);
  const dist = distribute(base, isDealer, ctx.isTsumo, input.honba || 0, input.riichiSticks || 0);
  return {
    agari: true, yaku: [], yakuman, han: 0, fu: 0, dora: 0, ura: 0, aka: 0, limitName: limit, base,
    ...dist, money: cfg.perPoint ? dist.winnerGain * cfg.perPoint : undefined,
  };
}
