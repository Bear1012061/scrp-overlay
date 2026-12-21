# SCRP Overlay

Desktop client source for review. The hosted services require SCRP access. Keep private links, account details and logs out of issues.

This repository is public so anyone can read and check the code. It is not open source: see [License](#license).

Windows app (with Mac and Linux builds) that puts SCRP inside ERLC's own MDT and phone:

* **MDT**: an SCRP button in the free slot of the game's MDT rail, under the
  camera button. Click it and your department's MDT opens inside the game's
  MDT screen, under a title bar that matches the game's. The game's rail,
  signal icons and X stay. Clicking any of the game's rail buttons or its X
  goes back to the game's pages.
* **Phone**: an SCRP app in the free slot of the game's phone home screen.
  Tap it for SCRP's home screen, in the same grid. Every civilian app is
  the phone's own screen, drawn from civ.scrpmdt.com's API: Order, My
  orders, 911 (a text call; it keeps going while you use other apps),
  Tips, Warrants, Cases, Citations, Vehicles, Firearms and Profile. Their
  lists are fetched when the phone opens, so they open at once. What needs
  more room (voice 911, tip photos, paying citations) opens the site's own
  page from a button, as does CivOps. One Discord sign-in, the first time,
  covers all of it. "Phone", or the phone's own home button, goes back to
  the game's apps. Escape goes back a screen.
* **Notifications**: once signed in, a card in the bottom-right corner when
  an order is accepted, ready or cancelled by the business, an investigator
  replies on a tip, a warrant request is answered, a new citation shows up,
  or something lands in the CivOps inbox. Click a phone card to dismiss it. Open the
  SCRP phone to read the alert. Apps with something
  new get a red dot, and so does the SCRP app on the game's phone, until
  opened. Orders on their way are checked every 20 seconds, the rest every
  minute or two. Cards can be switched off in Settings (on by default),
  and by default they wait while the game's MDT is open (they still go on
  the lock screen). Settings has a button to show an example.
* **Lock screen**: tap the handle, scroll down at the top, or pull down to see recent
  notifications. Tap one to open it, × to clear it; swipe up or Escape to
  close.
