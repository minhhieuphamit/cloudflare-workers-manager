import { withLock, AccountBusy } from './lock';
import { today } from './today';
import { hourly, utcDay } from './cf';
import { readToken, storeMetrics, type Env, type Account } from './monitor';
import { settings, schedule } from './settings';

export async function dashboard(env: Env) {
  const [accounts, workers, events, prefs] = await Promise.all([
    env.DB.prepare(
      'SELECT id,name,quota,enabled,synced_at,analytics_at,unknown_requests,error,analytics_error,requests,errors,metrics_day,deploy_token IS NOT NULL AS can_deploy FROM accounts ORDER BY name',
    ).all(),
    env.DB.prepare(
      'SELECT w.*,a.name AS account_name FROM workers w JOIN accounts a ON a.id=w.account_id ORDER BY a.name,w.name',
    ).all(),
    env.DB.prepare(
      'SELECT e.*,a.name AS account_name FROM events e LEFT JOIN accounts a ON e.account_id=a.id ORDER BY e.id DESC LIMIT 200',
    ).all(),
    settings(env),
  ]);
  return {
    accounts: accounts.results,
    workers: workers.results,
    events: events.results,
    day: utcDay(),
    settings: prefs,
  };
}

// One hibernating object per deployment. No timers or Analytics calls without viewers.
export class LiveHub {
  state: DurableObjectState;
  env: Env;
  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }
  async fetch(req: Request) {
    const [client, server] = Object.values(new WebSocketPair());
    const expires = Number(req.headers.get('x-session-expiry'));
    if (!Number.isFinite(expires) || expires <= Date.now()) return new Response(null, { status: 401 });
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ expires });
    if ((await this.state.storage.getAlarm()) === null) await this.state.storage.setAlarm(Date.now() + 500);
    return new Response(null, { status: 101, webSocket: client });
  }
  sockets() {
    return this.state.getWebSockets().filter((ws) => {
      if (ws.deserializeAttachment()?.expires > Date.now()) return ws.readyState === 1;
      ws.close(4001, 'Expired');
      return false;
    });
  }
  async alarm() {
    if (!this.sockets().length) return;
    const cfg = await schedule(this.env);
    const limit = cfg.autoBatch ? 5 : cfg.accounts;
    await this.state.storage.setAlarm(Date.now() + cfg.liveSeconds * 1000);
    const cursor = (await this.state.storage.get<string>('cursor')) || '';
    const { results } = await this.env.DB.prepare(
      'SELECT id,token FROM accounts WHERE enabled=1 ORDER BY id<=?, id LIMIT ?',
    )
      .bind(cursor, limit)
      .all<Account>();
    if (results.length === limit) await this.state.storage.put('cursor', results[limit - 1].id);
    const reports = await Promise.all(
      results.map(async (a) => {
        try {
          const series = await hourly(a.id, await readToken(this.env, a));
          if (series.rows.some((r) => !Number.isFinite(r.hour))) throw Error('Missing hour');
          const day = utcDay(),
            totals = today(series, day);
          if (!totals) throw Error('Invalid Analytics');
          await withLock(
            this.env,
            a.id,
            async () => {
              const current = await this.env.DB.prepare('SELECT * FROM accounts WHERE id=? AND enabled=1')
                .bind(a.id)
                .first<Account>();
              if (!current || current.token !== a.token) throw Error('Account changed');
              await storeMetrics(this.env, current, totals, day, Math.floor(series.end / 1000));
            },
            2,
          ).catch((e) => {
            if (!(e instanceof AccountBusy)) throw e;
          });
          return { id: a.id, series };
        } catch {
          return { id: a.id, series: null };
        }
      }),
    );
    const snapshot = await dashboard(this.env);
    const message = JSON.stringify({ snapshot, reports });
    for (const ws of this.sockets()) {
      try {
        ws.send(message);
      } catch {
        ws.close(1011, 'Reconnect');
      }
    }
  }
  webSocketMessage(ws: WebSocket) {
    ws.close(1008, 'Read only');
  }
  webSocketClose(ws: WebSocket) {
    ws.close(1000);
  }
  webSocketError(ws: WebSocket) {
    ws.close(1011);
  }
}
