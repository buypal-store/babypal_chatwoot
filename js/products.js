
const CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vR_TGbgo-sVm6R7EMGGVAkrztMQ6RxtqAb-9YYJj5lTBlNMG-SU9lseA9a7bT_d8sWTvo0-fXV4xlUH/pub?gid=642137454&single=true&output=csv";

const RUBRO_TIENDA = "BABYPAL";   // esta es la tienda de este repo

// 👇 ACÁ PODÉS PONER LAS IMÁGENES MANUALES (SKU: ruta de la imagen)
const IMAGENES_MANUALES = {
   "COMBO-BAÑERA-PLEGABLE-BEBE-AZUL" : "imagenes/combo-bano.jpg",
   "COMBO-BAÑERA-PLEGABLE-BEBE-ROSA" : "imagenes/combo-bano.jpg",
   "COMBO-BAÑERA-PLEGABLE-BEBE-FUCSIA" : "imagenes/combo-bano.jpg",
   "COMBO-BAÑERA-PLEGABLE-BEBE-GRIS" : "imagenes/combo-bano.jpg",
   "COMBO-PARANTE-BAÑERA-AZUL": "imagenes/combo-parante-banera-azul.jpeg",
   "COMBO-PARANTE-BAÑERA-ROSADO": "imagenes/combo-parante-banera-rosado.jpeg",
   "PIGEON-TETINA-SS (0+)": "imagenes/pigeon-tetina-ss-0.jpeg",
   "PIGEON-TETINA-S (+1)": "imagenes/pigeon-tetina-s-1.jpeg",
   "PIGEON-TETINA-M (+3)": "imagenes/pigeon-tetina-m-3.jpeg",
   "PIGEON-TETINA-L (+6)": "imagenes/pigeon-tetina-l-6.jpeg",
   "PIGEON-TETINA-LL (+9)": "imagenes/pigeon-tetina-ll-9.jpeg",
   "PIGEON-TETINA-LLL (+15)": "imagenes/pigeon-tetina-lll-15.jpeg",
   "BAÑERA-PLEGABLE-BEBE-AZUL": "imagenes/banera-plegable-bebe-azul.jpeg",
   "BAÑERA-PLEGABLE-BEBE-ROSADO": "imagenes/banera-plegable-bebe-rosado.jpeg",
   "BAÑERA-PLEGABLE-BEBE-GRIS": "imagenes/banera-plegable-bebe-gris.jpeg",
   "COMBO-BAÑERA-PLEGABLE-BEBE-ROSA": "imagenes/combo-banera-plegable-bebe-rosa.jpeg",
   "COMBO-BAÑERA-PLEGABLE-BEBE-FUCSIA": "imagenes/combo-banera-plegable-bebe-fucsia.jpeg",
   "COMBO-BAÑERA-PLEGABLE-BEBE-AZUL": "imagenes/combo-banera-plegable-bebe-azul.jpeg",
   "COMBO-BAÑERA-PLEGABLE-BEBE-GRIS": "imagenes/combo-banera-plegable-bebe-gris.jpeg",
   "CALENTADOR-PAÑITOS": "imagenes/calentador-panitos.jpeg",
   "RANGER DUAL LENS - 5MP": "imagenes/ranger-dual-lens-5mp.jpeg",
};

// A=SKU  B=Nombre  C=Categoria  D=Precio  E=Stock  F=Linea/Rubro
const COL = { sku: 0, nombre: 1, categoria: 2, precio: 3, stock: 4, rubro: 5 };

