#!/usr/bin/env node
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const port = Number(process.env.CHIAKI_WEB_BRIDGE_PORT || 9671);
const cliBin = process.env.CHIAKI_CLI_BIN || 'chiaki-cli';
const discoverTargets = (process.env.CHIAKI_WEB_HOSTS || '127.0.0.1').split(',').map((v) => v.trim()).filter(Boolean);

// If set, session stream will use this native decoder command template.
// Placeholders: {hostId}, {hostAddr}, {sessionId}
// The command must output MJPEG bytes to stdout.
const nativeMjpegCmdTemplate = process.env.CHIAKI_NATIVE_MJPEG_CMD_TEMPLATE || '';
const nativeInputCmdTemplate = process.env.CHIAKI_NATIVE_INPUT_CMD_TEMPLATE || '';

const fallbackHosts = [
  { id: 'ps5-living-room', name: 'PS5 Wohnzimmer (fallback)', address: '192.168.1.42', state: 'ready', paired: true },
  { id: 'ps4-office', name: 'PS4 Office (fallback)', address: '192.168.1.52', state: 'standby', paired: false }
];

const sessions = new Map();
const hostAuth = new Map();
const JPEG_FRAMES = [
  Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wCEAAkGBxAQEBUQEBAVFRUVFRUVFRUVFRUVFRUVFRUWFhUVFRUYHSggGBolGxUVITEhJSkrLi4uFx8zODMtNygtLisBCgoKDg0OFQ8QFS0dFR0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLf/AABEIAAEAAQMBIgACEQEDEQH/xAAXAAEBAQEAAAAAAAAAAAAAAAABAgAD/8QAFhEBAQEAAAAAAAAAAAAAAAAAAAER/9oADAMBAAIQAxAAAAGvQf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAQUCuP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQMBAT8Bp//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQIBAT8Bp//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEABj8Cf//Z','base64'),
  Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wCEAAkGBxAQEBUQEBAVFRUVFRUVFRUVFRUVFRUVFRUWFhUVFRUYHSggGBolGxUVITEhJSkrLi4uFx8zODMtNygtLisBCgoKDg0OFQ8QFS0dFR0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLf/AABEIAAEAAQMBIgACEQEDEQH/xAAXAAEBAQEAAAAAAAAAAAAAAAABAgAD/8QAFxEAAwEAAAAAAAAAAAAAAAAAAAERIf/aAAwDAQACEAMQAAABq0H/xAAVEAEBAAAAAAAAAAAAAAAAAAAQEf/aAAgBAQABBQK8f//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQMBAT8Bp//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQIBAT8Bp//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEABj8Cf//Z','base64')
];

function json(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
  });
  res.end(JSON.stringify(body));
}

