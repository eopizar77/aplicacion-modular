// Utilidad compartida en tiempo de build para TODAS las plantillas Astro de Forja Modular (DRY).
// Se ejecuta únicamente en Node durante la compilación estática, nunca se envía al navegador.
import fs from 'node:fs';

export function cargarContextoForja(basePrefixRaw = '/') {
  const ruta = process.env.FORJA_SITE;
  if (!ruta) {
    throw new Error(
      '[forja] Falta FORJA_SITE. Ejecuta la plantilla a través del generador: npm run forja -- dev <slug>',
    );
  }

  const site = JSON.parse(fs.readFileSync(ruta, 'utf-8'));
  const negocio = site.negocio;
  const tema = site.tema;
  const secciones = site.secciones ?? {};
  const variantes = site.variantes ?? { hero: 'inmersivo-3d', tarjetas: 'cristal-3d' };

  const fmtCOP = new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  });
  const precio = (v) => fmtCOP.format(v);

  const basePrefix = String(basePrefixRaw || '/').replace(/\/$/, '');
  const baseUrl = (p = '/') => `${basePrefix}/${String(p).replace(/^\/+/, '')}`;
  const assetUrl = (p) => baseUrl(p);

  function whatsappUrl(mensaje) {
    if (!negocio.whatsapp) return null;
    const texto = mensaje ?? `Hola ${negocio.nombre}, vi su sitio web y quisiera solicitar información.`;
    return `https://wa.me/${negocio.whatsapp}?text=${encodeURIComponent(texto)}`;
  }

  function mapaUrls() {
    const q = negocio.mapa?.consulta ?? `${negocio.direccion}, ${negocio.ciudad}`;
    const e = encodeURIComponent(q);
    return {
      embed: `https://www.google.com/maps?q=${e}&output=embed`,
      google: `https://www.google.com/maps/search/?api=1&query=${e}`,
      waze: `https://waze.com/ul?q=${e}&navigate=yes`,
    };
  }

  const iniciales = (nombre) =>
    String(nombre || '')
      .split(/\s+/)
      .filter((p) => p.length > 2 || /^[A-ZÁÉÍÓÚÑ]/.test(p))
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join('') || 'FM';

  return { site, negocio, tema, secciones, variantes, precio, baseUrl, assetUrl, whatsappUrl, mapaUrls, iniciales };
}