* **Work tablet**: for anyone on the team at a business on CivOps (owners,
  and roles with orders, the service desk or stock). A circle at the end of
  the game's tool bar, in the same style, opens it; so does an optional
  hotkey. It has the orders queue (on duty, accept, start, ready, complete,
  take a delivery, cancel with a reason), the service desk (tap items, pick
  options, charge, receipt) and stock. "Open in CivOps" shows the full site
  page in the tablet. When a customer orders, staff get a card ("New order
  #12", with Accept right on it) and a count on the circle, unless the
  tablet's already open; whoever looks after stock gets a card when an item
  drops to its restock level. Turn those off in Settings. New orders turn
  amber after 5 minutes waiting and red after 10. Keys 1, 2 and 3 switch
  sections; Enter charges a sale. The server checks every action against
  your role.
* **Radio**: the SCRP radio page, with the same talk keys as the SCRP Radio
  app. They work while Roblox has focus, and not
  while you type in our MDT or phone.
* **ALPR**: while the MDT is closed, hits from the MDT's plate watch pop up
  at the top of the screen (up to three at once). Click one to run that
  plate in Lookup (or, in a department without Lookup, to open the MDT).
* **Call alerts**: police departments get a card when someone else (dispatch)
  puts you on a call, or a new P1 comes in, unless the MDT or the CAD tab is
  open. Click it to open the call in the CAD tab. The CAD button in the
  game's rail shows your status as a small light, and a count of calls you
  haven't looked at yet. Calls that were already there when the app started
  don't alert, nor do ones you attached yourself. Off in Settings.

The MDT and phone are ordinary windows over Roblox. On Windows, game.js asks the local game.exe helper to capture the Roblox Player window with Windows Graphics Capture. It pauses when another app takes focus. macOS and Linux use standalone windows. Desktop capture is disabled on every platform. To stop automatic capture, turn off
**Let the overlay see the Roblox window** in Settings, Permissions. Lining up
still takes a snapshot. Permissions shows what is on right now. Turning off
**Let radio keys and SCRP buttons work while Roblox is in front** stops the
keyboard and mouse hook immediately. This also stops following phone drags
and handing clicks back to the game. The MDT, phone, radio and tablet
shortcuts still work. Automatic update checks have a separate switch.

## Run it

On Windows with Node 22+:

```
npm ci
npm start
```

The first run shows a welcome, then Settings so you can pick a department.
After that it lives in the tray. Click the tray icon for Settings, or
right-click it for the menu. After an update it shows what's new once.

`npm test` runs the checks. Hosted services require separate access.

Settings includes radio audio, talk mode, keys, appearance and app permissions. Existing radio preferences are imported when the radio loads. The radio KEYS button opens the same Settings page. Microphone and global-input toggles take effect immediately. App permissions never grant server roles.

### Windows releases

Build on 64-bit Windows 10 (2004 or newer) or Windows 11. Run `npm run dist:win` to compile the Windows capture helper and build the installer. The NSIS installer has no Windows publisher certificate.

For official releases the maintainer keeps an encrypted Ed25519 private key outside the checkout. Only the public verification key ships with the app. Keep the encrypted backup offline. Never paste a passphrase into an issue, command argument or CI variable.

1. Update the version and changelog, commit the source and run the tests.
2. Build, then run `npm run release:win` in an interactive terminal. For a complete set of platform builds use `npm run release`.
3. Wait for signature verification to succeed. Publish the matching files from dist/release together, with latest.json last.

#### Test versions

A test version is numbered like `0.3.7-beta.1` or `0.3.7-rc.1` in package.json (and has its own entry in changelog.json). The same steps build and sign it, but the manifest is `beta.json` instead of `latest.json`, and it says `"channel": "beta"`. Its signature covers that, so a test version can't be passed off as a normal one.

* Upload its files and `beta.json` next to the stable release. Leave `latest.json` alone.
* People who turn on **Get test versions early** (Settings, Updates) get whichever is newer of the stable release and the test version. Everyone else only sees the stable one.
* With no `beta.json`, or one older than the stable release, there is simply no test version out. When the test version becomes the real release, build it again as `0.3.7` and publish that as `latest.json`. The old `beta.json` can stay; it stops counting.
* A stable release's changelog leaves out the test versions' entries.

Each signature covers the normalized version, platform, filename, size, SHA-256 and notes. Starting with 0.3.0, the client rejects missing or invalid signatures and checks the bytes before installation. Older clients lack this check. A compromised website could still substitute the initial installer. For independent verification, obtain the public key and updater.js from a separately trusted checkout, save the release metadata from latest.php (or latest.php?channel=beta for a test version) and run:

```sh
node installer/verify.js latest.json path-to-installer win
```

This verifies the installer against the update key. It does not attest to publisher identity, the safety of the code, or reproducible builds.

## Using it


| Key | |
|---|---|
| F7 | MDT |
| F8 | Phone |
| F9 | Radio |
| (none) | Work tablet |

Change these in Settings. F-keys work alone; anything else needs Ctrl, Alt
or Shift. If another app has already claimed a key, Settings says so. ERLC
won't show up there, so check its keys yourself.

The hotkeys work with or without the game's MDT or phone open. Without it,
ours opens on its own where the game's would be.

Sign in once in each panel. Sign-ins are kept between runs. The radio keeps
playing when its panel is hidden.

**Handheld radio:** choose Handheld under Settings, Radio, Appearance
for a portable radio instead of the usual layout (the usual one stays the
default). Everything works the same, hotkeys included. The window becomes
see-through around the radio; drag it by its body. On the radio: the
channel knob and volume knob turn with the mouse wheel or a click on
either side, the orange key on top is PANIC (hold 1 second), the long key
on the left side is talk, the three keys under the screen are SLNT, the
talk mode and MENU (the KEYS window), the pad's up and down change channel,
left and right change volume, and its middle or the list key shows every
channel. The LED on top goes green when someone talks and red when you do.
Settings, Radio sets its size (small, medium or large).
It's only offered in the app (`radio/handheld.js` and `handheld.css` on
the test site); the radio in a browser doesn't change.

**Lining up** (once per screen size): open the game's MDT (any page), then
Settings, In the game, Line up. The frame finds the game's MDT on its own;
check its dashed boxes sit on the game's rail buttons and status icons. If
they don't, Find it looks again, or drag the frame and size it from the gold
corner (arrow keys nudge it, + and - size it). Save. Do the same for the
phone, on its home screen. Calibration stores small grayscale grids of the MDT status icons,
phone Home button, earpiece, app rows and toolbar numbers. Drag the phone
by its bezel and release to reposition the overlay. Keep the whole device
on one display. Recalibrate if the game opens it in a new location.

