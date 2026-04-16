# Meet Controller — Chrome Extension

A lightweight Chrome extension that gives you a single popup to control the **microphone**, **camera**, and **tab audio** across every open Google Meet tab — simultaneously or individually.

---

## Cross-Profile Support (Multi-Account)

Chrome isolates extensions per **Chrome user profile**. To control Meet in another profile, a small **relay** must run outside the browser. Store users should **not** need a terminal.

### For Chrome Web Store users (no terminal)

1. The **publisher** deploys the free cloud relay once ([`relay/README.md`](relay/README.md)) and sets `RELAY_PUBLIC_WSS` in **`relay-config.js`** before uploading the extension.
2. The user installs the extension from the store.
3. In the popup, under **Other Chrome profiles**, they enable **cross-profile linking** and use the **same link code** in each Chrome profile (copy / paste).
4. Chrome may ask for network permission for the relay — approve once.

### For developers / local relay (optional)

```bash
./start-server.sh    # macOS / Linux
start-server.bat     # Windows
# or: npm install && npm start
```

Open extension **Options** → relay **Local**. Same link-code flow as above.

### Architecture

```
Chrome Profile A (xyz@)          Chrome Profile B (abc@)
┌──────────────────────┐         ┌──────────────────────┐
│  background.js       │◄───────►│  background.js       │
│  (WebSocket client)  │  relay  │  (WebSocket client)  │
└──────────────────────┘         └──────────────────────┘
           │                                │
           └──────────────┬─────────────────┘
                 ┌─────────▼──────────┐
                 │  Cloudflare Worker │
                 │  or server.js      │
                 └────────────────────┘
```

Relay badge:

| Badge | Meaning |
|---|---|
| **Local** (grey) | Linking off — only this profile’s Meet tabs |
| **…** (grey) | Linking on but relay not connected |
| **Relay** (amber) | Connected — waiting for another profile with the same code |
| **N linked** (green) | N other profiles in the same link room |

---

## Features

### Global Controls
Apply an action to **all** open Google Meet tabs at once:

| Action | What it does |
|---|---|
| **Mute All** | Mutes the microphone in every active Meet call |
| **Unmute All** | Unmutes the microphone in every active Meet call |
| **Camera Off All** | Turns off the camera in every active Meet call |
| **Camera On All** | Turns on the camera in every active Meet call |
| **Mute Audio (All)** | Silences Chrome's tab audio for every Meet tab (you won't hear them) |
| **Unmute Audio (All)** | Restores Chrome's tab audio for every Meet tab |

### Per-Tab Controls
Each open Meet tab gets its own card showing:

- **Status dot** — green = in an active call, amber = lobby / still loading
- **Tab title** — meeting name or meeting code
- **Microphone toggle** — shows current state (On / Muted); click to flip
- **Camera toggle** — shows current state (On / Off); click to flip
- **Audio toggle** — shows Chrome tab-mute state (Audio On / Muted); click to flip
- **↗ Jump button** — switches Chrome focus to that specific Meet tab

### Other
- **Refresh button** (⟳ top-right) — re-scans all tabs and re-reads current states
- Works across **multiple Chrome windows** and **multiple profiles** (any tab matching `meet.google.com`)
- Non-intrusive — no background polling; state is read on demand when the popup opens

---

## Project Structure

```
mute_extension/
├── manifest.json        Chrome extension manifest (Manifest V3)
├── background.js        Service worker — WS relay client, message routing, tab-audio control
├── content.js           Content script injected into meet.google.com pages
├── popup.html           Extension popup markup
├── popup.css            Popup styles (dark theme)
├── popup.js             Popup logic — renders cards by profile, handles all actions
├── relay-config.js      Set public relay WSS URL before Chrome Web Store upload
├── server.js            Node.js relay (local dev / power users; supports rooms)
├── relay/               Cloudflare Worker relay (free hosting for store builds)
├── package.json         Node.js deps (only "ws")
├── start-server.sh      Local relay launcher (macOS / Linux)
├── start-server.bat     Local relay launcher (Windows)
├── options.html/js      Relay mode: cloud / local / custom WebSocket URL
├── generate_icons.py    Python script to regenerate PNG icons
└── icons/
    ├── icon16.png
    ├── icon32.png
    ├── icon48.png
    └── icon128.png
```

