/**
 * The widgets:
 *
 * - **Share to panel** («Pásalo al panel», `share/qr`): the newest link or text sent with a
 *   push (`POST /api/push/<name>`) or to an ntfy topic, big with its QR;
 *   the last few take turns. It keeps its tile for a minute when a new one
 *   comes, goes away when it runs out, and passes its turn while there is
 *   nothing to share.
 * - **Next call's link** (`share/call`): the next meeting's Teams, Meet,
 *   Zoom or Jitsi link as a QR, a few minutes before it starts, from the
 *   Calendar plugin. A widget of its own so a calendar that can't be read
 *   never holds back the shares.
 */
import { defineWidget, matchFilter, t, type Graphics, type Infer } from '@kiosko/sdk';
import { classify } from './classify.ts';
import { demoMeetings, demoNtfy, demoPush } from './demo.ts';
import { drawHint, drawView, viewOf, type Ctx } from './draw.ts';
import { fill, L } from './i18n.ts';
import * as T from './labels.ts';
import { nextCall } from './meeting.ts';
import { isFresh, liveShares, pickIndex, pushNameExists, sharesFromPush, type Share } from './shares.ts';
import { NTFY_SOURCE, type NtfyData } from './source.ts';

export const PUSH_SOURCE = 'core/push';
export const CALENDAR_SOURCE = 'calendar/events';
const MIN = 60_000;

const domainsOption = () =>
  t.list(t.string({ placeholder: 'example.com' }), {
    default: [],
    max: 50,
    label: L('Only links to these domains', 'Solo enlaces a estos dominios', 'Nur Links zu diesen Domains', '只允许这些域名的链接', '只允許這些網域的連結'),
    help: L(
      'Empty: any. example.com also allows its subdomains (docs.example.com). A web link to any other domain shows its domain, without a QR.',
      'Vacío: cualquiera. example.com permite también sus subdominios (docs.example.com). Un enlace web a otro dominio muestra el dominio, sin QR.',
      'Leer: alle. example.com erlaubt auch seine Subdomains (docs.example.com). Ein Weblink zu einer anderen Domain zeigt die Domain, ohne QR-Code.',
      '留空 = 不限。example.com 也包括其子域名（docs.example.com）。指向其他域名的网页链接只显示域名，不生成二维码。',
      '留空 = 不限。example.com 也包括其子網域（docs.example.com）。指向其他網域的網頁連結只顯示網域，不產生 QR 碼。',
    ),
  });

