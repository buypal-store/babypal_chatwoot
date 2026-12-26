/* ==========================================
   CATÁLOGO DE ESCALERAS – LÓGICA COMPLETA
   (sin guante automático, con botón regalo manual)
   ========================================== */


const state = {
  cart: [],
  cartSeq: 0,
  finalTotal: 0
};

const el = (id) => document.getElementById(id);
// Quita tildes, pasa a minúsculas y convierte separadores en espacios
function normalizar(txt) {
  return String(txt || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')   // elimina diacríticos (á→a, ñ→n)
    .replace(/[^a-z0-9]+/g, ' ')        // guiones, puntos, slashes → espacio
    .trim();
}
function formatPEN(n) {
  return `S/ ${Math.round(Number(n) || 0)}`;
}

// ---------- RENDERIZAR PRODUCTOS ----------
function renderGrid() {
  const grid = el("productGrid");
  if (!grid) return;
  grid.innerHTML = "";

  const productos = window.productosData || [];
  productos.forEach((prod, index) => {
    const card = document.createElement("div");
    card.className = "card";

    // Índice de búsqueda precalculado
    const campos = [prod.sku, prod.nombre, prod.marca, prod.categoria, prod.descripcion];
    const hay = normalizar(campos.filter(Boolean).join(' '));
    card.dataset.search = hay;
    card.dataset.searchCompact = hay.replace(/\s/g, '');

    // Agotado = stock del Sheet en 0 o menos (lo vendible del ERP, ya sin lo reservado para las citas de Fulfillment).
    // Los productos agregados a mano no tienen stock y no se bloquean. Reactivado el 02-dic-2026 (apagado desde el 27-jul).
    const sinStock = !prod.custom && (Number(prod.stock) || 0) <= 0;
    if (sinStock) card.classList.add("agotado");

    card.innerHTML = `
    <div class="card-img">
      <img src="${prod.imagen || 'assets/images/placeholder.jpg'}" alt="${prod.nombre || 'Producto'}">
      ${sinStock ? '<span class="badge-agotado">Agotado</span>' : ''}
    </div>
    <div class="card-body">
      <div class="card-name">${prod.nombre || 'Producto'}</div>
      <div class="card-meta">
        <span class="sku-display">${prod.sku || ''}</span>
        <div class="price">${formatPEN(prod.precio)}</div>
      </div>
      <div class="card-stock" style="font-size:11px;font-weight:700;margin-top:4px;color:${sinStock ? '#ef4444' : (prod.stock > 5 ? '#22c55e' : '#f59e0b')};">
        ${sinStock ? '🚫 Agotado' : '📦 Stock: ' + prod.stock}
      </div>
    </div>
    <div class="card-actions">
      <input type="number" class="qty-input" value="1" min="1" max="500" step="1" ${sinStock ? 'disabled' : ''}
        title="Cantidad"
        style="width:54px; text-align:center; font-weight:700; border:1px solid var(--border); border-radius:8px; padding:6px 4px; background:#fff;">
      <button class="btn small btn-agregar" data-index="${index}" ${sinStock ? 'disabled' : ''}
        style="${sinStock ? 'opacity:.5;cursor:not-allowed;' : ''}">
        ${sinStock ? 'Sin stock' : 'Agregar'}
      </button>
    </div>
  `;
    grid.appendChild(card);
  });

  // Eventos de los botones "Agregar" (solo los habilitados)
  document.querySelectorAll('.btn-agregar').forEach(btn => {
    btn.addEventListener('click', async function (e) {
      if (this.disabled) return;                    // seguridad extra
      const index = parseInt(this.dataset.index);
      const prod = productos[index];

      const qtyInput = this.closest('.card-actions')?.querySelector('.qty-input');
      const cantidad = await validarCantidad(qtyInput?.value, prod.nombre);
      if (cantidad === null) return;
      await refrescarStock();
      if (!hayStockPara(prod, cantidad)) return;
      if (qtyInput) qtyInput.value = 1;

      state.cart.push({
        cartId: ++state.cartSeq,
        sku: prod.sku,
        nombre: prod.nombre || 'Producto',
        precio: Number(prod.precio) || 0,
        originalPrice: Number(prod.precio) || 0,
        cantidad: cantidad,
        type: 'producto'
      });

      // El carrito cambió: se descarta cualquier "Precio final" manual anterior
      // para que nunca se envíe un total desactualizado (menor al real).
      state.finalTotal = 0;

      actualizarContador();
      this.textContent = '✓ Agregado';
      setTimeout(() => { this.textContent = 'Agregar'; }, 600);
    });
  });
}

// ---------- CANTIDAD: helpers ----------
// La cantidad SOLO vive en la interfaz: al enviar, cada línea se expande en
// N objetos repetidos, así el payload a n8n es idéntico al de N clics.
const CANTIDAD_MAX = 500;
const CANTIDAD_CONFIRMAR = 50;

async function validarCantidad(valor, nombreProducto) {
  let c = Math.round(Number(valor));
  if (!c || c < 1) c = 1;
  if (c > CANTIDAD_MAX) {
    alert(`⚠️ Máximo ${CANTIDAD_MAX} unidades por línea`);
    return null;
  }
  if (c >= CANTIDAD_CONFIRMAR) {
    if (!await Avisos.preguntar(`¿Confirmas ${c} unidades de "${nombreProducto || 'este producto'}"?`)) return null;
  }
  return c;
}

// ── Stock al agendar (02-dic-2026, pedido de Luis) ─────────────────────────────────────────────────────────
// Si un producto está en 0 no se puede agendar, y no se puede pedir más de lo que hay (sumando lo que ya está en el
// pedido). Los productos agregados a mano (custom) no tienen stock y no se limitan. Antes de validar se vuelve a leer el
// stock del Sheet si pasaron más de 2 minutos: así no se agenda con el stock de cuando se abrió el tomador.
async function refrescarStock() {
  if (typeof CSV_URL === 'undefined' || typeof parseCSV !== 'function') return;
  if (Date.now() - (window.stockLeidoEn || 0) < 120000) return;
  if (typeof aplicarOfertas === 'function') await aplicarOfertas();   // oferta del día (cambia a medianoche)
  try {
    const filas = parseCSV(await (await fetch(CSV_URL, { cache: 'no-store' })).text()).slice(1);
    const stock = new Map(filas.filter(f => f[COL.sku] && f[COL.sku].trim())
      .map(f => [f[COL.sku].trim(), Number(f[COL.stock]) || 0]));
    (window.productosData || []).forEach(p => { if (!p.custom && stock.has(p.sku)) p.stock = stock.get(p.sku); });
    window.stockLeidoEn = Date.now();
  } catch (e) {
    console.warn('No se pudo volver a leer el stock; se valida con el que ya estaba cargado.', e);
  }
}

function hayStockPara(prod, cantidad, sinCartId) {
  if (!prod || prod.custom) return true;
  const stock = Math.max(0, Math.floor(Number(prod.stock) || 0));
  const ya = state.cart
    .filter(i => i.sku === prod.sku && i.type === 'producto' && i.cartId !== sinCartId)
    .reduce((s, i) => s + cantidadDe(i), 0);
  if (ya + cantidad <= stock) return true;
  const nombre = prod.nombre || prod.sku;
  alert(stock === 0
    ? `🚫 "${nombre}" está agotado: no se puede agendar.`
    : `⚠️ Solo hay ${stock} en stock de "${nombre}"` + (ya ? ` y ya tienes ${ya} en este pedido.` : '.'));
  return false;
}

function cantidadDe(item) {
  return Math.max(1, Math.round(Number(item.cantidad) || 1));
}

function subtotalCarrito() {
  return state.cart.reduce((sum, i) => sum + i.precio * cantidadDe(i), 0);
}

function envioCliente() {
  return Math.round(Number(el("campoEnvioCliente")?.value) || 0);
}

// Mantiene sincronizados Subtotal, TOTAL FINAL y las filas de envío del resumen
function pintarTotalesResumen(subtotalActual, totalProductos) {
  if (el("resumenSubtotal")) el("resumenSubtotal").textContent = formatPEN(subtotalActual);
  if (el("resumenFinal")) el("resumenFinal").textContent = formatPEN(totalProductos);
  const envio = envioCliente();
  const filaEnvio = el("resumenFilaEnvio");
  const filaTotalEnvio = el("resumenFilaTotalEnvio");
  if (filaEnvio) filaEnvio.style.display = envio > 0 ? '' : 'none';
  if (filaTotalEnvio) filaTotalEnvio.style.display = envio > 0 ? '' : 'none';
  if (el("resumenEnvio")) el("resumenEnvio").textContent = formatPEN(envio);
  if (el("resumenTotalConEnvio")) el("resumenTotalConEnvio").textContent = formatPEN(totalProductos + envio);
}

// Navidad Babypal (Wendy 14/12/2026): regalos automáticos por monto de compra (sin envío), hasta agotar stock del Sheet.
// 18/12: chocolate y panetón AGOTADOS (lo que queda es de pedidos ya tomados): ya no se suman. Queda desde S/ 500 1 body
// (solo las 10 primeras compras: el stock de BODY-BEBE en el Sheet marca cuántos quedan). Se ponen y se quitan solos.
const CAMPANA_REGALOS = [
  { desde: Infinity, sku: "CHOCOLATE-TAZA" }, // agotado 18/12 (antes desde S/ 79)
  { desde: Infinity, sku: "REGALO-PANETON" }, // agotado 18/12 (antes desde S/ 199)
  { desde: Infinity, sku: "BODY-BEBE" }, // agotado 22/12 (antes desde S/ 500)
];
const CAMPANA_SKUS = new Set(CAMPANA_REGALOS.map(t => t.sku));
function ajustarRegalosCampana() {
  const esCampana = i => i.type === 'regalo' && CAMPANA_SKUS.has(i.sku);
  const compra = state.cart.reduce((s, i) => s + (i.type === 'regalo' ? 0 : i.precio * cantidadDe(i)), 0);
  const tocan = new Set(CAMPANA_REGALOS.filter(t => compra >= t.desde).map(t => t.sku));
  let cambio = false;
  for (let k = state.cart.length - 1; k >= 0; k--) {
    if (esCampana(state.cart[k]) && !tocan.has(state.cart[k].sku)) { state.cart.splice(k, 1); cambio = true; }
  }
  tocan.forEach(sku => {
    if (state.cart.some(i => esCampana(i) && i.sku === sku)) return;
    const r = (window.regalosData || []).find(p => p.sku === sku);
    if (!r || Number(r.stock) <= 0) return;
    state.cart.push({ cartId: ++state.cartSeq, sku, nombre: r.nombre || sku, precio: 0, originalPrice: 0, cantidad: 1, type: 'regalo' });
    cambio = true;
  });
  return cambio;
}

// ---------- CONTADOR DEL CARRITO ----------
function actualizarContador() {
  ajustarRegalosCampana();
  const contador = el("contadorCarrito");
  if (!contador) return;
  const total = state.cart.reduce((sum, i) => sum + cantidadDe(i), 0);
  contador.textContent = total;
  contador.style.display = total === 0 ? 'none' : 'inline-flex';
}

function vaciarCarrito() {
  state.cart = [];
  state.finalTotal = 0;
  actualizarContador();
}

// ---------- MODAL RESUMEN ----------
function abrirResumen() {
  if (state.cart.length === 0) {
    alert('🛒 No hay productos en el pedido');
    return;
  }
  renderResumen();
  el("summaryModal").classList.remove("hidden");
}

function cerrarResumen() {
  el("summaryModal").classList.add("hidden");
}

// Alternar regalo en un producto del carrito
function toggleRegalo(cartId) {
  const item = state.cart.find(i => i.cartId === cartId);
  if (!item) return;

  if (item.regaloOriginalPrice !== undefined) {
    // Restaurar precio original
    item.precio = item.regaloOriginalPrice;
    delete item.regaloOriginalPrice;
  } else {
    // Convertir en regalo (guardar precio actual)
    if (item.precio > 0) {
      item.regaloOriginalPrice = item.precio;
      item.precio = 0;
    }
  }

  // Resetear el precio final al nuevo subtotal
  const nuevoSubtotal = subtotalCarrito();
  state.finalTotal = nuevoSubtotal;

  // Re-renderizar el resumen con los cambios
  renderResumen();
}

// Eliminar producto del carrito desde el resumen
function eliminarDelCarrito(cartId) {
  state.cart = state.cart.filter(i => i.cartId !== cartId);
  const nuevoSubtotal = subtotalCarrito();
  state.finalTotal = nuevoSubtotal;
  actualizarContador();

  if (state.cart.length === 0) {
    cerrarResumen();
    return;
  }
  renderResumen();
}
  function renderResumen() {
  const lines = el("summaryLines");
  if (!lines) return;
  lines.innerHTML = "";

  const subtotal = subtotalCarrito();

  const table = document.createElement("table");
  table.style.width = "100%";
  table.style.borderCollapse = "collapse";
  table.style.marginBottom = "16px";
  table.innerHTML = `
    <thead>
      <tr style="border-bottom:2px solid var(--border);">
        <th style="padding:6px 3px; text-align:left; color:var(--muted);">SKU</th>
        <th style="padding:6px 3px; text-align:left; color:var(--muted);">Producto</th>
        <th style="padding:6px 3px; text-align:center; color:var(--muted);">Cant.</th>
        <th style="padding:6px 3px; text-align:right; color:var(--muted);">P. unit.</th>
        <th style="padding:6px 2px; text-align:center; color:var(--muted);">🎁</th>
        <th style="padding:6px 2px; text-align:center; color:var(--muted);"></th>
      </tr>
    </thead>
    <tbody id="resumenTablaBody"></tbody>
  `;
  lines.appendChild(table);

  const tbody = table.querySelector("#resumenTablaBody");
  state.cart.forEach(item => {
    const row = document.createElement("tr");
    row.innerHTML = `
      <td style="padding:6px 3px; border-bottom:1px solid var(--border); font-size:10px; color:var(--muted); word-break:break-all;">${item.sku}</td>
      <td style="padding:6px 3px; border-bottom:1px solid var(--border);">${item.nombre}</td>
      <td style="padding:6px 3px; border-bottom:1px solid var(--border); text-align:center;">
        <input type="number"
               class="resumen-qty-input"
               value="${cantidadDe(item)}"
               min="1" max="${CANTIDAD_MAX}" step="1"
               data-cart-id="${item.cartId}"
               style="width:44px; text-align:center; font-weight:700; border:1px solid var(--border); border-radius:6px; padding:4px 2px; background:#fff;" />
      </td>
      <td style="padding:6px 3px; border-bottom:1px solid var(--border); text-align:right; font-weight:700;">
        <input type="number"
               class="resumen-price-input"
               value="${item.precio}"
               data-original="${item.originalPrice ?? item.precio}"
               data-cart-id="${item.cartId}"
               style="width:58px; text-align:right; font-weight:700; border:1px solid var(--border); border-radius:6px; padding:4px 4px; background:#fff;" />
      </td>
      <td style="padding:6px 2px; border-bottom:1px solid var(--border); text-align:center;">
        <button class="btn-regalo-toggle" data-cart-id="${item.cartId}" style="cursor:pointer; font-size:15px; background:none; border:none; padding:0;" title="Alternar regalo">${item.precio === 0 ? '🎁' : '🎁'}</button>
      </td>
      <td style="padding:6px 2px; border-bottom:1px solid var(--border); text-align:center;">
        <button class="btn-eliminar-item" data-cart-id="${item.cartId}"
                style="cursor:pointer; font-size:14px; background:none; border:none; color:#ef4444; font-weight:700; transition:transform .15s; padding:0;"
                onmouseenter="this.style.transform='scale(1.3)'"
                onmouseleave="this.style.transform='scale(1)'"
                title="Eliminar producto">✕</button>
      </td>
    `;
    tbody.appendChild(row);
  });

  document.querySelectorAll('.resumen-price-input').forEach(input => {
    input.addEventListener('focus', function () {
      this.select();
    });

    input.addEventListener('blur', function () {
      const val = this.value.trim();
      const cartId = parseInt(this.dataset.cartId);
      const item = state.cart.find(i => i.cartId === cartId);
      if (!item) return;

      if (val === '' || isNaN(Number(val))) {
        this.value = this.dataset.original;
        item.precio = Number(this.dataset.original);
      } else {
        const nuevoPrecio = Number(val);
        item.precio = nuevoPrecio;

        if (nuevoPrecio > 0 && item.regaloOriginalPrice !== undefined) {
          delete item.regaloOriginalPrice;
          const btn = document.querySelector(`.btn-regalo-toggle[data-cart-id="${cartId}"]`);
          if (btn) btn.textContent = '🎁';
        }
      }

      const nuevoSubtotal = subtotalCarrito();
      state.finalTotal = nuevoSubtotal;
      if (el("inputPrecioFinal")) el("inputPrecioFinal").value = nuevoSubtotal;
      pintarTotalesResumen(nuevoSubtotal, nuevoSubtotal);
      if (ajustarRegalosCampana()) { actualizarContador(); renderResumen(); }
    });

    input.addEventListener('input', function () {
      const tempVal = Number(this.value) || 0;
      const cartId = parseInt(this.dataset.cartId);
      const subtotalTemporal = state.cart.reduce((sum, i) => {
        if (i.cartId === cartId) return sum + tempVal * cantidadDe(i);
        return sum + i.precio * cantidadDe(i);
      }, 0);
      pintarTotalesResumen(subtotalTemporal, subtotalTemporal);
      if (el("inputPrecioFinal")) el("inputPrecioFinal").value = subtotalTemporal;
    });
  });

  // Cantidad por línea en el resumen
  document.querySelectorAll('.resumen-qty-input').forEach(input => {
    input.addEventListener('focus', function () {
      this.select();
    });

    input.addEventListener('blur', async function () {
      const cartId = parseInt(this.dataset.cartId);
      const item = state.cart.find(i => i.cartId === cartId);
      if (!item) return;

      let nueva = await validarCantidad(this.value, item.nombre);
      if (nueva !== null && item.type === 'producto') {
        await refrescarStock();
        const prod = (window.productosData || []).find(p => p.sku === item.sku);
        if (!hayStockPara(prod, nueva, item.cartId)) nueva = null;
      }
      if (nueva === null) {
        this.value = cantidadDe(item);   // se mantiene la cantidad anterior
      } else {
        item.cantidad = nueva;
        this.value = nueva;
      }

      const nuevoSubtotal = subtotalCarrito();
      state.finalTotal = nuevoSubtotal;
      if (el("inputPrecioFinal")) el("inputPrecioFinal").value = nuevoSubtotal;
      pintarTotalesResumen(nuevoSubtotal, nuevoSubtotal);
      if (ajustarRegalosCampana()) renderResumen();
      actualizarContador();
    });
  });

  document.querySelectorAll('.btn-regalo-toggle').forEach(btn => {
    btn.addEventListener('click', function (e) {
      const cartId = parseInt(this.dataset.cartId);
      toggleRegalo(cartId);
    });
  });

  // ✅ NUEVO: eventos de eliminación
  document.querySelectorAll('.btn-eliminar-item').forEach(btn => {
    btn.addEventListener('click', function () {
      const cartId = parseInt(this.dataset.cartId);
      eliminarDelCarrito(cartId);
    });
  });

  const totalBlock = document.createElement("div");
  totalBlock.className = "summary-totals";
  totalBlock.innerHTML = `
    <div class="row discount" style="justify-content: space-between; margin-bottom: 12px;">
      <span style="font-weight:600;">Subtotal</span>
      <span id="resumenSubtotal" style="font-weight:700;">${formatPEN(subtotal)}</span>
    </div>
    <div class="row discount" style="align-items: center; margin-bottom: 12px;">
      <span style="font-weight:600;">Precio final</span>
      <input type="number" id="inputPrecioFinal" class="campo-pedido"
             value="${state.finalTotal || subtotal}" step="1" min="0"
             style="width:120px; text-align:right; font-weight:700;">
    </div>
    <div class="divider"></div>
    <div class="row final" style="justify-content: space-between;">
      <span style="font-weight:800;">TOTAL FINAL</span>
      <span id="resumenFinal" style="color:var(--accent); font-weight:900; font-size:20px;">
        ${formatPEN(state.finalTotal || subtotal)}
      </span>
    </div>
    <div class="row discount" id="resumenFilaEnvio" style="justify-content: space-between; margin-top: 10px; display:none;">
      <span style="font-weight:600;">🛵 Envío a cliente</span>
      <span id="resumenEnvio" style="font-weight:700;"></span>
    </div>
    <div class="row final" id="resumenFilaTotalEnvio" style="justify-content: space-between; display:none;">
      <span style="font-weight:800;">TOTAL + ENVÍO</span>
      <span id="resumenTotalConEnvio" style="color:var(--accent); font-weight:900; font-size:20px;"></span>
    </div>
  `;
  lines.appendChild(totalBlock);
  pintarTotalesResumen(subtotal, state.finalTotal || subtotal);

  const inputFinal = el("inputPrecioFinal");
  if (inputFinal) {
    inputFinal.addEventListener("input", function () {
      const val = Math.round(Number(this.value) || 0);
      state.finalTotal = val;
      pintarTotalesResumen(subtotalCarrito(), val);
    });
  }

  const btnContinuar = el("btnIrPedidoFinal");
  if (btnContinuar) {
    btnContinuar.onclick = () => {
      cerrarResumen();
      abrirPedidoFinal();
    };
  }
}

// ---------- COPIAR RESUMEN EN TEXTO PARA WHATSAPP (de cara al cliente) ----------
function generarTextoWhatsApp() {
  const lineas = [];
  lineas.push('🧾 *Resumen de tu pedido*');
  state.cart.forEach(item => {
    const cant = cantidadDe(item);
    const importe = item.precio * cant;
    const nombre = item.nombre || item.sku;
    if (importe > 0) {
      lineas.push(`• ${cant} × ${nombre} — S/ ${Math.round(importe)}`);
    } else {
      lineas.push(`• ${cant} × ${nombre} — 🎁 *GRATIS*`);
    }
  });
  const subtotal = subtotalCarrito();
  const totalProductos = state.finalTotal || subtotal;
  if (totalProductos < subtotal) {
    lineas.push(`🏷️ Precio especial: S/ ${Math.round(totalProductos)} (antes S/ ${Math.round(subtotal)})`);
  }
  const envio = envioCliente();
  if (envio > 0) lineas.push(`🛵 Envío: S/ ${envio}`);
  lineas.push(`💲 *Total a pagar: S/ ${Math.round(totalProductos + envio)}*`);
  const pago = el("campoPago")?.value || 'Contra-entrega';
  const formaPago = el("campoFormaPago")?.value || '';
  lineas.push(`💰 Pago: ${pago}${formaPago ? ' | ' + formaPago : ''}`);
  return lineas.join('\n');
}

async function copiarTextoWhatsApp() {
  if (state.cart.length === 0) {
    alert('🛒 No hay productos en el pedido');
    return;
  }
  const texto = generarTextoWhatsApp();
  const btn = el("btnCopiarTexto");
  const iconoOriginal = btn ? btn.textContent : '';
  let ok = false;
  try {
    await navigator.clipboard.writeText(texto);
    ok = true;
  } catch (e) {
    // Respaldo clásico: funciona incluso en iframes que bloquean el API moderno
    try {
      const ta = document.createElement('textarea');
      ta.value = texto;
      ta.style.cssText = 'position:fixed;opacity:0;';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ok = document.execCommand('copy');
      document.body.removeChild(ta);
    } catch (e2) { ok = false; }
  }
  if (btn) {
    btn.textContent = ok ? '✅' : '❌';
    setTimeout(() => { btn.textContent = iconoOriginal; }, 2000);
  }
  if (!ok) alert('No se pudo copiar automáticamente. Texto del resumen:\n\n' + texto);
}

// ---------- MODAL PEDIDO FINAL ----------
function abrirPedidoFinal() {
  if (state.cart.length === 0) {
    alert('🛒 No hay productos en el pedido');
    return;
  }
  const subtotal = subtotalCarrito();
  const totalFinal = state.finalTotal || subtotal;
  if (el("campoMonto")) el("campoMonto").value = totalFinal;
  renderTablaPedidoFinal();
  el("pedidoModal").classList.remove("hidden");
  refrescarFechaAuto();

  // Valores por defecto
  if (el("campoMedio") && !el("campoMedio").value) el("campoMedio").value = "BP";
  if (el("campoTipo") && !el("campoTipo").value) el("campoTipo").value = "Menor";
  if (el("campoTurno") && !el("campoTurno").value) el("campoTurno").value = "T";
  if (el("campoEstado") && !el("campoEstado").value) el("campoEstado").value = "Entregado";

  cargarDatosDesdeN8n();
}

function cerrarPedidoFinal() {
  el("pedidoModal").classList.add("hidden");
}

function renderTablaPedidoFinal() {
  const tbody = el("tablaPedidoBody");
  if (!tbody) return;
  tbody.innerHTML = "";
  let total = 0;

  state.cart.forEach(item => {
    const cant = cantidadDe(item);
    total += item.precio * cant;
    const row = document.createElement("tr");
    row.innerHTML = `
      <td style="font-size:10px; color:var(--muted);">${item.sku}</td>
      <td>${item.nombre}${cant > 1 ? ` <b>× ${cant}</b>` : ''}</td>
      <td style="text-align:right; font-weight:700;">${formatPEN(item.precio * cant)}</td>
    `;
    tbody.appendChild(row);
  });

  const subtotal = subtotalCarrito();
  const totalFinal = state.finalTotal || subtotal;

  // Fila ENVIO (solo si hay monto de envío); el TOTAL mostrado lo incluye,
  // pero MONTO sigue siendo solo productos (el envío viaja en su propio campo)
  const envio = envioCliente();
  if (envio > 0) {
    const rowEnvio = document.createElement("tr");
    rowEnvio.innerHTML = `
      <td></td>
      <td style="font-weight:700;">🛵 ENVIO</td>
      <td style="text-align:right; font-weight:700;">${formatPEN(envio)}</td>
    `;
    tbody.appendChild(rowEnvio);
  }

  if (el("tablaPedidoTotal")) el("tablaPedidoTotal").textContent = formatPEN(totalFinal + envio);
  if (el("campoMonto")) el("campoMonto").value = totalFinal;
}

// ---------- ENVIAR PEDIDO A n8n ----------
// La FECHA la pone el asesor: el campo nace con la de hoy y solo cambia si el la cambia a mano.
// 17/10/2026: se retiro el corte horario (lun-vie 4:30 pm / sab 1 pm) que se habia puesto el 12/10. Al
// cancelar el aviso reescribia el campo al siguiente dia de reparto, asi que un sabado por la tarde todos
// los pedidos acababan con fecha del lunes. Lo unico que queda es exigir que haya fecha: sin fecha el
// pedido entra sin numero y falla.
// 12/11/2026 (Wendy): desde la 1:16 pm (hora de Lima) el pedido va al dia SIGUIENTE (sabado tarde -> domingo,
// lo pidio Wendy). Solo se mueve la fecha que puso el tomador solo (dataset.auto); si el asesor la
// cambia a mano, se respeta (lo que fallo el 17/10 fue pisar la fecha elegida).
// 26/12/2026 (Wendy): se sube SIEMPRE la fecha que se ve en la casilla. Antes se recalculaba al enviar y, si el navegador
// no avisaba del cambio, se veia manana y se subia hoy (20261226-52). Ahora la casilla se actualiza a la vista.
function fechaRepartoLima() {
  const p = {};
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).forEach(x => { p[x.type] = x.value; });
  const d = new Date(Date.UTC(+p.year, +p.month - 1, +p.day));
  if (+p.hour * 60 + +p.minute >= 13 * 60 + 16) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
function ponerFechaAuto(campo) {
  if (!campo) return;
  campo.value = fechaRepartoLima();
  campo.dataset.auto = "1";
  campo.dataset.puesta = campo.value;
  if (!campo.dataset.escucha) {
    campo.dataset.escucha = "1";
    campo.addEventListener("input", () => { delete campo.dataset.auto; });
    setInterval(refrescarFechaAuto, 20000);   // tomador abierto desde la manana: pasa la 1:16 pm
  }
}
// Mueve la casilla solo si sigue con la fecha que puso el tomador y nadie la esta editando.
function refrescarFechaAuto() {
  const campo = el("campoFecha");
  if (campo && campo.dataset.auto === "1" && campo.value === campo.dataset.puesta && document.activeElement !== campo) ponerFechaAuto(campo);
}

function confirmarFechaPedido() {
  const campo = el("campoFecha");
  const fecha = String(campo?.value || "");
  if (!fecha) {
    alert('⚠️ Falta la FECHA del pedido. Sin fecha el pedido entra sin número y falla.');
    campo?.focus();
    return false;
  }
  return true;
}

// 25/10/2026: el ERP tarda unos 5-10 s (guarda y copia a la hoja "Intento 1"). Sin aviso en pantalla, la asesora
// volvía a hacer clic y el pedido 20261025-4 entró 4 veces. Mientras se sube, el botón queda bloqueado.
let subiendoPedido = false;
function bloquearEnvio(si) {
  subiendoPedido = si;
  const b = el("btnEnviarPedido");
  if (!b) return;
  if (si) { b.dataset.texto = b.innerHTML; b.innerHTML = "⏳ Subiendo pedido… espera"; }
  else if (b.dataset.texto) b.innerHTML = b.dataset.texto;
  b.disabled = si;
  b.style.opacity = si ? "0.6" : "";
  b.style.cursor = si ? "wait" : "";
}

// 01/11/2026: las preguntas esperan la respuesta (Avisos.preguntar, js/avisos.js); mientras se revisa, otro clic no abre otra revisión.
let revisandoPedido = false;
async function enviarPedido() {
  if (revisandoPedido) return;
  revisandoPedido = true;
  try { await enviarPedidoRevisado(); } finally { revisandoPedido = false; }
}

// 24/12/2026: sin nombre y celular del cliente no se sube el pedido (la etiqueta se imprimía sin esos datos). El DNI es
// obligatorio solo en Shalom y otras agencias; en domicilio, recojo y reclamos se sube y el mensaje final avisa que falta.
// Marca en rojo TODO lo que falta de una vez y no pregunta "¿Subir igual?". El ERP revisa lo mismo (shared/pedido_tomador.js).
function datosClienteCompletos() {
  const valor = id => String(el(id)?.value || "").trim();
  const conDNI = /^\s*agencia/i.test(valor("campoDistrito")) || /^\s*(shalom|agencia)\b/i.test(valor("campoDireccion"));
  const dni = valor("campoDNI").replace(/[\s.-]/g, ""), cel = valor("campoCelular").replace(/\D/g, "");
  const faltas = [
    ["campoDNI", !conDNI ? "" : !dni ? "DNI: está vacío (obligatorio en Shalom y agencias)" : !/^(\d{8}|\d{9})$/.test(dni) || /^(\d)\1+$/.test(dni) ? "DNI: debe tener 8 dígitos (o 9 si es carnet de extranjería)" : ""],
    ["campoCliente", !/\p{L}{2,}/u.test(valor("campoCliente")) ? "Cliente: falta el nombre" : ""],
    ["campoCelular", !cel ? "Celular: está vacío" : !/^(51)?9\d{8}$/.test(cel) ? "Celular: debe tener 9 dígitos y empezar con 9" : ""],
  ];
  faltas.forEach(([id, error]) => {
    const campo = el(id);
    if (!campo) return;
    campo.style.borderColor = error ? "#ef4444" : "";
    if (error) campo.addEventListener("input", () => { campo.style.borderColor = ""; }, { once: true });
  });
  const mal = faltas.filter(f => f[1]);
  if (!mal.length) { if (conDNI) el("campoDNI").value = dni; return true; }
  alert("⚠️ No se puede subir el pedido. Completa los datos del cliente:\n\n" + mal.map(f => "• " + f[1]).join("\n"));
  el(mal[0][0])?.focus();
  return false;
}

async function enviarPedidoRevisado() {
  if (subiendoPedido) return;
  if (!confirmarFechaPedido()) return;
  if (!datosClienteCompletos()) return;
  // Shalom: avisa si la agencia no salió de la lista (la guía necesita la dirección oficial)
  if (window.ShalomAgencias && !(await window.ShalomAgencias.confirmarEnvio())) return;
  const subtotal = subtotalCarrito();
  const totalFinal = state.finalTotal || subtotal;

  // Otra agencia (no Shalom) sin "Envío a cliente": casi siempre se cobran S/ 10 y se olvidaba anotarlos (09/10/2026).
  // Solo avisa: el asesor decide.
  const dirTxt = String(el("campoDireccion")?.value || ""), disTxt = String(el("campoDistrito")?.value || "");
  const otraAgencia = !/shalom/i.test(dirTxt + " " + disTxt) &&
    (/^\s*agencia/i.test(disTxt) || /^\s*(agencia|olva|marvisur|flores|entrafesa|transportes|expreso|empresa|cruz del sur|civa|oltursa)\b/i.test(dirTxt));
  const envioAnotado = Number(String(el("campoEnvioCliente")?.value || "").replace(",", ".")) > 0;
  if (otraAgencia && !envioAnotado &&
      !await Avisos.preguntar('🚚 Es un envío por otra agencia (no Shalom) y "Envío a cliente" está vacío.\n\nNormalmente se cobran S/ 10 de envío. Si el cliente los pagó, anótalos en "Envío a cliente".\n\n¿Subir el pedido así de todas formas?')) {
    el("campoEnvioCliente")?.focus();
    return;
  }

  // Adelanto (09/10/2026): nunca mayor que el total del pedido (productos + envío). 38 pedidos con adelanto mayor
  // dejaban saldos negativos y claves de Shalom entregadas con datos dudosos. La coma decimal se pasa a punto:
  // "248,50" llegaba a la base como 24850.
  const adelTxt = String(el("campoAdelanto")?.value || "").trim().replace(/\s/g, '').replace(/^S\/\.?/i, '');
  if (adelTxt) {
    const comoNumero = /^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(adelTxt)
      ? adelTxt.replace(/\./g, '').replace(',', '.')          // 1.234,50
      : adelTxt.replace(/,(?=\d{3}$)/, '').replace(',', '.');   // 1,234 → 1234 · 248,50 → 248.50
    const adel = Number(comoNumero);
    if (!isFinite(adel) || adel < 0) {
      alert('⚠️ El adelanto debe ser un número (por ejemplo 50 o 248.50).');
      el("campoAdelanto").focus();
      return;
    }
    const envio = Number(String(el("campoEnvioCliente")?.value || "").replace(',', '.')) || 0;
    const totalPedido = Math.round((Number(totalFinal) + envio) * 100) / 100;
    if (adel > totalPedido + 0.009) {
      const pista = totalPedido > 0 && adel >= totalPedido * 10
        ? `\n\n¿Olvidaste el punto decimal? Por ejemplo: ${(adel / 100).toFixed(2)}`
        : '\n\nRevisa: ¿falta un producto, el precio no es el que se cobró, o falta el envío en "Envío a cliente"?';
      alert(`⚠️ El adelanto (S/ ${adel.toFixed(2)}) es mayor que el total del pedido (S/ ${totalPedido.toFixed(2)}).` + pista);
      el("campoAdelanto").focus();
      return;
    }
    el("campoAdelanto").value = String(adel);   // se envía siempre con punto decimal
  }

  // Pago y saldo consistentes de punta a punta (13/10/2026). Lo que falta cobrar sale de aquí y lo usan la etiqueta,
  // la app del repartidor, las guías Shalom y la validación de pagos. Antes el 20261013-6 entró como "Contra-entrega"
  // con adelanto = total (salió "MONTO A COBRAR S/ 298" estando pagado) y pedidos "Pagado" recibían el QR para pagar.
  //   Contra-entrega → queda saldo por cobrar.   Pagado → ya pagó todo, no se cobra nada.
  {
    const envioP = Number(String(el("campoEnvioCliente")?.value || "").replace(',', '.')) || 0;
    const totalP = Math.round((Number(totalFinal) + envioP) * 100) / 100;
    const adelP = Number(String(el("campoAdelanto")?.value || "").replace(',', '.')) || 0;
    const pagoTxt = String(el("campoPago")?.value || "").trim();
    if (pagoTxt && !/^(pagado|contra[\s-]?entrega)$/i.test(pagoTxt)) {
      alert('⚠️ "Pago" debe ser "Contra-entrega" (queda saldo por cobrar) o "Pagado" (ya pagó todo).');
      el("campoPago")?.focus();
      return;
    }
    const pagadoP = /^pagado$/i.test(pagoTxt);
    if (!pagadoP && totalP > 0 && adelP >= totalP - 0.009) {
      if (!await Avisos.preguntar(`⚠️ No queda nada por cobrar: el adelanto (S/ ${adelP.toFixed(2)}) cubre el total (S/ ${totalP.toFixed(2)}), pero "Pago" dice Contra-entrega.\n\nSi el cliente ya pagó todo, el pedido va como "Pagado" y sin adelanto.\n\n¿Cambiar a "Pagado"?`)) {
        el("campoPago")?.focus();
        return;
      }
      el("campoPago").value = 'Pagado';
      el("campoAdelanto").value = '';
    } else if (pagadoP && adelP > 0 && adelP < totalP - 0.009) {
      alert(`⚠️ "Pago" dice Pagado, pero el adelanto (S/ ${adelP.toFixed(2)}) no cubre el total (S/ ${totalP.toFixed(2)}): quedarían S/ ${(totalP - adelP).toFixed(2)} por cobrar.\n\nSi el cliente pagó todo, borra el adelanto. Si queda saldo, cambia "Pago" a Contra-entrega.`);
      el("campoAdelanto")?.focus();
      return;
    }
  }

  // Correo del cliente (16/10/2026): va SOLO el correo, para enviarle su comprobante. Sigue viajando como "obs3", así que
  // n8n, el Sheet, Power Automate, Supabase y el boleteo no cambian. Las indicaciones de entrega van en "Observación".
  {
    const campo = el("campoCorreo");
    const correo = String(campo?.value || "").trim().toLowerCase();
    if (correo && !/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(correo)) {
      alert('⚠️ "Correo" solo admite el correo del cliente (por ejemplo nombre@gmail.com), sin espacios ni otro texto.\n\nLas indicaciones de entrega van en "Observación".');
      campo.focus();
      return;
    }
    // Errores de tipeo frecuentes: solo avisa, el asesor decide
    if (/@(gmial|gmal|gamil|gnail|hotmial|hotmal|hotmai|outlok)\.|\.(con|cm|comm|om)$/.test(correo) &&
        !await Avisos.preguntar('⚠️ Revisa el correo: "' + correo + '" parece tener un error de tipeo (por ejemplo gmail.con en vez de gmail.com).\n\n¿Subir el pedido así de todas formas?')) {
      campo.focus();
      return;
    }
    if (campo) campo.value = correo;
  }

  // Expandir cada línea en N objetos repetidos: el payload que recibe n8n
  // es idéntico al de hacer N clics en "Agregar" (no se toca el backend).
  const productosExpandidos = [];
  state.cart.forEach(item => {
    const cant = cantidadDe(item);
    for (let k = 0; k < cant; k++) {
      productosExpandidos.push({
        sku: item.sku,
        nombre: item.nombre,
        precio: item.precio
      });
    }
  });

  if (productosExpandidos.length > CANTIDAD_MAX) {
    alert(`⚠️ El pedido tiene ${productosExpandidos.length} unidades y el máximo es ${CANTIDAD_MAX}. Revisa las cantidades.`);
    return;
  }

  const payload = {
    productos: productosExpandidos,
    total: totalFinal,
    agente: el("campoAgente")?.value || "",
    reparto: el("campoReparto")?.value || "",
    turno: el("campoTurno")?.value || "T",
    // Horario de entrega (09/11/2026): "-10:00", "15:00-", "09:00-13:00" o "" (cualquier hora). Ver js/horario.js
    horario: el("campoHorario")?.value || "",
    formaPago: el("campoFormaPago")?.value || "",
    pago: el("campoPago")?.value || "",
    boleta: el("campoBoleta")?.value || "",
    observacion: el("campoObservacion")?.value || "",
    comision: el("campoComision")?.value || "",
    ruc: el("campoRUC")?.value || "",
    medio: el("campoMedio")?.value || "BP",
    plataforma: el("campoPlataforma")?.value || "",
    tipo: el("campoTipo")?.value || "Menor",
    dni: el("campoDNI")?.value || "",
    cliente: el("campoCliente")?.value || "",
    celular: el("campoCelular")?.value || "",
    ubicacion: el("campoUbicacion")?.value || "",
    envioCliente: el("campoEnvioCliente")?.value || "",
    direccion: el("campoDireccion")?.value || "",
    distrito: el("campoDistrito")?.value || "",
    zona: el("campoZona")?.value || "",
    cobro: el("campoCobro")?.value || "",
    referencia: el("campoReferencia")?.value || "",
    obs3: el("campoCorreo")?.value || "",
    estado: el("campoEstado")?.value || "Entregado",
    validacion: el("campoValidacion")?.value || "",
    adelanto: el("campoAdelanto")?.value || "",
    conversation_id: new URLSearchParams(window.location.search).get('conversation_id') || "",
    sesion: window.SesionERP ? SesionERP.token() : "",   // 31/10/2026: usuario del ERP (js/sesion.js)
    fecha: document.getElementById('campoFecha')?.value || ""
  };


  // 24/10/2026: el pedido va al ERP (api/tomadorPedidoDB), ya no a n8n. Guarda en Supabase con el "Pago" elegido y deja
  // la copia de respaldo en la hoja "Intento 1". Va como text/plain para que el navegador no haga la consulta CORS previa.
  bloquearEnvio(true);
  mandarPedido(payload);
}

// 08/11/2026: el ERP pregunta antes de guardar si el cliente ya tiene pedido con el mismo producto (saldo o voucher
// subido otra vez) o si el chat tiene la etiqueta "agencia" y la dirección dice Shalom. Responde 409 { confirmar }:
// aquí se pregunta Sí/No y, con Sí, se reenvía el MISMO pedido con confirmar_repetido.
function mandarPedido(payload) {
  fetch('https://erp.buypal.com.pe/api/tomadorPedidoDB', {
    method: 'POST',
    signal: AbortSignal.timeout(60000),
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    body: JSON.stringify(payload)
  })
  .then(async res => {
    const r = await res.json().catch(() => ({}));
    if (res.status === 401 && window.SesionERP) {
      SesionERP.vencida();
      alert('🔒 Inicia sesión con tu usuario del ERP y vuelve a presionar "Subir pedido". El carrito sigue igual.');
      return;
    }
    if (res.status === 409 && r.confirmar) {
      bloquearEnvio(false);
      const texto = String(r.mensaje || '').replace(/\s*\(Si ves este mensaje[^)]*\)\s*$/, '');
      if (await Avisos.preguntar('⚠️ REVISA ANTES DE SUBIR\n\n' + texto + '\n\n¿Subir el pedido de todas formas?')) {
        bloquearEnvio(true);
        mandarPedido({ ...payload, confirmar_repetido: true });
      }
      return 'pregunta';
    }
    if (res.ok && r.ok) {
      alert('✅ ' + (r.mensaje || 'Pedido subido correctamente') + (/\d{8}/.test(payload.dni) ? '' : '\n\n⚠️ Se subió sin DNI: la etiqueta saldrá sin DNI.')); if (window.Seguimiento) Seguimiento.mostrar(payload, r);   // 28/11/2026: cierre con link de seguimiento
      cerrarPedidoFinal();
      vaciarCarrito();
    } else {
      alert('❌ ' + (r.mensaje || 'Error al enviar el pedido (' + res.status + ')'));
    }
  })
  .catch(err => {
    alert(err && err.name === 'TimeoutError'
      ? '❌ El ERP no respondió en 60 s. Antes de volver a subirlo, revisa en el ERP si el pedido ya entró.'
      : '❌ Error de conexión: ' + err.message);
  })
  .then(v => { if (v !== 'pregunta') bloquearEnvio(false); }, () => bloquearEnvio(false));
}

