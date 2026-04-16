'use strict';

// Guard against double-injection (background re-injects on reload/update, and
// the manifest also injects via content_scripts). Bail out cleanly on the
// second run so we don't register duplicate message listeners.
if (window.__MEET_CTRL_INJECTED__) {
  // already present
} else {
  window.__MEET_CTRL_INJECTED__ = true;

// ── Button detection ──────────────────────────────────────────────────────────

function findButton(labelFragment) {
  // Search all buttons/roles for one whose aria-label contains the fragment
  const candidates = document.querySelectorAll('button, [role="button"]');
  for (const el of candidates) {
    const label = (
      el.getAttribute('aria-label') ||
      el.getAttribute('data-tooltip') ||
      el.getAttribute('title') ||
      ''
    ).toLowerCase();
    if (label.includes(labelFragment.toLowerCase())) return el;
  }
  return null;
}

function findMicButton() {
  // "microphone" in aria-label; also catches shortcut variants like "(ctrl + d)"
  return (
    findButton('microphone') ||
    findButton('ctrl + d') ||
    findButton('⌘ + d') ||
    document.querySelector('[data-tooltip*="microphone" i]') ||
    null
  );
}

function findCameraButton() {
  return (
    findButton('camera') ||
    findButton('ctrl + e') ||
    findButton('⌘ + e') ||
    document.querySelector('[data-tooltip*="camera" i]') ||
    null
  );
}

// ── State reading ─────────────────────────────────────────────────────────────

function isMicMuted() {
  const btn = findMicButton();
  if (!btn) return null;

  const label = (
    btn.getAttribute('aria-label') ||
    btn.getAttribute('data-tooltip') ||
    ''
  ).toLowerCase();

  // "turn on microphone" → currently muted
  if (label.includes('turn on microphone')) return true;
  // "turn off microphone" → currently active
  if (label.includes('turn off microphone')) return false;

  // Fallback: data attribute used in older Meet versions
  const muted = btn.getAttribute('data-is-muted');
  if (muted === 'true') return true;
  if (muted === 'false') return false;

  return null;
}

function isCameraOff() {
  const btn = findCameraButton();
  if (!btn) return null;

  const label = (
    btn.getAttribute('aria-label') ||
    btn.getAttribute('data-tooltip') ||
    ''
  ).toLowerCase();

  if (label.includes('turn on camera') || label.includes('start video')) return true;
  if (label.includes('turn off camera') || label.includes('stop video')) return false;

  return null;
}

function getState() {
  const micBtn = findMicButton();
  const camBtn = findCameraButton();
  return {
    inCall: !!(micBtn || camBtn),
    micMuted: isMicMuted(),
    cameraOff: isCameraOff(),
  };
}

// ── Actions ───────────────────────────────────────────────────────────────────

function clickMic() {
  const btn = findMicButton();
  if (btn) { btn.click(); return true; }
  return false;
}

function clickCamera() {
  const btn = findCameraButton();
  if (btn) { btn.click(); return true; }
  return false;
}

function setMic(shouldMute) {
  const current = isMicMuted();
  if (current === null) return false;
  if (current !== shouldMute) clickMic();
  return true;
}

function setCamera(shouldTurnOff) {
  const current = isCameraOff();
  if (current === null) return false;
  if (current !== shouldTurnOff) clickCamera();
  return true;
}

// ── Message listener ──────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  switch (msg.action) {
    case 'getState':
      sendResponse(getState());
      break;

    case 'toggleMic':
      clickMic();
      setTimeout(() => sendResponse(getState()), 350);
      return true;

    case 'toggleCamera':
      clickCamera();
      setTimeout(() => sendResponse(getState()), 350);
      return true;

    case 'setMic':
      setMic(msg.muted);
      setTimeout(() => sendResponse(getState()), 350);
      return true;

    case 'setCamera':
      setCamera(msg.off);
      setTimeout(() => sendResponse(getState()), 350);
      return true;
  }
});

} // end injection guard
