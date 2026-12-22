'use strict';

const express = require('express');
const path = require('path');

// ---------- Configuración (variables de entorno) ----------
const PORT = process.env.PORT || 3000;
const ORION_URL = process.env.ORION_URL || 'http://localhost:1026';
const IOTA_URL = process.env.IOTA_URL || 'http://localhost:4041';
// URL con la que ORION (que corre en Docker) alcanza a esta app.
// Si Node corre en tu máquina: host.docker.internal (ver README). Si la app corre
// dentro de la misma red de docker: http://webapp:3000/notify
const NOTIFY_URL = process.env.NOTIFY_URL || 'http://host.docker.internal:3000/notify';
const FIWARE_SERVICE = process.env.FIWARE_SERVICE || 'openiot';
const FIWARE_SERVICEPATH = process.env.FIWARE_SERVICEPATH || '/';
const API_KEY = process.env.IOTA_API_KEY || '4jggokgpepnvsb2uv4s40d59ov';
const ORION_INTERNAL_URL = process.env.ORION_INTERNAL_URL || 'http://orion:1026'; // para el service group
const SUB_DESCRIPTION = 'fiware-dashboard: todos los cambios';

const fiwareHeaders = {
  'fiware-service': FIWARE_SERVICE,
  'fiware-servicepath': FIWARE_SERVICEPATH,
};

// ---------- Helpers HTTP ----------
async function request(method, url, body, extraHeaders = {}) {
  const headers = { ...fiwareHeaders, ...extraHeaders };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { ok: res.ok, status: res.status, data, headers: res.headers };
}

// ---------- SSE (tiempo real hacia el navegador) ----------
const clients = new Set();

function broadcast(event, payload) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of clients) res.write(msg);
}

setInterval(() => {
  for (const res of clients) res.write(': ping\n\n');
}, 25000);

// ---------- App ----------
const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Stream de eventos para el navegador
app.get('/api/events', (req, res) => {
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.flushHeaders();
  res.write('retry: 3000\n\n');
  clients.add(res);
  req.on('close', () => clients.delete(res));
});

// Orion llama aquí cuando cambia una entidad (suscripción)
app.post('/notify', (req, res) => {
  const data = (req.body && req.body.data) || [];
  for (const entity of data) {
    broadcast('entity', { ...entity, _receivedAt: new Date().toISOString() });
  }
  res.sendStatus(204);
});

// Listar dispositivos (entidades) del Context Broker
app.get('/api/devices', async (req, res) => {
  try {
    const r = await request('GET', `${ORION_URL}/v2/entities?limit=1000&options=keyValues`);
    res.status(r.ok ? 200 : r.status).json(r.data);
  } catch (e) {
    res.status(502).json({ error: 'No se pudo contactar con Orion', detail: e.message });
  }
});

// Borrar a partir del id de la entidad: se localiza el device_id en el IoT Agent
app.delete('/api/devices/by-entity/:entityId', async (req, res) => {
  try {
    const { entityId } = req.params;
    const list = await request('GET', `${IOTA_URL}/iot/devices?limit=1000`);
    const devices = (list.ok && list.data && list.data.devices) || [];
    const dev = devices.find((d) => d.entity_name === entityId);
    if (dev) await request('DELETE', `${IOTA_URL}/iot/devices/${encodeURIComponent(dev.device_id)}`);
    // Se borra la entidad de Orion aunque no tuviera dispositivo asociado
    await request('DELETE', `${ORION_URL}/v2/entities/${encodeURIComponent(entityId)}`);
    broadcast('deleted', { id: entityId });
    res.json({ ok: true, device_id: dev ? dev.device_id : null });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

// Borrar dispositivo (IoT Agent) y su entidad (Orion)
app.delete('/api/devices/:deviceId', async (req, res) => {
  try {
    const { deviceId } = req.params;
    const dev = await request('GET', `${IOTA_URL}/iot/devices/${encodeURIComponent(deviceId)}`);
    const entityName = dev.ok && dev.data && dev.data.entity_name;
    const del = await request('DELETE', `${IOTA_URL}/iot/devices/${encodeURIComponent(deviceId)}`);
    if (entityName) {
      await request('DELETE', `${ORION_URL}/v2/entities/${encodeURIComponent(entityName)}`);
      broadcast('deleted', { id: entityName });
    }
    res.status(del.ok ? 200 : del.status).json(del.data || { ok: true });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

// ---------- Arranque: service group + suscripción ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function retry(fn, label, tries = 30) {
  for (let i = 1; i <= tries; i++) {
    try { return await fn(); } catch (e) {
      console.log(`[${label}] intento ${i}/${tries}: ${e.message}`);
      await sleep(2000);
    }
  }
  console.error(`[${label}] no disponible, se continúa sin ello`);
}

async function ensureServiceGroup() {
  const r = await request('POST', `${IOTA_URL}/iot/services`, {
    services: [{
      apikey: API_KEY,
      cbroker: ORION_INTERNAL_URL,
      entity_type: 'Thing',
      resource: '',
    }],
  });
  if (r.ok) console.log('Service group creado');
  else if (r.status === 409) console.log('Service group ya existía');
  else console.log('Service group:', r.status, JSON.stringify(r.data));
}

async function ensureSubscription() {
  const list = await request('GET', `${ORION_URL}/v2/subscriptions?limit=1000`);
  if (!list.ok) throw new Error(`Orion respondió ${list.status}`);
  for (const s of list.data) {
    if (s.description === SUB_DESCRIPTION) {
      await request('DELETE', `${ORION_URL}/v2/subscriptions/${s.id}`);
    }
  }
  const r = await request('POST', `${ORION_URL}/v2/subscriptions`, {
    description: SUB_DESCRIPTION,
    subject: { entities: [{ idPattern: '.*' }], condition: { attrs: [] } },
    notification: { http: { url: NOTIFY_URL }, attrsFormat: 'keyValues' },
    throttling: 0,
  });
  if (!r.ok) throw new Error(`No se pudo crear la suscripción: ${r.status} ${JSON.stringify(r.data)}`);
  console.log('Suscripción a Orion creada ->', NOTIFY_URL);
}

app.listen(PORT, () => {
  console.log(`Dashboard en http://localhost:${PORT}`);
  retry(ensureServiceGroup, 'service-group');
  retry(ensureSubscription, 'subscription');
});
