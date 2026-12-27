import type { Hourly } from '../src/today';
import React, { useEffect, useState, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ChartColumn,
  Cloud,
  LayoutDashboard,
  Server,
  Users,
  ScrollText,
  Settings,
  Moon,
  Sun,
  RefreshCw,
  Plus,
  Upload,
  Search,
  ChevronRight,
  LogOut,
  CheckCircle2,
  Clock,
  Code2,
  X,
  Send,
  ExternalLink,
  ShieldCheck,
  Menu,
  ArrowUpRight,
  Download,
} from 'lucide-react';
import './style.css';
type A = {
  id: string;
  name: string;
  quota: number;
  enabled: number;
  requests: number | null;
  errors: number | null;
  metrics_day: string | null;
  synced_at: number | null;
  analytics_at: number | null;
  unknown_requests: number;
  error: string | null;
  analytics_error: string | null;
  can_deploy: number;
};
type W = {
  account_id: string;
  account_name: string;
  name: string;
  endpoint: string | null;
  status: string;
  latency: number | null;
  http_status: number | null;
  checked_at: number | null;
  requests: number | null;
  errors: number | null;
  metrics_day: string | null;
  modified: string | null;
  failures: number;
};
type E = {
  id: number;
  ts: number;
  level: string;
  account_name: string | null;
  worker: string | null;
  message: string;
};
type Data = {
  hourly?: Record<string, Hourly>;
  unknown?: number;
  accounts: A[];
  workers: W[];
  events: E[];
  day: string;
  settings?: Preferences;
};
const empty: Data = { accounts: [], workers: [], events: [], day: '' };
function errorRate(errors: number, requests: number) {
  if (!requests) return '—';
  const pct = (errors * 100) / requests;
  return pct > 0 && pct < 0.01 ? '< 0,01%' : pct.toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + '%';
}
const num = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('vi-VN'));
const date = (n: number | null) =>
  n ? new Date(n * 1000).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'Chưa cập nhật';