export const qrOptions = t.object({
  pushName: t.string({
    default: 'share',
    placeholder: 'share',
    choices: { source: PUSH_SOURCE, list: 'names' },
    label: L('Push name', 'Nombre del push', 'Push-Name', '推送名称', '推送名稱'),
    help: L(
      'Set it up in Settings → Push; then POST {"url": …} or {"text": …} to /api/push/<name>. Empty: no push. The ntfy topic is in Settings → Data sources.',
      'Se crea en Ajustes → Push; después, POST {"url": …} o {"text": …} a /api/push/<nombre>. Vacío: sin push. El tema de ntfy está en Ajustes → Fuentes de datos.',
      'Unter Einstellungen → Push anlegen; dann POST {"url": …} oder {"text": …} an /api/push/<name>. Leer: kein Push. Das ntfy-Thema steht unter Einstellungen → Datenquellen.',
      '在“设置 → 推送”中创建；然后向 /api/push/<名称> 发送 POST {"url": …} 或 {"text": …}。留空 = 不用推送。ntfy 主题在“设置 → 数据源”中。',
      '在「設定 → 推送」中建立；然後向 /api/push/<名稱> 傳送 POST {"url": …} 或 {"text": …}。留空 = 不用推送。ntfy 主題在「設定 → 資料來源」中。',
    ),
  }),
  ttlMs: t.duration({
    default: 30 * MIN,
    label: L('Each share lasts', 'Cada envío dura', 'Jeder Eintrag bleibt', '每条分享显示', '每則分享顯示'),
    help: L(
      'Unless it says otherwise (ttlMs). Then it goes away, and with nothing left the widget passes its turn. 0: until newer ones push it out.',
      'Salvo que el envío diga otra cosa (ttlMs). Luego desaparece y, si no queda nada, el widget cede su turno. 0: hasta que lo desplacen otros más nuevos.',
      'Sofern er nichts anderes sagt (ttlMs). Danach verschwindet er, und ohne weitere überlässt das Widget seinen Platz. 0: bis neuere ihn verdrängen.',
      '除非分享本身另有指定（ttlMs）。之后消失；没有剩余分享时，此小组件让出轮播机会。0 = 直到被更新的分享挤掉。',
      '除非分享本身另有指定（ttlMs）。之後消失；沒有剩餘分享時，此小工具讓出輪播機會。0 = 直到被更新的分享擠掉。',
    ),
  }),
  maxShares: t.integer({
    default: 5,
    min: 1,
    max: 20,
    label: L('Shares to cycle through', 'Envíos que se alternan', 'Einträge im Wechsel', '轮流显示的分享数', '輪流顯示的分享數'),
    help: L('The newest ones still on. 1: only the newest.', 'Los más nuevos que sigan vigentes. 1: solo el más nuevo.', 'Die neuesten, die noch gelten. 1: nur der neueste.', '仍有效的最新几条。1 = 只显示最新一条。', '仍有效的最新幾則。1 = 只顯示最新一則。'),
  }),
  rotateMs: t.duration({
    default: 20_000,
    label: L('Show each for', 'Mostrar cada uno durante', 'Jeden Eintrag zeigen für', '每条显示', '每則顯示'),
    help: L('A new one is shown alone for its first minute. 0: always the newest.', 'Uno nuevo se muestra solo durante su primer minuto. 0: siempre el más nuevo.', 'Ein neuer wird in seiner ersten Minute allein gezeigt. 0: immer der neueste.', '新的分享在第一分钟内单独显示。0 = 始终显示最新的。', '新的分享在第一分鐘內單獨顯示。0 = 始終顯示最新的。'),
    advanced: true,
  }),
  domains: domainsOption(),
  showPassword: t.boolean({
    default: false,
    label: L('Show Wi-Fi passwords', 'Mostrar las contraseñas de Wi-Fi', 'WLAN-Passwörter zeigen', '显示 Wi-Fi 密码', '顯示 Wi-Fi 密碼'),
    help: L(
      'Written under the network name, for whoever can\'t scan. Off: only in the QR.',
      'Escrita bajo el nombre de la red, para quien no pueda escanear. Apagado: solo en el QR.',
      'Unter dem Netznamen, für alle, die nicht scannen können. Aus: nur im QR-Code.',
      '写在网络名称下方，方便无法扫码的人。关闭 = 只在二维码中。',
      '寫在網路名稱下方，方便無法掃描的人。關閉 = 只在 QR 碼中。',
    ),
  }),
});

export type QrOptions = Infer<typeof qrOptions>;

/** Every share the widget's inputs have, newest first: the push name's and the ntfy topic's. */
export function sharesOf(sources: Record<string, unknown>, o: Pick<QrOptions, 'pushName'>): Share[] {
  const ntfy = sources[NTFY_SOURCE] as NtfyData | undefined;
  return [...sharesFromPush(sources[PUSH_SOURCE], o.pushName), ...(Array.isArray(ntfy?.shares) ? ntfy.shares : [])];
}

export const liveOf = (sources: Record<string, unknown>, o: QrOptions, now: number): Share[] => liveShares(sharesOf(sources, o), now, o);

/** Whether some input is set up: the push name exists, or the source has ntfy topics. */
export function configured(sources: Record<string, unknown>, o: Pick<QrOptions, 'pushName'>): boolean {
  const ntfy = sources[NTFY_SOURCE] as NtfyData | undefined;
  return pushNameExists(sources[PUSH_SOURCE], o.pushName) || (!!ntfy && ntfy.state !== 'unconfigured');
}

function paintShare(g: Graphics, ctx: Ctx, live: Share[], now: number, rotateMs: number, domains: readonly string[], showPassword: boolean): boolean {
  const i = pickIndex(live, now, rotateMs);
  const share = live[i];
  if (!share) return false;
  const cls = classify(share, { domains });
  if (!cls) return false;
  drawView(g, ctx, viewOf(ctx, share, cls, { showPassword, index: i, count: live.length }));
  return true;
}