Phone and MDT brightness are independent. On Windows the auto setting samples white on the game's phone home screen and compares it with the monitor's SDR white level. WebGPU applies the boost on HDR displays. Adjusting the phone slider switches to manual mode. SDR and embedded sites retain their own colors.

Settings shows live readings for each: lower is closer to the reference.
If the SCRP button shows when it shouldn't, or doesn't when it should,
adjust the number next to the reading.

The app asks the operating system to exclude its panels from recordings while following is enabled. Check your recording software before streaming.

**Lookup** is the ID card button on the game's MDT rail, above the SCRP
button (police departments only). It uses the department MDT's sign-in.
Left: a search box, recent searches, and the civilians in the server sorted
by how far they are from you, with their street, postal, car and plate.
Names in red have a warrant, wanted stars or a stolen car; orange, a BOLO. Press 1 to 9 to open
one, or just start typing. Right: everything on file for that name or
plate in one page (the civilian record, vehicles, warrants, arrests,
citations, reports, firearms, trespass notices, and where they are in game
right now), laid out like the game's Search Records page, with anything that needs attention listed first. Select a vehicle row or enter a plate and choose **Plate** for registration details and the active driver, when available. Back
and Esc step back through searches. Clear removes saved lookup history on this device.

It reads `plate_watch_api.php?action=nearby` and `?action=locate&q=`
(both from the shared cached ER:LC copy, no extra API calls) and
`suspect_lookup.php`.

**CAD** is the button under Lookup (police departments only), also on the
department MDT's sign-in. Left: you, your status (the dispatch CAD's six:
Available, Enroute, Arrived, Busy, Traffic Stop, Unavailable), the active
calls (P1 red, P2 amber, P3 green, yours first) and closed calls you were
on in the last four hours. Right: the call you pick, or the one you're on,
with its timeline, Attach or Detach, and Write Log.

Write Log starts the report. Gemini reads the call and only points at
things: which report fits, the names and plates the call mentions, and
charges, each with the words from the call it relies on. The server checks
every one of those against the call and drops anything it can't find there.
You pick the report, the person (named in the call, near you in game, or
typed) and which charges to keep, and the form opens with the name, the
call's address, a plate and those charges filled in. The form then looks
the person up itself, as if their name was picked from its own list, so
their licence, description and car come from the records. Only empty fields
are filled, and narratives are always left for you. Without Gemini,
everything but the charge suggestions still works.

## Files

| | |
|---|---|
| `main.js` | windows, hotkeys, following the game, radio keys, ALPR polling, staff alerts, the tablet |
| `erlc.js` | where things are on the game's MDT and phone |
| `config.js` | departments, phone apps, defaults, checking saved settings |
| `layout.js` | where the radio and the alert open |
| `find.js` | finding the game's MDT, phone and tool bar on a screenshot |
| `detect.js` | screenshot grids and open/close rules |
| `alpr.js` | reading plate watch replies, once-per-5-minutes alerts |
| `calls.js` | call alerts: put on a call, or a new P1, from the CAD tab's reply |
| `logfill.js` | what Write Log may put in a report form, and the script that fills it |
| `civ.js` | civ.scrpmdt.com's API for the phone's own screens (sign-in, orders, record) |
| `notices.js` | what changed since the last look: the notifications and red dots |
| `updater.js` | checking `latest.json` and the downloaded installer |
| `installer/` | the installer's icons, photos and NSIS additions; `changelog.json`; `make-release.js` (hashes, source zip, review file, `latest.json`) |
| `keys.js`, `preload-radio.js` | radio key mapping and bridge |
| `preload-ui.js`, `ui/` | the MDT title bar, the Lookup and CAD tabs, the phone, the SCRP buttons, the line-up frame, Settings, the alert, the notifications, the work tablet and its tool bar circle, the welcome |
| `assets/fonts/` | Montserrat, for the Lookup tab (SIL Open Font License, `Montserrat-OFL.txt`) |

Settings are saved in `%APPDATA%\SCRP Overlay\overlay.json` (on a Mac
`~/Library/Application Support/SCRP Overlay/`, on Linux `~/.config/SCRP Overlay/`),
and the radio's keys in `radio-keys.json` next to it.

## License

No license is granted. This code is public so it can be read and checked, but it is not open source. You may not copy, modify, redistribute or reuse any of it, in whole or in part, without written permission from Bear112006.

Third-party parts keep their own terms: the fonts in `assets/fonts/` (SIL Open Font License, see the `-OFL.txt` files there), the South Carolina wordmark and icon in `assets/brand/`, which belong to their owners, and the npm packages listed in `package.json`.
