/**
 * The next call's link: found in sample iCalendar events (Teams as Outlook
 * publishes it, Google Meet, Zoom, Jitsi), in the meetings a calendar source
 * gives, and shown only around the call; without a calendar, or with
 * meetings that carry no link, nothing.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderWidget, widgetState } from '@kiosko/sdk/testing';
import { callLinkOf, findCallLink, icsCallLink, icsEvents, nextCall } from './meeting.ts';
import { call, CALENDAR_SOURCE } from './widgets.ts';

const ICS = readFileSync(new URL('./fixtures/calls.ics', import.meta.url), 'utf8');
const MIN = 60_000;

test('sample ICS events: Teams, Meet, Zoom and Jitsi links found; a dentist has none', () => {
  const events = icsEvents(ICS);
  assert.deepEqual(events.map((e) => e.title), ['Weekly planning', 'Design review', 'Customer call', 'Board games night', 'Dentist']);
  const links = events.map((e) => icsCallLink(e));
  assert.deepEqual(links.map((l) => l?.service), ['Teams', 'Google Meet', 'Zoom', 'Jitsi', undefined]);
  // Folded lines put back together, escapes undone.
  assert.equal(links[0]!.url, 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_NjA2YTk0ZDMtYjE2Ni00OTJiLWI4ZTUtMDI3%40thread.v2/0?context=%7b%22Tid%22%3a%2272f988bf%22%7d');
  assert.equal(links[1]!.url, 'https://meet.google.com/abc-defg-hij');
  assert.equal(links[2]!.url, 'https://us02web.zoom.us/j/81234567890?pwd=aBcDeFgHiJkLmNoPqRsTuV.1');
  // In a sentence, after a link that isn't a call, with a comma after it.
  assert.equal(links[3]!.url, 'https://meet.jit.si/KioskoBoardGamesNight');
  // The alarm's own DESCRIPTION is not the event's.
  assert.match(events[1]!.props.DESCRIPTION!, /Join with Google Meet/);
  assert.equal(events[0]!.startsAt, Date.UTC(2026, 10, 30, 9, 0));
  assert.equal(events[0]!.endsAt, Date.UTC(2026, 10, 30, 9, 30));
});

test('findCallLink: only join links of the services, not their home pages', () => {
  assert.equal(findCallLink('see https://zoom.us/pricing and https://www.microsoft.com/teams'), undefined);
  assert.equal(findCallLink('https://teams.live.com/meet/9876543210?p=abc')?.service, 'Teams');
  assert.equal(findCallLink('(https://zoom.us/my/ana.lopez)')?.url, 'https://zoom.us/my/ana.lopez');
  assert.equal(findCallLink('https://8x8.vc/vpaas-magic-cookie-1/Room')?.service, 'Jitsi');
  assert.equal(findCallLink('http://meet.google.com/abc-defg-hij'), undefined, 'not over plain http');
});

test('meetings from a calendar source: the link in any field it has, or none', () => {
  assert.equal(callLinkOf({ title: 'x', location: 'https://meet.google.com/abc-defg-hij' })?.service, 'Google Meet');
  assert.equal(callLinkOf({ title: 'x', joinUrl: 'https://us02web.zoom.us/j/1' })?.service, 'Zoom');
  assert.equal(callLinkOf({ title: 'x', conference: { url: 'https://meet.jit.si/Abc' } })?.service, 'Jitsi');
  // What the Calendar plugin gives today: a title and times, no link.
  assert.equal(callLinkOf({ title: 'Weekly', startsAt: 1, endsAt: 2 }), undefined);
});

test('shown from beforeMs ahead until afterMs after it starts (or it ends)', () => {
  const start = Date.UTC(2026, 10, 30, 9, 0);
  const meetings = icsEvents(ICS).map((e) => ({ title: e.title, startsAt: e.startsAt, endsAt: e.endsAt, description: e.props.DESCRIPTION, location: e.props.LOCATION }));
  const o = { beforeMs: 10 * MIN, afterMs: 15 * MIN };
  assert.equal(nextCall(meetings, start - 11 * MIN, o), undefined);
  const c = nextCall(meetings, start - 4 * MIN, o)!;
  assert.equal(c.title, 'Weekly planning');
  assert.equal(c.service, 'Teams');
  assert.equal(c.at, start - 10 * MIN);
  assert.equal(c.expiresAt, start + 15 * MIN);
  assert.equal(nextCall(meetings, start + 14 * MIN, o)?.service, 'Teams');
  assert.equal(nextCall(meetings, start + 15 * MIN, o), undefined);
  assert.equal(nextCall(meetings, start + 20 * MIN, { ...o, afterMs: 0 })?.service, 'Teams', 'until it ends');
  assert.equal(nextCall(meetings, start + 31 * MIN, { ...o, afterMs: 0 }), undefined);
  // Private meetings: no title.
  const priv = nextCall([{ ...meetings[0], private: true }], start, o)!;
  assert.equal(priv.title, undefined);
  assert.equal(priv.private, true);
  // All-day events never.
  assert.equal(nextCall([{ ...meetings[0], allDay: true }], start, o), undefined);
});

test('the widget: a QR of the call when there is one; empty without a calendar or without links', () => {
  const start = Date.UTC(2026, 10, 30, 9, 0);
  const now = start - 4 * MIN;
  const meetings = [{ title: 'Weekly planning', startsAt: start, endsAt: start + 30 * MIN, location: 'Microsoft Teams', description: 'Join: https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0' }];
  const r = renderWidget(call, { size: { w: 480, h: 240 }, now, locale: 'en', sources: { [CALENDAR_SOURCE]: meetings } });
  assert.equal(r.error, undefined);
  assert.deepEqual(r.texts.slice(0, 3), ['Teams · in 4 min', 'Weekly planning', 'teams.microsoft.com']);
  const st = (sources: Record<string, unknown>, at = now) => widgetState(call, 'empty', { now: at, sources, demo: false });
  assert.equal(st({ [CALENDAR_SOURCE]: meetings }), false);
  assert.equal(st({ [CALENDAR_SOURCE]: meetings }, start - 30 * MIN), true, 'too early');
  assert.equal(st({}), true, 'no Calendar plugin');
  assert.equal(st({ [CALENDAR_SOURCE]: [{ title: 'Weekly', startsAt: start, endsAt: start + 30 * MIN }] }), true, 'meetings without links');
  assert.equal(widgetState(call, 'urgent', { now: start - MIN, sources: { [CALENDAR_SOURCE]: meetings }, demo: false }), true, 'a minute before: it keeps the tile');
  // The calendars filter.
  assert.equal(widgetState(call, 'empty', { now, sources: { [CALENDAR_SOURCE]: meetings.map((m) => ({ ...m, calendars: ['Personal'] })) }, options: { calendars: ['Work'] }, demo: false }), true);
});
