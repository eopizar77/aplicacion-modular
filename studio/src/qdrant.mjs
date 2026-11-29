// Conector ligero hacia Qdrant (192.168.20.52:6333) con Semantic Routing multi-plantilla.
// Proyecta descripciones y vocabulario del DOM en vectores de 256 dimensiones (Cosine)
// para recomendar automáticamente Plantilla + Tema + Variante de Hero/Tarjetas + Geometría 3D.
import crypto from 'node:crypto';
import { RUTAS, listarIds, cargarPlantilla, cargarTema } from '../../generator/src/generate.mjs';

const QDRANT_URL = (process.env.QDRANT_URL || 'http://192.168.20.52:6333').replace(/\/$/, '');
const QDRANT_API_KEY = (process.env.QDRANT_API_KEY || '').trim();
const DIM = 256;
const COL_CATALOGO = 'forja_catalogo_v2';
const COL_AUDITORIAS = 'forja_auditorias_v2';
const TIMEOUT_MS = 3500;

export const PRESETS_REPOSITORIOS_ABIERTOS = [
  {
    id: 'preset-ingenieria-ti',
    tipo: 'arquetipo-sectorial',
    nombre: 'Ingeniería, Tecnología, Software, Seguridad y Soluciones Industriales',
    licencia: 'MIT',
    fuenteReferencia: 'Forja Corporativo + Three.js Network Constellation (MIT)',
    sectores:
      'software tecnologia sistemas ingenieria redes soporte nube ciberseguridad automatizacion telecomunicaciones electronica mantenimiento integral soluciones sas ti desarrollo datos',
    plantillaSugerida: 'corporativo',
    temaSugerido: 'cobalto',
    varianteHero: 'split-ejecutivo',
    varianteTarjetas: 'bento-borde',
    escena3dSugerida: 'red-nodos',
  },
  {
    id: 'preset-corporativo-b2b',
    tipo: 'arquetipo-sectorial',
    nombre: 'Firma Contable, Auditoría, Revisoría Fiscal, Legal y Consultoría B2B',
    licencia: 'MIT',
    fuenteReferencia: 'Forja Corporativo + Architectural Wave Grid (MIT)',
    sectores:
      'auditoria revisoria fiscal contabilidad contadores impuestos tributaria niif dian consultoria asesoria juridica abogados derecho financiero societario inmobiliaria seguros gestion',
    plantillaSugerida: 'corporativo',
    temaSugerido: 'ejecutivo',
    varianteHero: 'split-ejecutivo',
    varianteTarjetas: 'minimal-elevado',
    escena3dSugerida: 'ondas',
  },
  {
    id: 'preset-salud-consultorio',
    tipo: 'arquetipo-sectorial',
    nombre: 'Salud, IPS, Clínicas, Odontología, SST y Laboratorios',
    licencia: 'MIT',
    fuenteReferencia: 'Accessible Astro Healthcare Pattern (MIT)',
    sectores:
      'salud ips clinica medico medicina odontologia consultorio laboratorio pacientes citas rehabilitacion psicologia sst ocupacional bienestar enfermeria',
    plantillaSugerida: 'corporativo',
    temaSugerido: 'oceano',
    varianteHero: 'split-ejecutivo',
    varianteTarjetas: 'minimal-elevado',
    escena3dSugerida: 'burbujas',
  },
  {
    id: 'preset-ferreteria-industrial',
    tipo: 'arquetipo-sectorial',
    nombre: 'Comercio Industrial, Ferretería, Construcción, Logística y Automotriz',
    licencia: 'MIT + CC0',
    fuenteReferencia: 'Forja Industrial Bento + Low-Poly Faceted Core (CC0)',
    sectores:
      'ferreteria herramientas construccion materiales acero repuestos taller automotriz transporte carga logistica maquinaria suministros distribuidora equipos obra',
    plantillaSugerida: 'corporativo',
    temaSugerido: 'brasa',
    varianteHero: 'inmersivo-3d',
    varianteTarjetas: 'bento-borde',
    escena3dSugerida: 'organica',
  },
  {
    id: 'preset-eco-bienestar',
    tipo: 'arquetipo-sectorial',
    nombre: 'Sostenibilidad, Agro, Arquitectura, Spa, Estética y Marcas de Autor',
    licencia: 'MIT + CC0',
    fuenteReferencia: 'Forja Editorial + Organic Torus Knot (MIT)',
    sectores:
      'ambiental sostenible energia solar agro agricola campo arquitectura diseno interior spa belleza estetica peluqueria cosmetica natural organico',
    plantillaSugerida: 'corporativo',
    temaSugerido: 'bosque',
    varianteHero: 'editorial-centrado',
    varianteTarjetas: 'cristal-3d',
    escena3dSugerida: 'hojas',
  },
  {
    id: 'preset-gastronomia-parrilla',
    tipo: 'arquetipo-sectorial',
    nombre: 'Gastronomía: Asaderos, Parrillas, Hamburgueserías, Pizzerías y Bares',
    licencia: 'MIT',
    fuenteReferencia: 'Forja Restaurante 3D Brasa (MIT)',
    sectores:
      'restaurante asadero parrilla carnes hamburguesa pizza bar cervezas almuerzos domicilios menu carta platos cocina lena gastronomia',
    plantillaSugerida: 'restaurante',
    temaSugerido: 'brasa',
    varianteHero: 'inmersivo-3d',
    varianteTarjetas: 'cristal-3d',
    escena3dSugerida: 'organica',
  },
  {
    id: 'preset-gastronomia-fresca',
    tipo: 'arquetipo-sectorial',
    nombre: 'Gastronomía: Cafés, Cevicherías, Mariscos, Pastelerías y Brunch',
    licencia: 'MIT',
    fuenteReferencia: 'Forja Restaurante 3D Océano (MIT)',
    sectores:
      'cevicheria mariscos pescado cafe cafeteria panaderia pasteleria postres heladeria brunch saludable jugos desayuno',
    plantillaSugerida: 'restaurante',
    temaSugerido: 'oceano',
    varianteHero: 'inmersivo-3d',
    varianteTarjetas: 'cristal-3d',
    escena3dSugerida: 'burbujas',
  },
];

