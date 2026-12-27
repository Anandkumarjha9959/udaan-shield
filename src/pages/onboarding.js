import { MESSAGE_TYPES } from '../shared/constants.js';

async function finish() {
  await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.COMPLETE_ONBOARDING, profile: 'balanced' });
  location.href = chrome.runtime.getURL('options/options.html#home');
}

document.getElementById('btn-start').addEventListener('click', finish);
document.getElementById('btn-skip').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.COMPLETE_ONBOARDING });
  window.close();
});