// Los productos se pintan con innerHTML (también dentro de alt="…"): sin < > y con la comilla doble como signo de
// pulgada (″, se ve igual), para que un texto de la hoja no pueda meter código en la página (03/11/2026).
const sinHtml = s => String(s).replace(/[<>]/g, '').replace(/"/g, '″');

async function cargarProductos() {
  try {
    const csv   = await (await fetch(CSV_URL)).text();
    const filas = parseCSV(csv);
    const datos = filas.slice(1);
    // Regalos de la campaña de Navidad: se leen aparte porque en el Sheet son de otra línea o sin línea (Wendy 14/12/2026).
    window.regalosData = datos
      .filter(f => ["CHOCOLATE-TAZA", "REGALO-PANETON", "BODY-BEBE"].includes((f[COL.sku] || "").trim()))
      .map(f => ({ sku: f[COL.sku].trim(), nombre: sinHtml((f[COL.nombre] || "").trim()), stock: Number(f[COL.stock]) || 0 }));

    window.productosData = datos
      .filter(f => f[COL.sku]?.trim())
      .map(f => ({
        sku:       sinHtml(f[COL.sku].trim()),
        nombre:    sinHtml((f[COL.nombre]    || "").trim()),
        categoria: sinHtml((f[COL.categoria] || "").trim()),
        precio:    Number(f[COL.precio]) || 0,
        stock:     Number(f[COL.stock]) || 0,
        rubro:     (f[COL.rubro]     || "").trim(),
        imagen:    `imagenes/${f[COL.sku].trim()}.jpeg`,
      }))
      .filter(p =>
          p.rubro.toUpperCase() === RUBRO_TIENDA &&
          p.nombre
      );

    // 🔁 Acá se reemplazan las imágenes si el SKU está en IMAGENES_MANUALES
    window.productosData.forEach(prod => {
      if (IMAGENES_MANUALES[prod.sku]) {
        prod.imagen = IMAGENES_MANUALES[prod.sku];
      }
    });

    window.stockLeidoEn = Date.now();   // refrescarStock() (app.js) vuelve a leer el stock pasados 2 minutos

    // ← LA CLAVE: re-inyecta los productos custom y VUELVE a pintar la grilla
    if (typeof cargarProductosCustom === "function") cargarProductosCustom();
    if (typeof renderGrid === "function") renderGrid();
    aplicarOfertas();
  } catch (e) {
    console.error("No se pudo cargar el catálogo:", e);
  }
}

// 💰 Ofertas del día del catálogo (Wendy 15/12/2026): la hoja trae el precio normal de la ficha; las ofertas por día que
// Gerardo pone en el catálogo del ERP se aplican aquí. Nunca suben un precio y se quitan solas al cambiar el día.
// Si el ERP no responde en 4 s, quedan los precios que ya estaban. También se llama antes de agregar (refrescarStock).
const OFERTAS_URL = "https://erp.buypal.com.pe/api/catalogoDB?l=babypal&accion=ofertasDia";
async function aplicarOfertas() {
  const corte = new AbortController();
  const reloj = setTimeout(() => corte.abort(), 4000);
  try {
    const r = await fetch(OFERTAS_URL, { signal: corte.signal });
    const d = await r.json();
    if (!r.ok || !d.ok) throw new Error("respuesta " + r.status);
    const ofertas = d.ofertas || {};
    (window.productosData || []).forEach(p => {
      if (p.custom) return;
      if (p.precioNormal === undefined) p.precioNormal = p.precio;
      const of = Number(ofertas[p.sku]);
      p.precio = of > 0 && of < p.precioNormal ? of : p.precioNormal;
    });
    pintarOfertas();
  } catch (e) {
    console.warn("No se pudieron leer las ofertas del día; quedan los precios que ya estaban.", e);
  } finally {
    clearTimeout(reloj);
  }
}

// Pone el precio de oferta (y el normal tachado) en las tarjetas ya pintadas, sin perder la búsqueda
function pintarOfertas() {
  const porSku = new Map((window.productosData || []).map(p => [p.sku, p]));
  document.querySelectorAll("#productGrid .card").forEach(card => {
    const p = porSku.get((card.querySelector(".sku-display") || {}).textContent);
    const precio = card.querySelector(".price");
    if (!p || !precio || p.precioNormal === undefined) return;
    precio.textContent = formatPEN(p.precio);
    if (p.precio >= p.precioNormal) return;
    const antes = document.createElement("div");
    antes.style.cssText = "font-size:11px;font-weight:700;color:#dc2626;";
    antes.innerHTML = "🔥 Oferta de hoy <s style='color:#888;font-weight:400'></s>";
    antes.querySelector("s").textContent = formatPEN(p.precioNormal);
    precio.appendChild(antes);
  });
}

// Parser CSV que respeta comas y saltos de línea dentro de comillas
function parseCSV(texto) {
  const filas = []; let campo = "", fila = [], comillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (comillas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') comillas = false;
      else campo += c;
    } else {
      if (c === '"') comillas = true;
      else if (c === ",")  { fila.push(campo); campo = ""; }
      else if (c === "\n") { fila.push(campo); filas.push(fila); fila = []; campo = ""; }
      else if (c !== "\r") campo += c;
    }
  }
  if (campo !== "" || fila.length) { fila.push(campo); filas.push(fila); }
  return filas;
}

// Inicia vacío para que init() de app.js no falle mientras llega el Sheet
window.productosData = window.productosData || [];
cargarProductos();
