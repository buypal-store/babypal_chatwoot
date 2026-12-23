// seguimiento.js — Cierre del pedido con el link de seguimiento para el cliente (Wendy, 28/11/2026).
// Después de "Enviar pedido", app.js llama Seguimiento.mostrar(payload, respuesta). Aquí se pide el link al ERP
// (api/seguimientoDB, con la MISMA sesión del ERP del tomador) y se muestra el cierre: "📤 Enviar al cliente" (lo manda el ERP
// al chat guardado en el pedido, una sola vez) o "📋 Copiar" para cambiar algo antes.
// Solo Van, Miguel, Renzo y Shalom tienen link. Si algo falla, el pedido ya está subido: solo no se muestra el panel.
// IDÉNTICO en los 4 tomadores: la marca se detecta por la dirección de la página.
(function () {
  'use strict';
  const API = 'https://erp.buypal.com.pe/api/seguimientoDB';
  const CON_LINK = ['Van', 'Miguel', 'Renzo', 'Shalom'];
  // Mismo horario que el ERP y el agente IA (api/shared/horario_reparto.js de buypal-repartos; Wendy 13/12/2026)
  const HORAS = { M: 'entre 8:00 a. m. y 2:00 p. m.', T: 'entre 3:00 y 8:00 p. m.' };
  const ES_BABYPAL = /babypal/i.test(location.pathname);

  // Horario que el asesor eligió (campo "Horario de entrega": '-17:00' · '15:00-' · '09:00-13:00'). Manda sobre el turno.
  function horaBonita(hhmm) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
    if (!m) return '';
    const h = Number(m[1]), h12 = h % 12 === 0 ? 12 : h % 12;
    return h12 + ':' + m[2] + ' ' + (h < 12 ? 'a. m.' : 'p. m.');
  }
  function textoHorario(v) {
    const m = /^\s*(\d{1,2}:\d{2})?\s*-\s*(\d{1,2}:\d{2})?\s*$/.exec(String(v || ''));
    if (!m || (!m[1] && !m[2])) return '';
    const a = horaBonita(m[1]), b = horaBonita(m[2]), art = x => (/^1:/.test(x) ? 'la ' : 'las ') + x;
    return a && b ? `entre ${a.replace(/ (a|p)\. m\.$/, b.slice(-5) === a.slice(-5) ? '' : ' $1. m.')} y ${b}` : a ? 'desde ' + art(a) : 'antes de ' + art(b);
  }
  const primerNombre = c => { const p = String(c || '').trim().split(/\s+/)[0] || ''; return p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : ''; };
  function diaLargo(ymd) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(ymd || ''))) return '';
    const d = new Date(ymd + 'T17:00:00Z');
    const dia = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', weekday: 'long' }).format(d);
    return dia + ' ' + new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', day: 'numeric', month: 'short' }).format(d).replace(/\./g, '');
  }
  // Cada producto con su precio (Wendy, 30/11: así el cliente no pregunta cuánto cuesta cada uno). Regalo = 🎁 gratis.
  const soles = n => 'S/ ' + (Number.isInteger(n) ? n : n.toFixed(2));
  function lineasProductos(productos) {
    const m = new Map();
    (productos || []).forEach(p => {
      const precio = Math.round((Number(p.precio) || 0) * 100) / 100, k = (p.nombre || p.sku) + '|' + precio;
      const x = m.get(k) || { n: p.nombre || p.sku, precio, c: 0 }; x.c++; m.set(k, x);
    });
    return [...m.values()].map(({ n, precio, c }) => '• ' + n + (c > 1 ? ' × ' + c : '') + ' — '
      + (precio > 0 ? soles(precio) + (c > 1 ? ' c/u' : '') : '🎁 gratis'));
  }

  function lineaPago(p, agencia) {
    const n = v => { const x = Number(String(v == null ? '' : v).replace(',', '.')); return isFinite(x) ? x : 0; };
    const envio = n(p.envioCliente), total = Math.round((n(p.total) + envio) * 100) / 100, adelanto = n(p.adelanto);
    if (!(total > 0)) return '';
    const S = x => 'S/ ' + x.toFixed(2), conEnvio = envio > 0 ? ` (incluye envío ${S(envio)})` : '';
    if (String(p.pago || '').toLowerCase() === 'pagado' || adelanto >= total - 0.009) return `💵 *Total: ${S(total)} · Pagado ✅*`;
    // Agencia (Shalom): el saldo se paga ANTES de recibir la clave de recojo; a domicilio, al recibir (Wendy, 30/11)
    // Agencia (Shalom): una sola línea con el saldo, sin explicación (Wendy, 01/12: mucho texto confunde)
    if (adelanto > 0) return agencia ? `💵 *Saldo: ${S(total - adelanto)}*` : `💵 Total: ${S(total)} · Adelanto: ${S(adelanto)}\n💵 *Saldo a pagar al recibir: ${S(total - adelanto)}*`;
    return agencia ? `💵 *Total a pagar: ${S(total)}*` + conEnvio : `💵 *Total a pagar al recibir: ${S(total)}*` + conEnvio;
  }

  function armarCierre(p, r, url) {
    const nom = primerNombre(p.cliente);
    const lineas = [];
    // Agencia: Shalom, o distrito "Agencia" (también los que lleva la Van a la agencia). Nunca es entrega a domicilio.
    const esAgencia = p.reparto === 'Shalom' || /^agencia/i.test(String(p.distrito || ''));
    if (esAgencia) {
      const T = p.reparto === 'Shalom' || /shalom/i.test(String(p.direccion || '')) ? 'Shalom' : 'la agencia';
      // Domingo (hora de Lima): solo se alistan pedidos; salen el lunes a primera hora (Wendy, 28/11/2026)
      const domingo = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Lima', weekday: 'short' }).format(new Date()) === 'Sun';
      lineas.push((nom ? `¡Felicidades, ${ES_BABYPAL ? 'mamita ' : ''}${nom}!` : '¡Felicidades!') + ' Su pedido quedó registrado ✨', '');
      if (r.pedido) lineas.push('🧾 *Pedido N.º ' + r.pedido + '*');
      lineas.push(...lineasProductos(p.productos));
      const pagoAg = lineaPago(p, true);
      if (pagoAg) lineas.push(pagoAg);
      lineas.push('');
      lineas.push(domingo
        ? `🚚 Mañana lunes sale hacia ${T}. La guía le llega a su correo dentro de 24 h del despacho.`
        : `🚚 Va por ${T}. La guía le llega a su correo dentro de 24 h del despacho.`);
    } else {
      lineas.push((nom ? `¡Perfecto, ${ES_BABYPAL ? 'mamita ' : ''}${nom}!` : '¡Perfecto!') + ' Ya anoté su pedido ' + (ES_BABYPAL ? '🩷' : '😊'), '');
      if (r.pedido) lineas.push('🧾 *Pedido N.º ' + r.pedido + '*');
      lineas.push(...lineasProductos(p.productos));
      const pago = lineaPago(p);
      if (pago) lineas.push('', pago);
      lineas.push('');
      // Domingo hay un solo turno: 11:00 a. m. a 7:00 p. m. (Wendy, 13/12/2026)
      const dia = diaLargo(p.fecha), domingo = /^domingo/.test(dia);
      const horas = textoHorario(p.horario) || (domingo ? 'entre 11:00 a. m. y 7:00 p. m.' : HORAS[String(p.turno || '').toUpperCase()]) || '';
      if (dia) lineas.push(`🛵 Llega el ${dia}${horas ? ', ' + horas : ''}`.replace(/\.?$/, '.') + ' El repartidor le llamará al estar cerca.');
    }
    // Domicilio: da seguridad primero y luego invita a avisar (opcional). Agencia: solo seguir el pedido. (Wendy, 30/11)
    // Agencia: explica qué verá en el link, porque la gente no está acostumbrada a usarlo (Wendy, 01/12)
    // Agencias externas (Olva, Marvisur, Flores…) no tienen rastreo: no se promete qué día recoge (23/12/2026)
    const externa = esAgencia && p.reparto !== 'Shalom' && !/shalom/i.test(String(p.direccion || ''));
    lineas.push('', externa ? '📦 *Aquí verá las actualizaciones de su pedido* 👇\n\nLink seguro de seguimiento. Verá cuándo dejamos su paquete en la agencia. Luego le enviamos por aquí la foto de su guía para que siga su envío:\n' + url
      : esAgencia ? '📦 *Aquí verá las actualizaciones de su pedido* 👇\n\nLink seguro de seguimiento. Sabrá qué día puede recogerlo:\n' + url
      : '📦 *Aquí verá las actualizaciones de su pedido* 👇\n\nLink seguro de seguimiento. Sabrá en qué horario llega y podrá avisarnos que está listo para recibirlo:\n' + url);   // Wendy, 01/12: igual que Shalom
    // Al subir el pedido todavía no hay comprobante: se le dice dónde lo verá (23/12/2026)
    if (['Boleta', 'Factura'].includes(p.boleta) && !/recojo/i.test(String(p.reparto || ''))) lineas.push('', '🧾 En ese mismo link podrá ver su ' + p.boleta.toLowerCase() + ' apenas esté emitida.');
    return lineas.join('\n');
  }

  function panel(texto, syncId, envio) {
    const fondo = document.createElement('div');
    fondo.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px;font-family:system-ui,sans-serif';
    const caja = document.createElement('div');
    caja.style.cssText = 'background:#fff;color:#16202c;border-radius:16px;padding:16px;width:min(420px,100%);max-height:90vh;overflow:auto;box-shadow:0 10px 30px rgba(0,0,0,.3)';
    const t = document.createElement('div');
    t.textContent = '✅ Pedido subido · cierre para el cliente';
    t.style.cssText = 'font-weight:700;font-size:16px;color:#1f7a1f;margin-bottom:10px';
    const area = document.createElement('textarea');
    area.readOnly = true; area.value = texto;
    area.style.cssText = 'width:100%;box-sizing:border-box;min-height:220px;border:1px solid #e3e8ef;border-radius:10px;padding:10px;font:14px/1.45 system-ui,sans-serif;resize:vertical';
    const estado = document.createElement('div');
    estado.style.cssText = 'font-size:13px;color:#1f7a1f;min-height:18px;margin:6px 0;text-align:center';
    const copiar = document.createElement('button');
    // 📤 Enviar al cliente (28/11): el ERP lo manda al chat guardado en ESTE pedido, una sola vez. Si no se puede, se copia.
    const enviar = document.createElement('button');
    enviar.textContent = '📤 Enviar al cliente';
    enviar.style.cssText = 'width:100%;padding:13px;border:0;border-radius:12px;background:#1f7a1f;color:#fff;font-weight:700;font-size:15px;cursor:pointer;margin-bottom:8px';
    enviar.onclick = async () => {
      enviar.disabled = true; enviar.textContent = 'Enviando…'; estado.style.color = '#1f7a1f'; estado.textContent = '';
      try {
        const res = await fetch(API, { method: 'POST', signal: AbortSignal.timeout(30000), headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          body: JSON.stringify({ accion: 'enviarCierre', sesion: window.SesionERP ? SesionERP.token() : '', sync_id: syncId, texto }) });
        const j = await res.json().catch(() => ({}));
        if (res.ok && j.ok) { enviar.textContent = '✅ Enviado al cliente'; estado.textContent = 'Ya está en el chat. Puedes cerrar.'; return; }
        enviar.textContent = '📤 Enviar al cliente'; enviar.disabled = res.status === 409; enviar.style.opacity = enviar.disabled ? '.5' : '';   // 409: ya enviado o no se puede: queda copiar
        estado.style.color = '#a15c00'; estado.textContent = j.error || 'No se pudo enviar. Copia el cierre y pégalo tú.';
      } catch (_) { enviar.disabled = false; enviar.textContent = '📤 Enviar al cliente'; estado.style.color = '#a15c00'; estado.textContent = 'No se pudo enviar. Copia el cierre y pégalo tú.'; }
    };
    copiar.textContent = '📋 Copiar (para cambiar algo antes)';
    copiar.style.cssText = 'width:100%;padding:13px;border:1.5px solid #0b6fa8;border-radius:12px;background:#fff;color:#0b6fa8;font-weight:700;font-size:15px;cursor:pointer';
    copiar.onclick = () => {
      const listo = () => { estado.textContent = '✓ Copiado. Pégalo en el chat del cliente.'; };
      const aMano = () => { area.focus(); area.select(); estado.textContent = 'Selecciona el texto y cópialo con Ctrl+C.'; };
      try { navigator.clipboard.writeText(texto).then(listo, () => { area.select(); try { document.execCommand('copy') ? listo() : aMano(); } catch (_) { aMano(); } }); }
      catch (_) { aMano(); }
    };
    const cerrar = document.createElement('button');
    cerrar.textContent = 'Cerrar';
    cerrar.style.cssText = 'width:100%;margin-top:8px;padding:11px;border:1px solid #c9d1dc;border-radius:12px;background:#fff;color:#5f6b7a;font-size:14px;cursor:pointer';
    cerrar.onclick = () => fondo.remove();
    // El ERP ya revisó el chat al abrir el panel: si no se puede enviar, no se muestra el botón y se avisa de una vez
    const AVISO = { cerrado: 'El cliente no escribe hace más de 24 h. Copia el cierre y envíalo cuando responda.',
      sin_chat: 'Este pedido no guardó su chat. Copia el cierre y pégalo tú.', enviado: 'Este cierre ya se envió al cliente.' };
    if (AVISO[envio]) { estado.style.color = '#a15c00'; estado.textContent = AVISO[envio]; caja.append(t, area, estado, copiar, cerrar); }
    else caja.append(t, area, estado, enviar, copiar, cerrar);
    fondo.appendChild(caja);
    document.body.appendChild(fondo);
  }

  async function mostrar(payload, r) {
    const avisar = () => alert('⚠️ No se pudo traer el link de seguimiento. Usa el botón 🚚 del chat para mandarlo.');   // 30/11: nunca fallar en silencio
    try {
      if (!payload || !r || !r.sync_id || r.validado || !CON_LINK.includes(payload.reparto)) return;
      const p = JSON.parse(JSON.stringify(payload));   // copia: el carrito se vacía después
      const res = await fetch(API, {
        method: 'POST', signal: AbortSignal.timeout(25000),
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({ accion: 'linkTomador', sesion: window.SesionERP ? SesionERP.token() : '', sync_id: r.sync_id }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.ok || !j.url) { console.warn('seguimiento: sin link', res.status, j.error || ''); avisar(); return; }
      panel(armarCierre(p, r, j.url), r.sync_id, j.envio);
    } catch (e) { console.warn('seguimiento:', e && e.message); avisar(); }
  }

  window.Seguimiento = { mostrar, _armarCierre: armarCierre };
})();
