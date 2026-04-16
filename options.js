'use strict';

const epSel = document.getElementById('relayEndpoint');
const customInput = document.getElementById('customRelayWss');
const saveBtn = document.getElementById('save');
const status = document.getElementById('status');

chrome.storage.local.get(['relayEndpoint', 'customRelayWss'], (d) => {
  if (d.relayEndpoint) epSel.value = d.relayEndpoint;
  if (d.customRelayWss) customInput.value = d.customRelayWss;
});

saveBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({
    action: 'setRelaySettings',
    patch: {
      relayEndpoint:  epSel.value,
      customRelayWss: customInput.value.trim(),
    },
  }, () => {
    status.hidden = false;
    setTimeout(() => { status.hidden = true; }, 2000);
  });
});