// ---------- CARGAR DATOS DESDE n8n (IA) ----------
async function cargarDatosDesdeN8n() {
  const conversationId = new URLSearchParams(window.location.search).get('conversation_id');
  if (!conversationId) return;

  try {
    // 24/10/2026: los datos los arma el ERP (api/tomadorIADB), ya no n8n. El adelanto sale de las capturas de pago
    // posteriores al último pedido del chat (las verificadas con BBVA llevan ✓; las demás dicen "revisar").
    const response = await fetch('https://erp.buypal.com.pe/api/tomadorIADB', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({ id: Number(conversationId), sesion: window.SesionERP ? await SesionERP.asegurar() : '' })
    });
    if (response.status === 401 && window.SesionERP) { await SesionERP.vencida(); return cargarDatosDesdeN8n(); }
    const datos = await response.json();

    if (datos && Object.keys(datos).length > 0) {
      autocompletarCampos(datos);
    }
    if (datos && datos.aviso_ia) {
      mostrarAvisoIA(datos.aviso_ia);
    }
  } catch (err) {
    console.log('⏳ Reintentando obtener datos de la IA...');
    setTimeout(cargarDatosDesdeN8n, 3000);
  }
}

// Aviso rojo arriba cuando la IA no pudo llenar (sin saldo, clave mala). Wendy 14/12/2026.
function mostrarAvisoIA(texto) {
  let d = document.getElementById('avisoIA');
  if (!d) {
    d = document.createElement('div');
    d.id = 'avisoIA';
    d.style.cssText = 'position:sticky;top:0;z-index:9999;background:#d93025;color:#fff;font-weight:600;padding:8px 12px;text-align:center;font-size:14px';
    document.body.prepend(d);
  }
  d.textContent = '⚠️ ' + texto;
}

