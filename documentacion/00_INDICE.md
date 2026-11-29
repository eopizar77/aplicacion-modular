# 📚 Índice de documentación — Forja Modular

| Campo | Valor |
|---|---|
| Proyecto | Forja Modular |
| Versión | 0.1.0 (MVP) |
| Fecha de inicio | Lunes 23 de noviembre de 2026, 10:50 a. m. (America/Bogota, UTC-5) |
| Ubicación | `D:\piza77\proyectos\APLICACION__MODULAR` |
| Estado | Fase 1 (MVP de sitios web) terminada; Fases 2 a 6 planificadas |

## Documentos

| # | Documento | Contenido |
|---|---|---|
| 01 | [Visión y alcance](01_VISION_Y_ALCANCE.md) | Qué es Forja, qué problema resuelve, alcance por fases y glosario |
| 02 | [Arquitectura](02_ARQUITECTURA.md) | Componentes, flujo de ensamblaje, decisiones técnicas (ADR) |
| 03 | [Cronograma](03_CRONOGRAMA.md) | Plan de fases con fechas y horas, hitos y dependencias |
| 04 | [Instalación local](04_GUIA_INSTALACION_LOCAL.md) | Requisitos, instalación, comandos y solución de problemas |
| 05 | [Generador y manifiesto](05_GENERADOR_Y_MANIFIESTO.md) | CLI `forja`, esquema `site.json` campo por campo, temas |
| 06 | [Plantillas, diseño y 3D](06_PLANTILLAS_DISENO_Y_3D.md) | Plantilla restaurante, design tokens, escena Three.js, rendimiento |
| 07 | [Despliegue en Proxmox](07_DESPLIEGUE_PROXMOX.md) | VM/LXC, Docker, dominios, Cloudflare Tunnel, respaldos |
| 08 | [Seguridad](08_SEGURIDAD.md) | Modelo de amenazas y controles aplicados |
| 09 | [Protección de datos y base CCB](09_PROTECCION_DE_DATOS_CCB.md) | Ley 1581, Ley 2300, uso responsable de la base de empresas |
| 10 | [Modelo de negocio](10_MODELO_DE_NEGOCIO.md) | Propuesta de valor, precios sugeridos, flujo comercial |
| 11 | [Bitácora](11_BITACORA.md) | Registro con fecha y hora de cada actividad realizada |
| 12 | [Forja Studio (Fase 3)](12_FORJA_STUDIO.md) | Constructor visual web, API REST, vista previa en vivo y publicación en Proxmox |
| 13 | [Orquestación Homelab IA y 5 Niveles](13_ORQUESTACION_HOMELAB_IA.md) | Integración con `deepseek_harness`/`n8n`, presupuesto 16 GB RAM, discos 1TB/2TB y pipeline audiovisual |
| 14 | [Caso Real: Auditoría Revisar Auditores](14_AUDITORIA_REVISAR_AUDITORES.md) | Diagnóstico real en 4 Pilares de `revisarauditores.com.co` y comparativa contra `revisarauditores-v2` |
| 15 | [Semantic Routing y UI Polimórfica](15_ENRUTAMIENTO_SEMANTICO_Y_UI_POLIMORFICA.md) | Cómo el agente elige plantillas, variantes, escenas 3D y extrae datos reales por sector |

## Lectura recomendada

1. Si vas a **entender el proyecto**: 01 → 02 → 03.
2. Si vas a **trabajar en el código**: 04 → 05 → 06.
3. Si vas a **subirlo a tu servidor**: 07 → 08.
4. Antes de **contactar negocios**: 09 → 10.
