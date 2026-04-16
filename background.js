'use strict';

importScripts('relay-config.js');

/**
 * Publisher: set RELAY_PUBLIC_WSS in relay-config.js after deploying relay/
 * End users: enable linking in the popup — no terminal required.
 */

const RELAY_PUBLIC_WSS = (self.MEET_CTRL_RELAY && self.MEET_CTRL_RELAY.RELAY_PUBLIC_WSS) || '';

// ── Profile identity ──────────────────────────────────────────────────────────

let myProfileId = null;
let myProfile   = { email: '', displayName: 'Unknown Profile' };

async function initProfile() {
  const stored = await chrome.storage.local.get('profileId');
  if (stored.profileId) {
    myProfileId = stored.profileId;
  } else {
    myProfileId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    await chrome.storage.local.set({ profileId: myProfileId });
  }

  try {
    const info = await chrome.identity.getProfileUserInfo({ accountStatus: 'ANY' });
    if (info?.email) {
      myProfile.email       = info.email;
      myProfile.displayName = info.email;
    } else {
      myProfile.displayName = `Profile ${myProfileId.slice(0, 6)}`;
    }
  } catch {
    myProfile.displayName = `Profile ${myProfileId.slice(0, 6)}`;
  }
}

// ── Relay settings (chrome.storage.local) ───────────────────────────────────
// linkingEnabled, linkRoom, relayEndpoint: 'public' | 'local' | 'custom', customRelayWss

let ws            = null;
let wsConnected   = false;
let reconnectTimer = null;
let currentWsUrl  = '';

const peers = new Map();
const pendingRelays = new Map();

function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function wsSend(obj) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function disconnectWS() {
  clearTimeout(reconnectTimer);
  reconnectTimer = null;
  wsConnected = false;
  currentWsUrl = '';
  peers.clear();
  if (ws) {
    try { ws.close(); } catch {}
    ws = null;
  }
}

function buildWsUrl(settings) {
  const room = (settings.linkRoom || '').trim();
  if (!room) return '';

  const ep = settings.relayEndpoint || 'public';

  if (ep === 'local') {
    return `ws://127.0.0.1:3747`;
  }

  if (ep === 'custom') {
    const base = (settings.customRelayWss || '').trim();
    if (!base) return '';
    const b = base.replace(/\/$/, '');
    return b.includes('?') ? `${b}&room=${encodeURIComponent(room)}` : `${b}?room=${encodeURIComponent(room)}`;
  }

  // public
  const base = (RELAY_PUBLIC_WSS || '').trim();
  if (!base) return '';
  const b = base.replace(/\/$/, '');
  return b.includes('?') ? `${b}&room=${encodeURIComponent(room)}` : `${b}?room=${encodeURIComponent(room)}`;
}

/** wss://host/path → https://host/* for permissions */
function originPatternFromWsUrl(wsUrl) {
  try {
    const u = new URL(wsUrl.replace(/^ws/i, 'http'));
    return `${u.protocol}//${u.host}/*`;
  } catch {
    return null;
  }
}

async function ensureHostPermission(wsUrl) {
  // NOTE: chrome.permissions.request() can only run in a user-gesture context
  // (popup/options click). In the service worker we only *check*; the popup
  // requests the permission itself before enabling linking.
  if (wsUrl.startsWith('ws://127.0.0.1') || wsUrl.startsWith('ws://localhost')) {
    return chrome.permissions.contains({ origins: ['http://127.0.0.1/*', 'http://localhost/*'] });
  }
  const pattern = originPatternFromWsUrl(wsUrl);
  if (!pattern) return false;
  return chrome.permissions.contains({ origins: [pattern] });
}

async function loadRelaySettings() {
  const d = await chrome.storage.local.get([
    'linkingEnabled', 'linkRoom', 'relayEndpoint', 'customRelayWss',
  ]);
  return {
    linkingEnabled: !!d.linkingEnabled,
    linkRoom:       d.linkRoom || '',
    relayEndpoint:  d.relayEndpoint || (RELAY_PUBLIC_WSS ? 'public' : 'local'),
    customRelayWss: d.customRelayWss || '',
  };
}

