const streamView = document.getElementById('streamView');
const statusEl = document.getElementById('playerStatus');
const hostSelect = document.getElementById('hostSelect');
const pinInput = document.getElementById('pinInput');
const refreshHostsButton = document.getElementById('refreshHosts');
const pairHostButton = document.getElementById('pairHost');
const startSessionButton = document.getElementById('startSession');
const stopSessionButton = document.getElementById('stopSession');

const params = new URLSearchParams(window.location.search);
const bridgeUrl = params.get('bridge') || 'http://127.0.0.1:9671';
let currentSessionId = null;
let bridgeFeatures = [];

function setStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.style.color = isError ? '#ff9da0' : '#9ac4ff';
}

async function bridgeRequest(path, options = {}) {
  const response = await fetch(`${bridgeUrl}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });

  if (!response.ok) {
    throw new Error(`Bridge Fehler ${response.status} (${path})`);
  }

  return response.headers.get('content-type')?.includes('application/json') ? response.json() : null;
}

function selectedHostId() {
  return hostSelect.value;
}

async function loadHosts() {
  const data = await bridgeRequest('/api/hosts');
  const hosts = Array.isArray(data?.hosts) ? data.hosts : [];

  if (data?.discoveryMode === 'fallback') {
    setStatus('Hinweis: chiaki-cli Discovery nicht verfügbar, Fallback-Hosts aktiv.', true);
  }

  hostSelect.innerHTML = '';
  for (const host of hosts) {
    const option = document.createElement('option');
    option.value = host.id;
    option.textContent = `${host.name} (${host.state}${host.paired ? ', paired' : ''})`;
    hostSelect.appendChild(option);
  }

  if (!hosts.length) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = 'Keine Hosts gefunden';
    hostSelect.appendChild(option);
  }
}

async function pairHost() {
  const pin = pinInput.value.trim();
  if (!/^\d{8}$/.test(pin)) {
    throw new Error('PIN muss aus genau 8 Ziffern bestehen.');
  }

  const hostId = selectedHostId();
  await bridgeRequest('/api/pair', {
    method: 'POST',
    body: JSON.stringify({ hostId, pin })
  });
}

async function startSession() {
  const hostId = selectedHostId();
  const result = await bridgeRequest('/api/session/start', {
    method: 'POST',
    body: JSON.stringify({ hostId })
  });

  currentSessionId = result.sessionId;
  streamView.src = `${bridgeUrl}${result.streamPath}`;
  if (result.mode === 'native-mjpeg') {
    setStatus('Session läuft (nativer Decoder-Stream).');
  } else {
    setStatus('Session läuft.');
  }
}

async function stopSession() {
  if (!currentSessionId) {
    return;
  }

  await bridgeRequest('/api/session/stop', {
    method: 'POST',
    body: JSON.stringify({ sessionId: currentSessionId })
  });

  currentSessionId = null;
  streamView.removeAttribute('src');
}

const interestingKeys = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Shift', 'a', 's']);

async function forwardInput(event, type) {
  if (!currentSessionId || !interestingKeys.has(event.key)) {
    return;
  }

  event.preventDefault();
  await bridgeRequest('/api/session/input', {
    method: 'POST',
    body: JSON.stringify({ sessionId: currentSessionId, key: event.key, type })
  });
}

window.addEventListener('keydown', async (event) => {
  if (event.repeat) {
    return;
  }

  try {
    await forwardInput(event, 'down');
  } catch (error) {
    setStatus(error.message, true);
  }
});

window.addEventListener('keyup', async (event) => {
  try {
    await forwardInput(event, 'up');
  } catch (error) {
    setStatus(error.message, true);
  }
});

refreshHostsButton.addEventListener('click', async () => {
  try {
    await loadHosts();
    setStatus('Hosts geladen (Discovery).');
  } catch (error) {
    setStatus(error.message, true);
  }
});

pairHostButton.addEventListener('click', async () => {
  try {
    await pairHost();
    await loadHosts();
    setStatus('Pairing erfolgreich.');
  } catch (error) {
    setStatus(error.message, true);
  }
});

startSessionButton.addEventListener('click', async () => {
  try {
    await startSession();
  } catch (error) {
    setStatus(error.message, true);
  }
});

stopSessionButton.addEventListener('click', async () => {
  try {
    await stopSession();
    setStatus('Session gestoppt.');
  } catch (error) {
    setStatus(error.message, true);
  }
});

(async () => {
  try {
    const health = await bridgeRequest('/health');
    bridgeFeatures = Array.isArray(health?.features) ? health.features : [];
    await loadHosts();
    if (bridgeFeatures.includes('native-decoder-stream')) {
      setStatus('Bridge verbunden (nativer Stream verfügbar).');
    } else {
      setStatus('Bridge verbunden (Demo-Stream aktiv).');
    }
  } catch (error) {
    setStatus(`Bridge nicht erreichbar: ${error.message}`, true);
  }
})();
