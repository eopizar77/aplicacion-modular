// Motor de Auditoría Web Integral, Estrategia Digital y CRO (4 Pilares) — Forja Studio.
// Incluye:
//   1. Escudo Anti-SSRF por resolución DNS (bloquea IPs privadas/LAN/loopback en cada redirección).
//   2. Extracción técnica real On-Page SEO + WPO + Seguridad HTTP + Embudos CRO.
//   3. Métricas Core Web Vitals vía Google PageSpeed Insights API (cuando hay cuota/API key disponible).
//   4. Diagnóstico estructurado (Resumen Ejecutivo + 4 Pilares con DAFO + Plan Impacto vs. Esfuerzo)
//      conectado a deepseek_harness y Qdrant, más conversor directo a borrador site.json de Forja.
import dns from 'node:dns/promises';
import net from 'node:net';
import { performance } from 'node:perf_hooks';
import { ErrorForja } from '../../generator/src/generate.mjs';
import { recomendarPiezasParaSitio, registrarAuditoriaEnQdrant } from './qdrant.mjs';

const MAX_HTML_BYTES = 2 * 1024 * 1024; // 2 MB máx
const FETCH_TIMEOUT_MS = 12_000;
const MAX_REDIRECTS = 4;
const DEEPSEEK_URL = (process.env.DEEPSEEK_HARNESS_URL || 'http://192.168.20.52:3090').replace(/\/$/, '');
const DEEPSEEK_KEY = (process.env.DEEPSEEK_API_KEY || '').trim();
const PAGESPEED_KEY = (process.env.PAGESPEED_API_KEY || '').trim();

// ============================================================================
// 1. ESCUDO ANTI-SSRF (OWASP A10)
// ============================================================================
function esIpPrivadaOReservada(ip) {
  const limpia = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(limpia)) {
    const p = limpia.split('.').map(Number);
    if (p[0] === 0 || p[0] === 10 || p[0] === 127) return true;
    if (p[0] === 169 && p[1] === 254) return true; // link-local / cloud metadata
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;
    if (p[0] === 192 && p[1] === 168) return true; // Homelab LAN 192.168.20.x protegida
    if (p[0] === 100 && p[1] >= 64 && p[1] <= 127) return true; // CGNAT / Tailscale
    if (p[0] >= 224) return true; // multicast / reservada
    return false;
  }
  if (net.isIPv6(ip)) {
    const low = ip.toLowerCase();
    if (low === '::' || low === '::1') return true;
    if (low.startsWith('fc') || low.startsWith('fd')) return true; // ULA fc00::/7
    if (low.startsWith('fe8') || low.startsWith('fe9') || low.startsWith('fea') || low.startsWith('feb')) return true;
    return false;
  }
  return true;
}

export async function validarUrlPublica(rawUrl) {
  let u;
  try {
    u = new URL(String(rawUrl || '').trim());
  } catch {
    throw new ErrorForja('URL inválida. Incluye https:// o http:// (ej. https://ejemplo.com)');
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') {
    throw new ErrorForja('Solo se permiten protocolos http:// o https://');
  }
  if (u.username || u.password) {
    throw new ErrorForja('No se permiten credenciales incrustadas en la URL');
  }
  const host = u.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.lan') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home')
  ) {
    throw new ErrorForja(`Dominio interno bloqueado por protección Anti-SSRF: ${host}`);
  }
  if (net.isIP(host)) {
    if (esIpPrivadaOReservada(host)) {
      throw new ErrorForja(`Dirección IP privada o reservada bloqueada por seguridad: ${host}`);
    }
    return u;
  }
  let registros;
  try {
    registros = await dns.lookup(host, { all: true });
  } catch {
    throw new ErrorForja(`No se pudo resolver el DNS del dominio: ${host}`);
  }
  if (!registros.length) throw new ErrorForja(`El dominio ${host} no devolvió direcciones IP`);
  for (const r of registros) {
    if (esIpPrivadaOReservada(r.address)) {
      throw new ErrorForja(`SSRF bloqueado: ${host} resuelve a una IP interna (${r.address})`);
    }
  }
  return u;
}

async function descargarHtmlSeguro(urlInicial) {
  let actual = await validarUrlPublica(urlInicial);
  const cadenaRedirects = [];
  const tInicio = performance.now();
  let ttfbMs = 0;

  for (let salto = 0; salto <= MAX_REDIRECTS; salto++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    let res;
    try {
      const tReq = performance.now();
      res = await fetch(actual.href, {
        method: 'GET',
        redirect: 'manual',
        signal: ctrl.signal,
        headers: {
          'User-Agent': 'ForjaModularAuditor/0.1 (+https://forja.modular; SEO-WPO-CRO)',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'es-CO,es;q=0.9,en;q=0.7',
        },
      });
      ttfbMs = Math.round(performance.now() - tReq);
    } catch (e) {
      clearTimeout(timer);
      throw new ErrorForja(`No se pudo conectar con ${actual.hostname}: ${e.name === 'AbortError' ? 'tiempo de espera agotado (12s)' : e.message}`);
    }

    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      clearTimeout(timer);
      if (salto === MAX_REDIRECTS) throw new ErrorForja('Demasiadas redirecciones (> 4)');
      const siguiente = new URL(res.headers.get('location'), actual.href);
      cadenaRedirects.push({ de: actual.href, a: siguiente.href, status: res.status });
      actual = await validarUrlPublica(siguiente.href);
      continue;
    }

    const chunks = [];
    let bytes = 0;
    try {
      for await (const chunk of res.body) {
        bytes += chunk.length;
        if (bytes > MAX_HTML_BYTES) break; // truncamos de forma segura a 2 MB
        chunks.push(chunk);
      }
    } finally {
      clearTimeout(timer);
    }

    const totalMs = Math.round(performance.now() - tInicio);
    const html = Buffer.concat(chunks).toString('utf-8');
    return {
      urlFinal: actual,
      status: res.status,
      cadenaRedirects,
      ttfbMs,
      totalMs,
      htmlBytes: bytes,
      headers: {
        contentType: res.headers.get('content-type') || '',
        contentEncoding: res.headers.get('content-encoding') || 'ninguna',
        cacheControl: res.headers.get('cache-control') || 'ausente',
        server: res.headers.get('server') || 'oculto',
        xPoweredBy: res.headers.get('x-powered-by') || '',
        hsts: Boolean(res.headers.get('strict-transport-security')),
        csp: Boolean(res.headers.get('content-security-policy')),
        xFrameOptions: Boolean(res.headers.get('x-frame-options')),
      },
      html,
    };
  }
  throw new ErrorForja('Flujo de descarga interrumpido');
}

