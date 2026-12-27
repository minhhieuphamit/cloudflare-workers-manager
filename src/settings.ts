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
  if (row) {
    const old = JSON.parse(row.value);
    return { liveSeconds: 60, autoBatch: false, ...old } as {
      liveSeconds: number;
      autoBatch: boolean;
      syncMinutes: number;
      healthMinutes: number;
      accounts: number;
      checks: number;
    };
  }
  return {
    autoBatch: true,
    liveSeconds: 60,
    syncMinutes: 15,
    healthMinutes: 5,
    accounts: Math.min(5, Math.max(1, Number(env.ACCOUNT_BATCH) || 3)),
    checks: Math.min(12, Math.max(1, Number(env.HEALTH_BATCH) || 8)),
  };
}
export async function saveSchedule(env: Env, b: any) {
  const { syncMinutes, healthMinutes, accounts, checks, liveSeconds = 60, autoBatch = false } = b;
  if (![30, 60, 120].includes(liveSeconds) || typeof autoBatch !== 'boolean')
    throw Error('Chu kỳ trực tiếp không hợp lệ');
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
  await save(
    env,
    'schedule',
    JSON.stringify({ syncMinutes, healthMinutes, accounts, checks, liveSeconds, autoBatch }),
  );
}
const validToken = /^\d+:[a-zA-Z0-9_-]{20,128}$/;
type Bot = { secret?: string; token: string; chat: string; enabled: boolean };
const aad = 'settings:telegram';
export async function bot(env: Env): Promise<Bot> {
  const row = await get(env, 'telegram');
  if (row) return JSON.parse(await open(row.value, env.ENCRYPTION_KEY, aad));
  const token = env.TELEGRAM_BOT_TOKEN || '',
    chat = env.TELEGRAM_CHAT_ID || '';
  return { token, chat, enabled: !!(token && chat) };
}
export async function storeBot(env: Env, value: Bot) {
  await save(env, 'telegram', await seal(JSON.stringify(value), env.ENCRYPTION_KEY, aad));
}
export async function saveBot(env: Env, b: any) {
  const previous = await bot(env);
  const token = String(b.token || '').trim() || previous.token;
  const chat = String(b.chat || '').trim();
  if (typeof b.enabled !== 'boolean') throw Error('Trạng thái không hợp lệ');
  if (token && !validToken.test(token)) throw Error('Bot Token không đúng định dạng.');
  if (chat && !/^(-?\d{1,20}|@[A-Za-z0-9_]{5,32})$/.test(chat))
    throw Error('Nhập Chat ID dạng số hoặc @username của kênh.');
  if (b.enabled && (!chat || !token)) throw Error('Cần Bot Token và Chat ID để bật Telegram.');
  if (previous.secret && (previous.token !== token || previous.chat !== chat))
    throw Error('Tắt lệnh bot trước khi đổi token hoặc Chat ID.');
  await storeBot(env, { ...previous, token, chat, enabled: b.enabled });
}
export async function settings(env: Env) {
  const [{ token, chat, enabled, secret }, timing] = await Promise.all([bot(env), schedule(env)]);
  return { chat, enabled, commands: !!secret, hasToken: !!token, ...timing };
}
export async function findChats(env: Env, input: unknown) {
  const saved = await bot(env);
  const token = String(input || '').trim() || saved.token;
  if (saved.secret && token === saved.token) {
    const chats = await recent(env, saved.secret);
    if (!chats.some((c) => c.id === saved.chat))
      chats.push({ id: saved.chat, name: 'Chat đã lưu', ts: Date.now() });
    return { chats: chats.map(({ id, name }) => ({ id, name })), full: false };
  }
  if (!token) throw Error('Nhập Bot Token trước khi tìm Chat ID.');
  if (!validToken.test(token)) throw Error('Bot Token không đúng định dạng.');
  // Read a single batch without advancing the bot's update offset or changing its webhook.
  const response = await fetch('https://api.telegram.org/bot' + token + '/getUpdates', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ limit: 100, timeout: 0 }),
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  }).catch(() => {
    throw Error('Không thể kết nối Telegram. Hãy thử lại.');
  });
  if (response.status === 409)
    throw Error('Bot đang dùng webhook hoặc có ứng dụng khác đang đọc tin. Hãy nhập Chat ID thủ công.');
  if ([401, 404].includes(response.status))
    throw Error('Telegram từ chối Bot Token. Kiểm tra token trong BotFather.');
  if (!response.ok) throw Error('Không tìm được Chat ID. Telegram HTTP ' + response.status);
  type Message = {
    chat?: { id: number; title?: string; first_name?: string; last_name?: string; username?: string };
  };
  const data = await response
    .json<{ ok: boolean; result?: { message?: Message; channel_post?: Message }[] }>()
    .catch(() => null);
  if (!data?.ok || !Array.isArray(data.result)) throw Error('Telegram không trả về danh sách tin nhắn.');
  const chats = new Map<string, { id: string; name: string }>();
  for (const update of data.result.reverse()) {
    const chat = (update.message ?? update.channel_post)?.chat;
    if (!chat || !Number.isSafeInteger(chat.id)) continue;
    const id = String(chat.id);
    if (chats.has(id)) continue;
    const name =
      chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ') || 'Cuộc trò chuyện';
    chats.set(id, { id, name: chat.username ? name + ' (@' + chat.username + ')' : name });
  }
  return { chats: [...chats.values()], full: data.result.length === 100 };
}
type Recent = { id: string; name: string; ts: number };
async function recent(env: Env, secret: string): Promise<Recent[]> {
  const row = await get(env, 'bot-start');
  if (!row) return [];
  const data = JSON.parse(await open(row.value, env.ENCRYPTION_KEY, 'bot-start'));
  return data.secret === secret ? data.chats.filter((c: Recent) => Date.now() - c.ts < 86400000) : [];
}
export async function rememberChat(
  env: Env,
  chat: { id: number; title?: string; first_name?: string; username?: string },
) {
  const { secret } = await bot(env);
  if (!secret) return;
  const id = String(chat.id),
    name = chat.title || chat.first_name || chat.username || 'Telegram';
  const chats = [
    { id, name, ts: Date.now() },
    ...(await recent(env, secret)).filter((c) => c.id !== id),
  ].slice(0, 10);
  await save(
    env,
    'bot-start',
    await seal(JSON.stringify({ secret, chats }), env.ENCRYPTION_KEY, 'bot-start'),
  );
}
