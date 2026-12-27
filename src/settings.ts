import type { Env } from './monitor';
import { seal, open } from './security';

type Row = { value: string };
const get = (env: Env, name: string) =>
  env.DB.prepare('SELECT value FROM manager_settings WHERE name=?').bind(name).first<Row>();
const save = (env: Env, name: string, value: string) =>
  env.DB.prepare(
    'INSERT INTO manager_settings(name,value) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value',
  )
    .bind(name, value)
    .run();

export async function schedule(env: Env) {
  const row = await get(env, 'schedule');
  if (row)
    return JSON.parse(row.value) as {
      syncMinutes: number;
      healthMinutes: number;
      accounts: number;
      checks: number;
    };
  return {
    syncMinutes: 15,
    healthMinutes: 5,
    accounts: Math.min(5, Math.max(1, Number(env.ACCOUNT_BATCH) || 3)),
    checks: Math.min(12, Math.max(1, Number(env.HEALTH_BATCH) || 8)),
  };
}
export async function saveSchedule(env: Env, b: any) {
  const { syncMinutes, healthMinutes, accounts, checks } = b;
  for (const minutes of [syncMinutes, healthMinutes]) {
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 1440 || minutes % 5)
      throw Error('Chu kỳ phải từ 5 đến 1440 phút và chia hết cho 5.');
  }
  if (
    !Number.isInteger(accounts) ||
    accounts < 1 ||
    accounts > 5 ||
    !Number.isInteger(checks) ||
    checks < 1 ||
    checks > 12
  )
    throw Error('Mỗi lượt cho phép 1–5 tài khoản và 1–12 URL.');
  await save(env, 'schedule', JSON.stringify({ syncMinutes, healthMinutes, accounts, checks }));
}
type Bot = { token: string; chat: string; enabled: boolean };
const aad = 'settings:telegram';
export async function bot(env: Env): Promise<Bot> {
  const row = await get(env, 'telegram');
  if (row) return JSON.parse(await open(row.value, env.ENCRYPTION_KEY, aad));
  const token = env.TELEGRAM_BOT_TOKEN || '',
    chat = env.TELEGRAM_CHAT_ID || '';
  return { token, chat, enabled: !!(token && chat) };
}
export async function saveBot(env: Env, b: any) {
  const previous = await bot(env);
  const token = String(b.token || '').trim() || previous.token;
  const chat = String(b.chat || '').trim();
  if (typeof b.enabled !== 'boolean') throw Error('Trạng thái không hợp lệ');
  if (token && !/^\d+:[a-zA-Z0-9_-]{20,128}$/.test(token)) throw Error('Bot Token không đúng định dạng.');
  if (chat && !/^(-?\d{1,20}|@[A-Za-z0-9_]{5,32})$/.test(chat))
    throw Error('Nhập Chat ID dạng số hoặc @username của kênh.');
  if (b.enabled && (!chat || !token)) throw Error('Cần Bot Token và Chat ID để bật Telegram.');
  await save(
    env,
    'telegram',
    await seal(JSON.stringify({ token, chat, enabled: b.enabled }), env.ENCRYPTION_KEY, aad),
  );
}
export async function settings(env: Env) {
  const [{ token, chat, enabled }, timing] = await Promise.all([bot(env), schedule(env)]);
  return { chat, enabled, hasToken: !!token, ...timing };
}
