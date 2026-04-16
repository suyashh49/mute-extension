'use strict';

// ── Helpers ───────────────────────────────────────────────────────────────────

function bgMessage(message) {
  return new Promise(resolve => {
    chrome.runtime.sendMessage(message, response => {
      if (chrome.runtime.lastError) {
        console.warn('[MeetCtrl]', chrome.runtime.lastError.message);
        resolve(null);
      } else {
        resolve(response);
      }
    });
  });
}

function escapeHtml(str) {
  const d = document.createElement('div');
  d.textContent = String(str ?? '');
  return d.innerHTML;
}

function getMeetCode(url) {
  try { return new URL(url).pathname.replace(/^\//, '').split('/')[0]; }
  catch { return ''; }
}

function getDisplayTitle(tab) {
  const clean = (tab.title || '').replace(/\s*[–-]\s*Google Meet\s*$/i, '').trim();
  if (clean && clean.toLowerCase() !== 'google meet') return clean;
  const code = getMeetCode(tab.url);
  return code || 'Google Meet';
}

function profileInitial(profile) {
  const name = profile?.email || profile?.displayName || '?';
  return name[0].toUpperCase();
}

// ── SVG icons ─────────────────────────────────────────────────────────────────

const Icons = {
  mic: `<svg viewBox="0 0 24 24" fill="currentColor" width="13" height="13">
    <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.3-3c0 3-2.54 5.1-5.3 5.1S6.7 14 6.7 11H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c3.28-.49 6-3.31 6-6.72h-1.7z"/>
  </svg>`,
  micOff: `<svg viewBox="0 0 24 24" fill="currentColor" width="13" height="13">
    <path d="M19 11h-1.7c0 .74-.16 1.43-.43 2.05l1.23 1.23c.56-.98.9-2.09.9-3.28zm-4.02.17c0-.06.02-.11.02-.17V5c0-1.66-1.34-3-3-3S9 3.34 9 5v.18l5.98 5.99zM4.27 3L3 4.27l6.01 6.01V11c0 1.66 1.33 3 2.99 3 .22 0 .44-.03.65-.08l1.66 1.66c-.71.33-1.5.52-2.31.52-2.76 0-5.3-2.1-5.3-5.1H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c.91-.13 1.77-.45 2.54-.9L19.73 21 21 19.73 4.27 3z"/>
  </svg>`,
  cam: `<svg viewBox="0 0 24 24" fill="currentColor" width="13" height="13">
    <path d="M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z"/>
  </svg>`,
  camOff: `<svg viewBox="0 0 24 24" fill="currentColor" width="13" height="13">
    <path d="M21 6.5l-4-4-15 15 1.41 1.41 3.59-3.59V21l4-4v2.17L17.5 13H21V6.5zm-7 7l-3-3V7l3 3v3.5zM8.83 7H13v3.17L8.83 7z"/>
  </svg>`,
  sound: `<svg viewBox="0 0 24 24" fill="currentColor" width="13" height="13">
    <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/>
  </svg>`,
  soundOff: `<svg viewBox="0 0 24 24" fill="currentColor" width="13" height="13">
    <path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/>
  </svg>`,
  goto: `<svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14">
    <path d="M19 19H5V5h7V3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z"/>
  </svg>`,
};

// ── Relay badge & link panel ─────────────────────────────────────────────────

function updateRelayBadge(wsConnected, peerCount, relay) {
  const badge = document.getElementById('relay-badge');
  const label = badge.querySelector('.relay-label');
  const enabled = relay?.linkingEnabled;

  if (!enabled) {
    badge.className = 'relay-badge relay-off';
    badge.title     = 'Cross-profile linking is off — enable it in the panel below';
    label.textContent = 'Local';
    return;
  }

  if (wsConnected && peerCount > 0) {
    badge.className = 'relay-badge relay-on';
    badge.title     = `Linked — ${peerCount} other profile${peerCount !== 1 ? 's' : ''}`;
    label.textContent = `${peerCount} linked`;
  } else if (wsConnected) {
    badge.className = 'relay-badge relay-idle';
    badge.title     = 'Relay connected — open this extension in another profile with the same link code';
    label.textContent = 'Relay';
  } else {
    badge.className = 'relay-badge relay-off';
    badge.title     = 'Linking on but not connected — check cloud relay, permissions, or Options → Local server';
    label.textContent = '…';
  }
}

function syncLinkPanel(relay, wsConnected) {
  const r = relay || {};
  const enable = document.getElementById('link-enable');
  const active = document.getElementById('link-active');
  const codeIn = document.getElementById('link-code');
  const warn   = document.getElementById('link-warn');

  enable.checked = !!r.linkingEnabled;
  codeIn.value   = r.linkRoom || '';
  active.hidden  = !r.linkingEnabled;

  const badCloud = r.linkingEnabled && r.relayEndpoint === 'public' && !r.publicRelayConfigured;
  warn.hidden = !badCloud;
  if (badCloud) {
    warn.textContent =
      'This build has no cloud relay URL yet. Open extension Options and choose “Local” (run npm start) or set a custom WebSocket URL.';
  }
}

// ── Tab card ──────────────────────────────────────────────────────────────────

function buildTabCard(tab, isRemote) {
  const card = document.createElement('div');
  card.className = 'tab-card';
  card.dataset.tabId    = tab.tabId;
  card.dataset.profileId = tab.profileId;

  // Header row
  const header = document.createElement('div');
  header.className = 'card-header';

  const dot = document.createElement('div');
  dot.className = `status-dot${tab.inCall ? ' in-call' : ''}`;
  dot.title = tab.inCall ? 'In call' : 'Lobby / loading';

  const info = document.createElement('div');
  info.className = 'tab-info';
  info.innerHTML = `
    <div class="tab-title">${escapeHtml(getDisplayTitle(tab))}</div>
    <div class="tab-code">${escapeHtml(getMeetCode(tab.url))}</div>
  `;

  const gotoBtn = document.createElement('button');
  gotoBtn.className = 'goto-btn';
  gotoBtn.title = isRemote ? 'Cannot switch to a tab in another profile' : 'Switch to this tab';
  gotoBtn.innerHTML = Icons.goto;
  gotoBtn.disabled = isRemote;
  if (!isRemote) {
    gotoBtn.addEventListener('click', () => {
      chrome.tabs.update(tab.tabId, { active: true });
      window.close();
    });
  }

  header.append(dot, info, gotoBtn);

  // Controls row
  const controls = document.createElement('div');
  controls.className = 'card-controls';

  controls.appendChild(makeCtrlBtn({
    tabId: tab.tabId, profileId: tab.profileId,
    activeIcon: Icons.mic,     inactiveIcon: Icons.micOff,
    activeLabel: 'Mic On',     inactiveLabel: 'Muted',
    isActive: tab.micMuted === false,
    isOff:    tab.micMuted === true,
    unknown:  tab.micMuted === null,
    action: 'toggleMic',
  }));

  controls.appendChild(makeCtrlBtn({
    tabId: tab.tabId, profileId: tab.profileId,
    activeIcon: Icons.cam,     inactiveIcon: Icons.camOff,
    activeLabel: 'Cam On',     inactiveLabel: 'Cam Off',
    isActive: tab.cameraOff === false,
    isOff:    tab.cameraOff === true,
    unknown:  tab.cameraOff === null,
    action: 'toggleCamera',
  }));

  controls.appendChild(makeCtrlBtn({
    tabId: tab.tabId, profileId: tab.profileId,
    activeIcon: Icons.sound,   inactiveIcon: Icons.soundOff,
    activeLabel: 'Audio On',   inactiveLabel: 'Muted',
    isActive: !tab.soundMuted,
    isOff:    tab.soundMuted,
    unknown:  false,
    action: 'toggleSound',
  }));

  card.append(header, controls);
  return card;
}

function makeCtrlBtn({ tabId, profileId, activeIcon, inactiveIcon, activeLabel, inactiveLabel,
                       isActive, isOff, unknown, action }) {
  const btn = document.createElement('button');
  if (unknown) {
    btn.className = 'ctrl-btn unknown';
    btn.innerHTML = `${activeIcon}<span>—</span>`;
    btn.disabled  = true;
  } else if (isOff) {
    btn.className = 'ctrl-btn off';
    btn.innerHTML = `${inactiveIcon}<span>${inactiveLabel}</span>`;
  } else {
    btn.className = 'ctrl-btn on';
    btn.innerHTML = `${activeIcon}<span>${activeLabel}</span>`;
  }
  if (!unknown) {
    btn.addEventListener('click', () => handleTabAction(action, tabId, profileId, btn));
  }
  return btn;
}

// ── Profile group section ─────────────────────────────────────────────────────

function buildProfileSection(profile, profileId, tabs, isMe, tabRegistry) {
  const section = document.createElement('div');
  section.className = `profile-section${isMe ? ' profile-me' : ' profile-peer'}`;

  const isRemote = !isMe;

  // Profile header
  const ph = document.createElement('div');
  ph.className = 'profile-header';

  const avatar = document.createElement('div');
  avatar.className = 'profile-avatar';
  avatar.textContent = profileInitial(profile);

  const pinfo = document.createElement('div');
  pinfo.className = 'profile-info';

  const email = profile?.email || profile?.displayName || 'Unknown Profile';
  pinfo.innerHTML = `
    <div class="profile-email">${escapeHtml(email)}</div>
    <div class="profile-tag">${isMe
      ? `<span class="tag-you">This profile</span>`
      : `<span class="tag-peer">Connected via relay</span>`
    }</div>
  `;

  const tabCount = document.createElement('div');
  tabCount.className = 'profile-tab-count';
  tabCount.textContent = `${tabs.length} tab${tabs.length !== 1 ? 's' : ''}`;

  ph.append(avatar, pinfo, tabCount);
  section.appendChild(ph);

  if (tabs.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'profile-no-tabs';
    empty.textContent = 'No Meet tabs open';
    section.appendChild(empty);
  } else {
    for (const tab of tabs) {
      const card = buildTabCard(tab, isRemote);
      tabRegistry.set(`${profileId}:${tab.tabId}`, tab);
      section.appendChild(card);
    }
  }

  return section;
}

// ── State management ──────────────────────────────────────────────────────────

// registry: "profileId:tabId" → tab object (for updating after actions)
const tabRegistry = new Map();
let allTabsData = null;

async function handleTabAction(action, tabId, profileId, triggerBtn) {
  triggerBtn?.classList.add('loading');

  const result = await bgMessage({ action, tabId, profileId });

  if (result !== null) {
    const key = `${profileId}:${tabId}`;
    const tab = tabRegistry.get(key);
    if (tab) {
      if (action === 'toggleSound') {
        tab.soundMuted = result?.soundMuted ?? tab.soundMuted;
      } else {
        Object.assign(tab, result ?? {});
      }
      // Re-render just this card
      const existing = document.querySelector(
        `.tab-card[data-tab-id="${tabId}"][data-profile-id="${profileId}"]`
      );
      const isRemote = profileId !== allTabsData?.myProfileId;
      if (existing) existing.replaceWith(buildTabCard(tab, isRemote));
      tabRegistry.set(key, tab);
    }
  } else {
    triggerBtn?.classList.remove('loading');
  }
}

async function loadAllMeets() {
  document.getElementById('loading').hidden    = false;
  document.getElementById('no-meets').hidden   = true;
  document.getElementById('main-content').hidden = true;

  const data = await bgMessage({ action: 'getAllMeets' });
  allTabsData = data;

  document.getElementById('loading').hidden = true;

  const local = data?.local ?? [];
  const peers = data?.peers ?? [];
  const total = local.length + peers.length;
  const relay = data?.relay;

  const peerProfileIds = [...new Set(peers.map(t => t.profileId))];
  updateRelayBadge(data?.wsConnected ?? false, peerProfileIds.length, relay);
  syncLinkPanel(relay, data?.wsConnected ?? false);

  if (total === 0) {
    document.getElementById('no-meets').hidden = false;
    return;
  }

  const inCall = [...local, ...peers].filter(t => t.inCall).length;
  document.getElementById('meet-count').textContent =
    `${total} tab${total !== 1 ? 's' : ''} · ${inCall} in call`;

  tabRegistry.clear();
  const list = document.getElementById('tabs-list');
  list.innerHTML = '';

  list.appendChild(
    buildProfileSection(data.myProfile, data.myProfileId, local, true, tabRegistry)
  );

  const peerMap = new Map();
  for (const tab of peers) {
    if (!peerMap.has(tab.profileId)) {
      peerMap.set(tab.profileId, { profile: tab.profile, tabs: [] });
    }
    peerMap.get(tab.profileId).tabs.push(tab);
  }
  for (const [pid, { profile, tabs }] of peerMap) {
    list.appendChild(buildProfileSection(profile, pid, tabs, false, tabRegistry));
  }

  document.getElementById('main-content').hidden = false;
}

// ── Global action buttons ─────────────────────────────────────────────────────

async function globalAction(action) {
  await bgMessage({ action });
  await loadAllMeets();
}

document.getElementById('mute-all-btn').addEventListener('click',      () => globalAction('muteAllMics'));
document.getElementById('unmute-all-btn').addEventListener('click',    () => globalAction('unmuteAllMics'));
document.getElementById('cam-off-all-btn').addEventListener('click',   () => globalAction('turnOffAllCameras'));
document.getElementById('cam-on-all-btn').addEventListener('click',    () => globalAction('turnOnAllCameras'));
document.getElementById('sound-off-all-btn').addEventListener('click', () => globalAction('muteAllSounds'));
document.getElementById('sound-on-all-btn').addEventListener('click',  () => globalAction('unmuteAllSounds'));
document.getElementById('refresh-btn').addEventListener('click',       () => loadAllMeets());

document.getElementById('options-link').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

/**
 * Figure out which host origins the relay will connect to, based on current
 * settings + baked-in RELAY_PUBLIC_WSS, then request host permission from the
 * user. MUST be called synchronously from a user click handler so Chrome
 * treats it as a gesture.
 */
async function ensureRelayHostPermission() {
  const s = await chrome.storage.local.get(['relayEndpoint', 'customRelayWss']);
  const ep = s.relayEndpoint || 'public';

  let origins;
  if (ep === 'local') {
    origins = ['http://127.0.0.1/*', 'http://localhost/*'];
  } else {
    const url = ep === 'custom'
      ? (s.customRelayWss || '').trim()
      : ((self.MEET_CTRL_RELAY && self.MEET_CTRL_RELAY.RELAY_PUBLIC_WSS) || '').trim();
    if (!url) return true; // nothing to request yet; background will stay idle
    try {
      const u = new URL(url.replace(/^ws/i, 'http'));
      origins = [`${u.protocol}//${u.host}/*`];
    } catch {
      return false;
    }
  }

  const already = await chrome.permissions.contains({ origins });
  if (already) return true;
  return chrome.permissions.request({ origins });
}

document.getElementById('link-enable').addEventListener('change', async (e) => {
  if (e.target.checked) {
    const allowed = await ensureRelayHostPermission();
    if (!allowed) {
      e.target.checked = false;
      await loadAllMeets();
      return;
    }
    const s = await bgMessage({ action: 'getRelaySettings' });
    if (!s?.linkRoom) {
      await bgMessage({ action: 'generateLinkRoom' });
    } else {
      await bgMessage({ action: 'setRelaySettings', patch: { linkingEnabled: true } });
    }
  } else {
    await bgMessage({ action: 'setRelaySettings', patch: { linkingEnabled: false } });
  }
  await loadAllMeets();
});

document.getElementById('link-copy').addEventListener('click', () => {
  const v = document.getElementById('link-code').value;
  if (v) navigator.clipboard.writeText(v);
});

document.getElementById('link-new').addEventListener('click', async () => {
  await bgMessage({ action: 'generateLinkRoom' });
  await loadAllMeets();
});

document.getElementById('link-apply').addEventListener('click', async () => {
  const raw = document.getElementById('link-join-input').value.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  if (!raw) return;
  const allowed = await ensureRelayHostPermission();
  if (!allowed) return;
  await bgMessage({
    action: 'setRelaySettings',
    patch: { linkRoom: raw, linkingEnabled: true },
  });
  document.getElementById('link-join-input').value = '';
  await loadAllMeets();
});

// ── Boot ──────────────────────────────────────────────────────────────────────
loadAllMeets();