export const qr = defineWidget({
  id: 'qr',
  name: L('Share to panel', 'Pásalo al panel', 'Ans Panel schicken', '发送到副屏', '傳到面板'),
  description: L(
    'Send a link or a short text from your phone or computer, and the panel shows it big with a QR code another device can scan from across the room: by push (an iOS Shortcut, Android, curl) or an ntfy topic (the phone\'s share menu). Wi-Fi codes become a «join the Wi-Fi» card. Only web, Wi-Fi, phone, e-mail and map links become a QR, and the domain is always in sight.',
    'Envía un enlace o un texto corto desde el móvil o el ordenador y el panel lo muestra en grande con un código QR que otro dispositivo puede escanear desde el otro lado de la sala: por push (un atajo de iOS, Android, curl) o un tema de ntfy (el menú Compartir del móvil). Los códigos de Wi-Fi salen como una tarjeta «Conéctate a la Wi-Fi». Solo los enlaces web, de Wi-Fi, teléfono, correo y mapas se convierten en QR, y el dominio siempre está a la vista.',
    'Sende einen Link oder einen kurzen Text vom Handy oder Computer, und das Panel zeigt ihn groß mit einem QR-Code, den ein anderes Gerät quer durch den Raum scannt: per Push (iOS-Kurzbefehl, Android, curl) oder über ein ntfy-Thema (das Teilen-Menü des Handys). WLAN-Codes werden zur Karte «Mit dem WLAN verbinden». Nur Web-, WLAN-, Telefon-, E-Mail- und Kartenlinks werden zum QR-Code, und die Domain ist immer zu sehen.',
    '从手机或电脑发送一个链接或一段短文字，副屏就会大字显示，并附上二维码，另一台设备隔着房间也能扫描：通过推送（iOS 快捷指令、Android、curl）或 ntfy 主题（手机的分享菜单）。Wi-Fi 码会显示为“连接 Wi-Fi”卡片。只有网页、Wi-Fi、电话、邮件和地图链接会转成二维码，且域名始终清楚可见。',
    '從手機或電腦傳送一個連結或一段短文字，面板就會大字顯示，並附上 QR 碼，另一台裝置隔著房間也能掃描：透過推送（iOS 捷徑、Android、curl）或 ntfy 主題（手機的分享選單）。Wi-Fi 碼會顯示為「連線 Wi-Fi」卡片。只有網頁、Wi-Fi、電話、郵件和地圖連結會轉成 QR 碼，且網域始終清楚可見。',
  ),
  icon: 'qr-code',
  category: 'productivity',
  tags: ['qr', 'share', 'link', 'wifi', 'push', 'ntfy', 'phone'],
  size: { min: { w: 120, h: 36 }, preferred: { w: 480, h: 240 } },
  sources: [PUSH_SOURCE, NTFY_SOURCE],
  options: qrOptions,
  redraw: ({ options, sources, now }) => {
    const live = liveOf(sources, options, now);
    return live.length > 1 && options.rotateMs > 0 ? { everyMs: Math.max(5000, options.rotateMs) } : 'minute';
  },
  urgent: ({ options, sources, now }) => isFresh(liveOf(sources, options, now), now),
  empty: ({ options, sources, now }) => configured(sources, options) && !liveOf(sources, options, now).length,
  render(g, ctx) {
    const { options: o, sources, now } = ctx;
    const live = liveOf(sources, o, now);
    if (paintShare(g, ctx, live, now, o.rotateMs, o.domains, o.showPassword)) return;
    const ntfy = sources[NTFY_SOURCE] as NtfyData | undefined;
    if (ntfy?.state === 'auth' && !pushNameExists(sources[PUSH_SOURCE], o.pushName)) return drawHint(g, ctx, ctx.t(fill(T.NTFY_REFUSED, { server: ntfy.server })), ntfy.error);
    if (!configured(sources, o)) return drawHint(g, ctx, ctx.t(T.NOT_SET_UP), ctx.t(fill(T.SET_UP_HOW, { name: o.pushName.trim() || 'share' })));
    drawHint(g, ctx, ctx.t(T.NOTHING), o.pushName.trim() && pushNameExists(sources[PUSH_SOURCE], o.pushName) ? `POST /api/push/${o.pushName.trim()}` : undefined);
  },
  demo: ({ now, locale }) => ({ options: { pushName: 'share' }, sources: { [PUSH_SOURCE]: demoPush(now, locale), [NTFY_SOURCE]: demoNtfy(now, locale) } }),
});

