// Reutiliza el motor compartido de Forja Modular (Cero Duplicación).
import { cargarContextoForja } from '../../../../generator/src/site-runtime.mjs';

export type Item = {
  nombre: string;
  descripcion?: string;
  precio: number;
  destacado?: boolean;
  etiquetas?: string[];
};

const ctx = cargarContextoForja(import.meta.env.BASE_URL || '/');

export const site = ctx.site;
export const negocio = ctx.negocio;
export const tema = ctx.tema;
export const secciones = ctx.secciones;
export const variantes = ctx.variantes;
export const precio = ctx.precio;
export const baseUrl = ctx.baseUrl;
export const assetUrl = ctx.assetUrl;
export const whatsappUrl = ctx.whatsappUrl;
export const mapaUrls = ctx.mapaUrls;
export const iniciales = ctx.iniciales;
