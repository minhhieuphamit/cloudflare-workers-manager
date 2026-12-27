import type { Env } from './monitor';
import { utcDay } from './cf';
import { equal, random } from './security';
import { bot, storeBot, rememberChat } from './settings';

const commands = [
  ['status', 'Tổng quan giám sát'],
  ['workers', 'Danh sách và trạng thái Worker'],
  ['worker', 'Chi tiết theo tên hoặc số thứ tự'],
  ['errors', 'Lỗi kiểm tra và lỗi thực thi hôm nay'],
  ['quota', 'Requests và hạn mức từng tài khoản'],
  ['top', '10 Worker có nhiều requests nhất'],
  ['help', 'Hướng dẫn sử dụng'],
].map(([command, description]) => ({ command, description }));
const fmt = (n: number) => n.toLocaleString('vi-VN');
const time = (t: number | null) =>
  t
    ? new Date(t * 1000).toLocaleString('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: '2-digit',
      })
    : 'chưa có';
type Account = {
  name: string;
  requests: number | null;
  errors: number | null;
  metrics_day: string;
  quota: number;
  synced_at: number | null;
  failed: number;
};
type W = Account & {
  account: string;
  status: string;
  checked_at: number | null;
  http_status: number | null;
  latency: number | null;
  configured: number;
};
function paged(title: string, lines: string[], cmd: string, arg: string) {
  const size = 8,
    total = Math.ceil(lines.length / size) || 1;
  const page = Math.min(total, /^[1-9]\d*$/.test(arg) ? Number(arg) : 1);
  return [
    title,
    ...lines.slice((page - 1) * size, page * size),
    total > 1 ? 'Trang ' + page + '/' + total + (page < total ? ' · /' + cmd + ' ' + (page + 1) : '') : '',
  ]
    .filter(Boolean)
    .join('\n');
}
export async function report(env: Env, text: string) {
  const [raw, arg = ''] = text.trim().split(/\s+/, 2),
    cmd = raw.toLowerCase().split('@')[0].slice(1);
  if (!commands.some((c) => c.command === cmd) || cmd === 'help')
    return [
      'Workers Manager',
      ...commands.map((c) => '/' + c.command + ' — ' + c.description),
      'Ví dụ: /worker 1 hoặc /worker ten-worker',
      'Trang tiếp: /workers 2',
      'Số liệu đã lưu · Giờ Việt Nam · Ngày thống kê bắt đầu lúc 07:00.',
    ].join('\n');
  const day = utcDay();
  const accounts = (
    await env.DB.prepare(
      'SELECT name,quota,requests,errors,metrics_day,analytics_at AS synced_at,(error IS NOT NULL OR analytics_error IS NOT NULL) AS failed FROM accounts ORDER BY name,id',
    ).all<Account>()
  ).results;
  const valid = (r: Account) => r.metrics_day === day && r.requests != null;
  const current = accounts.filter(valid);
  const num = (r: Account, k: 'requests' | 'errors') => (valid(r) && r[k] != null ? fmt(r[k]!) : '—');
  if (cmd === 'quota')
    return paged(
      'Hạn mức hôm nay · từ 07:00',
      accounts.length
        ? accounts.map(
            (a) =>
              a.name +
              '\n' +
              num(a, 'requests') +
              ' / ' +
              fmt(a.quota) +
              (valid(a) ? ' (' + ((100 * a.requests!) / a.quota).toFixed(1) + '%)' : '') +
              ' · ' +
              time(a.synced_at),
          )
        : ['Chưa có tài khoản'],
      cmd,
      arg,
    );
  const workers = (
    await env.DB.prepare(
      'SELECT w.name,a.name AS account,w.status,w.checked_at,w.http_status,w.latency,w.endpoint IS NOT NULL AS configured,w.requests,w.errors,w.metrics_day,a.analytics_at AS synced_at FROM workers w JOIN accounts a ON a.id=w.account_id ORDER BY a.name,w.name,a.id',
    ).all<W>()
  ).results;
  const status = (w: W) => (w.status === 'up' ? '🟢' : w.status === 'down' ? '🔴' : '⚪');
  const summary = (w: W) =>
    status(w) +
    ' ' +
    w.name +
    ' · ' +
    w.account +
    '\n' +
    (w.http_status
      ? 'HTTP ' + w.http_status
      : w.status === 'down'
        ? 'Không phản hồi'
        : w.configured
          ? 'Chưa kiểm tra'
          : 'Chưa đặt URL') +
    (w.latency == null ? '' : ' · ' + w.latency + ' ms') +
    ' · ' +
    time(w.checked_at);
  if (cmd === 'status') {
    const up = workers.filter((w) => w.status === 'up').length,
      down = workers.filter((w) => w.status === 'down').length;
    const sum = (k: 'requests' | 'errors') =>
      current.length ? fmt(current.reduce((n, a) => n + (a[k] || 0), 0)) : '—';
    return [
      'Workers Manager · ' + time(Date.now() / 1000) + ' VN',
      accounts.length + ' tài khoản · ' + workers.length + ' Worker',
      '🟢 ' + up + ' hoạt động · 🔴 ' + down + ' lỗi · ⚪ ' + (workers.length - up - down) + ' chưa kiểm tra',
      'Từ 07:00 · ' + current.length + '/' + accounts.length + ' tài khoản có số liệu',
      sum('requests') + ' requests · ' + sum('errors') + ' lỗi thực thi',
      'Đồng bộ gần nhất: ' + time(Math.max(0, ...accounts.map((a) => a.synced_at || 0))),
      '/errors · /workers · /quota',
    ].join('\n');
  }
  if (cmd === 'errors') {
    const issues = accounts
      .filter((a) => a.failed)
      .map((a) => '⚠️ ' + a.name + ' · Lỗi đồng bộ hoặc Analytics');
    for (const w of workers)
      if (w.status === 'down' || (valid(w) && w.errors))
        issues.push(summary(w) + ' · ' + num(w, 'errors') + ' lỗi thực thi');
    return paged(
      'Lỗi đã ghi nhận · ' + current.length + '/' + accounts.length + ' tài khoản có số liệu',
      issues.length ? issues : ['Chưa ghi nhận lỗi.'],
      cmd,
      arg,
    );
  }
  if (cmd === 'top') {
    const ranked = workers
      .filter(valid)
      .sort((a, b) => b.requests! - a.requests!)
      .slice(0, 10);
    return ranked.length
      ? [
          'Requests từ 07:00',
          ...ranked.map(
            (w, i) =>
              i +
              1 +
              '. ' +
              w.name +
              ' · ' +
              w.account +
              '\n' +
              num(w, 'requests') +
              ' requests · ' +
              num(w, 'errors') +
              ' lỗi',
          ),
        ].join('\n')
      : 'Chưa có dữ liệu hôm nay.';
  }
  if (cmd === 'worker' && arg) {
    const matches = workers.filter((w, i) =>
      /^\d+$/.test(arg) ? String(i + 1) === arg : w.name.toLowerCase() === arg.toLowerCase(),
    );
    if (!matches.length) return 'Không tìm thấy Worker. Xem /workers để lấy số thứ tự.';
    if (matches.length > 1)
      return 'Trùng tên trên nhiều tài khoản. Dùng /worker kèm số thứ tự trong /workers.';
    const w = matches[0];
    return (
      summary(w) +
      '\nHôm nay: ' +
      num(w, 'requests') +
      ' requests · ' +
      num(w, 'errors') +
      ' lỗi\nĐồng bộ: ' +
      time(w.synced_at)
    );
  }
  return paged(
    'Workers · Xem chi tiết bằng /worker 1',
    workers.length ? workers.map((w, i) => i + 1 + '. ' + summary(w)) : ['Chưa có Worker'],
    'workers',
    arg,
  );
}

