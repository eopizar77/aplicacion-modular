// Cargador progresivo de escena 3D + efecto tilt sutil para plantilla Corporativo B2B.
function soportaWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

const reducir = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const nav = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string }; deviceMemory?: number };
const redLenta = nav.connection?.saveData === true || /(^|-)2g$/.test(nav.connection?.effectiveType ?? '');
const pocaRam = typeof nav.deviceMemory === 'number' && nav.deviceMemory < 2;

const contenedor3d = document.querySelector<HTMLElement>('[data-hero3d]');
if (contenedor3d && !reducir && !redLenta && !pocaRam && soportaWebGL()) {
  const lanzar = () =>
    import('../../../../generator/src/three-scenes.js')
      .then((m) => m.montarEscena(contenedor3d))
      .catch(() => {});

  if ('requestIdleCallback' in window) {
    (window as any).requestIdleCallback(lanzar, { timeout: 2000 });
  } else {
    setTimeout(lanzar, 600);
  }
}

if (!reducir && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
  document.querySelectorAll<HTMLElement>('.tilt').forEach((card) => {
    card.addEventListener('pointermove', (e) => {
      const r = card.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5;
      const py = (e.clientY - r.top) / r.height - 0.5;
      card.style.setProperty('--rx', `${-py * 5}deg`);
      card.style.setProperty('--ry', `${px * 5}deg`);
    });
    card.addEventListener('pointerleave', () => {
      card.style.setProperty('--rx', '0deg');
      card.style.setProperty('--ry', '0deg');
    });
  });
}
