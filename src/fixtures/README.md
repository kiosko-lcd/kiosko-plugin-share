# Fixtures

`calls.ics`: an iCalendar feed with a Teams call (as Outlook publishes it: the link in the description and in `X-MICROSOFT-SKYPETEAMSMEETINGURL`, folded lines), a Google Meet one (description and `X-GOOGLE-CONFERENCE`, and an alarm with another link that must be ignored), a Zoom one (location and description), a Jitsi one (in a sentence, next to a link that isn't a call) and a dentist with no call. Written by hand after real feeds; the ids, tenants and passwords are made up.

`ntfy-share.ndjson`: what ntfy's JSON stream sends for a topic the phone shares to: `open`, a link shared from the browser, a text, a Wi-Fi code sent as JSON, a `javascript:` link, a keepalive, a deletion and a broken line.