function scheduleReconnect() {
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => connectWS(), 4000);
}

async function connectWS() {
  const settings = await loadRelaySettings();
  if (!settings.linkingEnabled || !settings.linkRoom) {
    disconnectWS();
    return;
  }

  const wsUrl = buildWsUrl(settings);
  if (!wsUrl) {
    disconnectWS();
    return;
  }

  if (ws && currentWsUrl === wsUrl && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }

  disconnectWS();
  currentWsUrl = wsUrl;

  const permitted = await ensureHostPermission(wsUrl);
  if (!permitted) {
    currentWsUrl = '';
    return;
  }

  try {
    ws = new WebSocket(wsUrl);

    ws.onopen = async () => {
      wsConnected = true;
      clearTimeout(reconnectTimer);
      const tabs = await getLocalTabStates();
      wsSend({
        type:    'REGISTER',
        roomId:  settings.linkRoom,
        profileId: myProfileId,
        profile: myProfile,
        tabs,
      });
      console.log('[MeetCtrl] Relay connected');
    };

    ws.onmessage = async (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }

      if (msg.type === 'RELAY_RESULT' && pendingRelays.has(msg.requestId)) {
        const p = pendingRelays.get(msg.requestId);
        clearTimeout(p.handle);
        pendingRelays.delete(msg.requestId);
        if (msg.error) p.reject(new Error(msg.error));
        else           p.resolve(msg.result);
        return;
      }

      switch (msg.type) {

        case 'PEER_LIST': {
          peers.clear();
          for (const peer of (msg.peers || [])) {
            peers.set(peer.profileId, { profile: peer.profile || {}, tabs: peer.tabs || [] });
          }
          break;
        }

        case 'PEER_JOINED': {
          peers.set(msg.profileId, { profile: msg.profile || {}, tabs: [] });
          break;
        }

        case 'PEER_TABS_UPDATE': {
          const p = peers.get(msg.profileId);
          if (p) p.tabs = msg.tabs || [];
          break;
        }

        case 'PEER_LEFT': {
          peers.delete(msg.profileId);
          break;
        }

        case 'EXECUTE_LOCAL': {
          const result = await executeLocal(msg);
          wsSend({ requestId: msg.requestId, result });
          pushLocalTabs();
          break;
        }
      }
    };

    ws.onclose = () => {
      wsConnected = false;
      peers.clear();
      ws = null;
      scheduleReconnect();
    };

    ws.onerror = () => {
      wsConnected = false;
    };

  } catch {
    scheduleReconnect();
  }
}

async function pushLocalTabs() {
  if (!wsConnected) return;
  const settings = await loadRelaySettings();
  const tabs = await getLocalTabStates();
  wsSend({ type: 'TABS_UPDATE', roomId: settings.linkRoom, tabs });
}

// ── Local tab helpers ─────────────────────────────────────────────────────────

async function getMeetTabs() {
  return chrome.tabs.query({ url: '*://meet.google.com/*' });
}

async function getLocalTabStates() {
  const tabs = await getMeetTabs();
  return Promise.all(tabs.map(t => getTabState(t)));
}

async function getTabState(tab) {
  const base = {
    tabId:      tab.id,
    profileId:  myProfileId,
    profile:    myProfile,
    title:      tab.title || 'Google Meet',
    url:        tab.url   || '',
    soundMuted: tab.mutedInfo?.muted ?? false,
    inCall:     false,
    micMuted:   null,
    cameraOff:  null,
  };
  try {
    const state = await chrome.tabs.sendMessage(tab.id, { action: 'getState' });
    return { ...base, ...state };
  } catch {
    return base;
  }
}

async function sendToTab(tabId, message) {
  try { return await chrome.tabs.sendMessage(tabId, message); }
  catch { return null; }
}

