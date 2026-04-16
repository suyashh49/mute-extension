# Meet Controller — cloud relay (free)

This WebSocket relay lets **two or more Chrome profiles** talk to each other without running anything on the user’s computer. You (the publisher) deploy it once; end users only install the extension from the Chrome Web Store.

## Deploy to Cloudflare (recommended)

1. Install [Wrangler](https://developers.cloudflare.com/workers/wrangler/install-and-update/) and log in: `npx wrangler login`
2. From this `relay/` folder:

   ```bash
   cd relay
   npx wrangler deploy
   ```

3. Note the worker URL, e.g. `https://meet-controller-relay.yourname.workers.dev`
4. The WebSocket endpoint is:

   ```text
   wss://meet-controller-relay.yourname.workers.dev/ws
   ```

5. In the extension repo root, edit **`relay-config.js`**:

   ```js
   var MEET_CTRL_RELAY = {
     RELAY_PUBLIC_WSS: 'wss://meet-controller-relay.yourname.workers.dev/ws',
   };
   ```

6. In **`manifest.json`**, add your worker host to `optional_host_permissions` if you do **not** use `*.workers.dev` (or narrow the wildcard to your subdomain), e.g.:

   ```json
   "optional_host_permissions": [
     "http://localhost/*",
     "http://127.0.0.1/*",
     "https://meet-controller-relay.yourname.workers.dev/*"
   ]
   ```

7. Zip and upload the extension to the Chrome Web Store.

## How linking works for end users

1. User opens Meet Controller in Chrome profile A, enables **Cross-profile linking**, and sees a **link code** (or creates a new one).
2. User opens the same extension in profile B, enables linking, and **pastes the same code** (or types it).
3. Both profiles connect to your relay with `?room=CODE`. Only clients with the same code see each other.

No terminal, no Node, no Cloudflare account for the end user.

## Privacy

The relay forwards small JSON messages (e.g. mute/camera commands and tab titles). It does **not** carry audio, video, or Meet login cookies. Use HTTPS/WSS only.

## Local alternative

For development, run `npm start` in the project root (`server.js` on port 3747). In extension **Options**, set relay to **Local**.
