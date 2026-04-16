/**
 * Meet Controller — Cloudflare Worker + Durable Object relay
 *
 * Deploy (free tier):  cd relay && npx wrangler deploy
 * Then set wss URL in ../relay-config.js  →  RELAY_PUBLIC_WSS
 *
 * WebSocket URL:  wss://<your-worker>.workers.dev/ws?room=YOUR_LINK_CODE
 */

import { DurableObject } from 'cloudflare:workers';

export class MeetRelayRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    /** @type {Map<string, { profile: object, tabCache: any[] }>} */
    this.meta = new Map();
    /** @type {Map<string, WebSocket>} */
    this.sockets = new Map();
    /** @type {Map<WebSocket, string>} */
    this.wsToProfile = new Map();
    /** @type {Map<string, { resolve: Function, reject: Function, handle: any }>} */
    this.pending = new Map();
  }

  uid() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }

  safeSend(ws, obj) {
    try {
      ws.send(JSON.stringify(obj));
    } catch {}
  }

  broadcast(obj, excludeProfileId = null) {
    for (const [pid, sock] of this.sockets) {
      if (pid !== excludeProfileId) this.safeSend(sock, obj);
    }
  }

  requestClient(targetWs, obj, timeoutMs = 6000) {
    return new Promise((resolve, reject) => {
      const requestId = this.uid();
      const handle = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error('Request timed out'));
      }, timeoutMs);
      this.pending.set(requestId, { resolve, reject, handle });
      this.safeSend(targetWs, { ...obj, requestId });
    });
  }

  async fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket', { status: 426, headers: { Connection: 'Upgrade', Upgrade: 'websocket' } });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    let msg;
    try {
      msg = JSON.parse(typeof message === 'string' ? message : new TextDecoder().decode(message));
    } catch {
      return;
    }

    if (msg.requestId && this.pending.has(msg.requestId)) {
      const p = this.pending.get(msg.requestId);
      clearTimeout(p.handle);
      this.pending.delete(msg.requestId);
      p.resolve(msg);
      return;
    }

    switch (msg.type) {

      case 'REGISTER': {
        const profileId = msg.profileId;
        if (!profileId) break;

        const oldWs = this.sockets.get(profileId);
        if (oldWs && oldWs !== ws) {
          try { oldWs.close(1000, 'replaced'); } catch {}
          this.wsToProfile.delete(oldWs);
        }

        this.sockets.set(profileId, ws);
        this.wsToProfile.set(ws, profileId);
        this.meta.set(profileId, {
          profile: msg.profile || {},
          tabCache: msg.tabs || [],
        });

        const peers = [];
        for (const [id] of this.sockets) {
          if (id !== profileId) {
            const m = this.meta.get(id);
            peers.push({ profileId: id, profile: m?.profile || {}, tabs: m?.tabCache || [] });
          }
        }
        this.safeSend(ws, { type: 'PEER_LIST', peers });
        this.broadcast({ type: 'PEER_JOINED', profileId, profile: msg.profile || {} }, profileId);
        break;
      }

      case 'TABS_UPDATE': {
        const profileId = this.wsToProfile.get(ws);
        if (!profileId) break;
        const m = this.meta.get(profileId);
        if (m) m.tabCache = msg.tabs || [];
        this.broadcast({ type: 'PEER_TABS_UPDATE', profileId, tabs: msg.tabs || [] }, profileId);
        break;
      }

      case 'RELAY_COMMAND': {
        const profileId = this.wsToProfile.get(ws);
        if (!profileId) break;

        const { targetProfileId, requestId: callerReqId, ...cmd } = msg;
        const targetWs = this.sockets.get(targetProfileId);

        if (!targetWs) {
          this.safeSend(ws, {
            type: 'RELAY_RESULT',
            requestId: callerReqId,
            error: `Profile "${targetProfileId}" is not connected`,
          });
          break;
        }

        try {
          // Strip the caller's `type` field so it doesn't overwrite EXECUTE_LOCAL via spread.
          const { type: _srcType, ...payload } = cmd;
          const res = await this.requestClient(targetWs, { ...payload, type: 'EXECUTE_LOCAL' });
          this.safeSend(ws, { type: 'RELAY_RESULT', requestId: callerReqId, result: res.result });
        } catch (e) {
          this.safeSend(ws, { type: 'RELAY_RESULT', requestId: callerReqId, error: e.message });
        }
        break;
      }
    }
  }

  async webSocketClose(ws) {
    const profileId = this.wsToProfile.get(ws);
    if (!profileId) return;
    this.wsToProfile.delete(ws);
    this.sockets.delete(profileId);
    this.meta.delete(profileId);
    this.broadcast({ type: 'PEER_LEFT', profileId });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/ws' || url.pathname === '/ws/') {
      const room = (url.searchParams.get('room') || '').trim();
      if (room.length < 4 || room.length > 64) {
        return new Response('Invalid or missing ?room= (4–64 chars)', { status: 400 });
      }
      const id = env.RELAY_ROOM.idFromName(room);
      const stub = env.RELAY_ROOM.get(id);
      return stub.fetch(request);
    }

    return new Response(
      'Meet Controller relay — use WebSocket at /ws?room=YOUR_LINK_CODE',
      { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
    );
  },
};