function parseDiscoverOutput(stdout, address) {
  const hosts = [];
  const parts = stdout.split('--').map((s) => s.trim()).filter(Boolean);

  for (const part of parts) {
    const lines = part.split(/\r?\n/).map((v) => v.trim()).filter(Boolean);
    const values = {};
    for (const line of lines) {
      const idx = line.indexOf(':');
      if (idx <= 0) continue;
      values[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }

    if (!values['Host Name'] && !values['Host ID']) continue;

    const hostId = values['Host ID'] || `${address}-${values['Host Name'] || 'unknown'}`;
    hosts.push({
      id: hostId,
      name: values['Host Name'] || hostId,
      address,
      state: (values.State || 'unknown').toLowerCase(),
      systemVersion: values['System Version'] || null,
      hostType: values['Host Type'] || null,
      paired: hostAuth.has(hostId)
    });
  }

  return hosts;
}

async function discoverRealHosts() {
  const hosts = [];
  const errors = [];

  for (const target of discoverTargets) {
    try {
      const { stdout } = await execFileAsync(cliBin, ['discover', '--host', target, '--timeout', '1.2'], { timeout: 2500 });
      hosts.push(...parseDiscoverOutput(stdout, target));
    } catch (error) {
      errors.push(`${target}: ${error.code || error.message}`);
    }
  }

  return { hosts: [...new Map(hosts.map((h) => [h.id, h])).values()], errors };
}

function writeDemoFrame(res, frame) {
  res.write('--frame\r\n');
  res.write('Content-Type: image/jpeg\r\n');
  res.write(`Content-Length: ${frame.length}\r\n\r\n`);
  res.write(frame);
  res.write('\r\n');
}

function streamDemoMjpeg(session, res) {
  let i = 0;
  const interval = setInterval(() => {
    writeDemoFrame(res, JPEG_FRAMES[i % JPEG_FRAMES.length]);
    i += 1;
  }, 140);

  res.on('close', () => clearInterval(interval));
  session.streamClients += 1;
}

function buildNativeCommand(session) {
  const host = session.host;
  return nativeMjpegCmdTemplate
    .replaceAll('{hostId}', host.id)
    .replaceAll('{hostAddr}', host.address || '')
    .replaceAll('{sessionId}', session.id);
}

function streamNativeMjpeg(session, res) {
  const cmd = buildNativeCommand(session);
  const child = spawn(cmd, { shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
  session.nativeProcess = child;

  let buffer = Buffer.alloc(0);
  child.stdout.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);

    while (true) {
      const soi = buffer.indexOf(Buffer.from([0xff, 0xd8]));
      if (soi < 0) {
        buffer = buffer.slice(Math.max(0, buffer.length - 2));
        break;
      }

      const eoi = buffer.indexOf(Buffer.from([0xff, 0xd9]), soi + 2);
      if (eoi < 0) {
        buffer = buffer.slice(soi);
        break;
      }

      const frame = buffer.slice(soi, eoi + 2);
      writeDemoFrame(res, frame);
      buffer = buffer.slice(eoi + 2);
    }
  });

  child.stderr.on('data', () => {});

  const cleanup = () => {
    if (!child.killed) {
      child.kill('SIGTERM');
    }
  };

  res.on('close', cleanup);
  child.on('exit', () => {
    if (!res.writableEnded) {
      res.end();
    }
  });

  session.streamClients += 1;
}

function runNativeInputCommand(session, input) {
  if (!nativeInputCmdTemplate) {
    return;
  }

  const host = session.host;
  const cmd = nativeInputCmdTemplate
    .replaceAll('{sessionId}', session.id)
    .replaceAll('{hostId}', host.id)
    .replaceAll('{hostAddr}', host.address || '')
    .replaceAll('{key}', input.key || '')
    .replaceAll('{type}', input.type || 'down');

  const child = spawn(cmd, { shell: true, stdio: ['ignore', 'ignore', 'pipe'] });
  child.stderr.on('data', () => {});
}

function findHost(hostId, hosts) {
  return hosts.find((host) => host.id === hostId);
}

async function readRequestBody(req, res) {
  let body = '';
  for await (const chunk of req) body += chunk;
  try {
    return body ? JSON.parse(body) : {};
  } catch {
    json(res, 400, { error: 'invalid-json' });
    return null;
  }
}

