#!/usr/bin/env node
'use strict';

/**
 * Meet Controller — local relay (development / optional power-user path)
 *
 * Supports multiple isolated rooms via REGISTER.roomId so strangers never share state.
 * Cross-profile: use the same link code in every Chrome profile.
 */

const WebSocket = require('ws');

const PORT = 3747;
const wss  = new WebSocket.Server({ port: PORT });

// roomId → Map(profileId → { ws, profile, tabCache })
const rooms = new Map();

// requestId → { resolve, reject, handle }
const pending = new Map();

function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function safeSend(ws, obj) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function getRoom(roomId) {
  const id = (roomId && String(roomId).trim()) || 'default';
  if (!rooms.has(id)) rooms.set(id, new Map());
  return rooms.get(id);
}

function broadcastRoom(roomId, obj, excludeProfileId = null) {
  const clients = getRoom(roomId);
  for (const [pid, c] of clients) {
    if (pid !== excludeProfileId) safeSend(c.ws, obj);
  }
}

function requestClient(targetWs, obj, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    const requestId = uid();
    const handle = setTimeout(() => {
      pending.delete(requestId);
      reject(new Error('Request timed out'));
    }, timeoutMs);
    pending.set(requestId, { resolve, reject, handle });
    safeSend(targetWs, { ...obj, requestId });
  });
}

wss.on('connection', (ws) => {
  let profileId = null;
  let roomId    = 'default';

  ws.on('message', async (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.requestId && pending.has(msg.requestId)) {
      const p = pending.get(msg.requestId);
      clearTimeout(p.handle);
      pending.delete(msg.requestId);
      p.resolve(msg);
      return;
    }

    switch (msg.type) {

      case 'REGISTER': {
        const rid = (msg.roomId && String(msg.roomId).trim()) || 'default';
        roomId    = rid;
        profileId = msg.profileId;

        const clients = getRoom(roomId);
        // Remove old socket if same profile reconnects
        const existing = clients.get(profileId);
        if (existing?.ws && existing.ws !== ws) {
          try { existing.ws.close(); } catch {}
        }

        clients.set(profileId, {
          ws,
          profile:  msg.profile  || {},
          tabCache: msg.tabs     || [],
        });
        console.log(`[+] room=${roomId}  ${msg.profile?.email || profileId}  (${clients.size} in room)`);

        const peers = [];
        for (const [id, c] of clients) {
          if (id !== profileId) peers.push({ profileId: id, profile: c.profile, tabs: c.tabCache });
        }
        safeSend(ws, { type: 'PEER_LIST', peers });

        broadcastRoom(roomId, { type: 'PEER_JOINED', profileId, profile: msg.profile || {} }, profileId);
        break;
      }

      case 'TABS_UPDATE': {
        if (!profileId) break;
        const clients = getRoom(roomId);
        const c = clients.get(profileId);
        if (c) c.tabCache = msg.tabs || [];
        broadcastRoom(roomId, { type: 'PEER_TABS_UPDATE', profileId, tabs: msg.tabs || [] }, profileId);
        break;
      }

      case 'RELAY_COMMAND': {
        const { targetProfileId, requestId: callerReqId, ...cmd } = msg;
        const clients = getRoom(roomId);
        const target = clients.get(targetProfileId);

        if (!target) {
          safeSend(ws, {
            type: 'RELAY_RESULT',
            requestId: callerReqId,
            error: `Profile "${targetProfileId}" is not connected`,
          });
          break;
        }

        try {
          const res = await requestClient(target.ws, { type: 'EXECUTE_LOCAL', ...cmd });
          safeSend(ws, { type: 'RELAY_RESULT', requestId: callerReqId, result: res.result });
        } catch (e) {
          safeSend(ws, { type: 'RELAY_RESULT', requestId: callerReqId, error: e.message });
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    if (profileId) {
      const clients = getRoom(roomId);
      clients.delete(profileId);
      broadcastRoom(roomId, { type: 'PEER_LEFT', profileId });
      console.log(`[-] room=${roomId}  ${profileId} left  (${clients.size} in room)`);
      if (clients.size === 0) rooms.delete(roomId);
      profileId = null;
    }
  });

  ws.on('error', (err) => console.error('[ws error]', err.message));
});

wss.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n✗  Port ${PORT} is already in use — server may already be running.\n`);
  } else {
    console.error('Server error:', err);
  }
  process.exit(1);
});

console.log(`✓  Meet Controller relay  →  ws://localhost:${PORT}`);
console.log('   Rooms: set link code in the extension (REGISTER.roomId).');
console.log('   Press Ctrl+C to stop.\n');
