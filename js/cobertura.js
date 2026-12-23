// cobertura.js — Botones 📍 Cobertura y 🚚 Rastreo, los primeros arriba a la derecha (Wendy, 29/11/2026).
//  📍 El asesor pega el link de Google Maps del cliente → qué repartidor llega (Van, Renzo, Miguel, Soydelivery) y el envío
//     al cliente con Miguel. Antes había que ir a mapa.html; si se equivocaban, el pedido se cancelaba después.
//  🚚 Los pedidos de ESTE chat con su link de rastreo, para copiarlo cuando el cliente pregunta "¿cuándo llega?".
// Nada se consulta al abrir el tomador: solo al tocar "Revisar" o el 🚚 (1 consulta al ERP, ninguna a Chatwoot).
// Exige la sesión del ERP del tomador. Lo que llega del ERP se pinta con textContent (nunca como HTML).
// IDÉNTICO en los 4 tomadores.
(function () {
  'use strict';
  const ERP = 'https://erp.buypal.com.pe/api/';
  const conv = new URLSearchParams(window.location.search).get('conversation_id') || '';
  const COLOR = { van: '#1B4F9C', renzo: '#8E44AD', miguel: '#00ACC1', soy: '#E67E22' };
  const ESTADO = { si: ['Llega', '#dcfce7', '#166534'], exc: ['Con excepción', '#fef3c7', '#92400e'], no: ['No llega', '#fee2e2', '#991b1b'] };

  async function llamar(fn, cuerpo, reintento) {
    const sesion = window.SesionERP ? await SesionERP.asegurar() : '';
    const r = await fetch(ERP + fn, { method: 'POST', signal: AbortSignal.timeout(20000), headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify(Object.assign({ sesion }, cuerpo)) });
    const d = await r.json().catch(() => ({}));
    if (r.status === 401 && window.SesionERP && !reintento) { await SesionERP.vencida(); return llamar(fn, cuerpo, true); }
    if (!r.ok && !d.error) throw new Error('Error del ERP (' + r.status + ')');
    return d;
  }

  const el = (tag, css, texto) => { const e = document.createElement(tag); if (css) e.style.cssText = css; if (texto != null) e.textContent = texto; return e; };
  const CAJA = 'position:fixed;top:52px;right:12px;width:300px;max-width:calc(100vw - 24px);z-index:9000;background:#111827;color:#e5e7eb;'
    + 'border:1px solid rgba(245,158,11,.7);border-radius:10px;padding:10px;box-shadow:0 10px 30px rgba(0,0,0,.5);font-size:13px;display:none';
  const VERDE = 'background:#16a34a;color:#fff;border:0;border-radius:6px;padding:7px 12px;font-weight:700;cursor:pointer;font-size:13px';
  const ETIQ = (e) => el('span', 'border-radius:99px;padding:1px 8px;font-weight:700;font-size:11px;white-space:nowrap;background:' + ESTADO[e][1] + ';color:' + ESTADO[e][2], ESTADO[e][0]);

  function panel(titulo) {
    const caja = el('div', CAJA);
    const cab = el('div', 'display:flex;justify-content:space-between;font-weight:700;margin-bottom:8px');
    const x = el('span', 'cursor:pointer;opacity:.7', '✕');
    x.onclick = () => { caja.style.display = 'none'; };
    cab.append(el('span', '', titulo), x);
    const cuerpo = el('div');
    caja.append(cab, cuerpo);
    document.body.appendChild(caja);
    return { caja, cuerpo };
  }
  const cajas = [];
  function alternar(p) {
    const abrir = p.caja.style.display === 'none';
    cajas.forEach(c => { c.caja.style.display = 'none'; });
    p.caja.style.display = abrir ? 'block' : 'none';
    return abrir;
  }
  function copiar(texto, boton) {
    const antes = boton.textContent;
    const listo = () => { boton.textContent = '✅ Copiado'; setTimeout(() => { boton.textContent = antes; }, 2500); };
    const aMano = () => {
      const a = el('textarea', 'position:fixed;left:-9999px'); a.value = texto; document.body.appendChild(a); a.select();
      try { if (document.execCommand('copy')) listo(); else boton.textContent = 'Copia con Ctrl+C'; } catch (_) { boton.textContent = 'Copia con Ctrl+C'; }
      a.remove();
    };
    try { navigator.clipboard.writeText(texto).then(listo, aMano); } catch (_) { aMano(); }
  }

  // ---------- 📍 Cobertura ----------
  const pc = panel('📍 Revisar cobertura'); cajas.push(pc);
  const fila = el('div', 'display:flex;gap:6px');
  const campo = el('input', 'flex:1;min-width:0;background:#0b0f14;border:1px solid rgba(255,255,255,.2);color:inherit;border-radius:6px;padding:6px 8px;font-size:13px');
  campo.placeholder = 'Pega el link del mapa…';
  const revisar = el('button', VERDE, 'Revisar');
  const res = el('div', 'margin-top:8px');
  fila.append(campo, revisar);
  pc.cuerpo.append(fila, res);
  let ultimo = { link: '', datos: null };
  function pintarCobertura(d) {
    res.replaceChildren();
    if (!d.ok) { res.append(el('div', 'color:#fca5a5;font-weight:600', d.error || 'No se pudo revisar.')); return; }
    const cab = el('div', 'display:flex;justify-content:space-between;font-weight:700;margin-bottom:4px');
    cab.append(el('span', '', d.distrito || ''));
    if (/^https:\/\/www\.google\.com\/maps\?q=-?\d+\.\d+,-?\d+\.\d+$/.test(d.maps || '')) {
      const a = el('a', 'color:#60a5fa;font-weight:400;font-size:12px;text-decoration:none', 'Ver en mapa ↗'); a.href = d.maps; a.target = '_blank'; a.rel = 'noopener noreferrer';
      cab.append(a);
    }
    res.append(cab);
    (d.filas || []).forEach(f => {
      if (!ESTADO[f.estado]) return;
      const r = el('div', 'display:grid;grid-template-columns:1fr auto;align-items:center;padding:4px 2px;border-bottom:1px solid rgba(255,255,255,.06)');
      const n = el('div', 'font-weight:700;display:flex;align-items:center;gap:6px');
      n.append(el('i', 'width:9px;height:9px;border-radius:50%;display:inline-block;background:' + (COLOR[f.k] || '#9ca3af')), document.createTextNode(f.nombre || ''));
      r.append(n, ETIQ(f.estado));
      const extra = [f.nota, f.envio].filter(Boolean).join(' · ');
      if (extra) r.append(el('div', 'grid-column:1/3;opacity:.75;font-size:11px', extra));
      res.append(r);
    });
    if (!(d.filas || []).some(f => f.estado !== 'no')) res.append(el('div', 'margin-top:6px;color:#fca5a5;font-weight:700;font-size:12px', 'Ningún auto llega → solo Shalom o recojo en tienda'));
  }
  async function revisarCobertura() {
    const link = campo.value.trim();
    if (!link) { campo.focus(); return; }
    if (ultimo.link === link && ultimo.datos) { pintarCobertura(ultimo.datos); return; }   // mismo link: sin volver a consultar
    revisar.disabled = true; res.replaceChildren(el('div', 'opacity:.75', 'Revisando…'));
    try {
      const d = await llamar('tomadorCoberturaDB', { link });
      if (d.ok) ultimo = { link, datos: d };
      pintarCobertura(d);
    } catch (e) { pintarCobertura({ ok: false, error: e.message || 'No se pudo revisar.' }); }
    revisar.disabled = false;
  }
  revisar.onclick = revisarCobertura;
  campo.addEventListener('keydown', e => { if (e.key === 'Enter') revisarCobertura(); });

  // ---------- 🚚 Rastreo ----------
  const pr = panel('🚚 Seguimiento del pedido'); cajas.push(pr);
  async function cargarRastreo() {
    pr.cuerpo.replaceChildren(el('div', 'opacity:.75', 'Buscando pedidos de este chat…'));
    let d;
    try { d = await llamar('seguimientoDB', { accion: 'linksChat', conversation_id: conv }); } catch (e) { d = { ok: false, error: e.message }; }
    pr.cuerpo.replaceChildren();
    if (!d.ok) { pr.cuerpo.append(el('div', 'color:#fca5a5;font-weight:600', d.error || 'No se pudo cargar.')); return; }
    if (!d.pedidos || !d.pedidos.length) { pr.cuerpo.append(el('div', 'opacity:.8', 'Este chat no tiene pedidos con link en los últimos 45 días.')); return; }
    pr.cuerpo.append(el('div', 'font-size:12px;opacity:.75;margin-bottom:6px', 'Pedidos de este chat'));
    d.pedidos.forEach(p => {
      const caja = el('div', 'padding:6px 2px;border-bottom:1px solid rgba(255,255,255,.06)');
      const linea = el('div', 'display:flex;justify-content:space-between;gap:6px;align-items:center');
      linea.append(el('span', 'font-weight:700', [p.pedido, p.repartidor].filter(Boolean).join(' · ')),
        el('span', 'font-size:11px;font-weight:700;border-radius:99px;padding:1px 8px;background:' + (p.url ? '#dcfce7;color:#166534' : '#374151;color:#e5e7eb'), p.estado || ''));
      caja.append(linea);
      if (p.url && /^https:\/\/erp\.buypal\.com\.pe\/api\/seguimientoDB\?t=[0-9a-f]{32}$/.test(p.url)) {
        const b = el('button', VERDE + ';width:100%;margin-top:6px', '📋 Copiar link de rastreo');
        // Con frase: el link solo, pegado sin explicación, casi no se abre (Wendy, 01/12)
        const frase = p.externa ? 'cuándo lo dejamos en la agencia' : p.tipo === 'shalom' ? 'qué día puede recogerlo' : 'qué día llega';
        // Un solo link: su boleta o factura se ve ahí mismo (23/12/2026)
        const c = p.comprobante && ['boleta', 'factura'].includes(p.comprobante.nombre) ? p.comprobante : null;
        const doc = !c ? '' : '\n\n🧾 En ese mismo link ' + (c.emitido ? 'también puede ver su ' + c.nombre + '.' : 'podrá ver su ' + c.nombre + ' apenas esté emitida.');
        b.onclick = () => copiar('📦 Aquí verá las actualizaciones de su pedido y ' + frase + ' 👇\n' + p.url + doc, b);
        caja.append(b);
      }
      pr.cuerpo.append(caja);
    });
  }

  // ---------- Botones: los PRIMEROS de la barra (después de que linkpago.js ponga el suyo) ----------
  function botones() {
    const barra = document.querySelector('.top-actions');
    if (!barra || document.getElementById('btnCobertura')) return;
    const b1 = el('button', 'padding:6px 10px', '📍'); b1.id = 'btnCobertura'; b1.type = 'button'; b1.className = 'btn ghost';
    b1.title = 'Revisar cobertura'; b1.setAttribute('aria-label', 'Revisar cobertura');
    b1.onclick = () => { if (alternar(pc)) campo.focus(); };
    const b2 = el('button', 'padding:6px 10px', '🚚'); b2.id = 'btnRastreo'; b2.type = 'button'; b2.className = 'btn ghost';
    b2.title = 'Link de rastreo del pedido'; b2.setAttribute('aria-label', 'Link de rastreo del pedido');
    b2.onclick = () => { if (alternar(pr)) cargarRastreo(); };
    barra.insertBefore(b2, barra.firstChild);
    barra.insertBefore(b1, barra.firstChild);
  }
  if (document.readyState === 'complete') botones(); else window.addEventListener('load', botones);
})();