const path = (w: W) => '/workers/' + encodeURIComponent(w.account_id) + '/' + encodeURIComponent(w.name);
async function api<T = any>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await fetch('/api' + url, {
    method,
    credentials: 'same-origin',
    headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  });
  const j: any = await r.json();
  if (!r.ok) throw Error(j.error || 'HTTP ' + r.status);
  return j;
}
const nav = [
  { key: 'dashboard', name: 'Tổng quan', icon: LayoutDashboard },
  { key: 'accounts', name: 'Tài khoản', icon: Users },
  { key: 'workers', name: 'Workers', icon: Server },
  { key: 'charts', name: 'Biểu đồ', icon: ChartColumn },
  { key: 'events', name: 'Nhật ký', icon: ScrollText },
  { key: 'settings', name: 'Cài đặt', icon: Settings },
];
function Status({ w }: { w: W }) {
  const s = w.status;
  return (
    <span className={'pill ' + (s === 'up' ? 'green' : s === 'down' ? 'red' : 'neutral')}>
      <span className="dot" />
      {s === 'up' ? 'Hoạt động' : s === 'down' ? 'Lỗi kiểm tra' : 'Chưa kiểm tra'}
    </span>
  );
}
function Modal({
  title,
  children,
  close,
  wide = false,
}: {
  title: string;
  children: React.ReactNode;
  close: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className="overlay" onCancel={close} onClick={close}>
      <section
        className={'modal ' + (wide ? 'wide' : '')}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={close} aria-label="Đóng">
            <X size={20} />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  );
}
type LivePacket = { snapshot: Data; reports: { id: string; series: Hourly | null }[] };
function mergeLive(snapshot: Data, cache: Record<string, Hourly>): Data {
  const hourly: Record<string, Hourly> = {};
  let unknown = 0;
  for (const a of snapshot.accounts) {
    if (a.metrics_day === snapshot.day) unknown += a.unknown_requests || 0;
    const h = cache[a.id];
    if (a.enabled && h && h.end >= (a.analytics_at || 0) * 1000 && Date.now() - h.end < 10 * 60000)
      hourly[a.id] = h;
  }
  return { ...snapshot, hourly, unknown };
}
function App() {
  const [theme, setTheme] = useState(
    () =>
      localStorage.getItem('wm-theme') ||
      (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
  );
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('wm-theme', theme);
  }, [theme]);
  const [auth, setAuth] = useState<'loading' | 'login' | 'ok'>('loading'),
    [password, setPassword] = useState(''),
    [error, setError] = useState(''),
    [data, setData] = useState<Data>(empty),
    [page, setPage] = useState('dashboard'),
    [search, setSearch] = useState(''),
    [filter, setFilter] = useState('all'),
    [accountFilter, setAccountFilter] = useState('all'),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(''),
    [mobile, setMobile] = useState(false);
  const [accountModal, setAccountModal] = useState<A | 'new' | null>(null),
    [importModal, setImportModal] = useState(false),
    [workerModal, setWorkerModal] = useState<W | null>(null),
    [detail, setDetail] = useState('health'),
    [endpoint, setEndpoint] = useState(''),
    [sourceData, setSourceData] = useState<any>(null),
    [code, setCode] = useState(''),
    [logData, setLogData] = useState<any>(null),
    [confirm, setConfirm] = useState(''),
    [importText, setImportText] = useState(''),
    [importResult, setImportResult] = useState<any[]>([]);
  const detailGeneration = useRef(0);
  const [updated, setUpdated] = useState(0);
  const cache = useRef<Record<string, Hourly>>({});
  const [live, setLive] = useState('Đang kết nối');
  const load = async () => {
    const d = await api<Data>('/dashboard');
    setData(mergeLive(d, cache.current));
    setUpdated(Date.now());
  };
  useEffect(() => {
    api('/session')
      .then(() => {
        setAuth('ok');
        return load();
      })
      .catch(() => setAuth('login'));
  }, []);
  useEffect(() => {
    if (auth !== 'ok') return;
    let ws: WebSocket | undefined,
      retry = 0,
      timer: number | undefined,
      watch: number | undefined,
      stopped = false;
    const clear = () => {
      window.clearTimeout(timer);
      window.clearTimeout(watch);
      const old = ws;
      ws = undefined;
      old?.close();
    };
    const connect = () => {
      clear();
      if (stopped || document.hidden) return;
      setLive('Đang kết nối');
      const socket = new WebSocket(
        (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/live',
      );
      ws = socket;
      const watchdog = (seconds = 120) => {
        window.clearTimeout(watch);
        watch = window.setTimeout(() => socket.close(), seconds * 1000 + 35000);
      };
      watchdog();
      socket.onmessage = (e) => {
        if (ws !== socket) return;
        const { snapshot, reports } = JSON.parse(e.data) as LivePacket;
        retry = 0;
        watchdog(Math.max(120, snapshot.settings?.liveSeconds ?? 60));
        for (const { id, series } of reports)
          if (series) cache.current[id] = series;
          else delete cache.current[id];
        const merged = mergeLive(snapshot, cache.current);
        cache.current = merged.hourly || {};
        setData(merged);
        setUpdated(Date.now());
        setLive(
          reports.some((r) => !r.series)
            ? 'Có lỗi Analytics'
            : reports.length
              ? 'Đã kết nối'
              : 'Chưa bật giám sát',
        );
      };
      socket.onclose = async (e) => {
        if (ws !== socket || stopped) return;
        if (e.code === 4001) {
          setAuth('login');
          return;
        }
        setLive('Đang kết nối lại');
        if (retry === 0 || retry >= 5)
          try {
            await load();
          } catch (err) {
            if ((err as Error).message === 'Vui lòng đăng nhập') {
              setAuth('login');
              return;
            }
          }
        if (ws === socket && !stopped)
          timer = window.setTimeout(connect, Math.min(60000, 2000 * 2 ** retry++));
      };
    };
    const visibility = () => {
      if (document.hidden) {
        clear();
        setLive('Tạm dừng');
      } else connect();
    };
    connect();
    document.addEventListener('visibilitychange', visibility);
    return () => {
      stopped = true;
      clear();
      cache.current = {};
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [auth]);
  const run = async (fn: () => Promise<any>, message = '', refresh = true) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
      if (refresh) await load();
      if (message) setNotice(message);
      return true;
    } catch (e) {
      setError((e as Error).message);
      if ((e as Error).message === 'Vui lòng đăng nhập') setAuth('login');
      return false;
    } finally {
      setBusy(false);
    }
  };
  const themeButton = (
    <button
      className="icon-btn"
      title={theme === 'dark' ? 'Giao diện sáng' : 'Giao diện tối'}
      aria-label="Đổi giao diện"
      onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
    >
      {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
    </button>
  );
  const brand = (
    <div className="brand">
      <img src="/worker-mark.svg" width="26" height="26" alt="" />
      <strong>
        Workers<span> Manager</span>
      </strong>
    </div>
  );
  if (auth === 'loading')
    return (
      <div className="login-wrap">
        <div className="loader">Đang kết nối…</div>
      </div>
    );
  if (auth === 'login')
    return (
      <div className="login-wrap">
        <div className="login-theme">{themeButton}</div>
        <div className="login-card">
          {brand}
          <h1>Đăng nhập quản trị</h1>
          <p>Theo dõi và quản lý Cloudflare Workers.</p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await run(
                async () => {
                  await api('/login', 'POST', { password });
                  setPassword('');
                  setAuth('ok');
                  await load();
                },
                '',
                false,
              );
            }}
          >
            <label>
              Mật khẩu quản trị
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                placeholder="Nhập mật khẩu"
              />
            </label>
            {error && <div className="error-box">{error}</div>}
            <button className="primary full" disabled={busy}>
              {busy ? 'Đang đăng nhập…' : 'Đăng nhập'}
            </button>
          </form>
          <small className="login-foot">
            <ShieldCheck size={14} /> Kết nối bảo mật · Token mã hóa AES-256-GCM
          </small>
        </div>
      </div>
    );
  const current = data.accounts.filter((a) => a.metrics_day === data.day && a.requests != null),
    requests = current.reduce((n, a) => n + (a.requests ?? 0), 0),
    errors = current.reduce((n, a) => n + (a.errors ?? 0), 0),
    up = data.workers.filter((w) => w.status === 'up').length,
    down = data.workers.filter((w) => w.status === 'down').length;
  const filtered = data.workers.filter(
    (w) =>
      (accountFilter === 'all' || w.account_id === accountFilter) &&
      (filter === 'all' || w.status === filter) &&
      (w.name + ' ' + w.account_name + ' ' + (w.endpoint || '')).toLowerCase().includes(search.toLowerCase()),
  );
  const closeWorker = () => {
    detailGeneration.current++;
    setWorkerModal(null);
    setCode('');
    setSourceData(null);
    setLogData(null);
    setConfirm('');
    setError('');
  };
  const openWorker = (w: W) => {
    detailGeneration.current++;
    setWorkerModal(w);
    setEndpoint(w.endpoint || '');
    setDetail('health');
    setSourceData(null);
    setLogData(null);
    setCode('');
    setConfirm('');
    setError('');
  };
  const showDetail = (tab: string) => {
    setDetail(tab);
    setError('');
    const w = workerModal;
    if (!w) return;
    const generation = ++detailGeneration.current;
    if (tab === 'code' && !sourceData)
      run(
        async () => {
          const s = await api(path(w) + '/source');
          if (detailGeneration.current === generation) {
            setSourceData(s);
            setCode(s.code);
          }
        },
        '',
        false,
      );
    if (tab === 'logs')
      run(
        async () => {
          const l = await api(path(w) + '/logs');
          if (detailGeneration.current === generation) setLogData(l);
        },
        '',
        false,
      );
  };
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    a.download = sourceData?.part || 'worker.js';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const go = (key: string) => {
    window.scrollTo(0, 0);
    setPage(key);
    setSearch('');
    setFilter('all');
    setAccountFilter('all');
    setMobile(false);
    setError('');
    setNotice('');
  };
  const evtTable = (events: E[]) =>
    events.length ? (
      <div className="table-scroll">
        <table className="event-list">
          <thead>
            <tr>
              <th>Thời gian</th>
              <th>Mức độ</th>
              <th>Tài khoản / Worker</th>
              <th>Nội dung</th>
            </tr>
          </thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.id}>
                <td className="muted nowrap">{date(e.ts)}</td>
                <td>
                  <span
                    className={
                      'pill ' + (e.level === 'error' ? 'red' : e.level === 'warn' ? 'amber' : 'green')
                    }
                  >
                    {e.level === 'error' ? 'Lỗi' : e.level === 'warn' ? 'Cảnh báo' : 'Thông tin'}
                  </span>
                </td>
                <td>
                  {e.account_name || 'Hệ thống'}
                  <small>{e.worker}</small>
                </td>
                <td>{e.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ) : (
      <Empty icon={ScrollText} title="Chưa có nhật ký" text="Các sự kiện giám sát sẽ xuất hiện tại đây." />
    );
  const table = (workers: W[]) =>
    workers.length ? (
      <div className="table-scroll">
        <table className="workers-table">
          <thead>
            <tr>
              <th>Worker / Tài khoản</th>
              <th>Trạng thái</th>
              <th>HTTP</th>
              <th>Requests</th>
              <th>Lỗi</th>
              <th>Phản hồi</th>
              <th>Kiểm tra lúc</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {workers.map((w) => (
              <tr key={w.account_id + w.name} className="clickrow" onClick={() => openWorker(w)}>
                <td>
                  <b>{w.name}</b>
                  <small>{w.account_name}</small>
                </td>
                <td>
                  <Status w={w} />
                </td>
                <td data-label="HTTP">{w.http_status ?? '—'}</td>
                <td data-label="Requests">
                  {num(w.metrics_day === data.day ? w.requests : null)}
                  {data.hourly?.[w.account_id] && <small>{clock(data.hourly[w.account_id].end)}</small>}
                </td>
                <td data-label="Lỗi" className={w.metrics_day === data.day && w.errors ? 'red' : ''}>
                  {num(w.metrics_day === data.day ? w.errors : null)}
                </td>
                <td data-label="Phản hồi">{w.latency == null ? '—' : w.latency + ' ms'}</td>
                <td data-label="Kiểm tra">
                  {w.checked_at
                    ? new Date(w.checked_at * 1000).toLocaleString('vi-VN', {
                        timeZone: 'Asia/Ho_Chi_Minh',
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : '—'}
                </td>
                <td>
                  <button
                    className="icon-btn"
                    aria-label={'Chi tiết ' + w.name}
                    onClick={(e) => {
                      e.stopPropagation();
                      openWorker(w);
                    }}
                  >
                    <ChevronRight size={16} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ) : (
      <Empty
        icon={Server}
        title={data.workers.length ? 'Không có Worker phù hợp' : 'Chưa có Worker'}
        text={
          data.workers.length
            ? 'Thử chọn trạng thái khác hoặc bỏ bộ lọc.'
            : 'Kết nối tài khoản và đồng bộ danh sách Worker.'
        }
        action={
          data.workers.length ? (
            <button className="secondary" onClick={() => go(page)}>
              Bỏ bộ lọc
            </button>
          ) : (
            <button className="secondary" onClick={() => go('accounts')}>
              Quản lý tài khoản
            </button>
          )
        }
      />
    );
  const unknown = data.workers.length - up - down;
  const statuses = [
    ['all', 'Tất cả', data.workers.length],
    ['down', 'Lỗi kiểm tra', down],
    ['up', 'Hoạt động', up],
    ['unknown', 'Chưa kiểm tra', unknown],
  ] as const;
  const recent = data.events.slice(0, 5);
  const summary = [
    ['Tài khoản', num(data.accounts.length), data.accounts.filter((a) => a.enabled).length + ' bật giám sát'],
    ['Workers', num(data.workers.length), unknown + ' chưa kiểm tra'],
    ['Đang hoạt động', num(up), down + ' lỗi kiểm tra'],
    [
      'Requests hôm nay',
      current.length ? num(requests) : '—',
      current.length + ' / ' + data.accounts.length + ' tài khoản có số liệu',
    ],
    [
      'Lỗi thực thi',
      current.length ? num(errors) : '—',
      requests ? errorRate(errors, requests) + ' requests' : 'Chưa có lưu lượng',
    ],
  ];

  return (
    <div className="shell">
      <header className="mast">
        <div className="mast-inner">
          <button
            className="icon-btn mobile-menu"
            aria-label="Menu"
            aria-expanded={mobile}
            onClick={() => setMobile(!mobile)}
          >
            {mobile ? <X /> : <Menu />}
          </button>
          {brand}
          <nav className={mobile ? 'expanded' : ''}>
            {nav.map((n) => (
              <button
                key={n.key}
                aria-current={page === n.key ? 'page' : undefined}
                onClick={() => go(n.key)}
              >
                <n.icon size={16} />
                {n.name}
              </button>
            ))}
          </nav>
          <div className="utilities">
            {themeButton}
            <button
              className="icon-btn"
              title="Tải lại"
              onClick={() => run(load, 'Đã tải dữ liệu mới', false)}
              disabled={busy}
            >
              <RefreshCw size={17} className={busy ? 'spin' : ''} />
            </button>
            <button
              className="icon-btn"
              title="Đăng xuất"
              aria-label="Đăng xuất"
              onClick={() =>
                run(
                  async () => {
                    await api('/logout', 'POST');
                    setAuth('login');
                    setData(empty);
                  },
                  '',
                  false,
                )
              }
            >
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </header>
      {mobile && <button className="scrim" aria-label="Đóng menu" onClick={() => setMobile(false)} />}
      <main>
        <div className="content">
          <div className="page-title">
            <div>
              <h1>{nav.find((n) => n.key === page)?.name}</h1>
              <p>
                {
                  (
                    {
                      charts: 'Requests và lỗi của từng Worker theo giờ.',
                      dashboard:
                        'Cập nhật lúc ' +
                        (updated ? clock(updated) : '—') +
                        ' · Giờ Việt Nam · Lịch xử lý mỗi 5 phút',
                      accounts: 'Kết nối và quản lý API token của từng tài khoản.',
                      workers:
                        'Chọn một Worker để xem biểu đồ, kiểm tra URL, đọc log hoặc triển khai mã nguồn.',
                      events: 'Lịch sử hoạt động và cảnh báo trong 14 ngày.',
                      settings: 'Thông báo Telegram, chu kỳ và bảo mật hệ thống.',
                    } as any
                  )[page]
                }
              </p>
            </div>
            <div className="actions">
              {page === 'dashboard' || page === 'workers' ? (
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => run(() => api('/tick', 'POST'), 'Đã xử lý một lô giám sát')}
                >
                  <RefreshCw size={16} /> Chạy giám sát
                </button>
              ) : null}
              {(page === 'accounts' || page === 'dashboard') && (
                <button
                  className="primary"
                  onClick={() => {
                    setAccountModal('new');
                    setError('');
                  }}
                >
                  <Plus size={18} /> Thêm tài khoản
                </button>
              )}
              {page === 'accounts' && (
                <button
                  className="secondary"
                  onClick={() => {
                    setImportModal(true);
                    setImportResult([]);
                    setImportText('');
                    setError('');
                  }}
                >
                  <Upload size={16} /> Nhập hàng loạt
                </button>
              )}
            </div>
          </div>
          {notice && (
            <div className="notice">
              <CheckCircle2 size={18} />
              {notice}
              <button onClick={() => setNotice('')}>
                <X size={17} />
              </button>
            </div>
          )}
          {error && !accountModal && !workerModal && !importModal && <div className="error-box">{error}</div>}
          {['dashboard', 'workers', 'accounts', 'charts'].includes(page) && (
            <div className="live-line" role="status">
              <b className={live === 'Đã kết nối' ? 'green' : 'neutral'}>
                <span className="dot" /> {live}
              </b>
              <span>
                Analytics · {data.settings?.liveSeconds ?? 60} giây/lượt · tối đa{' '}
                {data.settings?.autoBatch ? 5 : (data.settings?.accounts ?? 5)} tài khoản · số liệu có thể trễ
              </span>
              {!!data.unknown && <span>{num(data.unknown)} requests hôm nay chưa xác định Worker</span>}
            </div>
          )}
          {page === 'charts' && <Charts data={data} open={openWorker} />}
          {page === 'dashboard' && (
            <>
              <div className="summary">
                {summary.map(([label, value, hint], i) => (
                  <div key={label}>
                    <span>{label}</span>
                    <strong>{value}</strong>
                    <small className={i === 2 && down ? 'red' : ''}>{hint}</small>
                  </div>
                ))}
              </div>
              <section className="panel fleet">
                <div className="panel-head">
                  <h2>Trạng thái Workers</h2>
                  <button className="text-btn" onClick={() => go('workers')}>
                    Danh sách đầy đủ <ArrowUpRight size={15} />
                  </button>
                </div>
                <div className="segments">
                  {statuses.map(([key, label, count]) => (
                    <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
                      {label} <b>{count}</b>
                    </button>
                  ))}
                </div>
                {table(
                  [...filtered]
                    .sort((a, b) => Number(b.status === 'down') - Number(a.status === 'down'))
                    .slice(0, 8),
                )}
                {filtered.length > 8 && (
                  <button className="more" onClick={() => setPage('workers')}>
                    Xem cả {filtered.length} Worker
                  </button>
                )}
              </section>
              <div className="dashboard-grid">
                <section className="panel">
                  <div className="panel-head">
                    <div>
                      <h2>Hạn mức theo tài khoản</h2>
                      <p>Requests từ 07:00 theo giờ Việt Nam</p>
                    </div>
                    <button className="text-btn" onClick={() => go('accounts')}>
                      Xem tất cả <ArrowUpRight size={15} />
                    </button>
                  </div>
                  <div className="quota-list">
                    {data.accounts.slice(0, 5).map((a) => (
                      <Quota a={a} day={data.day} key={a.id} />
                    ))}
                    {!data.accounts.length && (
                      <Empty
                        icon={Cloud}
                        title="Chưa kết nối tài khoản"
                        text="Thêm API Token để theo dõi mức sử dụng."
                      />
                    )}
                  </div>
                </section>
                <section className="panel">
                  <div className="panel-head">
                    <h2>Nhật ký gần đây</h2>
                    <button className="text-btn" onClick={() => go('events')}>
                      Xem nhật ký <ArrowUpRight size={15} />
                    </button>
                  </div>
                  {recent.map((e) => (
                    <div className="feed" key={e.id}>
                      <span
                        className={
                          'dot ' + (e.level === 'error' ? 'red' : e.level === 'warn' ? 'amber' : 'neutral')
                        }
                      />
                      <div>
                        {e.message}
                        <small>{e.worker || e.account_name || 'Hệ thống'}</small>
                      </div>
                      <time title={date(e.ts)}>{clock(e.ts * 1000)}</time>
                    </div>
                  ))}
                  {!recent.length && <p className="empty">Chưa có sự kiện</p>}
                </section>
              </div>
            </>
          )}
          {page === 'accounts' && (
            <div className="account-grid">
              {data.accounts.map((a) => (
                <section className="panel account-card" key={a.id}>
                  <div className="account-top">
                    <span className="stat-icon orange">
                      <Cloud size={21} />
                    </span>
                    <div>
                      <h2>{a.name}</h2>
                      <small className="mono">
                        {a.id.slice(0, 10)}…{a.id.slice(-4)}
                      </small>
                    </div>
                    <span className={'pill ' + (a.error ? 'red' : !a.enabled ? 'neutral' : 'green')}>
                      {a.error ? 'Lỗi API' : a.enabled ? 'Đang giám sát' : 'Tạm dừng'}
                    </span>
                  </div>
                  <Quota a={a} day={data.day} />
                  <div className="account-metrics">
                    <div>
                      <small>Workers</small>
                      <b>{data.workers.filter((w) => w.account_id === a.id).length}</b>
                    </div>
                    <div>
                      <small>Lỗi hôm nay</small>
                      <b>{num(a.metrics_day === data.day ? a.errors : null)}</b>
                    </div>
                    <div>
                      <small>Deploy</small>
                      <b>{a.can_deploy ? 'Có token' : 'Chỉ đọc'}</b>
                    </div>
                  </div>
                  <small>
                    Analytics: {date(a.analytics_at)}
                    <br />
                    Danh sách Worker: {date(a.synced_at)}
                  </small>
                  {(a.error || a.analytics_error) && (
                    <div className="error-box">{a.error || a.analytics_error}</div>
                  )}
                  <div className="card-actions">
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() =>
                        run(() => api('/accounts/' + a.id + '/sync', 'POST'), 'Đã kết thúc đồng bộ')
                      }
                    >
                      <RefreshCw size={15} /> Đồng bộ
                    </button>
                    <button className="secondary" onClick={() => setAccountModal(a)}>
                      Chỉnh sửa
                    </button>
                    <button
                      className="danger-text"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm('Xóa tài khoản khỏi Manager? Không xóa Workers trên Cloudflare.'))
                          run(() => api('/accounts/' + a.id, 'DELETE'), 'Đã xóa tài khoản');
                      }}
                    >
                      Xóa
                    </button>
                  </div>
                </section>
              ))}
              {!data.accounts.length && (
                <section className="panel full-width">
                  <Empty
                    icon={Users}
                    title="Thêm tài khoản đầu tiên"
                    text="Bạn chỉ cần Account ID và API Token có quyền đọc."
                    action={
                      <button className="primary" onClick={() => setAccountModal('new')}>
                        <Plus size={16} /> Thêm tài khoản
                      </button>
                    }
                  />
                </section>
              )}
            </div>
          )}
          {page === 'workers' && (
            <section className="panel">
              <div className="filters">
                <div className="search">
                  <Search size={18} />
                  <input
                    placeholder="Tìm Worker, tài khoản..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <select value={accountFilter} onChange={(e) => setAccountFilter(e.target.value)}>
                  <option value="all">Tất cả tài khoản</option>
                  {data.accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <select value={filter} onChange={(e) => setFilter(e.target.value)}>
                  <option value="all">Tất cả trạng thái</option>
                  <option value="up">Hoạt động</option>
                  <option value="down">Lỗi kiểm tra</option>
                  <option value="unknown">Chưa kiểm tra</option>
                </select>
              </div>
              {table(filtered)}
            </section>
          )}
          {page === 'events' && (
            <section className="panel">
              <div className="panel-head">
                <h2>Sự kiện gần đây</h2>
                <span className="muted">{data.events.length} sự kiện</span>
              </div>
              {evtTable(data.events)}
            </section>
          )}
          {page === 'settings' && (
            <div className="settings-grid">
              {data.settings && <SettingsForms config={data.settings} run={run} busy={busy} />}
              <section className="panel settings">
                <span className="stat-icon green">
                  <ShieldCheck size={22} />
                </span>
                <h2>Bảo mật</h2>
                <p>
                  API token mã hóa AES-GCM. Session HttpOnly, SameSite Strict, hết hạn sau 8 giờ. Quyền deploy
                  được bật theo tài khoản.
                </p>
                <small>
                  Không chia sẻ khóa mã hóa hoặc mật khẩu. Nên giới hạn truy cập bổ sung bằng Cloudflare
                  Access.
                </small>
              </section>
            </div>
          )}
          <footer>
            Requests và lỗi thực thi tính theo ngày UTC, bắt đầu lúc 07:00 giờ Việt Nam. Số liệu Cloudflare
            Analytics có thể cập nhật trễ.
          </footer>
        </div>
      </main>
      {accountModal && (
        <Modal
          title={accountModal === 'new' ? 'Thêm tài khoản' : 'Chỉnh sửa tài khoản'}
          close={() => {
            setAccountModal(null);
            setError('');
          }}
        >
          <AccountForm
            account={accountModal === 'new' ? undefined : accountModal}
            busy={busy}
            error={error}
            submit={async (b) => {
              if (
                await run(
                  () => api('/accounts', 'POST', b),
                  'Đã lưu tài khoản; đồng bộ theo Cron hoặc thủ công',
                )
              )
                setAccountModal(null);
            }}
          />
        </Modal>
      )}
      {importModal && (
        <Modal
          title="Import tài khoản hàng loạt"
          close={() => {
            setImportModal(false);
            setError('');
          }}
        >
          <p className="muted">
            Dán JSON array gồm name, id, token, quota (không bắt buộc) và deployToken (không bắt buộc). Tối đa
            10 tài khoản/lô.
          </p>
          <textarea
            className="code-area"
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder={'[{"name":"Nick 01","id":"ACCOUNT_ID","token":"API_TOKEN"}]'}
            rows={8}
          />
          {error && <div className="error-box">{error}</div>}
          {importResult.map((r, i) => (
            <div key={i} className={r.ok ? 'notice' : 'error-box'}>
              {r.id}: {r.ok ? 'Đã lưu' : r.error}
            </div>
          ))}
          <button
            className="primary full"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const accounts = JSON.parse(importText);
                const r = await api('/accounts/import', 'POST', { accounts });
                setImportResult(r.results);
                setImportText('');
              }, 'Đã xử lý import')
            }
          >
            <Upload size={16} /> Import tài khoản
          </button>
        </Modal>
      )}
      {workerModal && (
        <Modal wide title={workerModal.name} close={closeWorker}>
          <p className="muted">
            {workerModal.account_name} ·{' '}
            <a
              target="_blank"
              rel="noreferrer"
              href={
                'https://dash.cloudflare.com/' +
                workerModal.account_id +
                '/workers/services/view/' +
                encodeURIComponent(workerModal.name) +
                '/production'
              }
            >
              Mở trên Cloudflare <ExternalLink size={13} className="inline" />
            </a>
          </p>
          <div className="tabs">
            {[
              ['health', 'Trạng thái'],
              ['charts', 'Biểu đồ'],
              ['code', 'Mã nguồn / Deploy'],
              ['logs', 'Nhật ký'],
            ].map(([k, n]) => (
              <button key={k} className={detail === k ? 'selected' : ''} onClick={() => showDetail(k)}>
                {n}
              </button>
            ))}
          </div>
          {error && <div className="error-box">{error}</div>}
          {detail === 'charts' && <Charts data={data} only={workerModal} />}
          {detail === 'health' && (
            <>
              <div className="detail-stats">
                <Status
                  w={
                    data.workers.find(
                      (w) => w.account_id === workerModal.account_id && w.name === workerModal.name,
                    ) || workerModal
                  }
                />
                <span>
                  HTTP:{' '}
                  {data.workers.find(
                    (w) => w.account_id === workerModal.account_id && w.name === workerModal.name,
                  )?.http_status ?? '—'}
                </span>
                <span>
                  Kiểm tra:{' '}
                  {date(
                    data.workers.find(
                      (w) => w.account_id === workerModal.account_id && w.name === workerModal.name,
                    )?.checked_at ?? null,
                  )}
                </span>
              </div>
              <label>
                URL health check
                <input
                  value={endpoint}
                  onChange={(e) => setEndpoint(e.target.value)}
                  placeholder="https://worker.subdomain.workers.dev/health"
                />
              </label>
              <p className="muted">
                Dùng URL HTTPS trên workers.dev của bạn. Chọn đường dẫn GET chỉ đọc, trả về HTTP 2xx và không
                chuyển hướng.
              </p>
              <div className="actions">
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() =>
                    run(() => api(path(workerModal) + '/endpoint', 'PUT', { endpoint }), 'Đã lưu URL')
                  }
                >
                  Lưu URL
                </button>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => run(() => api(path(workerModal) + '/check', 'POST'), 'Đã kiểm tra endpoint')}
                >
                  Kiểm tra ngay
                </button>
              </div>
            </>
          )}
          {detail === 'code' && (
            <>
              {sourceData ? (
                <>
                  <div className="editor-bar">
                    <span className="mono">{sourceData.part}</span>
                    <button className="secondary" onClick={download}>
                      <Download size={15} /> Tải bản sao
                    </button>
                  </div>
                  <textarea
                    className="code-area"
                    spellCheck={false}
                    rows={18}
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                  <p className="muted">
                    Deploy cập nhật code đang chạy. Chỉ sửa Worker JS một file; dự án nhiều module dùng
                    Wrangler. Hãy tải bản sao trước. Nhập đúng tên Worker để xác nhận.
                  </p>
                  <input
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    placeholder={workerModal.name}
                  />
                  <button
                    className="primary full"
                    disabled={
                      busy ||
                      confirm !== workerModal.name ||
                      !data.accounts.find((a) => a.id === workerModal.account_id)?.can_deploy ||
                      code === sourceData.code
                    }
                    onClick={() =>
                      run(async () => {
                        await api(path(workerModal) + '/source', 'PUT', {
                          code,
                          revision: sourceData.revision,
                          confirm,
                        });
                        setSourceData(null);
                        setCode('');
                        setConfirm('');
                      }, 'Đã gửi deploy thành công')
                    }
                  >
                    <Code2 size={16} /> Deploy code
                  </button>
                  {!data.accounts.find((a) => a.id === workerModal.account_id)?.can_deploy && (
                    <p className="muted">
                      Vào sửa tài khoản, nhập token có quyền Workers Scripts Edit và bật Cho phép deploy.
                    </p>
                  )}
                </>
              ) : (
                <>
                  <p className="muted">
                    {busy ? 'Đang tải mã nguồn…' : 'Mở mã nguồn hoặc tải lại sau khi deploy.'}
                  </p>
                  <button className="secondary" disabled={busy} onClick={() => showDetail('code')}>
                    Tải mã nguồn
                  </button>
                </>
              )}
            </>
          )}
          {detail === 'logs' && (
            <>
              <div className="editor-bar">
                <span>Logs lưu trữ · 60 phút gần nhất</span>
                <button className="secondary" disabled={busy} onClick={() => showDetail('logs')}>
                  <RefreshCw size={16} /> Tải lại
                </button>
              </div>
              <p className="muted">
                Cần bật Workers Logs và cấp quyền Observability Read. Nội dung log có thể chứa dữ liệu nhạy
                cảm.
              </p>
              <pre className="log-view">
                {logData ? JSON.stringify(logData, null, 2) : busy ? 'Đang tải…' : 'Chưa có dữ liệu.'}
              </pre>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
function Quota({ a, day }: { a: A; day: string }) {
  const known = a.metrics_day === day && a.requests !== null;
  const pct = known ? Math.round((a.requests! / a.quota) * 100) : 0;
  return (
    <div className="quota">
      <div>
        <b>{a.name}</b>
        <span>{known ? num(a.requests) + ' / ' + num(a.quota) : 'Chưa có dữ liệu'}</span>
      </div>
      <div className="progress">
        <div
          style={{
            width: Math.min(100, pct) + '%',
            background: pct >= 95 ? 'var(--red)' : pct >= 80 ? 'var(--orange)' : 'var(--blue)',
          }}
        />
      </div>
      <small>{known ? pct + '% hạn mức' : 'Đang chờ Analytics'}</small>
    </div>
  );
}
function Empty({
  icon: Icon,
  title,
  text,
  action,
}: {
  icon: any;
  title: string;
  text: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty">
      <Icon size={27} />
      <b>{title}</b>
      <p>{text}</p>
      {action}
    </div>
  );
}
function AccountForm({
  account,
  busy,
  error,
  submit,
}: {
  account?: A;
  busy: boolean;
  error: string;
  submit: (b: any) => void;
}) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        submit({
          name: f.get('name'),
          id: f.get('id'),
          token: f.get('token'),
          useTokenForDeploy: f.has('allowDeploy'),
          quota: Number(f.get('quota')),
          enabled: f.has('enabled'),
          removeDeploy: !f.has('allowDeploy'),
        });
      }}
    >
      <label>
        Tên tài khoản
        <input
          name="name"
          defaultValue={account?.name}
          required
          maxLength={100}
          placeholder="Tài khoản Cloudflare 01"
        />
      </label>
      <label>
        Account ID
        <input
          name="id"
          defaultValue={account?.id}
          readOnly={!!account}
          pattern="[a-fA-F0-9]{32}"
          required
          placeholder="32 ký tự hex"
        />
      </label>
      <label>
        API Token
        <small style={{ display: 'block', lineHeight: 1.6, fontWeight: 400 }}>
          Quyền cấp Account cho tài khoản này
          <br />
          • Workers Scripts — Edit để deploy, Read nếu chỉ giám sát
          <br />
          • Account Analytics — Read để xem thống kê
          <br />• Workers Observability — Read để xem logs
        </small>
        <input
          type="password"
          name="token"
          autoComplete="off"
          required={!account}
          placeholder={account ? 'Để trống để giữ token đã lưu' : 'Dán API Token tại đây'}
        />
      </label>
      <label className="check">
        <input type="checkbox" name="allowDeploy" defaultChecked={!account || !!account.can_deploy} /> Cho
        phép deploy (cần Workers Scripts Edit)
      </label>
      <label>
        Ngưỡng requests/ngày
        <input name="quota" type="number" min={1} required defaultValue={account?.quota || 100000} />
      </label>
      <label className="check">
        <input type="checkbox" name="enabled" defaultChecked={!account || !!account.enabled} /> Bật giám sát
        tự động
      </label>
      <a
        href="https://dash.cloudflare.com/profile/api-tokens"
        target="_blank"
        rel="noreferrer"
        className="text-btn token-link"
      >
        Tạo API Token <ExternalLink size={14} />
      </a>
      {error && <div className="error-box">{error}</div>}
      <button className="primary full" disabled={busy}>
        {busy ? 'Đang xác thực và lưu…' : 'Lưu tài khoản'}
      </button>
    </form>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
