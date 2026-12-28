// La puerta de la versión privada. La contraseña no viaja a ningún sitio: aquí mismo abre la llave (llave.json), que se queda en este
// dispositivo, y sw.js descifra con ella los archivos. Sin la contraseña correcta no se puede leer nada de lo que hay en d/.
const $ = i => document.getElementById(i), CAJA = 'statkiller-privada', forma = $('forma'), campo = $('clave'), boton = $('entra');
const di = (t, mal) => { $('dice').textContent = t; $('dice').className = mal ? 'mal' : ''; };
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)), txt = s => new TextEncoder().encode(s);
const abre = () => new Promise((ok, mal) => { const p = indexedDB.open(CAJA, 1); p.onupgradeneeded = () => p.result.createObjectStore('cosas'); p.onsuccess = () => ok(p.result); p.onerror = () => mal(p.error); });
async function cosa(k, v) {
  const d = await abre();
  try {
    const t = d.transaction('cosas', v === undefined ? 'readonly' : 'readwrite').objectStore('cosas'), p = v === undefined ? t.get(k) : t.put(v, k);
    return await new Promise((ok, mal) => { p.onsuccess = () => ok(p.result); p.onerror = () => mal(p.error); });
  } finally { d.close(); }
}
const veces = n => { try { if (n === undefined) return +sessionStorage.getItem('stk-entra') || 0; sessionStorage.setItem('stk-entra', n); } catch { /* sin memoria: solo se pierde el contador */ } return 0; };

async function llave(palabra) {
  const r = await fetch('llave.json', {cache: 'no-cache'});
  if (!r.ok) throw new Error('red');
  const x = await r.json(), c = b64(x.c), base = await crypto.subtle.importKey('raw', txt(palabra), 'PBKDF2', false, ['deriveKey']);
  const k = await crypto.subtle.deriveKey({name: 'PBKDF2', hash: 'SHA-256', salt: b64(x.s), iterations: x.n}, base, {name: 'AES-GCM', length: 256}, false, ['decrypt']);
  return new Uint8Array(await crypto.subtle.decrypt({name: 'AES-GCM', iv: c.slice(0, 12), additionalData: txt('llave')}, k, c.slice(12)));
}
// con la llave puesta, la página de verdad la sirve sw.js en esta misma dirección
async function pasa() {
  if (!navigator.serviceWorker) throw new Error('navegador');
  veces(veces() + 1);
  await navigator.serviceWorker.register('sw.js', {scope: './', updateViaCache: 'none'});
  const {active} = await navigator.serviceWorker.ready;
  await new Promise(ok => { const c = new MessageChannel(); c.port1.onmessage = ok; active.postMessage('llave', [c.port2]); setTimeout(ok, 1500); });
  navigator.storage?.persist?.().catch(() => {});
  location.reload();
}
const FALLO = {navegador: 'Aquí no se puede abrir. Si es una pestaña privada o el navegador de otra aplicación, abre la dirección en Safari o en Chrome.', red: 'No hay conexión. Vuelve a intentarlo.', viejo: 'Este navegador es demasiado antiguo. Actualiza el móvil o el navegador y vuelve a entrar.'};

forma.addEventListener('submit', async e => {
  e.preventDefault();
  const palabra = campo.value.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '');   // da igual con guiones, espacios o mayúsculas
  if (!palabra) { campo.focus(); return; }
  boton.disabled = true;
  di('Abriendo…');
  let paso = 'red';
  try {
    if (!self.isSecureContext || !crypto.subtle || !self.indexedDB) throw paso = 'navegador';
    if (!self.DecompressionStream) throw paso = 'viejo';
    let k;
    try { k = await llave(palabra); } catch (x) { if (x.name === 'OperationError') { di('Esa contraseña no es.', 1); campo.select(); boton.disabled = false; return; } throw x; }
    paso = 'navegador';
    try { await cosa('clave', await crypto.subtle.importKey('raw', k, 'AES-GCM', false, ['decrypt'])); } catch { await cosa('clave', k); }
    veces(0);
    await pasa();
  } catch { di(FALLO[paso], 1); boton.disabled = false; }
});

// Si este dispositivo ya tiene la llave, no se vuelve a preguntar
(async () => {
  let ya = null;
  try { ya = await cosa('clave'); } catch { /* sin sitio donde guardarla: se pregunta */ }
  if (ya && veces() < 3) { di('Abriendo…'); boton.disabled = true; try { await pasa(); return; } catch { di(FALLO.navegador, 1); } boton.disabled = false; }
  else if (ya) di('No se ha podido abrir. Cierra la pestaña, ábrela otra vez y, si sigue igual, pon de nuevo la contraseña.', 1);
  document.body.classList.add('lista');
})();
