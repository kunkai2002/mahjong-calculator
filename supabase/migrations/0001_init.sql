-- =============================================================================
-- 0001_init.sql —— P1.4 数据模型：sessions(场) + rounds(局)
-- -----------------------------------------------------------------------------
-- 设计依据：蓝图 §6.3。两张表便于聚合战绩；快照字段冻结当时的 CalcInput /
-- CalcResult，使「点开一局 = 牌谱重放」无需重算、与历史结果永远一致。
-- 按登录用户做 RLS 隔离；沿用现有项目的 Supabase Auth。
-- 在 Supabase SQL Editor 直接执行，或放进 supabase/migrations/ 走 CLI 迁移。
-- =============================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- sessions：一「场」对局（通常一整场东/南风战）
-- ---------------------------------------------------------------------------
create table if not exists public.sessions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  rule_id       text not null default 'mahjong-soul-gold',   -- 对应一份 RuleConfig 预设
  start_points  integer not null default 25000,
  players       jsonb not null,                              -- [{seat:'E'|'S'|'W'|'N', name}]
  status        text not null default 'ongoing'
                  check (status in ('ongoing', 'finished')),
  final_standings jsonb,                                     -- 终局 uma/oka 结算（结束本场时写入）
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  finished_at   timestamptz
);

comment on table  public.sessions          is '一场对局；rounds 通过 session_id 归属于此';
comment on column public.sessions.players  is 'JSON 数组：[{seat:E|S|W|N, name}]，四家固定座位';
comment on column public.sessions.final_standings is '终局顺位马结算结果，结束本场时计算写入';

-- ---------------------------------------------------------------------------
-- rounds：一「局」（一次和了或流局）
-- ---------------------------------------------------------------------------
create table if not exists public.rounds (
  id              uuid primary key default gen_random_uuid(),
  session_id      uuid not null references public.sessions (id) on delete cascade,
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  idx             integer not null,                          -- 本场内第几局（从 1 起）
  round_wind      text not null check (round_wind in ('E','S','W','N')),
  dealer_seat     text not null check (dealer_seat in ('E','S','W','N')),
  honba           integer not null default 0,
  outcome         text not null check (outcome in ('win', 'draw')),
  winner_seat     text check (winner_seat in ('E','S','W','N')),  -- outcome=win 时非空
  loser_seat      text check (loser_seat in ('E','S','W','N')),   -- 荣和放铳者；自摸/流局为空
  input_snapshot  jsonb,                                     -- 完整 CalcInput（可重放牌谱；流局可为空）
  result_snapshot jsonb,                                     -- 完整 CalcResult（冻结当时算分）
  point_deltas    jsonb not null,                            -- [{seat, delta}] 本局四家分差
  created_at      timestamptz not null default now(),

  unique (session_id, idx)
);

comment on table  public.rounds                 is '一局对局结果；input/result 快照保证牌谱可重放且算分不漂移';
comment on column public.rounds.input_snapshot  is '完整 CalcInput；牌谱详情页据此渲染手牌/副露/和牌/宝牌';
comment on column public.rounds.result_snapshot is '完整 CalcResult；冻结当时番符/役/点数，历史不随引擎升级改变';
comment on column public.rounds.point_deltas    is 'JSON 数组：[{seat, delta}]，四家本局净分变化（含本场/立直棒）';

-- ---------------------------------------------------------------------------
-- 索引：战绩聚合与列表查询
-- ---------------------------------------------------------------------------
create index if not exists sessions_user_created_idx
  on public.sessions (user_id, created_at desc);
create index if not exists rounds_session_idx_idx
  on public.rounds (session_id, idx);
create index if not exists rounds_user_created_idx
  on public.rounds (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- updated_at 自动维护
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end; $$;

drop trigger if exists sessions_touch_updated_at on public.sessions;
create trigger sessions_touch_updated_at
  before update on public.sessions
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security：每个用户只能看见/操作自己的场与局
-- ---------------------------------------------------------------------------
alter table public.sessions enable row level security;
alter table public.rounds   enable row level security;

drop policy if exists sessions_owner_all on public.sessions;
create policy sessions_owner_all on public.sessions
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists rounds_owner_all on public.rounds;
create policy rounds_owner_all on public.rounds
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