// ============================================================================
// 2. EXTRACCIÓN TÉCNICA REAL (SEO ON-PAGE + WPO + CRO)
// ============================================================================
function limpiarTextoHtml(s) {
  return String(s || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function extraerAtributoMeta(html, clave, valorClave) {
  const re = new RegExp(`<meta[^>]+${clave}=["']${valorClave}["'][^>]*>`, 'gi');
  const coincidencias = html.match(re) || [];
  return coincidencias
    .map((tag) => {
      const m = tag.match(/content=["']([^"']*)["']/i);
      return m ? limpiarTextoHtml(m[1]) : '';
    })
    .filter(Boolean);
}

export function analizarDomYCabeceras(descarga) {
  const { html, urlFinal, headers, ttfbMs, totalMs, htmlBytes, cadenaRedirects, status } = descarga;

  // --- SEO On-Page ---
  const titulos = [...html.matchAll(/<title[^>]*>([\s\S]*?)<\/title>/gi)].map((m) => limpiarTextoHtml(m[1]));
  const metaDesc = extraerAtributoMeta(html, 'name', 'description');
  const metaRobots = extraerAtributoMeta(html, 'name', 'robots')[0] || '';
  const viewport = extraerAtributoMeta(html, 'name', 'viewport')[0] || '';
  const ogTitle = extraerAtributoMeta(html, 'property', 'og:title')[0] || '';
  const ogImage = extraerAtributoMeta(html, 'property', 'og:image')[0] || '';
  const canonicalMatch = html.match(/<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i);
  const canonical = canonicalMatch ? canonicalMatch[1].trim() : '';
  const langMatch = html.match(/<html[^>]+lang=["']([^"']+)["']/i);
  const htmlLang = langMatch ? langMatch[1].trim() : '';

  // Jerarquía H1-H6
  const encabezados = [];
  for (const m of html.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const nivel = Number(m[1][1]);
    const texto = limpiarTextoHtml(m[2]);
    if (texto) encabezados.push({ nivel, texto: texto.slice(0, 140) });
  }
  const conteoH = { h1: 0, h2: 0, h3: 0, h4: 0, h5: 0, h6: 0 };
  let saltosJerarquia = 0;
  let nivelPrevio = 0;
  for (const h of encabezados) {
    conteoH[`h${h.nivel}`]++;
    if (nivelPrevio > 0 && h.nivel > nivelPrevio + 1) saltosJerarquia++;
    nivelPrevio = h.nivel;
  }

  // Datos estructurados Schema.org
  const schemasDetectados = [];
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(m[1]);
      const items = Array.isArray(parsed) ? parsed : parsed['@graph'] || [parsed];
      for (const it of items) {
        if (it?.['@type']) schemasDetectados.push(String(it['@type']));
      }
    } catch {
      schemasDetectados.push('JSON-LD con error de sintaxis');
    }
  }

  // --- WPO y Recursos ---
  const headHtml = (html.match(/<head[\s\S]*?<\/head>/i) || [''])[0];
  const scriptsTotales = (html.match(/<script\b[^>]*>/gi) || []).length;
  const scriptsBloqueantesHead = [...headHtml.matchAll(/<script\b([^>]*)>/gi)].filter((m) => {
    const attrs = m[1];
    return /\bsrc=/i.test(attrs) && !/\b(defer|async)\b/i.test(attrs) && !/type=["']module["']/i.test(attrs);
  }).length;
  const hojasCss = (html.match(/<link[^>]+rel=["']stylesheet["'][^>]*>/gi) || []).length;

  const imgs = [...html.matchAll(/<img\b([^>]*)>/gi)].map((m) => m[1]);
  let imgsSinAlt = 0;
  let imgsSinLazy = 0;
  let imgsFormatoModerno = 0;
  let imgsSinDimensiones = 0;
  imgs.forEach((attrs, idx) => {
    const altMatch = attrs.match(/\balt=["']([^"']*)["']/i);
    if (!altMatch || !altMatch[1].trim()) imgsSinAlt++;
    if (idx > 1 && !/\bloading=["']lazy["']/i.test(attrs)) imgsSinLazy++;
    if (/\.(webp|avif|svg)(\?|["'\s>])/i.test(attrs)) imgsFormatoModerno++;
    if (!/\bwidth=/i.test(attrs) || !/\bheight=/i.test(attrs)) imgsSinDimensiones++;
  });

  // Dominios externos y analítica/CMS
  const dominiosExternos = new Set();
  for (const m of html.matchAll(/\b(?:src|href)=["'](https?:\/\/[^"'\s>]+)["']/gi)) {
    try {
      const h = new URL(m[1]).hostname.toLowerCase();
      if (h !== urlFinal.hostname.toLowerCase()) dominiosExternos.add(h);
    } catch {
      // ignorar URL malformada en el DOM
    }
  }

  const cms =
    /wp-content|wp-includes/i.test(html)
      ? 'WordPress'
      : /wix\.com|wixstatic/i.test(html)
        ? 'Wix'
        : /shopify/i.test(html)
          ? 'Shopify'
          : /elementor/i.test(html)
            ? 'WordPress + Elementor'
            : /_astro\//i.test(html)
              ? 'Astro'
              : /_next\//i.test(html)
                ? 'Next.js'
                : 'Personalizado / No identificado';

  const constructoresPesados = [];
  if (/elementor/i.test(html)) constructoresPesados.push('Elementor');
  if (/divi/i.test(html)) constructoresPesados.push('Divi');
  if (/revslider|slider-revolution/i.test(html)) constructoresPesados.push('Slider Revolution');
  if (/wpbakery|js_composer/i.test(html)) constructoresPesados.push('WPBakery');
  if (/jquery/i.test(html)) constructoresPesados.push('jQuery');

  const analiticaDetectada = [];
  if (/googletagmanager\.com|gtag\(/i.test(html)) analiticaDetectada.push('Google Tag Manager / GA4');
  if (/connect\.facebook\.net|fbq\(/i.test(html)) analiticaDetectada.push('Meta Pixel');
  if (/hotjar|clarity\.ms/i.test(html)) analiticaDetectada.push('Mapas de calor (Hotjar/Clarity)');
  if (/matomo|piwik/i.test(html)) analiticaDetectada.push('Matomo');

  // --- CRO, Contacto y Conversión ---
  const enlaces = [...html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({
    href: m[1].trim(),
    texto: limpiarTextoHtml(m[2]).slice(0, 80),
  }));
  const tieneWhatsapp = enlaces.some((e) => /wa\.me|whatsapp\.com/i.test(e.href));
  const enlaceWhatsapp = enlaces.find((e) => /wa\.me|whatsapp\.com/i.test(e.href))?.href || '';
  const enlacesTel = enlaces.filter((e) => e.href.startsWith('tel:')).map((e) => e.href.replace(/^tel:/, ''));
  const enlacesMail = enlaces.filter((e) => e.href.startsWith('mailto:')).map((e) => e.href.replace(/^mailto:/, '').split('?')[0]);
  const formularios = (html.match(/<form\b/gi) || []).length;
  const enlacesInsegurosHttp = enlaces.filter((e) => e.href.startsWith('http://')).length;
  const enlacesVaciosHash = enlaces.filter((e) => e.href === '#' || e.href === '').length;

  const ctasDetectados = [
    ...new Set(
      enlaces
        .filter((e) => /cotiz|contact|agend|reserv|whatsapp|llam|asesor|solicita|consulta|presupuesto/i.test(`${e.texto} ${e.href}`))
        .map((e) => e.texto || e.href)
        .filter(Boolean),
    ),
  ].slice(0, 8);

  // --- Context-Grounded DOM Extraction (Anclaje en contenido real único del sitio) ---
  const parrafosReales = [
    ...new Set(
      [...html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
        .map((m) => limpiarTextoHtml(m[1]))
        .filter(
          (p) =>
            p.length >= 45 &&
            p.length <= 360 &&
            !/cookies?|privacidad|todos los derechos|copyright|©|powered by|wordpress/i.test(p),
        ),
    ),
  ].slice(0, 12);

  // Empareja cada H2/H3/H4 con el primer párrafo descriptivo que le sigue en el HTML
  const paresServicios = [];
  const vistosTit = new Set();
  const reBloque = /<(h[2-4])\b[^>]*>([\s\S]*?)<\/\1>(?:(?!<h[1-4]\b)[\s\S]){0,900}?<p\b[^>]*>([\s\S]*?)<\/p>/gi;
  for (const m of html.matchAll(reBloque)) {
    const tit = limpiarTextoHtml(m[2]).slice(0, 80);
    const desc = limpiarTextoHtml(m[3]).slice(0, 235);
    const clave = tit.toLowerCase();
    if (
      tit.length >= 4 &&
      desc.length >= 25 &&
      !vistosTit.has(clave) &&
      !/^inicio$|^contacto$|^cont[aá]ctenos|^men[uú]$|^sedes?\b|^nuestra historia\b|^qui[eé]nes somos\b|cookies|derechos reservados/i.test(tit)
    ) {
      vistosTit.add(clave);
      paresServicios.push({ nombre: tit, descripcion: desc });
    }
    if (paresServicios.length >= 8) break;
  }

  // Extracción de redes sociales oficiales en HTTPS
  const redesSociales = {};
  for (const e of enlaces) {
    if (!e.href.startsWith('https://')) continue;
    if (!redesSociales.instagram && /instagram\.com\/[a-z0-9._-]+/i.test(e.href)) redesSociales.instagram = e.href.slice(0, 280);
    if (!redesSociales.facebook && /facebook\.com\/[a-z0-9._-]+/i.test(e.href)) redesSociales.facebook = e.href.slice(0, 280);
    if (!redesSociales.tiktok && /tiktok\.com\/@[a-z0-9._-]+/i.test(e.href)) redesSociales.tiktok = e.href.slice(0, 280);
  }

  // Respaldo: teléfonos, correos y ciudades en el texto plano visible cuando faltan tel:/mailto:
  const textoVisible = limpiarTextoHtml(html).slice(0, 25000);
  const telsTexto = [...textoVisible.matchAll(/(?:\+?57[\s-]?)?(?:\(?60[1-8]\)?[\s-]?\d{3}[\s-]?\d{4}|3\d{2}[\s-]?\d{3}[\s-]?\d{4})/g)]
    .map((m) => m[0].trim())
    .slice(0, 3);
  const mailsTexto = [...textoVisible.matchAll(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,10}/g)]
    .map((m) => m[0].toLowerCase())
    .filter((em) => !/\.(png|jpg|webp|svg|js|css)$/i.test(em) && !/sentry|wix|example|wordpress/i.test(em))
    .slice(0, 3);

  const catalogoCiudades = [
    'Bogotá', 'Medellín', 'Cali', 'Barranquilla', 'Cartagena', 'Bucaramanga',
    'Ibagué', 'Villavicencio', 'Pereira', 'Manizales', 'Cúcuta', 'Santa Marta', 'Neiva', 'Pasto', 'Tunja',
  ];
  const ciudadesDetectadas = catalogoCiudades.filter((c) => new RegExp(`\\b${c}\\b`, 'i').test(textoVisible));

  // Extracción de cifras reales mencionadas en la página (ej. "+20 años", "500 clientes", "24/7")
  const cifrasReales = [];
  for (const m of textoVisible.matchAll(/(\+?\d{1,4}\s*(?:%|años|clientes|proyectos|empresas|sedes|ciudades|países|horas)|24\/7|ISO\s?\d{4,5})/gi)) {
    const raw = m[1].trim();
    const partes = raw.split(/\s+/);
    if (partes.length >= 2) {
      cifrasReales.push({ valor: partes[0].slice(0, 12), etiqueta: partes.slice(1).join(' ').slice(0, 40) });
    } else {
      cifrasReales.push({ valor: raw.slice(0, 12), etiqueta: 'respaldo verificado' });
    }
    if (cifrasReales.length >= 3) break;
  }

  return {
    urlAuditada: urlFinal.href,
    dominio: urlFinal.hostname,
    statusHttp: status,
    esHttps: urlFinal.protocol === 'https:',
    redirecciones: cadenaRedirects,
    cms: constructoresPesados.length ? `${cms} (${constructoresPesados.join(', ')})` : cms,
    seo: {
      titulo: titulos[0] || '',
      cantidadTagTitle: titulos.length,
      longitudTitulo: (titulos[0] || '').length,
      metaDescription: metaDesc[0] || '',
      cantidadMetaDescription: metaDesc.length,
      longitudMetaDescription: (metaDesc[0] || '').length,
      canonical,
      metaRobots,
      htmlLang,
      viewportConfigurado: Boolean(viewport),
      openGraphCompleto: Boolean(ogTitle && ogImage),
      schemasDetectados,
      conteoEncabezados: conteoH,
      saltosJerarquia,
      h1Textos: encabezados.filter((h) => h.nivel === 1).map((h) => h.texto).slice(0, 5),
      h2Textos: encabezados.filter((h) => h.nivel === 2).map((h) => h.texto).slice(0, 10),
      h3h4Textos: encabezados.filter((h) => h.nivel === 3 || h.nivel === 4).map((h) => h.texto).slice(0, 10),
      enlacesInsegurosHttp,
      enlacesVaciosHash,
    },
    wpo: {
      ttfbMs,
      descargaHtmlMs: totalMs,
      pesoHtmlKb: Number((htmlBytes / 1024).toFixed(1)),
      compresion: headers.contentEncoding,
      cacheControl: headers.cacheControl,
      scriptsTotales,
      scriptsBloqueantesHead,
      hojasCss,
      imagenesTotales: imgs.length,
      imagenesSinAlt: imgsSinAlt,
      imagenesSinLazy: imgsSinLazy,
      imagenesSinDimensiones: imgsSinDimensiones,
      imagenesFormatoModerno: imgsFormatoModerno,
      dominiosTercerosCount: dominiosExternos.size,
      dominiosTercerosMuestra: [...dominiosExternos].slice(0, 10),
      constructoresPesados,
    },
    seguridad: {
      https: urlFinal.protocol === 'https:',
      hsts: headers.hsts,
      csp: headers.csp,
      xFrameOptions: headers.xFrameOptions,
      serverExpuesto: headers.server,
      xPoweredBy: headers.xPoweredBy,
    },
    cro: {
      tieneWhatsapp,
      enlaceWhatsapp,
      telefonos: [...new Set([...enlacesTel, ...telsTexto])].slice(0, 4),
      correos: [...new Set([...enlacesMail, ...mailsTexto])].slice(0, 4),
      formularios,
      ctasDetectados,
      analiticaDetectada,
    },
    contextoReal: {
      parrafosReales,
      paresServicios,
      redesSociales,
      ciudadesDetectadas,
      cifrasReales,
    },
  };
}

// ============================================================================
// 3. CORE WEB VITALS VÍA GOOGLE PAGESPEED INSIGHTS (CERO RAM EN PROXMOX)
// ============================================================================
async function consultarPageSpeed(url, strategy) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 11_000);
  try {
    const qs = new URLSearchParams({ url, strategy, category: 'performance' });
    if (PAGESPEED_KEY) qs.set('key', PAGESPEED_KEY);
    const res = await fetch(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${qs}`, {
      signal: ctrl.signal,
    });
    if (!res.ok) return { disponible: false, motivo: `HTTP ${res.status} (cuota pública sin PAGESPEED_API_KEY)` };
    const data = await res.json();
    const audits = data?.lighthouseResult?.audits || {};
    const score = Math.round((data?.lighthouseResult?.categories?.performance?.score ?? 0) * 100);
    return {
      disponible: true,
      score,
      fcp: audits['first-contentful-paint']?.displayValue || 'N/D',
      lcp: audits['largest-contentful-paint']?.displayValue || 'N/D',
      tbt: audits['total-blocking-time']?.displayValue || 'N/D',
      cls: audits['cumulative-layout-shift']?.displayValue || 'N/D',
      speedIndex: audits['speed-index']?.displayValue || 'N/D',
    };
  } catch {
    return { disponible: false, motivo: 'Tiempo de espera agotado o sin acceso a API pública de PageSpeed' };
  } finally {
    clearTimeout(timer);
  }
}

// ============================================================================
// 4. PUNTUACIÓN Y DIAGNÓSTICO ESTRATÉGICO (4 PILARES + DAFO + PLAN DE ACCIÓN)
// ============================================================================
function calcularScoreYHallazgos(t, cwvMovil) {
  let score = 100;
  const hallazgos = [];
  const acciones = [];

  // SEO
  if (!t.seo.titulo) {
    score -= 14;
    hallazgos.push('Ausencia crítica de etiqueta `<title>` en la página principal.');
    acciones.push({
      prioridad: 1,
      pilar: 'SEO',
      accion: 'Definir etiqueta `<title>` única (50–60 caracteres) con servicio principal + ciudad (Bogotá/Colombia).',
      impacto: 'Alto',
      esfuerzo: 'Bajo',
      resultadoEsperado: 'Mejora inmediata de CTR orgánico e indexación temática en Google.',
    });
  } else if (t.seo.longitudTitulo < 25 || t.seo.longitudTitulo > 65 || t.seo.cantidadTagTitle > 1) {
    score -= 6;
    acciones.push({
      prioridad: 2,
      pilar: 'SEO',
      accion: `Ajustar \`<title>\` actual (${t.seo.longitudTitulo} caracteres, ${t.seo.cantidadTagTitle} etiqueta(s)) al rango óptimo de 50–60 caracteres con palabra clave transaccional.`,
      impacto: 'Alto',
      esfuerzo: 'Bajo',
      resultadoEsperado: 'Evita truncamiento en SERP móvil y aumenta clics calificados.',
    });
  }

  if (!t.seo.metaDescription) {
    score -= 12;
    hallazgos.push('Falta etiqueta `<meta name="description">`: Google genera fragmentos automáticos poco persuasivos.');
    acciones.push({
      prioridad: 1,
      pilar: 'SEO / CRO',
      accion: 'Redactar meta descripción persuasiva (140–155 caracteres) con propuesta de valor y llamado a la acción.',
      impacto: 'Alto',
      esfuerzo: 'Bajo',
      resultadoEsperado: '+15 % a +25 % en tasa de clics (CTR) desde resultados de búsqueda.',
    });
  }

  if (t.seo.conteoEncabezados.h1 === 0) {
    score -= 12;
    hallazgos.push('No existe encabezado `<h1>`: el buscador no identifica el tema principal de la página.');
    acciones.push({
      prioridad: 1,
      pilar: 'SEO',
      accion: 'Incluir un único `<h1>` visible en el Hero con la oferta central y ubicación geográfica.',
      impacto: 'Alto',
      esfuerzo: 'Bajo',
      resultadoEsperado: 'Claridad semántica para Googlebot y reducción de rebote en los primeros 3 segundos.',
    });
  } else if (t.seo.conteoEncabezados.h1 > 1) {
    score -= 7;
    hallazgos.push(`Multiplicidad de encabezados \`<h1>\` (${t.seo.conteoEncabezados.h1} detectados), diluyendo la jerarquía semántica.`);
    acciones.push({
      prioridad: 2,
      pilar: 'SEO',
      accion: `Consolidar los ${t.seo.conteoEncabezados.h1} encabezados \`<h1>\` en uno solo y convertir los secundarios en \`<h2>\`.`,
      impacto: 'Medio',
      esfuerzo: 'Bajo',
      resultadoEsperado: 'Estructura H1–H6 limpia y accesible.',
    });
  }

  if (!t.seo.schemasDetectados.length) {
    score -= 6;
    acciones.push({
      prioridad: 2,
      pilar: 'SEO',
      accion: 'Inyectar datos estructurados `Schema.org` (`ProfessionalService` / `LocalBusiness` / `FAQPage`) en JSON-LD.',
      impacto: 'Medio',
      esfuerzo: 'Bajo',
      resultadoEsperado: 'Elegibilidad para resultados enriquecidos (Rich Snippets) y mejor lectura por buscadores IA.',
    });
  }

  if (!t.seo.canonical) {
    score -= 4;
    acciones.push({
      prioridad: 3,
      pilar: 'SEO',
      accion: 'Declarar etiqueta `<link rel="canonical">` autorreferenciada.',
      impacto: 'Medio',
      esfuerzo: 'Bajo',
      resultadoEsperado: 'Previene contenido duplicado por parámetros UTM o variantes HTTP/WWW.',
    });
  }

  // WPO
  if (t.wpo.ttfbMs > 800) {
    score -= 10;
    hallazgos.push(`Tiempo de respuesta del servidor (TTFB) elevado: ${t.wpo.ttfbMs} ms (recomendado < 400 ms).`);
    acciones.push({
      prioridad: 1,
      pilar: 'WPO',
      accion: `Migrar de renderizado dinámico (${t.cms}) a arquitectura estática precompilada (Astro SSG en Forja Modular) o caché de borde CDN.`,
      impacto: 'Alto',
      esfuerzo: 'Medio',
      resultadoEsperado: `Bajar el TTFB de ${t.wpo.ttfbMs} ms a < 50 ms y eliminar sobrecarga de base de datos.`,
    });
  }

  if (t.wpo.scriptsBloqueantesHead > 2 || t.wpo.scriptsTotales > 15) {
    score -= 9;
    hallazgos.push(
      `Sobrecarga de JavaScript: ${t.wpo.scriptsTotales} scripts totales (${t.wpo.scriptsBloqueantesHead} bloqueando el renderizado en \`<head>\`).`,
    );
    acciones.push({
      prioridad: 1,
      pilar: 'WPO',
      accion: 'Eliminar plugins/constructores pesados y diferir scripts no críticos (`defer` / islas Astro con `assetsInlineLimit: 0`).',
      impacto: 'Alto',
      esfuerzo: 'Medio',
      resultadoEsperado: 'Mejora directa en FCP, LCP e interactividad móvil en redes 4G.',
    });
  }

  if (t.wpo.imagenesTotales > 0 && (t.wpo.imagenesSinLazy > 2 || t.wpo.imagenesFormatoModerno === 0)) {
    score -= 7;
    acciones.push({
      prioridad: 2,
      pilar: 'WPO',
      accion: `Convertir imágenes a WebP/AVIF, añadir \`width/height\` explícitos (${t.wpo.imagenesSinDimensiones} sin dimensiones) y \`loading="lazy"\` (${t.wpo.imagenesSinLazy} sin diferir).`,
      impacto: 'Alto',
      esfuerzo: 'Bajo',
      resultadoEsperado: 'Ahorro del 40 %–70 % en peso de página móvil y eliminación de saltos visuales (CLS).',
    });
  }

  if (t.wpo.imagenesSinAlt > 0) {
    score -= 4;
    acciones.push({
      prioridad: 3,
      pilar: 'SEO / Accesibilidad',
      accion: `Agregar atributos \`alt\` descriptivos a las ${t.wpo.imagenesSinAlt} imágenes que hoy carecen de texto alternativo.`,
      impacto: 'Medio',
      esfuerzo: 'Bajo',
      resultadoEsperado: 'Cumplimiento WCAG AA y posicionamiento en Google Imágenes.',
    });
  }

  if (t.wpo.compresion === 'ninguna') {
    score -= 6;
    acciones.push({
      prioridad: 2,
      pilar: 'WPO',
      accion: 'Activar compresión Gzip/Brotli en el servidor HTTP.',
      impacto: 'Alto',
      esfuerzo: 'Bajo',
      resultadoEsperado: 'Reducción del ~70 % en transferencia de HTML, CSS y JS.',
    });
  }

  if (cwvMovil?.disponible && cwvMovil.score < 60) {
    score -= 8;
    hallazgos.push(`Rendimiento móvil crítico en PageSpeed (${cwvMovil.score}/100, LCP: ${cwvMovil.lcp}).`);
  }

  // CRO & Seguridad
  if (!t.cro.tieneWhatsapp) {
    score -= 8;
    hallazgos.push('Fricción de conversión: no se detectó botón directo a WhatsApp para atención inmediata en móvil.');
    acciones.push({
      prioridad: 1,
      pilar: 'CRO',
      accion: 'Implementar CTA flotante y contextual de WhatsApp con mensaje prellenado según el servicio consultado.',
      impacto: 'Alto',
      esfuerzo: 'Bajo',
      resultadoEsperado: 'Incremento inmediato de leads directos en Colombia (canal preferido B2B y B2C).',
    });
  }

  if (!t.seguridad.csp || !t.seguridad.hsts) {
    score -= 5;
    acciones.push({
      prioridad: 3,
      pilar: 'Seguridad / Confianza',
      accion: 'Configurar cabeceras HTTP `Content-Security-Policy`, `Strict-Transport-Security (HSTS)` y `X-Frame-Options`.',
      impacto: 'Medio',
      esfuerzo: 'Bajo',
      resultadoEsperado: 'Blindaje contra XSS/Clickjacking y mayor confianza corporativa.',
    });
  }

  if (!t.cro.analiticaDetectada.length) {
    acciones.push({
      prioridad: 2,
      pilar: 'CRO / Medición',
      accion: 'Implementar analítica sin cookies respetuosa de Ley 1581 (ej. Matomo self-hosted en Proxmox o Plausible) y verificar Google Search Console.',
      impacto: 'Medio',
      esfuerzo: 'Bajo',
      resultadoEsperado: 'Visibilidad real de embudos de abandono y palabras clave de conversión sin banners invasivos.',
    });
  }

  score = Math.max(12, Math.min(98, score));
  const estadoGeneral = score >= 80 ? 'Óptimo' : score >= 55 ? 'Regular' : 'Crítico';

  if (hallazgos.length < 3) {
    if (t.wpo.pesoHtmlKb > 80) {
      hallazgos.push(`HTML inicial pesado (${t.wpo.pesoHtmlKb} KB) con ${t.wpo.hojasCss} hojas de estilo externas.`);
    }
    if (!t.seo.openGraphCompleto) {
      hallazgos.push('Metadatos Open Graph incompletos: al compartir el enlace por WhatsApp o LinkedIn pierde impacto visual.');
    }
    if (!t.seguridad.csp) {
      hallazgos.push('Ausencia de política `Content-Security-Policy` (CSP) y endurecimiento de cabeceras HTTP.');
    }
  }

  return {
    score,
    estadoGeneral,
    top3Hallazgos: hallazgos.slice(0, 3),
    planAccion: acciones.sort((a, b) => a.prioridad - b.prioridad),
  };
}

async function enriquecerCompetenciaConIA(tecnico, contextoExtra) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12_000);
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (DEEPSEEK_KEY) headers.Authorization = `Bearer ${DEEPSEEK_KEY}`;
    const res = await fetch(`${DEEPSEEK_URL}/v1/chat/completions`, {
      method: 'POST',
      headers,
      signal: ctrl.signal,
      body: JSON.stringify({
        model: process.env.DEEPSEEK_MODEL || 'deepseek-chat',
        temperature: 0.3,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'Eres un Consultor Senior en Estrategia Digital y CRO en Colombia. Devuelve SOLO un JSON con: propuestaValorActual (string), brechasKeywords (array de 4 strings), rivalesCategorias ({directos, indirectos, legacy, disruptores}), dafo ({fortalezas: string[], debilidades: string[], oportunidades: string[], amenazas: string[]}), whitespaceMercado (string), embudoFricciones (array de 3 strings).',
          },
          {
            role: 'user',
            content: JSON.stringify({
              dominio: tecnico.dominio,
              titulo: tecnico.seo.titulo,
              metaDescription: tecnico.seo.metaDescription,
              h1: tecnico.seo.h1Textos,
              h2: tecnico.seo.h2Textos,
              ctas: tecnico.cro.ctasDetectados,
              contextoUsuario: contextoExtra || '',
            }),
          },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const txt = data?.choices?.[0]?.message?.content;
    return txt ? JSON.parse(txt) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const PERFILES_INDUSTRIA = [
  {
    id: 'gastronomia',
    nombre: 'Gastronomía, Restaurantes, Cafés y Experiencias Culinarias',
    re: /\b(restaurante|asadero|parrilla|menu|carta|platos|almuerzo|cena|ceviche|mariscos|hamburgues|pizza|panader|pasteler|cafeter|domicilios|cocina)\b/i,
    plantilla: 'restaurante',
    tema: 'brasa',
    hero: 'inmersivo-3d',
    tarjetas: 'cristal-3d',
    forma3d: 'organica',
    categoriaCorta: 'Gastronomía · Experiencia',
    rivales: {
      directos: 'Restaurantes y propuestas gastronómicas de la misma zona con ficha activa en Google Maps y TripAdvisor.',
      indirectos: 'Agregadores de domicilios (Rappi, Didi Food) que cobran comisiones del 18 % al 30 % por pedido.',
      legacy: 'Cadenas tradicionales y franquicias con alto presupuesto pautado en centros comerciales.',
      disruptores: 'Cocinas ocultas y marcas gastronómicas virales en Reels/TikTok con reservas/pedidos directos sin intermediarios.',
    },
    pasos: [],
  },
  {
    id: 'ingenieria-ti',
    nombre: 'Ingeniería, Tecnología, Software, Seguridad y Soluciones Técnicas B2B',
    re: /\b(software|tecnolog[ií]a|sistemas|ciberseguridad|nube|cloud|automatizaci[oó]n|redes|telecomunicaciones|electr[oó]nica|soporte t[eé]cnico|desarrollo web|servidor|erp|crm|datacenter)\b/gi,
    plantilla: 'corporativo',
    tema: 'cobalto',
    hero: 'split-ejecutivo',
    tarjetas: 'bento-borde',
    forma3d: 'red-nodos',
    categoriaCorta: 'Ingeniería · Tecnología · Soluciones B2B',
    rivales: {
      directos: 'Integradores tecnológicos, casas de software e ingenierías colombianas enfocadas en el segmento corporativo.',
      indirectos: 'Equipos internos de TI del cliente o herramientas SaaS genéricas autogestionadas.',
      legacy: 'Multinacionales de consultoría tecnológica y telcos tradicionales con ciclos de respuesta lentos.',
      disruptores: 'Firmas ágiles especializadas con demostraciones técnicas inmediatas, SLA transparente y arquitectura moderna.',
    },
    pasos: [
      { titulo: 'Levantamiento y diagnóstico', descripcion: 'Evaluamos tu operación actual, requerimientos técnicos y puntos críticos.' },
      { titulo: 'Arquitectura y propuesta', descripcion: 'Definimos alcance técnico, tiempos de entrega e indicadores medibles.' },
      { titulo: 'Implementación controlada', descripcion: 'Ejecución por hitos sin detener la operación de tu organización.' },
      { titulo: 'Soporte y evolución', descripcion: 'Acompañamiento técnico continuo, mantenimiento preventivo y mejora continua.' },
    ],
  },
  {
    id: 'legal-contable',
    nombre: 'Auditoría, Revisoría Fiscal, Contabilidad, Derecho y Consultoría Corporativa',
    re: /\b(audit|revisor[ií]a|contab|niif|tribut|impuest|dian|jur[ií]dic|abogad|derecho|societar|legal|financier|aseguramiento|consultor[ií]a)\b/i,
    plantilla: 'corporativo',
    tema: 'ejecutivo',
    hero: 'split-ejecutivo',
    tarjetas: 'minimal-elevado',
    forma3d: 'ondas',
    categoriaCorta: 'Auditoría · Consultoría · Respaldo Legal',
    rivales: {
      directos: 'Firmas nacionales de revisoría fiscal, outsourcing contable y consultoría jurídica empresarial.',
      indirectos: 'Asesores independientes y plataformas contables con asesoría estándar.',
      legacy: 'Big Four (Deloitte, PwC, EY, KPMG) y firmas internacionales de tarifas corporativas altas.',
      disruptores: 'Boutiques B2B digitalizadas con diagnósticos rápidos, alertas normativas y atención directa de socios.',
    },
    pasos: [
      { titulo: 'Diagnóstico normativo inicial', descripcion: 'Revisión confidencial de obligaciones societarias, fiscales o financieras.' },
      { titulo: 'Plan de trabajo a medida', descripcion: 'Estructuración del equipo especialista, alcance y cronograma anual.' },
      { titulo: 'Ejecución y dictámenes', descripcion: 'Mesas periódicas, informes ejecutivos claros y prevención de contingencias.' },
      { titulo: 'Respaldo permanente', descripcion: 'Acompañamiento directo ante juntas directivas y entes de control.' },
    ],
  },
  {
    id: 'salud-sst',
    nombre: 'Salud, Clínicas, IPS, Odontología, SST y Bienestar Especializado',
    re: /\b(salud|ips|cl[ií]nica|m[eé]dic|odontolog|laboratorio|pacient|citas|sst|ocupacional|terapia|psicolog|especialistas en salud|rehabilit)\b/i,
    plantilla: 'corporativo',
    tema: 'oceano',
    hero: 'split-ejecutivo',
    tarjetas: 'minimal-elevado',
    forma3d: 'burbujas',
    categoriaCorta: 'Salud · Atención Especializada',
    rivales: {
      directos: 'IPS, clínicas especializadas y centros de salud ocupacional/odontológica en la misma ciudad.',
      indirectos: 'Directorios médicos de terceros (Doctoralia) y redes cerradas de pólizas/EPS.',
      legacy: 'Grandes centros hospitalarios con procesos de agendamiento telefónico congestionados.',
      disruptores: 'Clínicas modernas con agendamiento en 1 clic por WhatsApp, preparación previa clara y carga móvil instantánea.',
    },
    pasos: [
      { titulo: 'Agendamiento ágil', descripcion: 'Reserva tu valoración o convenio empresarial sin filas ni esperas telefónicas.' },
      { titulo: 'Valoración integral', descripcion: 'Atención por profesionales habilitados con protocolos clínicos seguros.' },
      { titulo: 'Plan de manejo claro', descripcion: 'Entrega oportuna de resultados, certificados o tratamiento personalizado.' },
    ],
  },
  {
    id: 'industrial-comercio',
    nombre: 'Industria, Construcción, Ferretería, Logística, Suministros y Automotriz',
    re: /\b(industrial|construcci[oó]n|ferreter|herramient|maquinaria|log[ií]stica|transporte|carga|suministros|repuestos|automotriz|acero|obra|mantenimiento)\b/i,
    plantilla: 'corporativo',
    tema: 'brasa',
    hero: 'inmersivo-3d',
    tarjetas: 'bento-borde',
    forma3d: 'organica',
    categoriaCorta: 'Sector Industrial · Suministros y Operación',
    rivales: {
      directos: 'Distribuidores mayoristas, contratistas y proveedores industriales de la región.',
      indirectos: 'Grandes superficies de construcción y marketplaces generalistas (Mercado Libre Industrial).',
      legacy: 'Importadores tradicionales con catálogos en PDF pesados difíciles de abrir en obra desde el celular.',
      disruptores: 'Proveedores B2B con catálogo web ligero, ficha técnica rápida y cotización inmediata por WhatsApp.',
    },
    pasos: [
      { titulo: 'Solicitud de requerimiento', descripcion: 'Envíanos tu listado de ítems, especificaciones técnicas o alcance de obra.' },
      { titulo: 'Cotización ágil', descripcion: 'Validamos disponibilidad, tiempos de despacho y condiciones comerciales.' },
      { titulo: 'Entrega y cumplimiento', descripcion: 'Despacho coordinado en planta u obra con respaldo postventa.' },
    ],
  },
  {
    id: 'eco-estetica',
    nombre: 'Consultoría Ambiental, Sostenibilidad, Agro, Arquitectura y Bienestar',
    re: /\b(ambiental|ambientales|sostenible|sostenibilidad|territorial|ecosistema|forestal|h[ií]dric|solar|agro|agr[ií]cola|arquitect|paisajismo|spa|belleza|est[eé]tica|natural|org[aá]nic)\b/gi,
    plantilla: 'corporativo',
    tema: 'bosque',
    hero: 'editorial-centrado',
    tarjetas: 'cristal-3d',
    forma3d: 'hojas',
    categoriaCorta: 'Diseño · Sostenibilidad · Bienestar',
    rivales: {
      directos: 'Estudios y marcas especializadas locales que compiten por portafolio visual y reputación.',
      indirectos: 'Cuentas de Instagram sin sitio web propio ni posicionamiento en Google.',
      legacy: 'Firmas tradicionales con portafolios estáticos desactualizados.',
      disruptores: 'Estudios con presencia web editorial inmersiva, rápida y enfocada en conversión directa.',
    },
    pasos: [
      { titulo: 'Conversación inicial', descripcion: 'Escuchamos tus objetivos, espacio o necesidades específicas.' },
      { titulo: 'Propuesta conceptual', descripcion: 'Presentamos alcance, materiales/tratamientos y presupuesto transparente.' },
      { titulo: 'Ejecución cuidada', descripcion: 'Desarrollo con atención al detalle y acompañamiento personalizado.' },
    ],
  },
];

function detectarPerfilIndustria(t, recomendacionQdrant) {
  const corpusPrioritario = [
    t.dominio,
    t.seo.titulo,
    t.seo.metaDescription,
    ...t.seo.h1Textos,
    ...t.seo.h2Textos,
    ...(t.seo.h3h4Textos || []),
  ].join(' ');
  const corpusSecundario = (t.contextoReal?.parrafosReales || []).slice(0, 5).join(' ');

  // Conteo ponderado de coincidencias semánticas (títulos/encabezados valen x3 sobre párrafos)
  let mejorPerfil = null;
  let mejorPuntaje = 0;
  for (const perfil of PERFILES_INDUSTRIA) {
    const flags = perfil.re.flags.includes('g') ? perfil.re.flags : `${perfil.re.flags}g`;
    const reGlobal = new RegExp(perfil.re.source, flags);
    const hitsTitulo = (corpusPrioritario.match(reGlobal) || []).length * 3;
    const hitsCuerpo = (corpusSecundario.match(reGlobal) || []).length;
    const total = hitsTitulo + hitsCuerpo;
    if (total > mejorPuntaje) {
      mejorPuntaje = total;
      mejorPerfil = perfil;
    }
  }
  if (mejorPerfil && mejorPuntaje >= 2) return mejorPerfil;

  // Si ninguna expresión regular dominó, usamos la decisión del Semantic Router de Qdrant
  const topQ = recomendacionQdrant?.recomendaciones?.[0];
  return {
    id: 'corporativo-general',
    nombre: topQ?.nombre || 'Servicios Empresariales y Comerciales en Colombia',
    plantilla: topQ?.plantillaSugerida || 'corporativo',
    tema: topQ?.temaSugerido || 'ejecutivo',
    hero: topQ?.varianteHero || 'split-ejecutivo',
    tarjetas: topQ?.varianteTarjetas || 'bento-borde',
    forma3d: topQ?.escena3dSugerida || 'ondas',
    categoriaCorta: 'Soluciones Empresariales',
    rivales: PERFILES_INDUSTRIA[1].rivales,
    pasos: PERFILES_INDUSTRIA[1].pasos,
  };
}

function construirEstrategiaDeterminista(t, ia, recomendacionQdrant) {
  const perfil = detectarPerfilIndustria(t, recomendacionQdrant);
  const ctx = t.contextoReal || {};
  const ciudadBase = ctx.ciudadesDetectadas?.[0] || 'Bogotá';
  const ciudadesTexto = ctx.ciudadesDetectadas?.length ? ctx.ciudadesDetectadas.join(', ') : 'Bogotá y Colombia';
  const nombresServicios = [
    ...(ctx.paresServicios || []).map((p) => p.nombre),
    ...t.seo.h2Textos,
    ...(t.seo.h3h4Textos || []),
  ]
    .filter((s) => s.length > 3 && !/^sede\b|^inicio\b|^contacto\b/i.test(s))
    .slice(0, 4);

  const s1 = (nombresServicios[0] || perfil.categoriaCorta).toLowerCase();
  const s2 = (nombresServicios[1] || 'asesoría especializada').toLowerCase();
  const s3 = (nombresServicios[2] || 'cotización empresarial').toLowerCase();

  const propuestaExtraida =
    t.seo.metaDescription ||
    ctx.parrafosReales?.[0] ||
    t.seo.h1Textos?.[0] ||
    `Oferta comercial de ${t.dominio} enfocada en ${perfil.nombre.toLowerCase()}.`;

  const porDefecto = {
    arquetipoId: perfil.id,
    sectorInferido: perfil.nombre,
    propuestaValorActual: propuestaExtraida,
    brechasKeywords: [
      `${s1} en ${ciudadBase} — cotización y alcance`,
      `empresa de ${s2} en ${ciudadesTexto}`,
      `${s3} para empresas en Colombia`,
      `${t.dominio.split('.')[0]} servicios y contacto directo`,
    ],
    rivalesCategorias: perfil.rivales,
    dafo: {
      fortalezas: [
        `Dominio propio activo (${t.dominio}) con cobertura en ${ciudadesTexto}.`,
        nombresServicios.length
          ? `Portafolio identificable en el sitio (${nombresServicios.slice(0, 3).join(', ')}).`
          : `Presencia institucional establecida en el sector de ${perfil.categoriaCorta}.`,
      ],
      debilidades: [
        `Arquitectura actual en ${t.cms} (${t.wpo.pesoHtmlKb} KB HTML, ${t.wpo.scriptsTotales} scripts, TTFB ${t.wpo.ttfbMs} ms).`,
        `${t.seo.conteoEncabezados.h1 === 0 ? 'Sin encabezado H1 principal' : `${t.seo.conteoEncabezados.h1} H1 detectado(s)`}, ${t.seo.longitudMetaDescription === 0 ? 'sin meta description' : 'meta description mejorable'} y ${t.wpo.imagenesSinAlt} imágenes sin atributo alt.`,
      ],
      oportunidades: [
        `Migrar a la plantilla "${perfil.plantilla}" (tema ${perfil.tema}, escena 3D ${perfil.forma3d}) para cargar en < 1s en redes móviles.`,
        `Captar búsquedas de alta intención sobre "${s1}" con datos estructurados Schema.org + FAQPage y conversión directa a WhatsApp.`,
      ],
      amenazas: [
        'Competidores del mismo sector que ya resuelven dudas de alcance y cotización en menos de 2 clics desde el celular.',
        'Pérdida de posicionamiento orgánico frente a sitios ligeros que cumplen Core Web Vitals en móvil.',
      ],
    },
    whitespaceMercado: `Diferenciar a ${t.dominio} en ${ciudadesTexto} combinando velocidad sub-segundo, presentación clara de "${nombresServicios[0] || perfil.categoriaCorta}" y atención consultiva inmediata sin formularios lentos.`,
    embudoFricciones: [
      t.seo.conteoEncabezados.h1 === 0
        ? 'Ausencia de H1 claro en el primer pantallazo: el visitante tarda en confirmar qué hace exactamente la empresa y dónde opera.'
        : `El titular actual ("${t.seo.h1Textos[0]}") puede reforzarse con el beneficio concreto y ciudad (${ciudadBase}).`,
      t.cro.tieneWhatsapp
        ? 'Aunque existe enlace a WhatsApp, cada tarjeta de servicio debería abrir un mensaje contextual específico para acelerar el cierre.'
        : 'No hay botón directo a WhatsApp ni llamadas rápidas por servicio, obligando al prospecto móvil a llenar formularios o copiar datos manualmente.',
      `Carga de ${t.wpo.scriptsTotales} scripts y ${t.wpo.hojasCss} hojas CSS que retrasa la lectura del portafolio en conexiones móviles.`,
    ],
  };

  return {
    origenEstrategia: ia ? 'deepseek_harness' : 'semantic_router_contextual',
    ...porDefecto,
    ...(ia || {}),
  };
}

/** Construye un manifiesto único y contextualizado en Forja Modular a partir del DOM real de la URL auditada. */
function construirBorradorForja(t, recomendacionQdrant) {
  const perfil = detectarPerfilIndustria(t, recomendacionQdrant);
  const ctx = t.contextoReal || {};

  const slugLimpio = t.dominio
    .replace(/^www\./i, '')
    .split('.')[0]
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const slugBase = slugLimpio.length >= 2 ? slugLimpio : 'sitio-auditado';

  const parteTitulo = t.seo.titulo
    .replace(/^(inicio|home|bienvenidos?)\s*[-|–—:]\s*/i, '')
    .split(/[|\-–—]/)[0]
    .trim();
  const nombreLimpio = (parteTitulo || t.dominio).trim().slice(0, 80);

  const topQ = recomendacionQdrant?.recomendaciones?.[0];
  const plantillasValidas = new Set(['corporativo', 'restaurante']);
  const temasValidos = new Set(['cobalto', 'ejecutivo', 'oceano', 'bosque', 'brasa']);

  const plantillaElegida = plantillasValidas.has(perfil.plantilla)
    ? perfil.plantilla
    : plantillasValidas.has(topQ?.plantillaSugerida)
      ? topQ.plantillaSugerida
      : 'corporativo';

  const temaElegido = temasValidos.has(perfil.tema)
    ? perfil.tema
    : temasValidos.has(topQ?.temaSugerido)
      ? topQ.temaSugerido
      : 'ejecutivo';

  const waDigitos = (t.cro.enlaceWhatsapp.match(/(\d{10,15})/) || [])[1] || undefined;
  const telDecodificado = decodeURIComponent(t.cro.telefonos[0] || '').trim();
  const telValido = /^\+?[0-9 ()-]{7,20}$/.test(telDecodificado) ? telDecodificado : undefined;
  const mailDecodificado = decodeURIComponent(t.cro.correos[0] || '').trim();
  const mailValido =
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mailDecodificado) && mailDecodificado.length <= 120
      ? mailDecodificado
      : undefined;

  const ciudadPrincipal = ctx.ciudadesDetectadas?.[0] ? `${ctx.ciudadesDetectadas[0]}, Colombia` : 'Bogotá D.C.';

  // 1. Servicios anclados en el contenido real del DOM (pares H2/H3/H4 + párrafo real adyacente)
  let itemsReales = (ctx.paresServicios || []).slice(0, 6).map((p, idx) => ({
    nombre: p.nombre.slice(0, 80),
    descripcion: p.descripcion.slice(0, 240),
    precio: 0,
    destacado: idx === 0,
  }));

  if (!itemsReales.length) {
    const titulosSueltos = [...t.seo.h2Textos, ...(t.seo.h3h4Textos || [])].filter(
      (s) => s.length > 3 && !/^sede\b|^inicio\b|^contacto\b/i.test(s),
    );
    itemsReales = (titulosSueltos.length ? titulosSueltos : [perfil.categoriaCorta, 'Asesoría Especializada', 'Soporte Integral'])
      .slice(0, 6)
      .map((s, idx) => ({
        nombre: s.slice(0, 80),
        descripcion: (
          ctx.parrafosReales?.[idx + 1] ||
          `Atención especializada en ${s.toLowerCase()} por parte del equipo de ${nombreLimpio}.`
        ).slice(0, 240),
        precio: 0,
        destacado: idx === 0,
      }));
  }

  // 2. Narrativa "Nosotros" basada en los párrafos reales extraídos del cliente
  const parrafosNosotros = (ctx.parrafosReales || []).slice(0, 2).join('\n');
  const textoNosotrosReal = (
    parrafosNosotros ||
    t.seo.metaDescription ||
    `${nombreLimpio} brinda soluciones de ${perfil.categoriaCorta.toLowerCase()} en ${ciudadPrincipal} con enfoque en calidad, cumplimiento y atención cercana.`
  ).slice(0, 1150);

  // 3. Indicadores reales (usa cifras detectadas en su web o datos verificables de su cobertura)
  const datosKpi = ctx.cifrasReales?.length
    ? ctx.cifrasReales.slice(0, 3)
    : [
        ...(ctx.ciudadesDetectadas?.length > 1
          ? [{ valor: `${ctx.ciudadesDetectadas.length}`, etiqueta: 'ciudades con cobertura' }]
          : [{ valor: '100%', etiqueta: 'atención personalizada' }]),
        { valor: `${itemsReales.length}+`, etiqueta: 'líneas especializadas' },
        { valor: 'Directo', etiqueta: 'contacto sin intermediarios' },
      ];

  // 4. Titular Hero real mejorado (toma el H1 real del cliente o construye uno específico con su servicio #1)
  const h1Original = t.seo.h1Textos[0];
  const esloganContextual = (
    h1Original && h1Original.length > 8 && !/^inicio$|^bienvenidos?$/i.test(h1Original)
      ? h1Original
      : `${itemsReales[0]?.nombre || perfil.categoriaCorta} con el respaldo de ${nombreLimpio}`
  ).slice(0, 120);

  const descripcionContextual = (
    t.seo.metaDescription ||
    ctx.parrafosReales?.[0] ||
    `${nombreLimpio}: especialistas en ${itemsReales.map((i) => i.nombre).slice(0, 3).join(', ')} en ${ciudadPrincipal}.`
  ).slice(0, 400);

  // 5. FAQs específicas generadas sobre el nombre, servicios y ciudades reales del sitio evaluado
  const faqsContextuales =
    plantillaElegida === 'corporativo'
      ? [
          {
            pregunta: `¿Qué líneas principales ofrece ${nombreLimpio}?`,
            respuesta: `Contamos con atención especializada en ${itemsReales.map((i) => i.nombre).slice(0, 4).join(', ')}, adaptando el alcance a cada cliente.`.slice(0, 480),
          },
          {
            pregunta: `¿En qué ciudades brinda cobertura ${nombreLimpio}?`,
            respuesta: ctx.ciudadesDetectadas?.length
              ? `Atendemos requerimientos en ${ctx.ciudadesDetectadas.join(', ')} y acompañamiento remoto o programado a nivel nacional.`
              : `Brindamos atención principal en ${ciudadPrincipal} y cobertura para empresas en toda Colombia.`,
          },
          {
            pregunta: `¿Cómo solicitar una cotización o diagnóstico inicial?`,
            respuesta: `Puedes escribirnos directamente desde los botones de contacto de cada servicio${telValido ? ` o comunicarte al ${telValido}` : ''} para recibir respuesta oportuna.`,
          },
        ]
      : undefined;

  const sedesContextuales =
    ctx.ciudadesDetectadas?.length > 1
      ? ctx.ciudadesDetectadas.slice(0, 6).map((c) => ({
          ciudad: c,
          direccion: `Cobertura corporativa en ${c}`,
          ...(telValido && { telefono: telValido }),
        }))
      : undefined;

  return {
    slugSugerido: `${slugBase}-v2`,
    temaSugerido: temaElegido,
    plantillaSugerida: plantillaElegida,
    arquetipoDetectado: perfil.nombre,
    manifiestoBase: {
      slug: `${slugBase}-v2`,
      plantilla: plantillaElegida,
      tema: temaElegido,
      personalizacion: {
        varianteHero: perfil.hero,
        varianteTarjetas: perfil.tarjetas,
        escena3dForma: perfil.forma3d,
      },
      negocio: {
        nombre: nombreLimpio,
        eslogan: esloganContextual,
        descripcion: descripcionContextual,
        categoria: perfil.categoriaCorta.slice(0, 60),
        ciudad: ciudadPrincipal.slice(0, 60),
        direccion: ctx.ciudadesDetectadas?.length > 1
          ? `Presencia en ${ctx.ciudadesDetectadas.slice(0, 4).join(', ')}`.slice(0, 140)
          : `Atención en ${ciudadPrincipal}`.slice(0, 140),
        ...(telValido && { telefono: telValido }),
        ...(waDigitos && { whatsapp: waDigitos }),
        ...(mailValido && { email: mailValido }),
        ...(Object.keys(ctx.redesSociales || {}).length && { redes: ctx.redesSociales }),
        mapa: {
          consulta: `${nombreLimpio}, ${ciudadPrincipal}`.slice(0, 200),
          mostrarMapa: true,
        },
      },
      secciones: {
        nosotros: {
          titulo: `Respaldo y trayectoria de ${nombreLimpio}`.slice(0, 80),
          texto: textoNosotrosReal,
          datos: datosKpi,
        },
        menu: {
          titulo: plantillaElegida === 'restaurante' ? 'Especialidades de la Casa' : 'Portafolio de Soluciones',
          subtitulo: `Líneas de servicio estructuradas para clientes de ${nombreLimpio}.`.slice(0, 200),
          categorias: [
            {
              nombre: perfil.categoriaCorta.slice(0, 40),
              items: itemsReales,
            },
          ],
        },
        ...(perfil.pasos?.length && { pasos: perfil.pasos }),
        ...(faqsContextuales && { faqs: faqsContextuales }),
        ...(sedesContextuales && { sedes: sedesContextuales }),
      },
      seo: {
        titulo: `${nombreLimpio} | ${itemsReales[0]?.nombre || perfil.categoriaCorta}`.slice(0, 70),
        descripcion: descripcionContextual.slice(0, 160),
      },
      legal: {
        responsable: nombreLimpio,
        ...(mailValido && { emailDatos: mailValido }),
      },
    },
  };
}

/** Genera el documento Markdown completo siguiendo estrictamente el formato de los 4 Pilares. */
export function formatearAuditoriaMarkdown(reporte) {
  const { resumenEjecutivo: re, tecnico: t, pageSpeed: ps, estrategia: est, qdrant, planAccion, datosExternosRequeridos } =
    reporte;

  const filasCwv = (etiqueta, d) =>
    d?.disponible
      ? `| **${etiqueta}** | ${d.score}/100 | ${d.fcp} | ${d.lcp} | ${d.tbt} | ${d.cls} |`
      : `| **${etiqueta}** | *Pendiente API Key* | — | — | — | *(Nota: ${d?.motivo || 'N/D'})* |`;

  const filasPlan = planAccion
    .map(
      (a, i) =>
        `| ${i + 1} | **${a.pilar}** | ${a.accion} | **${a.impacto}** | ${a.esfuerzo} | ${a.resultadoEsperado} |`,
    )
    .join('\n');

  return `# Auditoría Web Integral, Estrategia Digital y CRO (4 Pilares)

- **Sitio auditado:** ${t.urlAuditada}
- **Fecha de análisis:** ${reporte.fecha}
- **Stack / CMS detectado:** ${t.cms}

---

## 1. Resumen Ejecutivo

- **Estado General del Sitio:** **${re.estadoGeneral.toUpperCase()}** (**${re.score} / 100**)
- **Los 3 Hallazgos Más Importantes:**
  1. ${re.top3Hallazgos[0] || 'Oportunidad de optimización técnica On-Page y velocidad móvil.'}
  2. ${re.top3Hallazgos[1] || 'Fricción en el embudo de conversión móvil.'}
  3. ${re.top3Hallazgos[2] || 'Ausencia de datos estructurados y cabeceras de endurecimiento HTTP.'}
- **Recomendación del Catálogo Vectorial (${qdrant.origen}):** Tema sugerido **\`${qdrant.recomendaciones[0]?.temaSugerido || 'ejecutivo'}\`** (${qdrant.recomendaciones[0]?.nombre || 'Corporativo'}).

---

## 2. Diagnóstico Detallado por Pilar

### Pilar 1: Optimización para Motores de Búsqueda (SEO)

- **Auditoría On-Page (Datos medidos en vivo):**
  - **\`<title>\` (${t.seo.longitudTitulo} caracteres, ${t.seo.cantidadTagTitle} etiqueta):** \`${t.seo.titulo || '(AUSENTE)'}\`
  - **Meta Description (${t.seo.longitudMetaDescription} caracteres, ${t.seo.cantidadMetaDescription} etiqueta):** \`${t.seo.metaDescription || '(AUSENTE)'}\`
  - **Canonical:** \`${t.seo.canonical || '(No declarada)'}\` · **Idioma \`<html lang>\`:** \`${t.seo.htmlLang || '(No declarado)'}\`
  - **Jerarquía de Encabezados:** H1: **${t.seo.conteoEncabezados.h1}** | H2: **${t.seo.conteoEncabezados.h2}** | H3: **${t.seo.conteoEncabezados.h3}** | Saltos de nivel detectados: **${t.seo.saltosJerarquia}**
  - **Textos \`<h1>\` actuales:** ${t.seo.h1Textos.length ? t.seo.h1Textos.map((x) => `*"${x}"*`).join(', ') : '*(Ninguno)*'}
  - **Datos estructurados \`Schema.org\`:** ${t.seo.schemasDetectados.length ? t.seo.schemasDetectados.join(', ') : '*(Ninguno detectado)*'}
  - **Enlaces internos vacíos (\`#\`):** ${t.seo.enlacesVaciosHash} · **Enlaces HTTP inseguros:** ${t.seo.enlacesInsegurosHttp}
- **Posicionamiento y Brechas de Palabras Clave (*Keyword Gaps*):**
  ${est.brechasKeywords.map((k) => `- \`${k}\``).join('\n  ')}
- **Perfil de Enlaces (Backlinks):**
  - *Requerimiento de datos:* ${datosExternosRequeridos.backlinks}

### Pilar 2: Velocidad y Rendimiento Técnico (WPO)

- **Telemetría HTTP directa (Servidor origen):**
  - **TTFB (Time to First Byte):** \`${t.wpo.ttfbMs} ms\` · **Descarga HTML total:** \`${t.wpo.descargaHtmlMs} ms\`
  - **Peso documento HTML:** \`${t.wpo.pesoHtmlKb} KB\` · **Compresión:** \`${t.wpo.compresion}\` · **Cache-Control:** \`${t.wpo.cacheControl}\`
- **Métricas Core Web Vitals (Móvil vs. Escritorio):**

| Dispositivo | Score | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|
${filasCwv('Móvil', ps.movil)}
${filasCwv('Escritorio', ps.escritorio)}

- **Diagnóstico de Cuellos de Botella:**
  - **Scripts totales:** ${t.wpo.scriptsTotales} (**${t.wpo.scriptsBloqueantesHead}** bloqueantes en \`<head>\`) · **Hojas CSS:** ${t.wpo.hojasCss}.
  - **Imágenes:** ${t.wpo.imagenesTotales} totales · **${t.wpo.imagenesSinAlt}** sin \`alt\` · **${t.wpo.imagenesSinLazy}** sin \`loading="lazy"\` · **${t.wpo.imagenesFormatoModerno}** en formato moderno (WebP/AVIF/SVG).
  - **Dominios externos cargados:** ${t.wpo.dominiosTercerosCount} (${t.wpo.dominiosTercerosMuestra.join(', ') || 'ninguno'}).

### Pilar 3: Análisis de la Competencia y Posicionamiento

- **Propuesta de Valor Percibida:** ${est.propuestaValorActual}
- **Categorización de Rivales:**
  - **Directos:** ${est.rivalesCategorias.directos}
  - **Indirectos:** ${est.rivalesCategorias.indirectos}
  - **Consolidados (*Legacy*):** ${est.rivalesCategorias.legacy}
  - **Disruptores:** ${est.rivalesCategorias.disruptores}
- **Matriz DAFO (SWOT):**

| Fortalezas (Internas) | Debilidades (Internas) |
|---|---|
| ${est.dafo.fortalezas.join('<br>• ')} | ${est.dafo.debilidades.join('<br>• ')} |
| **Oportunidades (Externas)** | **Amenazas (Externas)** |
| ${est.dafo.oportunidades.join('<br>• ')} | ${est.dafo.amenazas.join('<br>• ')} |

- **Espacio Vacío de Mercado (*Whitespace*):** ${est.whitespaceMercado}

### Pilar 4: Análisis de Tráfico y Comportamiento (CRO)

- **Instrumentación y Analítica Detectada en Código:** ${t.cro.analiticaDetectada.length ? t.cro.analiticaDetectada.join(', ') : '*(Ninguna herramienta de analítica detectada en el HTML público)*'}.
- **Canales de Conversión Activos:**
  - **WhatsApp directo:** ${t.cro.tieneWhatsapp ? `Sí (${t.cro.enlaceWhatsapp})` : '**No detectado**'}
  - **Teléfonos clicables (\`tel:\`):** ${t.cro.telefonos.join(', ') || 'Ninguno'}
  - **Correos clicables (\`mailto:\`):** ${t.cro.correos.join(', ') || 'Ninguno'}
  - **Formularios \`<form>\`:** ${t.cro.formularios} · **CTAs detectados:** ${t.cro.ctasDetectados.join(' · ') || 'Ninguno claro'}
- **Puntos de Fricción en el Embudo:**
  ${est.embudoFricciones.map((f) => `- ${f}`).join('\n  ')}
- **Nota sobre fuentes de tráfico reales:** ${datosExternosRequeridos.trafico}

---

## 3. Plan de Acción Priorizado (Impacto vs. Esfuerzo)

| # | Pilar | Acción Concreta | Impacto | Esfuerzo | Resultado Esperado |
|---|---|---|---|---|---|
${filasPlan}
`;
}

/** Ejecuta la auditoría integral de extremo a extremo sobre una URL pública. */
export async function auditarSitioWeb(rawUrl, opciones = {}) {
  const descarga = await descargarHtmlSeguro(rawUrl);
  const tecnico = analizarDomYCabeceras(descarga);

  const [cwvMovil, cwvEscritorio, iaEstrategia, qdrant] = await Promise.all([
    opciones.omitirPageSpeed ? Promise.resolve({ disponible: false, motivo: 'Omitido' }) : consultarPageSpeed(tecnico.urlAuditada, 'mobile'),
    opciones.omitirPageSpeed ? Promise.resolve({ disponible: false, motivo: 'Omitido' }) : consultarPageSpeed(tecnico.urlAuditada, 'desktop'),
    enriquecerCompetenciaConIA(tecnico, opciones.contextoCompetencia),
    recomendarPiezasParaSitio(
      `${tecnico.seo.titulo} ${tecnico.seo.metaDescription} ${tecnico.seo.h1Textos.join(' ')} ${tecnico.seo.h2Textos.join(' ')} ${(tecnico.seo.h3h4Textos || []).join(' ')} ${opciones.contextoCompetencia || ''}`,
    ),
  ]);

  const evaluacion = calcularScoreYHallazgos(tecnico, cwvMovil);
  const estrategia = construirEstrategiaDeterminista(tecnico, iaEstrategia, qdrant);
  const borradorForja = construirBorradorForja(tecnico, qdrant);
  const fecha = new Date().toISOString();

  const datosExternosRequeridos = {
    backlinks:
      'La inspección HTTP pública no expone el grafo completo de backlinks; conecta Google Search Console (informe de Enlaces) o Ahrefs Webmaster Tools gratuito para auditar autoridad de dominios de referencia y anchor texts.',
    trafico:
      'Para medir tasa de rebote exacta por canal (Orgánico, Directo, Referido, IA) sin usar cookies invasivas, se recomienda conectar Google Search Console + Matomo self-hosted en Proxmox.',
    cwv: !cwvMovil.disponible
      ? 'Agrega PAGESPEED_API_KEY (gratuita en Google Cloud Console) en tu .env para obtener LCP/CLS de laboratorio en cada consulta sin límites de cuota.'
      : null,
  };

  const reporte = {
    fecha,
    resumenEjecutivo: {
      score: evaluacion.score,
      estadoGeneral: evaluacion.estadoGeneral,
      top3Hallazgos: evaluacion.top3Hallazgos,
    },
    tecnico,
    pageSpeed: {
      movil: cwvMovil,
      escritorio: cwvEscritorio,
    },
    estrategia,
    qdrant,
    planAccion: evaluacion.planAccion,
    datosExternosRequeridos,
    borradorForja,
  };

  reporte.markdown = formatearAuditoriaMarkdown(reporte);

  await registrarAuditoriaEnQdrant({
    url: tecnico.urlAuditada,
    dominio: tecnico.dominio,
    fecha,
    score: evaluacion.score,
    estadoGeneral: evaluacion.estadoGeneral,
    titulo: tecnico.seo.titulo,
    descripcion: tecnico.seo.metaDescription,
  });

  return reporte;
}
