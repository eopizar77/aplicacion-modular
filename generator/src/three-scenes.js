// Motor 3D procedural unificado de Forja Modular (Three.js, cero archivos .glb externos).
// Soporta 5 geometrías paramétricas adaptadas por industria/tema:
//   - "red-nodos": constelación interactiva B2B/Tech con nodos y enlaces dinámicos (LineSegments)
//   - "ondas":     malla arquitectónica ondulante para firmas ejecutivas, legales, auditoría y finanzas
//   - "organica":  icosaedro facetado vivo para gastronomía, industria y energía
//   - "burbujas":  esferas translúcidas suaves para salud, mariscos, bienestar y cafés
//   - "hojas":     nudo toroidal orgánico con partículas para marcas eco, agro, spa y autor
import {
  AdditiveBlending,
  AmbientLight,
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  Group,
  IcosahedronGeometry,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  NormalBlending,
  OctahedronGeometry,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Points,
  PointsMaterial,
  Scene,
  SphereGeometry,
  TorusKnotGeometry,
  WebGLRenderer,
} from 'three';

export function montarEscena(el) {
  const forma = el.dataset.forma || 'organica';
  const intensidad = Math.min(1.5, Math.max(0.2, Number(el.dataset.intensidad) || 1));
  const oscuro = el.dataset.modo !== 'claro';
  const alineacion = el.dataset.alineacion || 'derecha';
  const col = JSON.parse(el.dataset.colores || '{}');
  const cPrim = new Color(col.primario || '#2563eb');
  const cSec = new Color(col.secundario || '#06b6d4');
  const cAcen = new Color(col.acento || '#38bdf8');

  const canvas = document.createElement('canvas');
  canvas.className = 'hero__lienzo';
  el.appendChild(canvas);
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));

  const escena = new Scene();
  const camara = new PerspectiveCamera(42, 1, 0.1, 100);
  camara.position.set(0, 0, 10.5);

  escena.add(new AmbientLight(0xffffff, oscuro ? 0.42 : 0.95));
  const luzPrincipal = new DirectionalLight(0xffffff, 2.1);
  luzPrincipal.position.set(4, 6, 6);
  escena.add(luzPrincipal);
  const luzColor = new PointLight(cSec, 38, 25);
  luzColor.position.set(-5, -2, 4);
  escena.add(luzColor);
  const luzAcento = new PointLight(cAcen, 24, 20);
  luzAcento.position.set(3, -4, 3);
  escena.add(luzAcento);

  const mundo = new Group();
  escena.add(mundo);

  const recursosDisposables = [];
  let actualizarGeometria = (_t, _dt) => {};

  // ========================================================================
  // MODO A: RED DE NODOS CONECTADOS (Constelación B2B / Ingeniería / SaaS)
  // ========================================================================
  if (forma === 'red-nodos') {
    const nNodos = Math.max(28, Math.round(46 * intensidad));
    const distanciaConexion = 2.45;
    const coords = new Float32Array(nNodos * 3);
    const vels = [];

    for (let i = 0; i < nNodos; i++) {
      const r = 1.4 + Math.random() * 2.5;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      coords[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      coords[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      coords[i * 3 + 2] = r * Math.cos(phi);
      vels.push({
        vx: (Math.random() - 0.5) * 0.35,
        vy: (Math.random() - 0.5) * 0.35,
        vz: (Math.random() - 0.5) * 0.35,
      });
    }

    const geoNodos = new BufferGeometry();
    geoNodos.setAttribute('position', new BufferAttribute(coords, 3));
    const matNodos = new PointsMaterial({
      color: cAcen,
      size: 0.14,
      transparent: true,
      opacity: oscuro ? 0.95 : 0.8,
      blending: oscuro ? AdditiveBlending : NormalBlending,
    });
    const puntosNodos = new Points(geoNodos, matNodos);
    mundo.add(puntosNodos);

    // Núcleo wireframe sutil en el centro de la red
    const geoCore = new IcosahedronGeometry(1.15, 1);
    const matCore = new MeshStandardMaterial({
      color: cPrim,
      wireframe: true,
      transparent: true,
      opacity: oscuro ? 0.35 : 0.25,
    });
    const meshCore = new Mesh(geoCore, matCore);
    mundo.add(meshCore);

    const maxLineas = nNodos * nNodos;
    const posLineas = new Float32Array(maxLineas * 6);
    const geoLineas = new BufferGeometry();
    geoLineas.setAttribute('position', new BufferAttribute(posLineas, 3));
    const matLineas = new LineBasicMaterial({
      color: oscuro ? cSec : cPrim,
      transparent: true,
      opacity: oscuro ? 0.32 : 0.22,
    });
    const redLineas = new LineSegments(geoLineas, matLineas);
    mundo.add(redLineas);

    recursosDisposables.push(geoNodos, matNodos, geoCore, matCore, geoLineas, matLineas);

    actualizarGeometria = (_t, dt) => {
      meshCore.rotation.y += dt * 0.18;
      meshCore.rotation.x += dt * 0.09;
      for (let i = 0; i < nNodos; i++) {
        const ix = i * 3;
        coords[ix] += vels[i].vx * dt;
        coords[ix + 1] += vels[i].vy * dt;
        coords[ix + 2] += vels[i].vz * dt;
        const dist = Math.hypot(coords[ix], coords[ix + 1], coords[ix + 2]);
        if (dist > 3.9 || dist < 1.1) {
          vels[i].vx *= -1;
          vels[i].vy *= -1;
          vels[i].vz *= -1;
        }
      }
      geoNodos.attributes.position.needsUpdate = true;

      let ptr = 0;
      for (let i = 0; i < nNodos; i++) {
        for (let j = i + 1; j < nNodos; j++) {
          const dx = coords[i * 3] - coords[j * 3];
          const dy = coords[i * 3 + 1] - coords[j * 3 + 1];
          const dz = coords[i * 3 + 2] - coords[j * 3 + 2];
          if (dx * dx + dy * dy + dz * dz < distanciaConexion * distanciaConexion) {
            posLineas[ptr++] = coords[i * 3];
            posLineas[ptr++] = coords[i * 3 + 1];
            posLineas[ptr++] = coords[i * 3 + 2];
            posLineas[ptr++] = coords[j * 3];
            posLineas[ptr++] = coords[j * 3 + 1];
            posLineas[ptr++] = coords[j * 3 + 2];
          }
        }
      }
      geoLineas.setDrawRange(0, ptr / 3);
      geoLineas.attributes.position.needsUpdate = true;
    };
  }
  // ========================================================================
  // MODO B: ONDAS ARQUITECTÓNICAS (Consultoría / Auditoría / Legal / Finanzas)
  // ========================================================================
  else if (forma === 'ondas') {
    const geoPlano = new PlaneGeometry(8.5, 6.5, 38, 28);
    const matPlano = new MeshStandardMaterial({
      color: cPrim,
      wireframe: true,
      transparent: true,
      opacity: oscuro ? 0.42 : 0.26,
      roughness: 0.3,
    });
    const mallaOndas = new Mesh(geoPlano, matPlano);
    mallaOndas.rotation.x = -0.95;
    mallaOndas.rotation.z = 0.28;
    mundo.add(mallaOndas);

    const posBase = geoPlano.attributes.position.array.slice();
    const matPuntos = new PointsMaterial({
      color: oscuro ? cAcen : cSec,
      size: 0.08,
      transparent: true,
      opacity: 0.75,
    });
    const puntosCima = new Points(geoPlano, matPuntos);
    puntosCima.rotation.copy(mallaOndas.rotation);
    mundo.add(puntosCima);

    recursosDisposables.push(geoPlano, matPlano, matPuntos);

    actualizarGeometria = (t) => {
      const arr = geoPlano.attributes.position.array;
      for (let i = 0; i < arr.length; i += 3) {
        const x = posBase[i];
        const y = posBase[i + 1];
        arr[i + 2] = Math.sin(x * 0.85 + t * 1.15) * 0.42 + Math.cos(y * 0.95 + t * 0.9) * 0.32;
      }
      geoPlano.attributes.position.needsUpdate = true;
    };
  }
  // ========================================================================
  // MODOS C, D, E: ORGÁNICA / BURBUJAS / HOJAS
  // ========================================================================
  else {
    const geoNucleo =
      forma === 'hojas'
        ? new TorusKnotGeometry(1.25, 0.38, 180, 24)
        : forma === 'burbujas'
          ? new SphereGeometry(1.7, 64, 48)
          : new IcosahedronGeometry(1.8, 5);

    const matNucleo = new MeshStandardMaterial({
      color: cPrim,
      roughness: forma === 'burbujas' ? 0.12 : 0.38,
      metalness: forma === 'organica' ? 0.3 : 0.15,
      flatShading: forma === 'organica',
      emissive: cPrim,
      emissiveIntensity: oscuro ? 0.12 : 0.03,
      transparent: forma === 'burbujas',
      opacity: forma === 'burbujas' ? 0.9 : 1,
    });
    const nucleo = new Mesh(geoNucleo, matNucleo);
    mundo.add(nucleo);
    const posOriginal = geoNucleo.getAttribute('position').array.slice();
    const deformar = forma !== 'hojas';

    const geoOrb =
      forma === 'burbujas'
        ? new SphereGeometry(0.22, 20, 16)
        : forma === 'hojas'
          ? new SphereGeometry(0.28, 16, 12).scale(1, 0.18, 0.55)
          : new OctahedronGeometry(0.2, 0);
    const matsOrb = [cSec, cAcen, cPrim].map(
      (c) =>
        new MeshStandardMaterial({
          color: c,
          roughness: 0.3,
          metalness: 0.2,
          flatShading: forma === 'organica',
          transparent: forma === 'burbujas',
          opacity: forma === 'burbujas' ? 0.75 : 1,
        }),
    );
    const orbitantes = [];
    const nOrb = Math.round(16 * intensidad);
    for (let i = 0; i < nOrb; i++) {
      const mesh = new Mesh(geoOrb, matsOrb[i % matsOrb.length]);
      mesh.scale.setScalar(0.6 + Math.random() * 1.1);
      mundo.add(mesh);
      orbitantes.push({
        mesh,
        radio: 2.6 + Math.random() * 2.2,
        velocidad: (0.12 + Math.random() * 0.25) * (Math.random() > 0.5 ? 1 : -1),
        fase: Math.random() * Math.PI * 2,
        altura: (Math.random() - 0.5) * 3.2,
        giro: 0.4 + Math.random() * 1.2,
      });
    }

    const nPart = Math.round(220 * intensidad);
    const posPart = new Float32Array(nPart * 3);
    const velPart = new Float32Array(nPart);
    for (let i = 0; i < nPart; i++) {
      posPart[i * 3] = (Math.random() - 0.5) * 14;
      posPart[i * 3 + 1] = (Math.random() - 0.5) * 9;
      posPart[i * 3 + 2] = (Math.random() - 0.5) * 6;
      velPart[i] = 0.15 + Math.random() * 0.5;
    }
    const geoPart = new BufferGeometry();
    geoPart.setAttribute('position', new BufferAttribute(posPart, 3));
    const matPart = new PointsMaterial({
      color: cAcen,
      size: forma === 'burbujas' ? 0.07 : 0.05,
      transparent: true,
      opacity: oscuro ? 0.85 : 0.55,
      depthWrite: false,
      blending: oscuro ? AdditiveBlending : NormalBlending,
    });
    const particulas = new Points(geoPart, matPart);
    escena.add(particulas);

    recursosDisposables.push(geoNucleo, matNucleo, geoOrb, ...matsOrb, geoPart, matPart);

    actualizarGeometria = (t, dt) => {
      if (deformar) {
        const posAttr = geoNucleo.getAttribute('position');
        const arr = posAttr.array;
        const amp = forma === 'burbujas' ? 0.06 : 0.11;
        for (let i = 0; i < arr.length; i += 3) {
          const x = posOriginal[i], y = posOriginal[i + 1], z = posOriginal[i + 2];
          const n = Math.sin(x * 1.6 + t * 1.1) * Math.sin(y * 1.9 + t * 1.3) * Math.sin(z * 1.4 + t * 0.9);
          const f = 1 + amp * n;
          arr[i] = x * f;
          arr[i + 1] = y * f;
          arr[i + 2] = z * f;
        }
        posAttr.needsUpdate = true;
        geoNucleo.computeVertexNormals();
      }
      nucleo.rotation.y += dt * 0.25;
      nucleo.rotation.x += dt * 0.1;

      for (const o of orbitantes) {
        const a = o.fase + t * o.velocidad;
        o.mesh.position.set(
          Math.cos(a) * o.radio,
          o.altura + Math.sin(t * 0.8 + o.fase) * 0.35,
          Math.sin(a) * o.radio * 0.6,
        );
        o.mesh.rotation.x += dt * o.giro;
        o.mesh.rotation.y += dt * o.giro * 0.7;
      }

      const pa = geoPart.getAttribute('position').array;
      for (let i = 0; i < nPart; i++) {
        pa[i * 3 + 1] += velPart[i] * dt * (forma === 'hojas' ? -0.6 : 1);
        pa[i * 3] += Math.sin(t + i) * dt * 0.08;
        if (pa[i * 3 + 1] > 4.5) pa[i * 3 + 1] = -4.5;
        if (pa[i * 3 + 1] < -4.5) pa[i * 3 + 1] = 4.5;
      }
      geoPart.getAttribute('position').needsUpdate = true;
    };
  }

  // ---------- Interacción y Ciclo de Vida común ----------
  const puntero = { x: 0, y: 0 };
  const suav = { x: 0, y: 0 };
  const alMover = (e) => {
    puntero.x = (e.clientX / window.innerWidth) * 2 - 1;
    puntero.y = (e.clientY / window.innerHeight) * 2 - 1;
  };
  window.addEventListener('pointermove', alMover, { passive: true });

  let progresoScroll = 0;
  const alScroll = () => {
    const alto = el.offsetHeight || window.innerHeight;
    progresoScroll = Math.min(1, Math.max(0, window.scrollY / alto));
  };
  window.addEventListener('scroll', alScroll, { passive: true });
  alScroll();

  let desplazamientoX = 0;
  const ajustar = () => {
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camara.aspect = w / h;
    camara.updateProjectionMatrix();
    desplazamientoX = alineacion === 'centro' ? 0 : w > 900 ? 2.5 : 0;
    mundo.scale.setScalar(w < 600 ? 0.74 : 1);
  };
  const ro = new ResizeObserver(ajustar);
  ro.observe(el);
  ajustar();

  let visible = true;
  let t = 0;
  let ultimo = performance.now();

  const cuadro = (ahora) => {
    const dt = Math.min(0.05, (ahora - ultimo) / 1000);
    ultimo = ahora;
    t += dt;

    actualizarGeometria(t, dt);

    suav.x += (puntero.x - suav.x) * 0.05;
    suav.y += (puntero.y - suav.y) * 0.05;
    mundo.rotation.y = suav.x * 0.32;
    mundo.rotation.x = suav.y * 0.18;
    mundo.position.x = desplazamientoX - suav.x * 0.25;
    mundo.position.y = progresoScroll * 2.2 - suav.y * 0.2;
    camara.position.z = 10.5 + progresoScroll * 2.8;

    renderer.render(escena, camara);
  };

  const actualizarBucle = () => {
    const activo = visible && document.visibilityState === 'visible';
    ultimo = performance.now();
    renderer.setAnimationLoop(activo ? cuadro : null);
  };
  const io = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    actualizarBucle();
  });
  io.observe(el);
  document.addEventListener('visibilitychange', actualizarBucle);
  actualizarBucle();

  requestAnimationFrame(() => el.classList.add('hero__escena--activa'));

  return () => {
    renderer.setAnimationLoop(null);
    io.disconnect();
    ro.disconnect();
    window.removeEventListener('pointermove', alMover);
    window.removeEventListener('scroll', alScroll);
    document.removeEventListener('visibilitychange', actualizarBucle);
    recursosDisposables.forEach((r) => r.dispose?.());
    renderer.dispose();
    canvas.remove();
  };
}
