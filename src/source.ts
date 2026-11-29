/**
 * The `share/ntfy` source: the shares sent to an ntfy topic, live. The last
 * few are kept in memory and in the plugin's RAM cache folder
 * (`ctx.cacheDir`, a tmpfs), never on disk: a restart of Kiosko keeps them,
 * a reboot forgets them (and the first connection asks ntfy for the last
 * hour instead), and the SSD doesn't pay for links that last half an hour.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defineSource, t, type Infer, type SourceContext } from '@kiosko/sdk';
import { demoNtfy } from './demo.ts';
import { L } from './i18n.ts';
import { baseUrl, hostOf, runNtfy, validTopics, type ConnDeps, type ConnState, type NtfyEvent } from './ntfy.ts';
import type { Share } from './shares.ts';

export const VERSION = '0.1.1';
export const AGENT = `kiosko-plugin-share/${VERSION}`;
export const NTFY_SOURCE = 'share/ntfy';
/** Shares kept by the source (the widgets show the newest few of them). */
export const KEPT = 20;

/** What `share/ntfy` gives the widgets. */
export interface NtfyData {
  state: ConnState;
  server: string;
  topics: string[];
  error?: string;
  /** Newest first. */
  shares: Share[];
}

export const ntfyOptions = t.object({
  url: t.string({
    default: 'https://ntfy.sh',
    format: 'url',
    risk: 'network',
    placeholder: 'https://ntfy.sh',
    label: L('ntfy server', 'Servidor ntfy', 'ntfy-Server', 'ntfy 服务器', 'ntfy 伺服器'),
    help: L(
      'https://ntfy.sh or your own (https://ntfy.example.com).',
      'https://ntfy.sh o el tuyo (https://ntfy.example.com).',
      'https://ntfy.sh oder dein eigener (https://ntfy.example.com).',
      'https://ntfy.sh 或你自建的服务器（https://ntfy.example.com）。',
      'https://ntfy.sh 或你自架的伺服器（https://ntfy.example.com）。',
    ),
  }),
  topics: t.list(t.string({ placeholder: 'share-to-panel-k3x9' }), {
    default: [],
    max: 5,
    label: L('Topics', 'Temas', 'Themen', '主题', '主題'),
    help: L(
      'The topic your phone shares to with the ntfy app. On ntfy.sh anyone who knows a topic can send to it: pick a name hard to guess, or protect it with a token. Empty: no ntfy.',
      'El tema al que compartes desde el móvil con la app de ntfy. En ntfy.sh cualquiera que sepa el nombre de un tema puede enviar a él: elige un nombre difícil de adivinar, o protégelo con un token. Vacío: sin ntfy.',
      'Das Thema, an das du vom Handy mit der ntfy-App teilst. Auf ntfy.sh kann jeder an ein Thema senden, der seinen Namen kennt: wähle einen schwer zu erratenden Namen oder schütze es mit einem Token. Leer: kein ntfy.',
      '手机通过 ntfy 应用分享到的主题。在 ntfy.sh 上，知道主题名的人都能向它发送：请取难以猜到的名称，或用令牌保护。留空 = 不用 ntfy。',
      '手機透過 ntfy 應用程式分享到的主題。在 ntfy.sh 上，知道主題名稱的人都能向它傳送：請取難以猜到的名稱，或用權杖保護。留空 = 不用 ntfy。',
    ),
  }),
  token: t.string({
    default: '',
    secret: true,
    label: L('Access token', 'Token de acceso', 'Zugriffstoken', '访问令牌', '存取權杖'),
    help: L('An ntfy access token (tk_…), for a protected topic.', 'Un token de acceso de ntfy (tk_…), para un tema protegido.', 'Ein ntfy-Zugriffstoken (tk_…) für ein geschütztes Thema.', 'ntfy 访问令牌（tk_…），用于受保护的主题。', 'ntfy 存取權杖（tk_…），用於受保護的主題。'),
  }),
  sinceMs: t.duration({
    default: 3_600_000,
    advanced: true,
    label: L('On start, fetch the last', 'Al empezar, traer los de las últimas', 'Beim Start die letzten holen', '启动时获取最近', '啟動時取得最近'),
    help: L(
      'How far back to ask ntfy the first time. After that it resumes from the last message it saw. 0: only new ones.',
      'Hasta cuándo preguntar a ntfy la primera vez. Después sigue desde el último mensaje que vio. 0: solo los nuevos.',
      'Wie weit ntfy beim ersten Mal zurück gefragt wird. Danach geht es ab der letzten gesehenen Nachricht weiter. 0: nur neue.',
      '首次连接时向 ntfy 获取多久之前的消息。之后从看到的最后一条继续。0 = 只要新的。',
      '首次連線時向 ntfy 取得多久之前的訊息。之後從看到的最後一則繼續。0 = 只要新的。',
    ),
  }),
});

export type NtfySourceOptions = Infer<typeof ntfyOptions>;

interface Saved {
  v: 1;
  sig: string;
  lastId?: string;
  shares: Share[];
}

export const cacheFileOf = (dir: string): string => join(dir, 'ntfy-shares.json');

/** Which server and topics a cache file belongs to. */
export const signature = (o: Pick<NtfySourceOptions, 'url' | 'topics'>): string => `${baseUrl(o.url)}|${validTopics(o.topics).sort().join(',')}`;

export interface WatchDeps extends Partial<Omit<ConnDeps, 'signal' | 'agent'>> {
  emitDelayMs?: number;
  saveDelayMs?: number;
}