async function executeLocal(msg) {
  const { action, tabId } = msg;

  if (tabId) {
    switch (action) {
      case 'toggleMic':    return sendToTab(tabId, { action: 'toggleMic' });
      case 'toggleCamera': return sendToTab(tabId, { action: 'toggleCamera' });
      case 'setMic':       return sendToTab(tabId, { action: 'setMic',    muted: msg.muted });
      case 'setCamera':    return sendToTab(tabId, { action: 'setCamera', off:   msg.off   });
      case 'toggleSound': {
        const tab = await chrome.tabs.get(tabId).catch(() => null);
        if (!tab) return null;
        const muted = !(tab.mutedInfo?.muted ?? false);
        await chrome.tabs.update(tabId, { muted });
        return { soundMuted: muted };
      }
    }
  }

  const tabs = await getMeetTabs();
  switch (action) {
    case 'setAllMics':
      await Promise.all(tabs.map(t => sendToTab(t.id, { action: 'setMic',    muted: msg.muted })));
      return { ok: true };
    case 'setAllCameras':
      await Promise.all(tabs.map(t => sendToTab(t.id, { action: 'setCamera', off:   msg.off   })));
      return { ok: true };
    case 'setAllSounds':
      await Promise.all(tabs.map(t => chrome.tabs.update(t.id, { muted: msg.muted })));
      return { ok: true };
  }
  return null;
}

function relayCommand(targetProfileId, command) {
  return new Promise((resolve, reject) => {
    if (!wsConnected) return reject(new Error('Relay not connected'));
    const requestId = uid();
    const handle = setTimeout(() => {
      pendingRelays.delete(requestId);
      reject(new Error('Relay timed out'));
    }, 7000);
    pendingRelays.set(requestId, { resolve, reject, handle });
    wsSend({ type: 'RELAY_COMMAND', targetProfileId, requestId, ...command });
  });
}

async function broadcastToPeers(command) {
  for (const [pid] of peers) {
    relayCommand(pid, command).catch(() => {});
  }
}

function randomLinkRoom() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

