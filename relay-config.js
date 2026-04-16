/**
 * Meet Controller — relay URL for Chrome Web Store builds
 *
 * Before publishing to the Chrome Web Store, deploy the free relay (see relay/README.md)
 * and set RELAY_PUBLIC_WSS below. End users then only install the extension — no terminal.
 *
 * Leave empty to ship a “local relay only” build (developers / power users).
 */
self.MEET_CTRL_RELAY = {
  /** Full WebSocket URL, e.g. 'wss://meet-relay.yourname.workers.dev/ws' */
  RELAY_PUBLIC_WSS: 'wss://meet-controller-relay.suyash-bhagat4903.workers.dev/ws',
};
