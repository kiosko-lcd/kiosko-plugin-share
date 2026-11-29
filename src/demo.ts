/** Sample shares for the gallery, the editor and the store's pictures: what a real afternoon sends to the panel. */
import type { NtfyData } from './source.ts';
import type { PushData } from './shares.ts';

const MIN = 60_000;

/** The demo's own words, in the language of whoever looks at it (the store's pictures too). */
const WORDS = {
  guests: { en: 'Wi-Fi for guests', es: 'Wi-Fi para las visitas', de: 'WLAN für Gäste', 'zh-Hans': '访客 Wi-Fi', 'zh-Hant': '訪客 Wi-Fi' },
  store: { en: 'Kiosko plugin store', es: 'Tienda de plugins de Kiosko', de: 'Kiosko-Plugin-Store', 'zh-Hans': 'Kiosko 插件商店', 'zh-Hant': 'Kiosko 外掛商店' },
  shoppingTitle: { en: 'Shopping', es: 'La compra', de: 'Einkauf', 'zh-Hans': '购物', 'zh-Hant': '購物' },
  shopping: { en: 'Milk, eggs, coffee beans and a birthday card for Ana', es: 'Leche, huevos, café en grano y una tarjeta de cumpleaños para Ana', de: 'Milch, Eier, Kaffeebohnen und eine Geburtstagskarte für Ana', 'zh-Hans': '牛奶、鸡蛋、咖啡豆，还有给 Ana 的生日贺卡', 'zh-Hant': '牛奶、雞蛋、咖啡豆，還有給 Ana 的生日卡片' },
  planning: { en: 'Weekly planning', es: 'Planificación semanal', de: 'Wochenplanung', 'zh-Hans': '每周计划会', 'zh-Hant': '每週規劃會議' },
  lunch: { en: 'Lunch', es: 'Comida', de: 'Mittagessen', 'zh-Hans': '午餐', 'zh-Hant': '午餐' },
} satisfies Record<string, Record<'en' | 'es' | 'de' | 'zh-Hans' | 'zh-Hant', string>>;

/** A demo word in `locale` (`zh-TW` → zh-Hant, `zh` → zh-Hans, anything else unknown → English). */
export function word(key: keyof typeof WORDS, locale = 'en'): string {
  const l = locale.toLowerCase();
  const lang = /^zh-(hant|tw|hk|mo)/.test(l) ? 'zh-Hant' : l.startsWith('zh') ? 'zh-Hans' : l.startsWith('es') ? 'es' : l.startsWith('de') ? 'de' : 'en';
  return WORDS[key][lang];
}

export const DEMO_URL = 'https://kioskolcd.dev/store/';
export const DEMO_WIFI = 'WIFI:T:WPA;S:Casa-Invitados;P:limonada-2026;;';

/** `core/push` with the name `share` and a few payloads in its history. */
export function demoPush(now: number, locale = 'en'): PushData {
  const wifi = { at: now - 25 * MIN, payload: { text: DEMO_WIFI, title: word('guests', locale) } };
  const link = { at: now - 3 * MIN, payload: { url: DEMO_URL, title: word('store', locale) } };
  return { hooks: { share: { ...link, history: [wifi, link] } } };
}

/** `share/ntfy`, live, with a text shared from a phone. */
export function demoNtfy(now: number, locale = 'en'): NtfyData {
  return {
    state: 'live',
    server: 'ntfy.sh',
    topics: ['share-to-panel-k3x9'],
    shares: [{ id: 'ntfy:demo1', origin: 'ntfy', at: now - 12 * MIN, title: word('shoppingTitle', locale), text: word('shopping', locale) }],
  };
}

/** `calendar/events`: a Teams call in four minutes, its link in the description as Outlook writes it. */
export function demoMeetings(now: number, locale = 'en'): unknown[] {
  const start = Math.ceil((now + 4 * MIN) / MIN) * MIN;
  return [
    {
      title: word('planning', locale),
      startsAt: start,
      endsAt: start + 30 * MIN,
      description: 'Microsoft Teams meeting\nJoin on your computer, mobile app or room device\nClick here to join the meeting <https://teams.microsoft.com/l/meetup-join/19%3ameeting_NjA2YTk0ZDMtYjE2Ni00OTJiLWI4ZTUtMDI3%40thread.v2/0?context=%7b%22Tid%22%3a%2272f988bf%22%7d>\nMeeting ID: 312 845 117 302',
    },
    { title: word('lunch', locale), startsAt: start + 2 * 60 * MIN, endsAt: start + 3 * 60 * MIN },
  ];
}
