// =============================================================================
// src/lib/supabase/client.ts —— Supabase 浏览器客户端（单例）
// -----------------------------------------------------------------------------
// 沿用现有工作项目的约定：构建期注入 VITE_SUPABASE_URL /
// VITE_SUPABASE_PUBLISHABLE_KEY（Cloudflare Pages/Workers 环境变量）。
// 前端只持有 publishable(anon) key，真正的隔离靠数据库 RLS（见 0001_init.sql）。
// =============================================================================

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

if (!url || !anonKey) {
  // 构建期/本地若未配置，给出明确报错而不是运行时静默 500
  console.warn(
    "[supabase] 缺少 VITE_SUPABASE_URL 或 VITE_SUPABASE_PUBLISHABLE_KEY，" +
      "数据库相关功能（记录/战绩）将不可用。"
  );
}

export const supabase: SupabaseClient = createClient(url ?? "", anonKey ?? "", {
  auth: { persistSession: true, autoRefreshToken: true },
});

/** 当前登录用户 id；未登录返回 null。写入前用它兜底（DB 默认值也会兜）。 */
export async function currentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}

/**
 * 保证存在一个登录会话，使 RLS 的 auth.uid() 有值。
 * 若已有会话（匿名或邮箱均可）则什么都不做；否则尝试匿名登录。
 *
 * 用法：在根组件挂载时调用一次，例如 src/routes/__root.tsx：
 *   useEffect(() => { ensureSession(); }, []);
 *
 * 前提：Supabase 控制台 → Authentication → Sign In / Providers →
 * Anonymous sign-ins 已打开（部署指南 1.4 节）。若改用邮箱魔法链接登录，
 * 不需要调用本函数。
 */
export async function ensureSession(): Promise<void> {
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    console.warn("[supabase] getSession 失败：", error.message);
    return;
  }
  if (data.session) return;

  const { error: signInError } = await supabase.auth.signInAnonymously();
  if (signInError) {
    console.warn(
      "[supabase] 匿名登录失败（请检查 Authentication → Anonymous sign-ins 是否已开启）：",
      signInError.message
    );
  }
}
