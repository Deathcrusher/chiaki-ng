const bridgeInput = document.getElementById('bridgeUrl');
const saveConfigButton = document.getElementById('saveConfig');
const openRemotePlayButton = document.getElementById('openRemotePlay');
const statusEl = document.getElementById('status');

const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:9671';

function setStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.style.color = isError ? '#ff9da0' : '#9ac4ff';
}

function getBridgeBaseUrl() {
  return bridgeInput.value.trim().replace(/\/$/, '');
}

function validateBridgeUrl(url) {
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    throw new Error('Bitte http:// oder https:// verwenden.');
  }
}

async function loadConfig() {
  const { bridgeUrl } = await chrome.storage.local.get({ bridgeUrl: DEFAULT_BRIDGE_URL });
  bridgeInput.value = bridgeUrl;
}

async function saveConfig() {
  try {
    const bridgeUrl = getBridgeBaseUrl();
    validateBridgeUrl(bridgeUrl);
    await chrome.storage.local.set({ bridgeUrl });
    setStatus('Bridge-URL gespeichert.');
  } catch (error) {
    setStatus(error.message ?? 'Speichern fehlgeschlagen.', true);
  }
}

async function openRemotePlay() {
  try {
    const bridgeUrl = getBridgeBaseUrl();
    validateBridgeUrl(bridgeUrl);
    await chrome.storage.local.set({ bridgeUrl });
    const url = chrome.runtime.getURL(`player.html?bridge=${encodeURIComponent(bridgeUrl)}`);
    await chrome.tabs.create({ url });
    setStatus('Remote-Play-Seite geöffnet.');
  } catch (error) {
    setStatus(error.message ?? 'Konnte Seite nicht öffnen.', true);
  }
}

saveConfigButton.addEventListener('click', saveConfig);
openRemotePlayButton.addEventListener('click', openRemotePlay);

loadConfig().catch(() => setStatus('Konnte Einstellungen nicht laden.', true));