async function call(token: string, method: string, body: object = {}) {
  const r = await fetch('https://api.telegram.org/bot' + token + '/' + method, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  const data = await r?.json<{ ok: boolean; result: any }>().catch(() => null);
  if (!data?.ok) throw Error('Telegram ' + method + ' thất bại. Kiểm tra bot và Chat ID.');
  return data.result;
}
export async function configure(env: Env, origin: string, enable: boolean) {
  const b = await bot(env);
  if (!b.token || !/^\d+$/.test(b.chat) || !origin.startsWith('https://'))
    throw Error('Cần HTTPS, Bot Token và Chat ID cá nhân đã lưu.');
  const scope = { type: 'chat', chat_id: b.chat },
    url = origin + '/telegram/updates';
  const info = await call(b.token, 'getWebhookInfo');
  if (info.url && info.url !== url)
    throw Error('Bot đang có webhook khác. Dùng bot riêng để tránh gián đoạn.');
  if (enable) {
    const secret = b.secret || random();
    await call(b.token, 'setMyCommands', { scope, commands });
    await call(b.token, 'setWebhook', {
      url,
      secret_token: secret,
      allowed_updates: ['message', 'channel_post'],
    });
    await storeBot(env, { ...b, secret });
  } else {
    if (info.url) await call(b.token, 'deleteWebhook');
    await call(b.token, 'deleteMyCommands', { scope });
    await storeBot(env, { ...b, secret: undefined });
  }
  const webhook = await call(b.token, 'getWebhookInfo');
  const menu = await call(b.token, 'getMyCommands', { scope });
  return { active: webhook.url === url, commands: menu.map((m: { command: string }) => m.command) };
}

export async function receive(env: Env, request: Request) {
  const secret = request.headers.get('X-Telegram-Bot-Api-Secret-Token');
  const denied = () => new Response('Forbidden', { status: 403 });
  if (!secret) return denied();
  const b = await bot(env);
  if (!b.secret || !(await equal(secret, b.secret))) return denied();
  const update: any = await request.json().catch(() => null),
    m = update?.message;
  const ignored = () => new Response('OK');
  if (!m || typeof m.text !== 'string' || !m.text.startsWith('/') || m.from?.is_bot) return ignored();
  if (/^\/start(?:@\w+)?(?:\s|$)/i.test(m.text) && m.chat?.id) await rememberChat(env, m.chat);
  if (m.chat?.type !== 'private' || String(m.chat.id) !== b.chat || m.from?.id !== m.chat.id)
    return ignored();
  const reply = await report(env, m.text);
  return Response.json({
    method: 'sendMessage',
    chat_id: b.chat,
    text: reply.slice(0, 4000),
    link_preview_options: { is_disabled: true },
  });
}