function autocompletarCampos(datos) {
  const mapeo = {
    nombre: 'campoCliente',
    dni: 'campoDNI',
    numero: 'campoCelular',
    direccion: 'campoDireccion',
    distrito: 'campoDistrito',
    correo: 'campoCorreo',
    agente: 'campoAgente',
    ruc: 'campoRUC',
    comprobante: 'campoBoleta',
    forma_de_pago: 'campoFormaPago',
    live: 'campoPlataforma',
    link_maps: 'campoUbicacion',
    adelanto: 'campoAdelanto',
  };

  Object.entries(datos).forEach(([clave, valor]) => {
    const campoId = mapeo[clave];
    if (campoId) {
      const campo = el(campoId);
      if (campo && !campo.value && valor) {
        campo.value = valor;
        campo.style.borderColor = 'rgba(34,197,94,.4)';
      }
    }
  });
  // De dónde sale el adelanto sugerido (ej. "S/ 50.00 Yape ✓BBVA + S/ 30.00 Bcp (revisar)"): debajo del campo
  const campoAdel = el('campoAdelanto');
  if (campoAdel && datos.adelanto_detalle) {
    let nota = el('adelantoDetalle');
    if (!nota) {
      nota = document.createElement('div');
      nota.id = 'adelantoDetalle';
      nota.style.cssText = 'font-size:12px;color:var(--muted);margin-top:4px;';
      campoAdel.insertAdjacentElement('afterend', nota);
    }
    nota.textContent = 'Capturas: ' + datos.adelanto_detalle;
  }
  // Pedido Shalom: abre el buscador de agencias con lo que escribió el cliente
  if (window.ShalomAgencias) window.ShalomAgencias.revisar();
}

