# kiosko-plugin-share

**Share to panel** (in Spanish, «Pásalo al panel»): send a link or a short text from your phone or computer, and the panel shows it big with a **QR code** another device can scan from across the room. Handy for the recipe on your laptop that the tablet in the kitchen should open, the guests' Wi-Fi, a phone number to call, or the next video call's join link.

A plugin for [Kiosko](https://github.com/kiosko-lcd/kiosko), the widget mosaic for small USB LCD panels.

![Share to panel](docs/qr.png)

## Install

In Kiosko, **Plugins → Install from npm** → `kiosko-plugin-share`. Or from a terminal:

```sh
npm install --prefix ~/.config/kiosko/plugins kiosko-plugin-share
```

(macOS: `~/Library/Application Support/Kiosko/plugins`, Windows: `%APPDATA%\Kiosko\plugins`.)

## Requirements

Any of these, or all of them together:

- **Kiosko's push API** (Kiosko 0.2.12 and later): a push name made in **Settings → Push**, and something that POSTs to it: `curl`, an iOS Shortcut, Android's HTTP Shortcuts or Tasker (see *Recipes*).
- **An ntfy topic** on [ntfy.sh](https://ntfy.sh) or your own ntfy server, and the ntfy app on your phone, whose share menu sends to it. The ntfy plugin doesn't need to be installed.
- **The Calendar plugin** (`kiosko-plugin-calendar`), for the next call's link, when its events carry one (see *The next call's link*).

## What it does on your machine

- **Internet**: only with an ntfy topic set up, it keeps one connection to `ntfy.sh` or the server you set. Nothing else.
- **Files**: the last ntfy shares in its RAM cache folder (`$XDG_RUNTIME_DIR/kiosko-cache/share`), never on disk. Pushes are kept by Kiosko itself, in `push.json` next to its config (see *Privacy*).

## Widgets

### Share to panel — `share/qr`

![A Wi-Fi network](docs/wifi.png)

The newest share, big, with its QR code:

- **A web link**: the QR, and next to it the **domain** biggest (in its ASCII form, so `аpple.com` written with a Cyrillic «а» shows as `xn--pple-43d.com`), the title and the path.
- **A Wi-Fi code** (`WIFI:T:WPA;S:Guests;P:secret;;`): a «Join the Wi-Fi» card with the network's name and its QR; phones join it with one scan. The password is written under it only with **Show Wi-Fi passwords** on.
- **A phone number** (`tel:`), **an e-mail address** (`mailto:`) or **a place** (`geo:40.4168,-3.7038`): what it is, and its QR.
- **Plain text**: the text, as big as it fits; no QR. A text with a web address in it («Mira esta receta: https://…») is that link, with the rest of the text as its title.

Wide strips (up to 1920×140) put the code at the side, tall panels on top; a tile too small for a code that scans (under 96 px either way, a 240×70 strip) shows the words only. The code is drawn crisp, with every module a whole number of pixels, black on white, the four-module quiet zone around it and no smoothing, so it scans on any panel, a 1-bit e-ink one too. Its error correction is chosen by size: as much as the room allows without making the modules smaller.

The last few shares still on take turns (**Shares to cycle through**, 5; **Show each for**, 20 s): a new one is shown alone for its first minute, and keeps its tile meanwhile (the instance's *Keep the tile while urgent* switch). Each lasts its own `ttlMs`, or **Each share lasts** (30 min); then it goes away, and with nothing left the widget passes its turn to the others in its tile.

| Option | |
|---|---|
| **Push name** | The name made in Settings → Push (`share`). Empty: no push. |
| **Each share lasts** | Unless the share says otherwise (`ttlMs`). 0: until newer ones push it out. |
| **Shares to cycle through** | The newest ones still on. 1: only the newest. |
| **Show each for** | Advanced. 0: always the newest. |
| **Only links to these domains** | Empty: any. `example.com` allows it and its subdomains. A web link to any other domain shows its domain and why, without a QR. |
| **Show Wi-Fi passwords** | Written under the network's name. Off: only in the QR. |

### Next call's link — `share/call`

![Next call's link](docs/call.png)

The next meeting's Teams, Google Meet, Zoom or Jitsi link as a QR, from **Show it from** (10 min) before it starts until **…until, after it starts** (15 min; 0: until it ends): join from the phone or the tablet with one scan. It keeps its tile in the two minutes around the start. Put it in the same tile as **Share to panel** (the plugin's page template does): each passes its turn while it has nothing.

It reads the Calendar plugin's `calendar/events` source and finds the link in whatever its events carry: a `joinUrl`, `conferenceUrl`, `url`, `location` or `description` field. Calendar 0.4.1 keeps only the title and the times of each event, so until it passes the location or the description on, this widget has nothing to show and simply passes its turn. Without the Calendar plugin it does the same. A widget of its own, so a calendar that can't be read never holds back the shares.

## Data sources

### Shares from ntfy — `share/ntfy`

In **Settings → Data sources**:

| Option | |
|---|---|
| **ntfy server** | `https://ntfy.sh` or your own. |
| **Topics** | The topic your phone shares to. Empty: no ntfy (and no connection). |
| **Access token** | `tk_…`, for a protected topic. |
| **On start, fetch the last** | Advanced: how far back the first connection asks (1 h). After that it resumes from the last message it saw. |

It listens the way the ntfy plugin does: one long-lived connection (`/<topic>/json`), resumed with `since=` after a cut, polling every minute when a proxy holds the stream back. The message is the share: its text, or `{"url", "text", "title", "ttlMs"}` as JSON; its click action (`Click:` header) is the link when the message has none; its title the title.

## What to send

`POST /api/push/<name>` (or an ntfy message) with any of these:

| Field | |
|---|---|
| `url` (or `link`) | The link. |
| `text` (or `message`) | A text; or the link, if it is one (`https://…`, `WIFI:…`, `tel:…`), or has one in it. |
| `title` | Small, on top. |
| `ttlMs` | How long it stays, in milliseconds (up to 30 days). Default: the widget's 30 min. |

Plain text works too: `curl -H 'Content-Type: text/plain' -d 'https://…'`. Mind the `Content-Type`: a plain `curl -d` says it's a form, and Kiosko then reads `https://x.dev/?a=1&b=2` as form fields. Send JSON, or say `text/plain`.

## Recipes

Kiosko's editor and API listen on `127.0.0.1:7420`, this computer only, and so does the push API. From this computer it just works; from another one, or a phone, bring the port over an SSH tunnel (`ssh -N -L 7420:127.0.0.1:7420 you@kiosko-machine`) or run the request on the Kiosko machine over SSH, as the recipes below do. Don't open the port to your network: the whole editor would be open too. ntfy needs neither: the phone and the panel meet at the ntfy server.

In each recipe, `TOKEN` is the push name's token from **Settings → Push** and `share` its name.

### From a terminal (`curl`)

```sh
TOKEN=…   # Settings → Push → share
# A link with a title, for 10 minutes:
curl -fsS -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"url": "https://kioskolcd.dev/store/", "title": "Kiosko plugin store", "ttlMs": 600000}' \
  http://127.0.0.1:7420/api/push/share
# The guests' Wi-Fi:
curl -fsS -H "Authorization: Bearer $TOKEN" -H 'Content-Type: text/plain' \
  --data-binary 'WIFI:T:WPA;S:Casa-Invitados;P:limonada-2026;;' http://127.0.0.1:7420/api/push/share
# Take it off the panel:
curl -fsS -X DELETE -H "Authorization: Bearer $TOKEN" http://127.0.0.1:7420/api/push/share
```

A `pasalo` command for your shell, for whatever is in the clipboard (or its arguments), with the text encoded as JSON by `jq`:

```sh
pasalo() {
  local text="${*:-$(xclip -o -selection clipboard 2>/dev/null || wl-paste 2>/dev/null || pbpaste)}"
  jq -n --arg text "$text" '{text: $text}' |
    curl -fsS -H "Authorization: Bearer $KIOSKO_SHARE_TOKEN" -H 'Content-Type: application/json' \
      --data-binary @- http://127.0.0.1:7420/api/push/share >/dev/null
}
```

From another computer, open the tunnel first (`ssh -N -L 7420:127.0.0.1:7420 you@kiosko-machine`) and use the same commands; or run them there: `ssh you@kiosko-machine "curl …"`.

Windows (PowerShell):

```powershell
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:7420/api/push/share `
  -Headers @{ Authorization = "Bearer <token>" } -ContentType application/json `
  -Body (@{ url = (Get-Clipboard); title = "From my PC" } | ConvertTo-Json)
```

### iOS: a Shortcut in the share sheet

The phone can't reach `127.0.0.1:7420` on the Kiosko machine, so the Shortcut runs `curl` there over SSH (the Kiosko machine needs an SSH server; Shortcuts' own key is in Settings → Shortcuts → Advanced → SSH Keys):

1. New Shortcut → **Details → Show in Share Sheet**, receiving **URLs** and **Text**.
2. Action **Run Script Over SSH**: host, port, user and *SSH Key* (or a password) of the Kiosko machine; **Input**: *Shortcut Input*; script:

   ```sh
   curl -fsS -H 'Authorization: Bearer <token>' -H 'Content-Type: text/plain' \
     --data-binary @- http://127.0.0.1:7420/api/push/share
   ```

Share a page from Safari (or a text from Notes) → *Share to panel*. Name the Shortcut as you like; Siri runs it by that name too («Share to panel» with the clipboard as input: replace *Shortcut Input* with *Get Clipboard*).

Without SSH, send it to an ntfy topic instead: **Get Contents of URL** → `https://ntfy.sh/<topic>`, method POST, request body *File* with the Shortcut Input.

### Android: the ntfy app's share menu

The simplest on Android, with nothing to run on the Kiosko machine:

1. Install ntfy ([Google Play](https://play.google.com/store/apps/details?id=io.heckel.ntfy), [F-Droid](https://f-droid.org/packages/io.heckel.ntfy/)) and pick a topic name hard to guess (`share-to-panel-k3x9`).
2. In Kiosko, **Settings → Data sources → Shares from ntfy**, put that topic in **Topics**.
3. In any app, **Share → ntfy**, choose the topic, send. The text (with its link) shows on the panel at once.

Anyone who knows a topic on ntfy.sh can send to it: see *Privacy and safety*.

### Android: HTTP Shortcuts or Tasker, to the push API

To use the push API instead of ntfy, the phone needs the Kiosko machine's port: an SSH tunnel from the phone (Termux: `ssh -N -L 7420:127.0.0.1:7420 you@kiosko-machine`; or ConnectBot's port forwarding), kept open while you share.

- **[HTTP Shortcuts](https://http-shortcuts.rmy.ch/)**: a variable `shared` (type *Text*) with **Allow receiving value from Share dialog** on; a shortcut with method POST, URL `http://127.0.0.1:7420/api/push/share`, header `Authorization: Bearer <token>`, body type *Custom text*, content type `text/plain`, body `{{shared}}`. It then shows in the share menu.
- **Tasker**: a profile on the event **Received Share** (Tasker 6.2 and later), task **HTTP Request**: method POST, URL as above, header `Authorization:Bearer <token>`, `Content-Type:text/plain`, body the shared text's variable (the event's help names it).

Either can also POST to `https://ntfy.sh/<topic>` instead, with no tunnel.

### ntfy from anywhere

```sh
curl -d 'https://kioskolcd.dev/store/' ntfy.sh/share-to-panel-k3x9
curl -H 'Title: Recipe' -H 'Click: https://example.org/receta?id=42' -d 'For tonight' ntfy.sh/share-to-panel-k3x9
curl -d '{"text": "WIFI:T:WPA;S:Guests;P:secret;;", "ttlMs": 7200000}' ntfy.sh/share-to-panel-k3x9
```

## Privacy and safety

- **Only some links become a QR**: `http`, `https`, Wi-Fi codes, `tel:`, `mailto:` and `geo:`. Anything else (`javascript:`, `file:`, `data:`, `intent:`, `smb:`…) says «Not shown as a QR» and is never encoded. Invisible and right-to-left characters are taken out of every link and text, and the part of a web link before `@` (`https://bank.com@evil.example`) is dropped from the code.
- **The domain is always in sight**, biggest, in ASCII: a link that pretends to be another site shows where it really goes before anyone scans it.
- **Only links to these domains**: with a list, a web link to any other domain is held back. Use it when other people can send to the panel.
- **ntfy.sh topics are public**: anyone who knows the name can send to it, and read it. Pick a long random name, or use your own ntfy server with a protected topic and an access token.
- **Wi-Fi passwords** travel inside the QR (that is the point); they are written on the panel only with **Show Wi-Fi passwords** on. The push API keeps the latest payloads in Kiosko's `push.json` (on disk, readable only by you): `DELETE /api/push/<name>` forgets them. ntfy shares are kept in RAM only (and on the ntfy server, for its cache time: 12 h on ntfy.sh).

## Development

```sh
npm install
npm test          # node:test: the QR codes decoded back with jsQR, the filters, the inputs, the widgets at 8 sizes × 3 languages
npm run check     # TypeScript
npm run build     # dist/index.js, what Kiosko loads
node --conditions=source scripts/shots.ts /tmp/share-shots en es zh-Hans   # every widget at every size, to look at
kiosko plugins manifest . && node --conditions=source scripts/docs.ts   # the manifest, and the pictures in docs/ in every language
```

To try it in a running Kiosko without publishing: `kiosko plugins link .` and restart Kiosko; or in a [sandbox](https://github.com/kiosko-lcd/kiosko/blob/main/docs/sandbox.md) that never touches the Kiosko you use every day.

Working on Kiosko and its plugins together: clone them side by side
(`kiosko/` and `kiosko-plugins/kiosko-plugin-share/`) and run `npm install` in
`kiosko/`; its workspaces link every plugin found in `../kiosko-plugins`. The
tests' QR decoder, jsQR, is this plugin's only package of its own: `npm install`
here, or as CI does, unpack it into `node_modules/jsqr`.

## License

MIT. The QR encoder is Project Nayuki's [QR Code generator](https://www.nayuki.io/page/qr-code-generator-library) (MIT), as Kiosko vendors it: see [NOTICE](NOTICE).
