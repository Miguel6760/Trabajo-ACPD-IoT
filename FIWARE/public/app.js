'use strict';

const $ = (sel) => document.querySelector(sel);
const devicesBody = $('#devices');
const statusEl = $('#status');
const logEl = $('#log');
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

// Estado local: id -> entidad
const entities = new Map();

// ---------- Utilidades ----------
function esc(v) {
  return String(v).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function fmt(v) {
  return typeof v === 'object' && v !== null ? JSON.stringify(v) : v;
}

function attrsOf(entity) {
  return Object.entries(entity)
    .filter(([k]) => k !== 'id' && k !== 'type' && !k.startsWith('_'))
    .sort(([a], [b]) =>
      (a === 'TimeInstant') - (b === 'TimeInstant') || a.localeCompare(b));
}

function fmt(v) {
  if (typeof v === 'string' && ISO_DATE.test(v)) return fmtDate(v);
  return typeof v === 'object' && v !== null ? JSON.stringify(v) : v;
}

function fmtDate(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return String(iso);
  return d.toLocaleString('es-ES', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).replace(',', '');
}

// ---------- Render ----------
function renderAll() {
  devicesBody.innerHTML = '';
  for (const e of entities.values()) devicesBody.appendChild(buildRow(e));
  $('#count').textContent = `(${entities.size})`;
  $('#empty').hidden = entities.size > 0;
}

function buildRow(e, isNew = false) {
  const tr = document.createElement('tr');
  tr.dataset.id = e.id;
  if (isNew) tr.className = 'new';
  const attrs = attrsOf(e)
    .map(([k, v]) => `<span class="attr" data-k="${esc(k)}"><b>${esc(k)}</b>: <span class="v">${esc(fmt(v))}</span></span>`)
    .join('') || '<span class="muted">sin atributos</span>';
  tr.innerHTML = `
    <td>${esc(e.id)}</td>
    <td>${esc(e.type)}</td>
    <td class="attrs">${attrs}</td>
    <td><button class="danger" data-del="${esc(e.id)}">Borrar</button></td>`;
  return tr;
}

// Actualiza solo lo que cambió y resalta el atributo
function applyEntity(e) {
  const prev = entities.get(e.id);
  entities.set(e.id, { ...prev, ...e });
  const row = devicesBody.querySelector(`tr[data-id="${CSS.escape(e.id)}"]`);

  if (!row) {
    devicesBody.appendChild(buildRow(entities.get(e.id), true));
  } else {
    const cell = row.querySelector('.attrs');
    for (const [k, v] of attrsOf(e)) {
      let span = cell.querySelector(`.attr[data-k="${CSS.escape(k)}"]`);
      if (!span) {
        cell.querySelector('.muted')?.remove();
        span = document.createElement('span');
        span.className = 'attr';
        span.dataset.k = k;
        span.innerHTML = `<b>${esc(k)}</b>: <span class="v"></span>`;
        cell.appendChild(span);
      }
      const vEl = span.querySelector('.v');
      const text = String(fmt(v));
      if (vEl.textContent !== text) {
        vEl.textContent = text;
        span.classList.remove('changed');
        void span.offsetWidth; // reinicia la animación
        span.classList.add('changed');
      }
    }
  }
  $('#count').textContent = `(${entities.size})`;
  $('#empty').hidden = entities.size > 0;
}

function log(text) {
  const li = document.createElement('li');
  li.innerHTML = `<time>${new Date().toLocaleTimeString()}</time>${esc(text)}`;
  logEl.prepend(li);
  while (logEl.children.length > 100) logEl.lastChild.remove();
}

// ---------- Carga inicial ----------
async function loadDevices() {
  try {
    const res = await fetch('/api/devices');
    const list = await res.json();
    entities.clear();
    if (Array.isArray(list)) for (const e of list) entities.set(e.id, e);
    renderAll();
  } catch (err) {
    log(`Error cargando dispositivos: ${err.message}`);
  }
}

// ---------- Tiempo real (SSE) ----------
function connectSSE() {
  const es = new EventSource('/api/events');
  es.onopen = () => {
    statusEl.textContent = 'en vivo';
    statusEl.className = 'badge on';
    loadDevices(); // resincroniza tras una reconexión
  };
  es.onerror = () => {
    statusEl.textContent = 'desconectado';
    statusEl.className = 'badge off';
  };
  es.addEventListener('entity', (ev) => {
    const e = JSON.parse(ev.data);
    applyEntity(e);
    const summary = attrsOf(e).map(([k, v]) => `${k}=${fmt(v)}`).join(' ');
    log(`${e.id} → ${summary}`);
  });
  es.addEventListener('deleted', (ev) => {
    const { id } = JSON.parse(ev.data);
    entities.delete(id);
    renderAll();
    log(`${id} eliminado`);
  });
}

// ---------- Borrar ----------
devicesBody.addEventListener('click', async (ev) => {
  const id = ev.target.dataset && ev.target.dataset.del;
  if (!id) return;
  const e = entities.get(id);
  if (!confirm(`¿Borrar ${id}?`)) return;
  // El device_id del IoT Agent no tiene por qué coincidir con el id de la entidad:
  // se pide al servidor que lo resuelva buscando por entity_name.
  const res = await fetch(`/api/devices/by-entity/${encodeURIComponent(e.id)}`, { method: 'DELETE' });
  if (!res.ok) log(`No se pudo borrar ${id} (${res.status})`);
});

// ---------- Inicio ----------
loadDevices();
connectSSE();