// ---------- BÚSQUEDA (por SKU) ----------
function bindSearch() {
  const searchInput = el("searchInput");
  if (!searchInput) return;

  searchInput.addEventListener("input", function (e) {
    const tokens = normalizar(e.target.value).split(' ').filter(Boolean);
    const cards = document.querySelectorAll('.card');
    let visibles = 0;

    cards.forEach(card => {
      const hay = card.dataset.search || '';
      const compact = card.dataset.searchCompact || '';

      // Todos los tokens deben aparecer (AND), en cualquier orden
      const match = tokens.length === 0 || tokens.every(t =>
        hay.includes(t) || compact.includes(t)
      );

      card.style.display = match ? '' : 'none';
      if (match) visibles++;
    });

    // Aviso cuando no hay resultados
    let aviso = el("searchEmpty");
    if (visibles === 0 && tokens.length > 0) {
      if (!aviso) {
        aviso = document.createElement("div");
        aviso.id = "searchEmpty";
        aviso.style.cssText = "padding:24px; text-align:center; color:var(--muted); grid-column:1/-1;";
        el("productGrid")?.appendChild(aviso);
      }
      aviso.textContent = `Sin resultados para "${e.target.value.trim()}"`;
      aviso.style.display = '';
    } else if (aviso) {
      aviso.style.display = 'none';
    }
  });
}
// ---------- AGREGAR PRODUCTO PERSONALIZADO ----------
function cargarProductosCustom() {
  const clave = "customProducts_" + (window.catalogoId || "default");
  const guardados = JSON.parse(localStorage.getItem(clave) || "[]");
  const productos = window.productosData || [];
  guardados.forEach(p => {
    if (!productos.some(existing => existing.sku === p.sku)) {
      productos.push(p);
    }
  });
}