function normalizarTexto(texto) {
  return String(texto || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function textoAVector(texto) {
  const vec = new Float64Array(DIM);
  const limpio = normalizarTexto(texto);
  if (!limpio) {
    vec[0] = 1;
    return Array.from(vec);
  }
  const tokens = limpio.split(' ').filter((t) => t.length > 2);
  const rasgos = [...tokens];
  for (const tok of tokens) {
    if (tok.length >= 4) {
      for (let i = 0; i <= tok.length - 4; i++) rasgos.push(tok.slice(i, i + 4));
    }
  }
  for (const r of rasgos) {
    const h = crypto.createHash('md5').update(r).digest();
    const idx = h[0] % DIM;
    const signo = h[1] % 2 === 0 ? 1 : -1;
    const peso = r.length > 4 ? 1.8 : 0.9;
    vec[idx] += signo * peso;
  }
  let norma = 0;
  for (let i = 0; i < DIM; i++) norma += vec[i] * vec[i];
  norma = Math.sqrt(norma) || 1;
  return Array.from(vec, (v) => Number((v / norma).toFixed(6)));
}

function similitudCoseno(a, b) {
  let dot = 0;
  for (let i = 0; i < DIM; i++) dot += a[i] * b[i];
  return dot;
}

function uuidDeterminista(idTexto) {
  const hex = crypto.createHash('md5').update(String(idTexto)).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

async function qdrantFetch(ruta, metodo = 'GET', body = undefined) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (QDRANT_API_KEY) headers['api-key'] = QDRANT_API_KEY;
    const res = await fetch(`${QDRANT_URL}${ruta}`, {
      method: metodo,
      headers,
      signal: ctrl.signal,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function asegurarColeccion(nombre) {
  const existe = await qdrantFetch(`/collections/${nombre}`, 'GET');
  if (existe) return true;
  const creada = await qdrantFetch(`/collections/${nombre}`, 'PUT', {
    vectors: { size: DIM, distance: 'Cosine' },
  });
  return Boolean(creada);
}

function construirItemsCatalogo() {
  const items = [];
  // Priorizamos los arquetipos sectoriales completos para que el Semantic Router devuelva plantilla + tema + variantes + 3D
  for (const pr of PRESETS_REPOSITORIOS_ABIERTOS) {
    items.push({
      id: `preset:${pr.id}`,
      tipo: pr.tipo,
      nombre: pr.nombre,
      licencia: pr.licencia,
      plantillaSugerida: pr.plantillaSugerida,
      temaSugerido: pr.temaSugerido,
      varianteHero: pr.varianteHero,
      varianteTarjetas: pr.varianteTarjetas,
      escena3dSugerida: pr.escena3dSugerida,
      texto: `${pr.nombre} ${pr.sectores}`,
      payload: pr,
    });
  }
  for (const id of listarIds(RUTAS.plantillas)) {
    const p = cargarPlantilla(id);
    items.push({
      id: `plantilla:${p.id}`,
      tipo: 'plantilla-instalada',
      nombre: p.nombre,
      licencia: 'MIT (Forja)',
      plantillaSugerida: p.id,
      temaSugerido: p.temasRecomendados[0] || 'ejecutivo',
      varianteHero: p.id === 'corporativo' ? 'split-ejecutivo' : 'inmersivo-3d',
      varianteTarjetas: p.id === 'corporativo' ? 'bento-borde' : 'cristal-3d',
      escena3dSugerida: p.id === 'corporativo' ? 'red-nodos' : 'organica',
      texto: `${p.nombre} ${p.sector} ${p.descripcion}`,
      payload: p,
    });
  }
  for (const id of listarIds(RUTAS.temas)) {
    const t = cargarTema(id);
    items.push({
      id: `tema:${t.id}`,
      tipo: 'tema-instalado',
      nombre: `Tema ${t.nombre}`,
      licencia: 'MIT (Forja)',
      plantillaSugerida: id === 'brasa' ? 'restaurante' : 'corporativo',
      temaSugerido: t.id,
      varianteHero: 'split-ejecutivo',
      varianteTarjetas: 'bento-borde',
      escena3dSugerida: t.escena3d.forma,
      texto: `${t.nombre} ${t.modo} ${t.descripcion} ${t.escena3d.forma}`,
      payload: { id: t.id, modo: t.modo, escena3d: t.escena3d },
    });
  }
  return items;
}

export async function sincronizarCatalogoQdrant() {
  const items = construirItemsCatalogo();
  const okCol = await asegurarColeccion(COL_CATALOGO);
  if (!okCol) {
    return {
      conectado: false,
      qdrantUrl: QDRANT_URL,
      itemsLocales: items.length,
      mensaje: 'Qdrant no accesible desde este host; operando con Semantic Router vectorial en memoria.',
    };
  }
  const points = items.map((it) => ({
    id: uuidDeterminista(it.id),
    vector: textoAVector(it.texto),
    payload: {
      clave: it.id,
      tipo: it.tipo,
      nombre: it.nombre,
      licencia: it.licencia,
      plantillaSugerida: it.plantillaSugerida,
      temaSugerido: it.temaSugerido,
      varianteHero: it.varianteHero,
      varianteTarjetas: it.varianteTarjetas,
      escena3dSugerida: it.escena3dSugerida,
      detalle: it.payload,
    },
  }));
  const up = await qdrantFetch(`/collections/${COL_CATALOGO}/points?wait=true`, 'PUT', { points });
  return {
    conectado: Boolean(up),
    qdrantUrl: QDRANT_URL,
    puntosIndexados: points.length,
    coleccion: COL_CATALOGO,
  };
}

export async function recomendarPiezasParaSitio(textoConsulta) {
  const vector = textoAVector(textoConsulta);
  // Filtramos primero por arquetipos sectoriales para decidir ruta óptima de diseño
  const resQdrant = await qdrantFetch(`/collections/${COL_CATALOGO}/points/search`, 'POST', {
    vector,
    limit: 4,
    with_payload: true,
  });

  if (resQdrant?.result?.length) {
    return {
      origen: 'qdrant',
      recomendaciones: resQdrant.result.map((r) => ({
        score: Number(r.score.toFixed(3)),
        ...r.payload,
      })),
    };
  }

  const items = construirItemsCatalogo();
  const ordenados = items
    .map((it) => ({
      score: Number(similitudCoseno(vector, textoAVector(it.texto)).toFixed(3)),
      clave: it.id,
      tipo: it.tipo,
      nombre: it.nombre,
      licencia: it.licencia,
      plantillaSugerida: it.plantillaSugerida,
      temaSugerido: it.temaSugerido,
      varianteHero: it.varianteHero,
      varianteTarjetas: it.varianteTarjetas,
      escena3dSugerida: it.escena3dSugerida,
      detalle: it.payload,
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  return {
    origen: 'semantic_router_local',
    recomendaciones: ordenados,
  };
}

export async function registrarAuditoriaEnQdrant(resumenAuditoria) {
  const okCol = await asegurarColeccion(COL_AUDITORIAS);
  if (!okCol) return false;
  const point = {
    id: uuidDeterminista(`${resumenAuditoria.url}:${resumenAuditoria.fecha}`),
    vector: textoAVector(`${resumenAuditoria.titulo} ${resumenAuditoria.descripcion} ${resumenAuditoria.url}`),
    payload: resumenAuditoria,
  };
  const r = await qdrantFetch(`/collections/${COL_AUDITORIAS}/points?wait=true`, 'PUT', { points: [point] });
  return Boolean(r);
}
