# 15 · Enrutamiento Semántico (*Semantic Routing*), Extracción Contextual DOM y UI Polimórfica

Este documento describe la arquitectura implementada en `v0.2.0` para evitar que el agente genere mejoras genéricas o idénticas al evaluar múltiples sitios web.

---

## 1. Los 4 Mecanismos del Agente

```mermaid
flowchart LR
    URL["URL Evaluada<br/>(ej. asisas.com.co)"] --> DOM["1. Context-Grounded Extraction<br/>Párrafos <p>, pares H2-H4+desc,<br/>teléfonos, correos, ciudades, cifras"]
    DOM --> VEC["2. Semantic Router (Qdrant :6333)<br/>Vector 256d Cosine + Clasificador<br/>de 7 Arquetipos Sectoriales"]
    VEC --> POLY["3. Polymorphic UI Selection<br/>Plantilla + Tema + Variante Hero<br/>+ Estilo Tarjetas + Escena 3D"]
    POLY --> ASTRO["4. Ensamblaje Astro + Three.js<br/>Con textos, FAQs, Sedes y KPIs<br/>reales únicos de la empresa"]
```

### 1.1 *Context-Grounded DOM Extraction* ([studio/src/auditor.mjs](file:///d:/piza77/proyectos/APLICACION__MODULAR/studio/src/auditor.mjs))
En lugar de usar textos plantilla estáticos, el analizador extrae de cada página auditada:
- **Pares Encabezado + Párrafo Adyacente (`paresServicios`):** Vincula cada `<h2>/<h3>/<h4>` con el `<p>` descriptivo que le sigue en el DOM real del cliente.
- **Narrativa real (`parrafosReales`):** Filtra avisos de cookies/copyright y conserva los párrafos sustantivos del negocio.
- **Datos de contacto en texto plano:** Detecta teléfonos colombianos (`+57`, `(601)`, `3xx`) y correos visibles aun cuando el sitio original olvidó poner enlaces `tel:` o `mailto:`.
- **Cobertura geográfica y cifras reales:** Identifica ciudades de Colombia mencionadas (generando automáticamente el bloque `sedes`) e indicadores numéricos (`+20 años`, `24/7`, `ISO 9001`, etc.).

### 1.2 *Semantic Routing* por Arquetipos ([studio/src/qdrant.mjs](file:///d:/piza77/proyectos/APLICACION__MODULAR/studio/src/qdrant.mjs))
Cada sitio auditado se proyecta en un vector de 256 dimensiones en `forja_catalogo_v2` y se enruta hacia su combinación óptima:

| Arquetipo Detectado | Plantilla | Tema | Composición Hero | Tarjetas | Escena 3D Three.js |
|---|---|---|---|---|---|
| **Ingeniería, TI, Software, Seguridad** | `corporativo` | `cobalto` | `split-ejecutivo` | `bento-borde` | `red-nodos` (Constelación conectada) |
| **Auditoría, Legal, Contable, Finanzas** | `corporativo` | `ejecutivo` | `split-ejecutivo` | `minimal-elevado` | `ondas` (Malla arquitectónica) |
| **Salud, IPS, Clínicas, SST, Odontología** | `corporativo` | `oceano` | `split-ejecutivo` | `minimal-elevado` | `burbujas` |
| **Industria, Ferretería, Construcción, Logística** | `corporativo` | `brasa` | `inmersivo-3d` | `bento-borde` | `organica` |
| **Sostenibilidad, Agro, Arquitectura, Spa** | `corporativo` | `bosque` | `editorial-centrado` | `cristal-3d` | `hojas` |
| **Gastronomía: Parrilla, Bares, Pizzerías** | `restaurante` | `brasa` | `inmersivo-3d` | `cristal-3d` | `organica` |
| **Gastronomía: Cafés, Mariscos, Pastelerías** | `restaurante` | `oceano` | `inmersivo-3d` | `cristal-3d` | `burbujas` |

---

## 2. Reutilización sin Duplicación (DRY)

Toda la lógica común entre `templates/restaurante` y `templates/corporativo` reside en dos módulos únicos dentro de `generator/src/`:
- [generator/src/site-runtime.mjs](file:///d:/piza77/proyectos/APLICACION__MODULAR/generator/src/site-runtime.mjs): Carga de `FORJA_SITE`, formato COP, rutas base, generadores de WhatsApp, Google Maps y Waze.
- [generator/src/three-scenes.js](file:///d:/piza77/proyectos/APLICACION__MODULAR/generator/src/three-scenes.js): Motor unificado WebGL con las **5 escenas procedurales** (`red-nodos`, `ondas`, `organica`, `burbujas`, `hojas`), pausa automática fuera de pantalla (`IntersectionObserver`) y protección de datos móviles.
