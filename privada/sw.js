// Statkiller, versión privada. Los archivos de d/ están cifrados: aquí se abren, ya en el dispositivo, con la llave que dejó puesta la contraseña.
// La página pide sus archivos por su nombre de siempre; d/indice dice en cuál de d/ está cada uno.
const BASE = new URL('./', location).pathname, CAJA = 'statkiller-privada', SUELTOS = /^(entrar\.js|sw\.js|llave\.json|app\.webmanifest|icono\.png|d\/)/;
const TIPO = {html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', svg: 'image/svg+xml', webp: 'image/webp', png: 'image/png', woff2: 'font/woff2', txt: 'text/plain; charset=utf-8'};
// lo que puede hacer la página: hablar con esta web, con los marcadores de ESPN y con las cuotas de Winamax, y con nadie más
const REGLAS = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' blob: https://site.api.espn.com wss://sports-eu-west-3.winamax.es; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";

const FIJO = /^(webp|png|woff2)$/;   // estos van sin comprimir, que ya lo vienen, y no hace falta abrirlos cada vez que salen en la pantalla
let clave = null, indice = null, bdatos = null;
const abre = () => bdatos ||= new Promise((ok, mal) => {
  const p = indexedDB.open(CAJA, 1);
  p.onupgradeneeded = () => p.result.createObjectStore('cosas');
  p.onsuccess = () => { p.result.onclose = p.result.onversionchange = () => { p.result.close(); bdatos = null; }; ok(p.result); };
  p.onerror = () => { bdatos = null; mal(p.error); };
});
const cosa = async (k, v) => {   // sin v, lee; con null, borra
  const t = (await abre()).transaction('cosas', v === undefined ? 'readonly' : 'readwrite').objectStore('cosas'), p = v === undefined ? t.get(k) : v === null ? t.delete(k) : t.put(v, k);
  return new Promise((ok, mal) => { p.onsuccess = () => ok(p.result); p.onerror = () => mal(p.error); });
};
const llave = async () => {
  if (clave) return clave;
  const k = await cosa('clave').catch(() => null);
  return clave = k instanceof Uint8Array ? await crypto.subtle.importKey('raw', k, 'AES-GCM', false, ['decrypt']) : k || null;   // hay navegadores que solo saben guardarla en bruto
};

const descifra = async (datos, nombre) => crypto.subtle.decrypt({name: 'AES-GCM', iv: datos.slice(0, 12), additionalData: new TextEncoder().encode(nombre)}, await llave(), datos.slice(12));
const suelta = b => new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip')));

// El índice nuevo, si contesta la web a tiempo; si no, el último que se usó
async function pideIndice() {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 6000);
  try {
    const r = await fetch(BASE + 'd/indice', {cache: 'no-cache', signal: c.signal});
    if (!r.ok) throw new Error('indice ' + r.status);
    const b = await r.arrayBuffer();
    let x;
    try { x = await suelta(await descifra(b, 'indice')).json(); } catch { throw new Error('llave'); }
    return x;
  } finally { clearTimeout(t); }
}
async function ponIndice() {
  try {
    const x = await pideIndice();
    indice = x;
    await cosa('indice', x);
    limpia(x).catch(() => {});
  } catch (e) {
    if (e.message === 'llave') { clave = indice = null; await cosa('clave', null); await cosa('indice', null); throw e; }   // la contraseña ha cambiado
    indice ||= await cosa('indice');
    if (!indice) throw e;
  }
}
const elIndice = async () => indice ||= await cosa('indice') || (await ponIndice(), indice);
// lo que ya no usa la página deja sitio en el dispositivo
async function limpia(x) {
  const c = await caches.open(CAJA), van = new Set(Object.values(x.f));
  for (const p of await c.keys()) if (!van.has(new URL(p.url).pathname.split('/').pop())) await c.delete(p);
}

async function trae(nombre) {
  const c = await caches.open(CAJA).catch(() => null), url = BASE + 'd/' + nombre, ya = await c?.match(url);
  if (ya) return ya.arrayBuffer();
  let r;
  for (let n = 0; ; n++) {   // un corte de la red no deja la página a medias
    try { r = await fetch(url); if (r.ok || r.status === 404 || n > 1) break; } catch (e) { if (n > 1) throw e; }
    await new Promise(ok => setTimeout(ok, 500 * (n + 1)));
  }
  if (!r.ok) throw new Error(nombre + ' ' + r.status);
  const b = await r.arrayBuffer();
  c?.put(url, new Response(b.slice(0))).catch(() => {});
  return b;
}
async function sirve(ruta) {
  const nombre = (await elIndice()).f[ruta];
  if (!nombre) return new Response('', {status: 404});
  const ext = ruta.split('.').pop(), b = await descifra(await trae(nombre), nombre), cab = {'content-type': TIPO[ext] || 'application/octet-stream', 'cache-control': FIJO.test(ext) ? 'max-age=600' : 'no-store'};
  if (ext === 'html') Object.assign(cab, {'content-security-policy': REGLAS, 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer'});
  return new Response(FIJO.test(ext) ? b : await suelta(b).arrayBuffer(), {headers: cab});
}
async function contesta(ruta, pide) {
  if (!await llave()) return pide.mode === 'navigate' ? fetch(BASE + 'index.html', {cache: 'no-cache'}) : new Response('', {status: 401});
  if (ruta === 'novedades') {   // la página pregunta de vez en cuando si hay una versión nueva
    try { const x = await pideIndice(); return new Response(JSON.stringify({v: (await elIndice()).v, nueva: x.v}), {headers: {'content-type': 'application/json', 'cache-control': 'no-store'}}); } catch { return new Response('', {status: 503}); }
  }
  if (ruta === 'index.html' && pide.mode === 'navigate') {
    try { await ponIndice(); } catch { return fetch(BASE + 'index.html', {cache: 'no-cache'}); }
  }
  try { return await sirve(ruta); } catch (e) { return new Response(String(e?.message || e), {status: 503}); }
}

addEventListener('install', () => skipWaiting());
addEventListener('activate', e => e.waitUntil(clients.claim()));
addEventListener('message', e => {   // entrar.js avisa de que ya está la llave; «salir» la quita
  if (e.data === 'llave') { clave = indice = null; e.ports[0]?.postMessage(1); }
  if (e.data === 'salir') e.waitUntil((async () => { clave = indice = null; await cosa('clave', null); await cosa('indice', null); await caches.delete(CAJA); e.ports[0]?.postMessage(1); })());
});
addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || !u.pathname.startsWith(BASE) || e.request.method !== 'GET') return;
  const ruta = decodeURIComponent(u.pathname.slice(BASE.length)) || 'index.html';
  if (!SUELTOS.test(ruta)) e.respondWith(contesta(ruta, e.request));
});