/** What `watch` does, with what it uses injectable for tests. Returns its stop. */
export function startWatch(ctx: SourceContext<NtfySourceOptions>, emit: (d: NtfyData) => void, deps: WatchDeps = {}): () => Promise<void> {
  const o = ctx.options;
  const topics = validTopics(o.topics);
  const server = hostOf(o.url);
  if (!topics.length || !o.url.trim()) {
    emit({ state: 'unconfigured', server, topics: [], shares: [] });
    return async () => {};
  }
  const ac = new AbortController();
  const stopAll = () => ac.abort();
  ctx.signal.addEventListener('abort', stopAll, { once: true });
  let shares: Share[] = [];
  let lastId: string | undefined;
  let status: { state: ConnState; error?: string } = { state: 'connecting' };
  let emitTimer: ReturnType<typeof setTimeout> | undefined;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  const sig = signature(o);
  const file = cacheFileOf(ctx.cacheDir);

  const publish = () => {
    if (emitTimer || ac.signal.aborted) return;
    emitTimer = setTimeout(() => {
      emitTimer = undefined;
      if (!ac.signal.aborted) emit({ ...status, server, topics, shares });
    }, deps.emitDelayMs ?? 100);
  };
  // Writes one after another (two at once would race on the same .tmp file); `writing` is the last.
  let writing: Promise<void> = Promise.resolve();
  const write = (): Promise<void> => {
    saveTimer = undefined;
    const body: Saved = { v: 1, sig, ...(lastId ? { lastId } : {}), shares };
    writing = writing.then(async () => {
      try {
        await mkdir(ctx.cacheDir, { recursive: true });
        await writeFile(`${file}.tmp`, JSON.stringify(body));
        await rename(`${file}.tmp`, file);
      } catch {
        /* kept in memory only */
      }
    });
    return writing;
  };
  const save = () => {
    if (saveTimer) return;
    saveTimer = setTimeout(() => void write(), deps.saveDelayMs ?? 2000);
    saveTimer.unref?.();
  };

  const sink = {
    event(e: NtfyEvent) {
      if (e.kind === 'share') {
        lastId = e.id;
        if (e.share && !shares.some((s) => s.id === e.share!.id && s.at === e.share!.at)) {
          shares = [e.share, ...shares.filter((s) => s.id !== e.share!.id)].sort((a, b) => b.at - a.at).slice(0, KEPT);
          publish();
        }
      } else if (e.kind === 'delete') {
        lastId = e.id;
        const n = shares.length;
        shares = shares.filter((s) => s.id !== `ntfy:${e.key}`);
        if (shares.length !== n) publish();
      }
      save();
    },
    status(s: typeof status) {
      if (s.state === status.state && s.error === status.error) return;
      status = s;
      if (s.state === 'auth' || s.state === 'retrying') ctx.log(`${server}: ${s.state}${s.error ? ` (${s.error})` : ''}`);
      publish();
    },
    lastId: () => lastId,
  };

  void (async () => {
    try {
      const saved = JSON.parse(await readFile(file, 'utf8')) as Saved;
      if (saved?.v === 1 && saved.sig === sig && Array.isArray(saved.shares)) {
        shares = saved.shares;
        lastId = saved.lastId;
      }
    } catch {
      /* nothing kept */
    }
    if (ac.signal.aborted) return;
    publish();
    await runNtfy({ url: o.url, topics, token: o.token, sinceMs: o.sinceMs }, sink, {
      fetch: deps.fetch ?? fetch,
      signal: ac.signal,
      agent: AGENT,
      log: (m) => ctx.log(m),
      ...(deps.sleep ? { sleep: deps.sleep } : {}),
      ...(deps.backoffMs ? { backoffMs: deps.backoffMs } : {}),
      ...(deps.pollMs ? { pollMs: deps.pollMs } : {}),
      ...(deps.idleMs ? { idleMs: deps.idleMs } : {}),
    });
  })();

  // Kiosko calls it and moves on; it resolves once what was pending is on file (the tests wait for it).
  return (): Promise<void> => {
    ac.abort();
    ctx.signal.removeEventListener('abort', stopAll);
    clearTimeout(emitTimer);
    if (saveTimer) {
      clearTimeout(saveTimer);
      return write();
    }
    return writing;
  };
}

export const ntfySource = defineSource<typeof ntfyOptions, NtfyData>({
  id: 'ntfy',
  name: L('Shares from ntfy', 'Compartidos por ntfy', 'Über ntfy geschickt', '来自 ntfy 的分享', '來自 ntfy 的分享'),
  description: L(
    'Links and texts sent to an ntfy topic, for instance from your phone\'s share menu with the ntfy app. Live; the last few kept in RAM, never on disk.',
    'Los enlaces y textos enviados a un tema de ntfy, por ejemplo desde el menú Compartir del móvil con la app de ntfy. En directo; los últimos se guardan en RAM, nunca en disco.',
    'Links und Texte, die an ein ntfy-Thema gesendet werden, etwa über das Teilen-Menü deines Handys mit der ntfy-App. Live; die letzten im RAM, nie auf der Platte.',
    '发送到 ntfy 主题的链接和文字，例如在手机上通过 ntfy 应用的分享菜单发送。实时接收；最近几条保存在内存中，从不写入磁盘。',
    '傳送到 ntfy 主題的連結和文字，例如在手機上透過 ntfy 應用程式的分享選單傳送。即時接收；最近幾則保存在記憶體中，從不寫入磁碟。',
  ),
  options: ntfyOptions,
  watch: (ctx, emit) => startWatch(ctx, emit),
  demo: ({ now, locale }) => demoNtfy(now, locale),
});