---

## How It Works

### Same-profile (no server needed)
```
┌─────────────┐   message    ┌───────────────────┐   sendMessage   ┌─────────────────────┐
│  popup.js   │ ──────────▶  │  background.js     │ ──────────────▶ │  content.js         │
│  (UI layer) │              │  (service worker)  │                 │  (injected in Meet) │
└─────────────┘              └───────────────────┘                 └─────────────────────┘
                                      │
                              chrome.tabs.update
                              (tab audio muting)
```

### Cross-profile (relay server running)
```
Popup A ──► bg A ──► server.js ──► bg B ──► content.js (Profile B Meet tab)
                                        ◄── result ◄──────────────────────
```

1. **`popup.js`** sends a message to the local background service worker.
2. **`background.js`** inspects the `profileId` on the message:
   - Same profile → handle locally (content script / `chrome.tabs.update`)
   - Different profile → send a `RELAY_COMMAND` to `server.js` over WebSocket
3. **`server.js`** forwards the command to the target profile's background, waits for the result, and routes it back.
4. **`content.js`** (injected into every Meet tab) finds the mic/camera toolbar buttons by their `aria-label`, reads their state, and simulates a click to toggle them.

---

## Installation

### Step 0 — Prerequisites
- **End users (Chrome Web Store):** none — use the in-popup linking flow with the publisher’s cloud relay.
- **Local Node relay (developers only):** [Node.js](https://nodejs.org) v16+

### Step 1 — Download / clone the project

```bash
git clone https://github.com/your-username/mute_extension.git
# or just download and unzip the folder
```

### Step 2 — Generate icons (one-time setup)

Requires Python 3 (no external libraries needed):

```bash
cd mute_extension
python3 generate_icons.py
```

This creates `icons/icon16.png`, `icon32.png`, `icon48.png`, and `icon128.png`.

### Step 3 — Load the extension in Chrome

1. Open Chrome and navigate to `chrome://extensions`
2. Enable **Developer mode** using the toggle in the top-right corner
3. Click **Load unpacked**
4. Select the `mute_extension` folder
5. The **Meet Controller** extension will appear in your extensions list

### Step 4 — (Optional) Local relay for development

Only if you are **not** using a cloud URL in `relay-config.js`. Run:

```bash
./start-server.sh   # or start-server.bat / npm start
```

Set **Options → Local** in the extension. Keep the terminal open while testing.

### Step 5 — Pin the extension (recommended)

1. Click the puzzle-piece icon (🧩) in the Chrome toolbar
2. Find **Meet Controller** and click the pin icon (📌)
3. The mic icon will now be permanently visible in your toolbar

> **Repeat steps 3–5** for each Chrome profile you want to link. Each profile must have the extension loaded independently.

---

## Usage

1. Open one or more Google Meet tabs (`meet.google.com/...`)
2. Join a meeting (or stay in the lobby — the tab will still appear)
3. Click the **Meet Controller** icon in the Chrome toolbar
4. The popup opens and shows all detected Meet tabs

### Controlling a single tab
Click any of the three toggle buttons on a tab's card:

```
┌─────────────────────────────────────────┐
│ ● Team Standup                       ↗  │
│   ojk-opbn-wnd                          │
│ [ 🎙 Mic On ]  [ 📷 Cam On ]  [🔊 Audio] │
└─────────────────────────────────────────┘
```

- **Green button** = device/audio is currently **active** — click to turn off / mute
- **Red button** = device/audio is currently **off / muted** — click to turn on / unmute

### Controlling all tabs at once
Use the **Global Controls** section at the top of the popup:

```
Global Controls                      3 tabs · 2 in call
─────────────────────────────────────────────────────
Microphone   [ Mute All ]   [ Unmute All ]
Camera       [ Off All  ]   [ On All     ]
Tab Audio    [ Mute All ]   [ Unmute All ]
```

---

### Cross-profile popup layout

When the relay server is running and at least one other profile is connected, the popup groups tabs by profile:

```
xyz@gmail.com                       [This profile]
● Team Standup           ojk-opbn   [ Mic On ] [ Cam On ] [ Audio ]
─────────────────────────────────────────────────────────────────────
abc@gmail.com                       [Connected via relay]
● Client Call            xyz-123    [ Muted  ] [ Cam On ] [ Audio ]
```

Clicking any button on a peer profile's card relays the command through the server to that profile and reflects the updated state instantly.

---

## Permissions Used

| Permission | Why it's needed |
|---|---|
| `tabs` | Read tab URLs/titles, mute/unmute tab audio via `chrome.tabs.update` |
| `scripting` | Used for `chrome.tabs.sendMessage` to reach content scripts |
| `storage` | Stores the stable profile UUID used by the relay server |
| `identity` | Reads the signed-in Chrome profile email for display in the popup |
| Host: `*://meet.google.com/*` | Allows the content script to be injected into Meet pages |
| Optional hosts (`localhost`, `*.workers.dev`, …) | Requested at runtime when you enable cross-profile linking, so the extension can open a **WSS** connection to the relay |

> The extension does **not** access your camera or microphone directly. It only simulates button clicks within the Google Meet UI, exactly as if you clicked them yourself.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| Buttons show `—` (unknown state) | The tab hasn't joined a call yet, or Meet hasn't finished loading. Refresh the popup once you're in the call. |
| Mic/camera toggle does nothing | Google occasionally updates Meet's `aria-label` text. See **Updating Selectors** below. |
| Tab doesn't appear in the list | Make sure the URL starts with `meet.google.com`. Incognito tabs require enabling the extension for incognito mode in `chrome://extensions`. |
| "No Google Meet tabs open" | You need at least one tab open at `meet.google.com`. The extension does not open tabs for you. |
| Badge stays **Local** (grey) | Cross-profile linking is turned off, or you only have one profile. Enable linking below the header and use the same **link code** in each profile. |
| Badge shows **…** (grey) while linking is on | Cloud relay URL missing (`relay-config.js`), relay is down, or host permission was denied. Try **Options** → Local (and run `npm start`) or approve the permission prompt. |
| Other profile's tabs not showing | Install the extension in that profile, enable linking, and enter the **same link code**. Open a Meet tab there and refresh the popup. |
| Badge **Relay** (amber) | Connected to the relay; no second profile in the same link room yet. |
| Cross-profile toggle does nothing | Relay or network issue. For self-hosted relay, check its logs; then click Refresh (⟳). |

### Enabling in Incognito mode

1. Go to `chrome://extensions`
2. Click **Details** on Meet Controller
3. Toggle **Allow in Incognito**

### Updating Selectors (if Meet UI changes)

Open `content.js` and update the strings in `findMicButton()` and `findCameraButton()`:

```js
function findMicButton() {
  return (
    findButton('microphone') ||   // ← update if Meet renames the button
    findButton('ctrl + d')  ||
    ...
  );
}
```

The `findButton(fragment)` helper searches all `button` / `[role="button"]` elements for any whose `aria-label`, `data-tooltip`, or `title` **contains** the fragment (case-insensitive), so partial strings work fine.

---

## Regenerating Icons

If you want custom icons, edit `generate_icons.py` and run:

```bash
python3 generate_icons.py
```

The script uses only Python's built-in `struct` and `zlib` modules — no Pillow or other dependencies required. It outputs RGBA PNGs at 16 × 16, 32 × 32, 48 × 48, and 128 × 128 pixels.

---

## License

MIT — free to use, modify, and distribute.