const server = http.createServer(async (req, res) => {
  if (!req.url) return json(res, 400, { error: 'missing-url' });
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
    });
    return res.end();
  }

  const { pathname } = new URL(req.url, 'http://127.0.0.1');

  if (pathname === '/health' && req.method === 'GET') {
    return json(res, 200, {
      ok: true,
      service: 'chiaki-ng-web-bridge',
      features: ['discover-real', 'pair-store', nativeMjpegCmdTemplate ? 'native-decoder-stream' : 'session-demo-mjpeg', nativeInputCmdTemplate ? 'native-input-command' : 'bridge-input-log'],
      discoverTargets,
      cliBin,
      nativeDecoderConfigured: Boolean(nativeMjpegCmdTemplate),
      nativeInputConfigured: Boolean(nativeInputCmdTemplate)
    });
  }

  if (pathname === '/api/hosts' && req.method === 'GET') {
    const discovered = await discoverRealHosts();
    const hosts = discovered.hosts.length ? discovered.hosts : fallbackHosts;
    return json(res, 200, {
      hosts,
      discoveryMode: discovered.hosts.length ? 'chiaki-cli' : 'fallback',
      errors: discovered.errors
    });
  }

  if (pathname === '/api/pair' && req.method === 'POST') {
    const parsed = await readRequestBody(req, res); if (!parsed) return;
    if (!parsed.hostId || !/^\d{8}$/.test(parsed.pin || '')) return json(res, 400, { error: 'hostId-and-8digit-pin-required' });
    hostAuth.set(parsed.hostId, { pin: parsed.pin, at: Date.now() });
    return json(res, 200, { ok: true, message: `Pairing-Daten gespeichert für ${parsed.hostId}.` });
  }

  if (pathname === '/api/session/start' && req.method === 'POST') {
    const parsed = await readRequestBody(req, res); if (!parsed) return;
    const discovered = await discoverRealHosts();
    const hosts = discovered.hosts.length ? discovered.hosts : fallbackHosts;
    const host = findHost(parsed.hostId, hosts); if (!host) return json(res, 404, { error: 'host-not-found' });
    if (!hostAuth.has(parsed.hostId) && !host.paired) return json(res, 400, { error: 'host-not-paired' });
    const sessionId = randomUUID();
    const mode = nativeMjpegCmdTemplate ? 'native-mjpeg' : 'demo-mjpeg';
    sessions.set(sessionId, { id: sessionId, hostId: host.id, host, streamClients: 0, inputs: [], mode, nativeProcess: null });
    return json(res, 200, { ok: true, sessionId, mode, streamPath: `/api/session/${sessionId}/stream.mjpeg` });
  }

  if (pathname === '/api/session/input' && req.method === 'POST') {
    const parsed = await readRequestBody(req, res); if (!parsed) return;
    const session = sessions.get(parsed.sessionId); if (!session) return json(res, 404, { error: 'session-not-found' });
    const input = { key: parsed.key, type: parsed.type, at: Date.now() };
    session.inputs.push(input);
    runNativeInputCommand(session, input);
    return json(res, 200, { ok: true, forwardedNative: Boolean(nativeInputCmdTemplate) });
  }

  if (pathname === '/api/session/stop' && req.method === 'POST') {
    const parsed = await readRequestBody(req, res); if (!parsed) return;
    const session = sessions.get(parsed.sessionId);
    if (session?.nativeProcess) {
      session.nativeProcess.kill('SIGTERM');
    }
    sessions.delete(parsed.sessionId);
    return json(res, 200, { ok: true });
  }

  const streamMatch = pathname.match(/^\/api\/session\/([^/]+)\/stream\.mjpeg$/);
  if (streamMatch && req.method === 'GET') {
    const session = sessions.get(streamMatch[1]);
    if (!session) return json(res, 404, { error: 'session-not-found' });

    res.writeHead(200, {
      'Content-Type': 'multipart/x-mixed-replace; boundary=frame',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
      Connection: 'close',
      'Access-Control-Allow-Origin': '*'
    });

    if (session.mode === 'native-mjpeg') {
      streamNativeMjpeg(session, res);
    } else {
      streamDemoMjpeg(session, res);
    }
    return;
  }

  return json(res, 404, { error: 'not-found' });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`chiaki-ng web bridge listening on http://127.0.0.1:${port}`);
  console.log(`discovery targets: ${discoverTargets.join(', ')}`);
  console.log(`chiaki cli binary: ${cliBin}`);
  if (nativeMjpegCmdTemplate) {
    console.log('native decoder mode: enabled (CHIAKI_NATIVE_MJPEG_CMD_TEMPLATE)');
  } else {
    console.log('native decoder mode: disabled (using demo MJPEG)');
  }
});