export const callOptions = t.object({
  beforeMs: t.duration({
    default: 10 * MIN,
    max: 2 * 60 * MIN,
    label: L('Show it from', 'Mostrarlo desde', 'Zeigen ab', '提前显示', '提前顯示'),
    help: L('Before the call starts.', 'Antes de que empiece la llamada.', 'Vor Beginn des Anrufs.', '通话开始前多久。', '通話開始前多久。'),
  }),
  afterMs: t.duration({
    default: 15 * MIN,
    label: L('…until, after it starts', '…hasta, después de empezar', '…bis, nach dem Beginn', '……开始后持续', '……開始後持續'),
    help: L('For whoever joins late. 0: until it ends.', 'Para quien llega tarde. 0: hasta que termine.', 'Für alle, die später dazukommen. 0: bis zum Ende.', '方便迟到的人加入。0 = 直到结束。', '方便遲到的人加入。0 = 直到結束。'),
  }),
  calendars: t.filter({
    choices: { source: CALENDAR_SOURCE, list: 'calendars' },
    label: L('Calendars', 'Calendarios', 'Kalender', '日历', '行事曆'),
    help: L('Empty: all. Names with * and !: Work, !Holidays.', 'Vacío: todos. Nombres con * y !: Trabajo, !Festivos.', 'Leer: alle. Namen mit * und !: Arbeit, !Feiertage.', '留空 = 全部。可用 * 和 !：Work, !Holidays。', '留空 = 全部。可用 * 和 !：Work, !Holidays。'),
  }),
});

export type CallOptionsT = Infer<typeof callOptions>;

/** The call to show now, from `calendar/events` (undefined without a calendar, or no call with a link soon). */
export function callOf(sources: Record<string, unknown>, o: CallOptionsT, now: number): Share | undefined {
  const all = sources[CALENDAR_SOURCE];
  if (!Array.isArray(all)) return undefined;
  const meetings = o.calendars.length ? all.filter((m) => matchFilter((m as { calendars?: string[] })?.calendars ?? [], o.calendars)) : all;
  return nextCall(meetings, now, o);
}

export const call = defineWidget({
  id: 'call',
  name: L('Next call\'s link', 'Enlace de la próxima llamada', 'Link zum nächsten Anruf', '下一场通话的链接', '下一場通話的連結'),
  description: L(
    'The Teams, Google Meet, Zoom or Jitsi link of your next meeting as a QR, a few minutes before it starts: join from the phone or the tablet with one scan. From the Calendar plugin, when its events carry the link; otherwise it passes its turn.',
    'El enlace de Teams, Google Meet, Zoom o Jitsi de tu próxima reunión como QR, unos minutos antes de que empiece: únete desde el móvil o la tableta con un escaneo. Del plugin Calendario, cuando sus eventos traen el enlace; si no, cede su turno.',
    'Der Teams-, Google-Meet-, Zoom- oder Jitsi-Link deines nächsten Termins als QR-Code, ein paar Minuten vor Beginn: mit einem Scan vom Handy oder Tablet beitreten. Aus dem Kalender-Plugin, wenn seine Termine den Link enthalten; sonst überlässt es seinen Platz.',
    '在下一场会议开始前几分钟，把它的 Teams、Google Meet、Zoom 或 Jitsi 链接显示为二维码：用手机或平板扫一下就能加入。来自日历插件（其事件包含链接时）；否则让出轮播机会。',
    '在下一場會議開始前幾分鐘，把它的 Teams、Google Meet、Zoom 或 Jitsi 連結顯示為 QR 碼：用手機或平板掃一下就能加入。來自行事曆外掛（其活動包含連結時）；否則讓出輪播機會。',
  ),
  icon: 'video',
  category: 'productivity',
  tags: ['qr', 'meeting', 'teams', 'zoom', 'meet', 'jitsi', 'calendar'],
  size: { min: { w: 120, h: 36 }, preferred: { w: 480, h: 240 } },
  sources: [CALENDAR_SOURCE],
  options: callOptions,
  redraw: 'minute',
  urgent: ({ options, sources, now }) => {
    const c = callOf(sources, options, now);
    return !!c?.startsAt && Math.abs(c.startsAt - now) < 2 * MIN;
  },
  empty: ({ options, sources, now }) => !callOf(sources, options, now),
  render(g, ctx) {
    const c = callOf(ctx.sources, ctx.options, ctx.now);
    if (c && paintShare(g, ctx, [c], ctx.now, 0, [], false)) return;
    drawHint(g, ctx, ctx.t(T.NO_CALL));
  },
  demo: ({ now, locale }) => ({ sources: { [CALENDAR_SOURCE]: demoMeetings(now, locale) } }),
});
