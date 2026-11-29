/**
 * Pásalo al panel: send a link or a short text from your phone or computer,
 * and the panel shows it big with a QR code another device can open, from
 * across the room. By push (`POST /api/push/<name>`: an iOS Shortcut,
 * Android's HTTP Shortcuts or Tasker, `curl`), by ntfy (the phone's share
 * menu, with the ntfy app) or from the calendar (the next call's link).
 */
import { definePlugin } from '@kiosko/sdk';
import { L, LANGUAGES } from './i18n.ts';
import { ntfySource, VERSION } from './source.ts';
import { call, qr } from './widgets.ts';

export { classify, cleanText, domainAllowed, normalizeDomain, parseWifi, wifiCode, QR_SCHEMES, type Classified, type Wifi } from './classify.ts';
export { liveShares, pickIndex, readPayload, shareOf, sharesFromPush, type Share } from './shares.ts';
export { callLinkOf, findCallLink, icsCallLink, icsEvents, nextCall } from './meeting.ts';
export { planQr, drawQr, type QrPlan } from './qr.ts';
export { ntfySource, startWatch, type NtfyData } from './source.ts';
export { call, qr, sharesOf } from './widgets.ts';

export default definePlugin({
  id: 'share',
  name: L('Pásalo al panel (share to the panel)', 'Pásalo al panel', 'Pásalo al panel (aufs Panel teilen)', 'Pásalo al panel（分享到面板）', 'Pásalo al panel（分享到面板）'),
  version: VERSION,
  description: L(
    'Send a link or a short text from your phone or computer, and the panel shows it big with a QR code another device can scan from across the room. By push (an iOS Shortcut, Android, curl), an ntfy topic (the phone\'s share menu) or your calendar (the next call\'s Teams, Meet, Zoom or Jitsi link). Wi-Fi codes become a «join the Wi-Fi» card.',
    'Envía un enlace o un texto corto desde el móvil o el ordenador y el panel lo muestra en grande con un código QR que otro dispositivo puede escanear desde el otro lado de la sala. Por push (un atajo de iOS, Android, curl), un tema de ntfy (el menú Compartir del móvil) o tu calendario (el enlace de Teams, Meet, Zoom o Jitsi de la próxima llamada). Los códigos de Wi-Fi salen como una tarjeta «Conéctate a la Wi-Fi».',
    'Sende einen Link oder einen kurzen Text vom Handy oder Computer, und das Panel zeigt ihn groß mit einem QR-Code, den ein anderes Gerät quer durch den Raum scannt. Per Push (iOS-Kurzbefehl, Android, curl), über ein ntfy-Thema (das Teilen-Menü des Handys) oder aus dem Kalender (der Teams-, Meet-, Zoom- oder Jitsi-Link des nächsten Anrufs). WLAN-Codes werden zur Karte «Mit dem WLAN verbinden».',
    '从手机或电脑发送一个链接或一段短文字，面板就会大字显示，并附上二维码，另一台设备隔着房间也能扫描。可通过推送（iOS 快捷指令、Android、curl）、ntfy 主题（手机的分享菜单）或日历（下一场通话的 Teams、Meet、Zoom 或 Jitsi 链接）。Wi-Fi 码会显示为“连接 Wi-Fi”卡片。',
    '從手機或電腦傳送一個連結或一段短文字，面板就會大字顯示，並附上條碼，另一台裝置隔著房間也能掃描。可透過推送（iOS 捷徑、Android、curl）、ntfy 主題（手機的分享選單）或行事曆（下一場通話的 Teams、Meet、Zoom 或 Jitsi 連結）。Wi-Fi 碼會顯示為「連線 Wi-Fi」卡片。',
  ),
  author: 'Loksly',
  license: 'MIT',
  homepage: 'https://github.com/kiosko-lcd/kiosko-plugin-share#readme',
  repository: 'https://github.com/kiosko-lcd/kiosko-plugin-share',
  icon: 'qr-code',
  sdk: '^0.2.0',
  platforms: ['linux', 'darwin', 'win32'],
  languages: LANGUAGES,
  // ntfy.sh by default, or your own ntfy server; nothing at all without an ntfy topic.
  permissions: { network: ['ntfy.sh', 'user'] },
  // Kiosko's pushes (0.2.12 and later) and the next call's link, when the Calendar plugin is there.
  optional: ['core/push', 'calendar/events'],
  resources: { memoryMb: 10, cpu: 'low' },
  widgets: [qr, call],
  sources: [ntfySource],
  templates: [
    {
      id: 'share',
      name: L('Share to the panel', 'Pásalo al panel', 'Aufs Panel teilen', '分享到面板', '分享到面板'),
      icon: 'qr-code',
      // The call's link takes turns with the shares in the same tile; each passes its turn while it has nothing.
      wide: [{ x: 0, y: 0, w: 1, h: 1, widgets: ['qr', 'call'] }],
    },
  ],
});
