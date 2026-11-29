/**
 * What becomes a QR and what never does: the scheme filter, the list of
 * allowed domains, links that hide where they go, links inside texts, and
 * Wi-Fi codes.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, cleanText, domainAllowed, normalizeDomain, parseWifi, wifiCode } from './classify.ts';

const kind = (input: Parameters<typeof classify>[0], o?: Parameters<typeof classify>[1]) => classify(input, o)?.kind;

test('only http, https, Wi-Fi, tel, mailto and geo become a QR', () => {
  for (const url of ['https://kioskolcd.dev/', 'http://192.168.1.20:8123/lovelace', 'tel:+34600123456', 'mailto:ana@example.com', 'geo:40.4168,-3.7038', 'WIFI:T:WPA;S:Home;P:secret;;'])
    assert.ok(['link', 'wifi'].includes(kind({ url })!), url);
  for (const url of [
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    '  javascript:alert(1)',
    'java\tscript:alert(1)',
    'java\u200Bscript:alert(1)',
    'file:///etc/passwd',
    'FILE://C:/Windows/win.ini',
    'data:text/html;base64,PHNjcmlwdD4=',
    'vbscript:msgbox(1)',
    'intent://scan/#Intent;scheme=zxing;end',
    'smb://nas/share',
    'ftp://example.com/x',
    'blob:https://example.com/uuid',
    'chrome://settings',
  ]) {
    const c = classify({ url });
    assert.equal(c?.kind, 'blocked', url);
    assert.equal(c?.kind === 'blocked' && c.reason, 'scheme', url);
  }
  // The same when the link comes as the whole text.
  assert.equal(kind({ text: 'javascript:alert(document.cookie)' }), 'blocked');
  assert.equal(kind({ text: 'file:///home/me/.ssh/id_ed25519' }), 'blocked');
  // A blocked link never carries a QR.
  assert.equal('qr' in classify({ url: 'javascript:alert(1)' })!, false);
});

test('the domain is always the real one, in ASCII, and never what comes before @', () => {
  const c = classify({ url: 'https://accounts.google.com@evil.example/login' });
  assert.equal(c?.kind, 'link');
  if (c?.kind !== 'link') return;
  assert.equal(c.host, 'evil.example');
  assert.equal(c.qr, 'https://evil.example/login');
  // A Cyrillic «а» in «apple»: shown as punycode, so it doesn't pass for apple.com.
  const idn = classify({ url: 'https://аpple.com/' });
  assert.equal(idn?.kind === 'link' && idn.host, 'xn--pple-43d.com');
  // Right-to-left overrides and zero-width characters are removed before anything else.
  const rtl = classify({ url: 'https://example.com/\u202Egpj.exe' });
  assert.equal(rtl?.kind === 'link' && rtl.qr, 'https://example.com/gpj.exe');
});

test('allowed domains: the domain and its subdomains, nothing else; empty allows all', () => {
  assert.equal(domainAllowed('example.com', []), true);
  assert.equal(domainAllowed('docs.example.com', ['example.com']), true);
  assert.equal(domainAllowed('example.com', ['*.example.com']), true);
  assert.equal(domainAllowed('badexample.com', ['example.com']), false);
  assert.equal(domainAllowed('example.com.evil.io', ['example.com']), false);
  assert.equal(domainAllowed('kioskolcd.dev', ['example.com', 'https://KioskoLCD.dev/store']), true);
  assert.equal(normalizeDomain(' https://Docs.Example.com:8443/path?q '), 'docs.example.com');
  assert.equal(normalizeDomain('ñandú.es'), 'xn--and-6ma2c.es');
  const domains = ['kioskolcd.dev', 'github.com'];
  assert.equal(kind({ url: 'https://github.com/kiosko-lcd' }, { domains }), 'link');
  const off = classify({ url: 'https://evil.example/' }, { domains });
  assert.deepEqual(off, { kind: 'blocked', reason: 'domain', scheme: 'https', host: 'evil.example' });
  // The list is about web links: a phone number or a Wi-Fi network is not a domain.
  assert.equal(kind({ url: 'tel:+34600123456' }, { domains }), 'link');
  assert.equal(kind({ text: 'WIFI:S:Home;T:nopass;;' }, { domains }), 'wifi');
});

test('links inside texts, bare addresses, and texts with no link', () => {
  const shared = classify({ text: 'Mira esta receta: https://example.org/receta?id=42.' });
  assert.equal(shared?.kind, 'link');
  if (shared?.kind === 'link') {
    assert.equal(shared.qr, 'https://example.org/receta?id=42');
    assert.equal(shared.text, 'Mira esta receta');
    assert.equal(shared.host, 'example.org');
    assert.equal(shared.detail, '/receta?id=42');
  }
  const bare = classify({ text: 'www.kioskolcd.dev/store' });
  assert.equal(bare?.kind === 'link' && bare.qr, 'https://www.kioskolcd.dev/store');
  assert.deepEqual(classify({ text: 'Llamar al fontanero antes de las 12' }), { kind: 'text', text: 'Llamar al fontanero antes de las 12' });
  assert.deepEqual(classify({ text: 'localhost:8080' }), { kind: 'text', text: 'localhost:8080' });
  assert.equal(classify({ text: '   ' }), null);
  // A `url` and a `text`: the text describes it.
  const both = classify({ url: 'https://kioskolcd.dev', text: 'The store' });
  assert.equal(both?.kind === 'link' && both.text, 'The store');
  // Phones, mail and places show what they are.
  assert.equal((classify({ url: 'tel:+34%20600%20123%20456' }) as { detail: string }).detail, '+34 600 123 456');
  assert.equal((classify({ url: 'mailto:ana@example.com?subject=Hola' }) as { detail: string }).detail, 'ana@example.com');
  assert.equal((classify({ url: 'geo:40.4168,-3.7038;u=35' }) as { detail: string }).detail, '40.4168, -3.7038');
  // Too long to scan from across a room: no QR, the domain shown.
  const long = classify({ url: `https://example.com/${'x'.repeat(1200)}` });
  assert.deepEqual(long, { kind: 'blocked', reason: 'long', scheme: 'https', host: 'example.com' });
});

test('cleanText: no control or invisible characters, plain spaces, a length limit', () => {
  assert.equal(cleanText('a\u0000b\u200Bc\u202Ed\u00A0\te'), 'abcd e');
  assert.equal(cleanText('x'.repeat(2000)).length, 1000);
});

test('Wi-Fi codes: fields in any order, escapes, open and hidden networks', () => {
  assert.deepEqual(parseWifi('WIFI:T:WPA;S:Casa-Invitados;P:limonada-2026;;'), { ssid: 'Casa-Invitados', security: 'WPA', password: 'limonada-2026' });
  assert.deepEqual(parseWifi('WIFI:S:My\\;Net\\:5G;P:pa\\;ss\\\\word;T:WPA2;H:true;;'), { ssid: 'My;Net:5G', security: 'WPA', password: 'pa;ss\\word', hidden: true });
  assert.deepEqual(parseWifi('wifi:T:nopass;S:Cafe Libre;;'), { ssid: 'Cafe Libre', security: 'nopass' });
  assert.deepEqual(parseWifi('WIFI:T:WEP;S:Old;P:12345;;'), { ssid: 'Old', security: 'WEP', password: '12345' });
  // No type but a password: WPA, as phones assume.
  assert.equal(parseWifi('WIFI:S:Home;P:secret;;')?.security, 'WPA');
  assert.equal(parseWifi('WIFI:T:WPA;P:nossid;;'), null);
  assert.equal(parseWifi('https://example.com'), null);
  // Written back the way phones expect, escapes and all; and read again the same.
  const w = parseWifi('WIFI:S:My\\;Net;T:WPA;P:a\\,b;;')!;
  assert.equal(wifiCode(w), 'WIFI:T:WPA;S:My\\;Net;P:a\\,b;;');
  assert.deepEqual(parseWifi(wifiCode(w)), w);
  const c = classify({ text: 'WIFI:T:WPA;S:Casa-Invitados;P:limonada-2026;;' });
  assert.equal(c?.kind, 'wifi');
  assert.equal(c?.kind === 'wifi' && c.qr, 'WIFI:T:WPA;S:Casa-Invitados;P:limonada-2026;;');
  // Not a valid one: shown as text, no QR.
  assert.equal(classify({ text: 'WIFI:T:WPA;P:x;;' })?.kind, 'text');
});
