/** Sample shares for the gallery, the editor and the store's pictures: what a real afternoon sends to the panel. */
import type { NtfyData } from './source.ts';
import type { PushData } from './shares.ts';

const MIN = 60_000;

export const DEMO_URL = 'https://kioskolcd.dev/store/';
export const DEMO_WIFI = 'WIFI:T:WPA;S:Casa-Invitados;P:limonada-2026;;';

/** `core/push` with the name `share` and a few payloads in its history. */
export function demoPush(now: number): PushData {
  const wifi = { at: now - 25 * MIN, payload: { text: DEMO_WIFI, title: 'Wi-Fi for guests' } };
  const link = { at: now - 3 * MIN, payload: { url: DEMO_URL, title: 'Kiosko plugin store' } };
  return { hooks: { share: { ...link, history: [wifi, link] } } };
}

/** `share/ntfy`, live, with a text shared from a phone. */
export function demoNtfy(now: number): NtfyData {
  return {
    state: 'live',
    server: 'ntfy.sh',
    topics: ['share-to-panel-k3x9'],
    shares: [{ id: 'ntfy:demo1', origin: 'ntfy', at: now - 12 * MIN, title: 'Shopping', text: 'Milk, eggs, coffee beans and a birthday card for Ana' }],
  };
}

/** `calendar/events`: a Teams call in four minutes, its link in the description as Outlook writes it. */
export function demoMeetings(now: number): unknown[] {
  const start = Math.ceil((now + 4 * MIN) / MIN) * MIN;
  return [
    {
      title: 'Weekly planning',
      startsAt: start,
      endsAt: start + 30 * MIN,
      description: 'Microsoft Teams meeting\nJoin on your computer, mobile app or room device\nClick here to join the meeting <https://teams.microsoft.com/l/meetup-join/19%3ameeting_NjA2YTk0ZDMtYjE2Ni00OTJiLWI4ZTUtMDI3%40thread.v2/0?context=%7b%22Tid%22%3a%2272f988bf%22%7d>\nMeeting ID: 312 845 117 302',
    },
    { title: 'Lunch', startsAt: start + 2 * 60 * MIN, endsAt: start + 3 * 60 * MIN },
  ];
}