function crearModalNuevoProducto() {
  if (el("nuevoProductoModal")) return;
  const modal = document.createElement("div");
  modal.id = "nuevoProductoModal";
  modal.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.45);display:none;align-items:center;justify-content:center;z-index:1000;";
  modal.innerHTML = `
    <div style="background:#fff;border-radius:16px;padding:28px;width:90%;max-width:400px;box-shadow:0 12px 40px rgba(0,0,0,.15);">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;">
        <h3 style="margin:0;font-size:18px;">➕ Nuevo producto</h3>
        <button id="cerrarNuevoProducto" style="background:none;border:none;font-size:22px;cursor:pointer;color:#999;">✕</button>
      </div>
      <div style="display:flex;flex-direction:column;gap:12px;">
        <input id="nuevoSKU" placeholder="SKU (ej: PROD-001)" style="padding:10px 12px;border:1px solid #ddd;border-radius:8px;font-size:14px;">
        <input id="nuevoNombre" placeholder="Nombre del producto" style="padding:10px 12px;border:1px solid #ddd;border-radius:8px;font-size:14px;">
        <input id="nuevoPrecio" type="number" placeholder="Precio (S/) — puede ser 0" min="0" style="padding:10px 12px;border:1px solid #ddd;border-radius:8px;font-size:14px;">
        <button id="btnGuardarNuevoProducto" style="padding:12px;background:var(--accent,#2563eb);color:#fff;border:none;border-radius:10px;font-weight:700;cursor:pointer;font-size:15px;">
          Agregar al catálogo
        </button>
        <p id="nuevoProductoMsg" style="display:none;text-align:center;font-size:13px;margin:4px 0 0;"></p>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  el("cerrarNuevoProducto").addEventListener("click", cerrarNuevoProducto);
  modal.addEventListener("click", (e) => { if (e.target === modal) cerrarNuevoProducto(); });
  el("btnGuardarNuevoProducto").addEventListener("click", guardarNuevoProducto);
}

function abrirNuevoProducto() {
  if (!el("nuevoProductoModal")) crearModalNuevoProducto();
  const modal = el("nuevoProductoModal");
  modal.style.display = "flex";
  el("nuevoSKU").value = "";
  el("nuevoNombre").value = "";
  el("nuevoPrecio").value = "";
  el("nuevoProductoMsg").style.display = "none";
  el("nuevoSKU").focus();
}

function cerrarNuevoProducto() {
  const modal = el("nuevoProductoModal");
  if (modal) modal.style.display = "none";
}

function guardarNuevoProducto() {
  const sku = el("nuevoSKU").value.trim().toUpperCase();
  const nombre = el("nuevoNombre").value.trim();
  const precio = Number(el("nuevoPrecio").value) || 0;
  const msg = el("nuevoProductoMsg");

  if (!sku || !nombre) {
    msg.textContent = "⚠️ SKU y nombre son obligatorios";
    msg.style.color = "#ef4444";
    msg.style.display = "block";
    return;
  }

  const productos = window.productosData || [];
  if (productos.some(p => p.sku === sku)) {
    msg.textContent = "⚠️ Ese SKU ya existe en el catálogo";
    msg.style.color = "#ef4444";
    msg.style.display = "block";
    return;
  }

  const nuevoProducto = { sku, nombre, precio, imagen: "", custom: true };
  productos.push(nuevoProducto);

  // Persistir en localStorage por catálogo
  const clave = "customProducts_" + (window.catalogoId || "default");
  const guardados = JSON.parse(localStorage.getItem(clave) || "[]");
  guardados.push(nuevoProducto);
  localStorage.setItem(clave, JSON.stringify(guardados));

  renderGrid();

  msg.textContent = `✅ "${nombre}" agregado`;
  msg.style.color = "#22c55e";
  msg.style.display = "block";
  el("nuevoSKU").value = "";
  el("nuevoNombre").value = "";
  el("nuevoPrecio").value = "";
  el("nuevoSKU").focus();
}

// ---------- PURGA DE PRODUCTOS PERSONALIZADOS ----------
// Sube esta fecha cada vez que quieras forzar una limpieza nueva.
const PURGA_CUSTOM = "2026-09-04";

function purgarProductosCustom() {
  try {
    if (localStorage.getItem("customPurgeVersion") === PURGA_CUSTOM) return;
    Object.keys(localStorage)
      .filter(k => k.indexOf("customProducts_") === 0)
      .forEach(k => localStorage.removeItem(k));
    localStorage.setItem("customPurgeVersion", PURGA_CUSTOM);
    console.log("[catalogo] productos personalizados purgados:", PURGA_CUSTOM);
  } catch (e) {
    console.warn("[catalogo] no se pudo purgar:", e);
  }
}

// ---------- INICIALIZACIÓN ----------
function init() {
  purgarProductosCustom();   // ← nueva, va primero
  cargarProductosCustom();
  renderGrid();
  bindSearch();

  el("btnNuevoProducto")?.addEventListener("click", abrirNuevoProducto);
  el("btnVerPedido")?.addEventListener("click", abrirResumen);
  el("btnClear")?.addEventListener("click", () => {
    vaciarCarrito();
    // Si el modal de resumen está abierto, lo cerramos también para evitar verlo vacío
    if (el("summaryModal") && !el("summaryModal").classList.contains("hidden")) {
      cerrarResumen();
    }
  });
  el("summaryClose")?.addEventListener("click", cerrarResumen);
  el("btnCopiarTexto")?.addEventListener("click", copiarTextoWhatsApp);

  // La fila ENVIO de la mini tabla se refresca mientras se escribe el monto
  el("campoEnvioCliente")?.addEventListener("input", () => {
    if (state.cart.length > 0) renderTablaPedidoFinal();
  });
  el("pedidoClose")?.addEventListener("click", cerrarPedidoFinal);
  el("btnEnviarPedido")?.addEventListener("click", enviarPedido);

  const summaryModal = el("summaryModal");
  if (summaryModal) summaryModal.addEventListener("click", (e) => { if (e.target.id === "summaryModal") cerrarResumen(); });
  const pedidoModal = el("pedidoModal");
  if (pedidoModal) pedidoModal.addEventListener("click", (e) => { if (e.target.id === "pedidoModal") cerrarPedidoFinal(); });

  actualizarContador();
  desactivarAutocompletado();

  // Fecha de hoy
  const fechaInput = document.getElementById('campoFecha');
  if (fechaInput) {
    ponerFechaAuto(fechaInput);
  }
}

// Asignar fecha de hoy al campo (por si acaso)
const fechaInput = document.getElementById('campoFecha');
if (fechaInput) {
  ponerFechaAuto(fechaInput);
}

// ---------- DESACTIVAR SUGERENCIAS DEL NAVEGADOR ----------
function desactivarAutocompletado() {
  document.querySelectorAll('.campo-pedido, #searchInput').forEach(campo => {
    campo.setAttribute('autocomplete', 'off');
    campo.setAttribute('autocomplete', 'new-password'); // truco anti-Chrome
  });
}

document.addEventListener("DOMContentLoaded", init);