const hourMs = 3600000;

const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  });
function Charts({ data, only, open }: { data: Data; only?: W; open?: (w: W) => void }) {
  const [selected, select] = useState(only?.account_id || 'all');
  const id =
    only?.account_id ||
    (selected === 'all' && data.accounts.length
      ? 'all'
      : data.accounts.find((a) => a.id === selected)?.id || data.accounts[0]?.id);
  const [search, find] = useState(''),
    [version, reload] = useState(0);
  if (!id) return <p>Thêm tài khoản để xem biểu đồ.</p>;
  const workers = only
    ? [only]
    : data.workers.filter(
        (w) =>
          (id === 'all' || w.account_id === id) && w.name.toLowerCase().includes(search.trim().toLowerCase()),
      );
  return (
    <>
      <div className="chart-tools">
        {!only && (
          <>
            <select
              aria-label="Tài khoản"
              value={id}
              onChange={(e) => {
                select(e.target.value);
                find('');
              }}
            >
              <option value="all">Tất cả tài khoản</option>
              {data.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <input
              aria-label="Tìm Worker"
              placeholder="Tìm Worker…"
              value={search}
              onChange={(e) => find(e.target.value)}
            />
          </>
        )}
        <button className="secondary" onClick={() => reload((v) => v + 1)}>
          <RefreshCw size={15} /> Làm mới
        </button>
      </div>

      {!workers.length && <p>Không tìm thấy Worker trong danh sách đã đồng bộ.</p>}
      {data.accounts.map((a) => {
        const group = workers.filter((w) => w.account_id === a.id);
        return group.length ? (
          <section className="chart-group" key={a.id}>
            {id === 'all' && <h2>{a.name}</h2>}
            <AccountCharts
              incoming={data.hourly?.[a.id]}
              id={a.id}
              version={version}
              workers={group}
              open={open}
            />
          </section>
        ) : null;
      })}
    </>
  );
}
function AccountCharts({
  incoming,
  id,
  version,
  workers,
  open,
}: {
  id: string;
  incoming?: Hourly;
  version: number;
  workers: W[];
  open?: (w: W) => void;
}) {
  const [manual, set] = useState<Hourly>(),
    [error, fail] = useState('');
  useEffect(() => {
    let active = true;
    if (incoming && version === 0) return;
    set(undefined);
    fail('');
    if (id)
      api<Hourly>('/accounts/' + id + '/hourly')
        .then((r) => {
          if (active) set(r);
        })
        .catch((e) => {
          if (active) fail(e.message);
        });
    return () => {
      active = false;
    };
  }, [id, version]);
  const result = incoming && incoming.end > (manual?.end || 0) ? incoming : manual;
  const series = new Map<string, number[][]>();
  if (result)
    for (const r of result.rows) {
      const i = (r.hour - result.start) / hourMs;
      if (!Number.isInteger(i) || i < 0 || i >= 24) continue;
      if (!series.has(r.name))
        series.set(
          r.name,
          Array.from({ length: 24 }, () => [0, 0]),
        );
      const point = series.get(r.name)![i];
      point[0] += r.requests;
      point[1] += r.errors;
    }
  return (
    <>
      {error && !result ? (
        <div className="error-box">{error}</div>
      ) : !result ? (
        <p role="status">Đang tải Cloudflare Analytics…</p>
      ) : (
        <>
          <p className="muted">Giờ Việt Nam · 24 mốc giờ đến {clock(result.end)} · Số liệu ước tính</p>
          <div className="chart-grid">
            {workers.map((w) => (
              <WorkerChart
                key={id + w.name}
                w={w}
                open={open}
                start={result.start}
                points={series.get(w.name)}
              />
            ))}
          </div>
        </>
      )}
    </>
  );
}
function WorkerChart({
  w,
  start,
  points,
  open,
}: {
  w: W;
  start: number;
  points?: number[][];
  open?: (w: W) => void;
}) {
  const [index, focus] = useState<number | null>(null);
  const total = (k: number) => points?.reduce((s, p) => s + p[k], 0) ?? 0;
  const requests = total(0),
    errors = total(1);
  const peak = Math.max(0, ...(points || []).map((p) => p[0]));
  const time = (i: number) => clock(start + i * hourMs);
  return (
    <section className="panel worker-chart">
      <div className="chart-title">
        <div>
          <h2>{w.name}</h2>
        </div>
        {open && (
          <button className="icon-btn" aria-label={'Chi tiết ' + w.name} onClick={() => open(w)}>
            <ArrowUpRight size={17} />
          </button>
        )}
      </div>
      {!points ? (
        <p className="muted">Cloudflare chưa ghi nhận dữ liệu trong khoảng này.</p>
      ) : (
        <>
          <div className="chart-summary">
            {['Requests', 'Lỗi', 'Tỷ lệ lỗi'].map((label, i) => (
              <div key={label}>
                <small>{label}</small>
                <strong>
                  {i === 0 ? num(requests) : i === 1 ? num(errors) : errorRate(errors, requests)}
                </strong>
              </div>
            ))}
          </div>
          <div className="chart-readout">
            {index === null
              ? 'Cao nhất: ' + num(peak) + ' requests/giờ'
              : time(index) + ' · ' + num(points[index][0]) + ' requests · ' + num(points[index][1]) + ' lỗi'}
          </div>
          <div className="hour-bars" onMouseLeave={() => focus(null)}>
            {points.map(([r, e], i) => (
              <button
                key={i}
                aria-label={time(i) + ' ' + r + ' requests, ' + e + ' lỗi'}
                onMouseEnter={() => focus(i)}
                onFocus={() => focus(i)}
                onBlur={() => focus(null)}
                onClick={() => focus(i)}
              >
                <span style={{ height: (100 * r) / (peak || 1) + '%', minHeight: r ? 3 : 0 }}>
                  {e > 0 && <i style={{ height: Math.min(100, (100 * e) / Math.max(1, r)) + '%' }} />}
                </span>
              </button>
            ))}
          </div>
          <div className="hour-axis">
            {[0, 6, 12, 18, 23].map((i) => (
              <span key={i}>{time(i)}</span>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
type Preferences = {
  chat: string;
  enabled: boolean;
  hasToken: boolean;
  commands: boolean;
  liveSeconds: number;
  autoBatch: boolean;
  syncMinutes: number;
  healthMinutes: number;
  accounts: number;
  checks: number;
};
function SettingsForms({
  config,
  run,
  busy,
}: {
  config: Preferences;
  run: (fn: () => Promise<any>, message: string, refresh?: boolean) => Promise<boolean>;
  busy: boolean;
}) {
  const [auto, setAuto] = useState(config.autoBatch);
  const [dirty, mark] = useState(false);
  const [chat, setChat] = useState(config.chat);
  const [found, setFound] = useState<{ chats: { id: string; name: string }[]; full: boolean }>();
  const [looking, setLooking] = useState(false);
  const [lookupError, setLookupError] = useState('');
  function clearLookup() {
    setFound(undefined);
    setLookupError('');
  }
  async function lookup(form: HTMLFormElement) {
    const token = new FormData(form).get('token');
    clearLookup();
    setLooking(true);
    try {
      setFound(await api('/telegram/chats', 'POST', { token }));
    } catch (e) {
      setLookupError((e as Error).message);
    } finally {
      setLooking(false);
    }
  }
  return (
    <>
      <form
        className="panel settings"
        onChange={() => mark(true)}
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget,
            f = new FormData(form);
          const ok = await run(
            () =>
              api('/settings/telegram', 'PUT', {
                enabled: f.has('enabled'),
                chat: f.get('chat'),
                token: f.get('token'),
              }),
            'Đã lưu thông báo Telegram',
          );
          if (ok) {
            (form.elements.namedItem('token') as HTMLInputElement).value = '';
            mark(false);
            clearLookup();
            setChat(String(f.get('chat') || '').trim());
          }
        }}
      >
        <div className="panel-head">
          <h2>
            <Send size={18} /> Thông báo Telegram
          </h2>
          <span className={'pill ' + (config.enabled ? 'green' : 'neutral')}>
            {config.enabled ? 'Đang bật' : 'Đang tắt'}
          </span>
        </div>
        <p>Thông báo khi URL lỗi 3 lần liên tiếp, phục hồi hoặc mức dùng đạt 80% và 95% hạn mức.</p>
        <label>
          Bot Token
          <input
            name="token"
            onChange={clearLookup}
            type="password"
            autoComplete="new-password"
            disabled={looking || busy}
            placeholder={config.hasToken ? 'Đã lưu · Để trống để giữ token' : 'Token từ @BotFather'}
          />
        </label>
        <label>
          Chat ID
          <input
            name="chat"
            disabled={looking || busy}
            value={chat}
            onChange={(e) => setChat(e.target.value)}
            placeholder="-1001234567890 hoặc @ten_kenh"
          />
        </label>
        <div className="lookup">
          <small>Gửi /start cho bot hoặc gửi lệnh trong nhóm, rồi tìm và chọn đúng cuộc trò chuyện.</small>
          <button
            type="button"
            className="secondary"
            disabled={busy || looking}
            onClick={(e) => lookup(e.currentTarget.form!)}
          >
            <Search size={15} />
            {looking ? 'Đang tìm…' : 'Tìm Chat ID'}
          </button>
          <div aria-live="polite">
            {lookupError && <small className="red">{lookupError}</small>}
            {found && (
              <>
                <small>
                  {found.chats.length
                    ? 'Chọn nơi nhận để điền Chat ID.'
                    : 'Chưa thấy tin nhắn. Gửi /start cho đúng bot rồi tìm lại hoặc nhập ID thủ công.'}
                </small>
                <div className="chat-options">
                  {found.chats.map((c) => (
                    <button
                      type="button"
                      key={c.id}
                      disabled={busy}
                      aria-pressed={c.id === chat}
                      onClick={() => {
                        setChat(c.id);
                        mark(true);
                      }}
                    >
                      <span>{c.name}</span>
                      <code>{c.id}</code>
                    </button>
                  ))}
                </div>
                {found.full && (
                  <small>
                    Đã đọc 100 cập nhật đầu tiên. Nếu thiếu cuộc trò chuyện, hãy nhập ID thủ công.
                  </small>
                )}
              </>
            )}
          </div>
        </div>
        <label className="check">
          <input name="enabled" type="checkbox" defaultChecked={config.enabled} disabled={looking || busy} />
          Bật thông báo Telegram
        </label>
        <small>Thông tin được mã hóa trong D1. Lưu trước khi gửi thử.</small>
        <div className="actions">
          <button className="primary" disabled={looking || busy}>
            Lưu Telegram
          </button>
          <button
            type="button"
            className="secondary"
            disabled={looking || busy || dirty || !config.enabled}
            onClick={() => run(() => api('/telegram/test', 'POST'), 'Đã gửi tin nhắn thử', false)}
          >
            Gửi tin nhắn thử
          </button>
        </div>
        <div>
          <strong>Lệnh Telegram · {config.commands ? 'Đang bật' : 'Đang tắt'}</strong>
          <small>
            Chỉ chat cá nhân đã lưu có thể xem báo cáo. Gõ /help để xem lệnh. Tắt lệnh trước khi đổi token
            hoặc Chat ID.
          </small>
          <button
            type="button"
            className="secondary"
            style={{ marginTop: 10 }}
            disabled={dirty || looking || busy || !config.hasToken || !/^\d+$/.test(config.chat)}
            onClick={() =>
              run(
                () => api('/telegram/commands', 'POST', { enable: !config.commands }),
                config.commands ? 'Đã tắt lệnh bot' : 'Đã bật lệnh bot',
              )
            }
          >
            {config.commands ? 'Tắt lệnh bot' : 'Bật lệnh bot'}
          </button>
        </div>
      </form>
      <form
        className="panel settings"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const values = Object.fromEntries([...f.entries()].map(([k, v]) => [k, Number(v)]));
          run(
            () => api('/settings/schedule', 'PUT', { ...values, autoBatch: auto }),
            'Đã lưu chu kỳ giám sát',
          );
        }}
      >
        <h2>
          <Clock size={18} /> Chu kỳ giám sát
        </h2>
        <p>
          Khi mở dashboard, số liệu được lưu vào D1 để dùng chung với Telegram. Cron kiểm tra mỗi 5 phút và
          chỉ lấy Analytics khi cần.
        </p>
        <label>
          Cập nhật khi đang xem
          <select name="liveSeconds" defaultValue={config.liveSeconds} disabled={busy}>
            {[30, 60, 120].map((n) => (
              <option key={n} value={n}>
                {n} giây
              </option>
            ))}
          </select>
        </label>
        <label>
          Đồng bộ nền (phút)
          <input
            type="number"
            name="syncMinutes"
            min={5}
            max={1440}
            step={5}
            defaultValue={config.syncMinutes}
            required
            disabled={busy}
          />
        </label>
        <label>
          Kiểm tra URL (phút)
          <input
            type="number"
            name="healthMinutes"
            min={5}
            max={1440}
            step={5}
            defaultValue={config.healthMinutes}
            required
            disabled={busy}
          />
        </label>
        <small>Nhập từ 5 đến 1.440 phút, theo bước 5 phút. Kiểm tra URL chạy độc lập.</small>
        <details className="batch-settings">
          <summary>Cài đặt nâng cao · {auto ? 'Tự động' : 'Tùy chỉnh'}</summary>
          <label className="check">
            <input
              type="checkbox"
              checked={auto}
              disabled={busy}
              onChange={(e) => setAuto(e.target.checked)}
            />
            Tự động chọn số mục mỗi lượt
          </label>
          <small>
            Tối đa 5 tài khoản và 12 URL, ưu tiên mục đến hạn. Các tài khoản trực tiếp được luân phiên.
          </small>
          <div hidden={auto}>
            <label>
              Tài khoản mỗi lượt (1–5)
              <input
                type="number"
                name="accounts"
                min={1}
                max={5}
                defaultValue={config.accounts}
                required
                disabled={busy}
              />
            </label>
            <label>
              URL mỗi lượt (1–12)
              <input
                type="number"
                name="checks"
                min={1}
                max={12}
                defaultValue={config.checks}
                required
                disabled={busy}
              />
            </label>
          </div>
        </details>
        <button className="primary" disabled={busy}>
          Lưu chu kỳ
        </button>
      </form>
    </>
  );
}