// ── Message router ─────────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    if (msg.action === 'getRelaySettings') {
      const s = await loadRelaySettings();
      sendResponse({
        ...s,
        publicRelayConfigured: !!RELAY_PUBLIC_WSS,
        wsConnected,
        currentWsUrl: wsConnected ? currentWsUrl : '',
      });
      return;
    }

    if (msg.action === 'setRelaySettings') {
      const patch = msg.patch || {};
      const cur = await loadRelaySettings();
      const next = { ...cur, ...patch };
      if (patch.linkRoom !== undefined) next.linkRoom = String(patch.linkRoom).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
      await chrome.storage.local.set({
        linkingEnabled: next.linkingEnabled,
        linkRoom:       next.linkRoom,
        relayEndpoint:  next.relayEndpoint,
        customRelayWss: next.customRelayWss,
      });
      disconnectWS();
      await connectWS();
      sendResponse({ ok: true, ...(await loadRelaySettings()), publicRelayConfigured: !!RELAY_PUBLIC_WSS, wsConnected });
      return;
    }

    if (msg.action === 'generateLinkRoom') {
      const code = randomLinkRoom();
      await chrome.storage.local.set({ linkRoom: code, linkingEnabled: true });
      disconnectWS();
      await connectWS();
      sendResponse({ ok: true, linkRoom: code, wsConnected });
      return;
    }

    const isRemote = msg.profileId && msg.profileId !== myProfileId;

    if (isRemote) {
      try {
        const result = await relayCommand(msg.profileId, {
          action: msg.action,
          tabId:  msg.tabId,
          muted:  msg.muted,
          off:    msg.off,
        });
        sendResponse(result ?? null);
      } catch (e) {
        sendResponse({ error: e.message });
      }
      return;
    }

    const localTabs = await getMeetTabs();

    switch (msg.action) {

      case 'getAllMeets': {
        const localStates = await Promise.all(localTabs.map(getTabState));
        const peerStates  = [];
        for (const [pid, peer] of peers) {
          for (const t of peer.tabs) {
            peerStates.push({ ...t, profileId: pid, profile: peer.profile });
          }
        }
        if (wsConnected) pushLocalTabs();
        const rs = await loadRelaySettings();
        sendResponse({
          local:       localStates,
          peers:       peerStates,
          wsConnected,
          myProfileId,
          myProfile,
          relay: {
            linkingEnabled: rs.linkingEnabled,
            linkRoom:       rs.linkRoom,
            relayEndpoint:  rs.relayEndpoint,
            publicRelayConfigured: !!RELAY_PUBLIC_WSS,
          },
        });
        break;
      }

      case 'toggleMic':
        sendResponse(await sendToTab(msg.tabId, { action: 'toggleMic' }));
        break;

      case 'toggleCamera':
        sendResponse(await sendToTab(msg.tabId, { action: 'toggleCamera' }));
        break;

      case 'toggleSound': {
        const tab      = await chrome.tabs.get(msg.tabId);
        const newMuted = !(tab.mutedInfo?.muted ?? false);
        await chrome.tabs.update(msg.tabId, { muted: newMuted });
        sendResponse({ soundMuted: newMuted });
        break;
      }

      case 'muteAllMics':
        await Promise.all(localTabs.map(t => sendToTab(t.id, { action: 'setMic',    muted: true  })));
        broadcastToPeers({ action: 'setAllMics',    muted: true  });
        sendResponse({ ok: true });
        break;

      case 'unmuteAllMics':
        await Promise.all(localTabs.map(t => sendToTab(t.id, { action: 'setMic',    muted: false })));
        broadcastToPeers({ action: 'setAllMics',    muted: false });
        sendResponse({ ok: true });
        break;

      case 'turnOffAllCameras':
        await Promise.all(localTabs.map(t => sendToTab(t.id, { action: 'setCamera', off: true  })));
        broadcastToPeers({ action: 'setAllCameras', off:   true  });
        sendResponse({ ok: true });
        break;

      case 'turnOnAllCameras':
        await Promise.all(localTabs.map(t => sendToTab(t.id, { action: 'setCamera', off: false })));
        broadcastToPeers({ action: 'setAllCameras', off:   false });
        sendResponse({ ok: true });
        break;

      case 'muteAllSounds':
        await Promise.all(localTabs.map(t => chrome.tabs.update(t.id, { muted: true  })));
        broadcastToPeers({ action: 'setAllSounds',  muted: true  });
        sendResponse({ ok: true });
        break;

      case 'unmuteAllSounds':
        await Promise.all(localTabs.map(t => chrome.tabs.update(t.id, { muted: false })));
        broadcastToPeers({ action: 'setAllSounds',  muted: false });
        sendResponse({ ok: true });
        break;

      default:
        sendResponse(null);
    }
  })();

  return true;
});

// ── Boot ──────────────────────────────────────────────────────────────────────

async function reinjectContentScript() {
  // After an extension reload/update, existing tabs still have the OLD content
  // script (or none at all if the tab was opened before install). Re-inject so
  // the popup can talk to them without the user refreshing each tab.
  try {
    const tabs = await chrome.tabs.query({ url: '*://meet.google.com/*' });
    await Promise.all(tabs.map(t =>
      chrome.scripting.executeScript({
        target: { tabId: t.id, allFrames: false },
        files:  ['content.js'],
      }).catch(() => { /* chrome:// or discarded tab — ignore */ })
    ));
  } catch (e) {
    console.warn('[MeetCtrl] reinject skipped:', e?.message);
  }
}

chrome.runtime.onInstalled.addListener(reinjectContentScript);
chrome.runtime.onStartup.addListener(reinjectContentScript);

(async () => {
  await initProfile();
  await reinjectContentScript();
  await connectWS();
})();
