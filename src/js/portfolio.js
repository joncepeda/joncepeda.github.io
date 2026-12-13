/* ==========================================================================
   Jonathan Cepeda: 3D portfolio
   Three.js (rendering) + GSAP ScrollTrigger (scroll → timeline) + Lenis (smooth scroll)

   The story, one 100vh panel per step:
     intro    a glass shopping bag with the JC logo floats above the name
     about    the bag turns and moves right
     craft    the camera moves in, the bag tilts and changes colour
     process  the bag comes apart into the sections and blocks of a store page
     work     every project screenshot spirals around the bag in a 3D helix;
              scrolling brings each project to the front
     contact  everything comes back together

   Sections:
     1. Setup and project data      6. Scroll timeline
     2. Text splitting, modal       7. DOM animations
     3. Smooth scrolling            8. Work overlay, picking, cursor
     4. Renderer, scene, lights     9. Render loop
     5. Models: bag, page, helix   10. Loader and intro
   ========================================================================== */

(() => {
  'use strict';

  /* ------------------------------------------------------------------------
     1. Setup and project data
     ------------------------------------------------------------------------ */
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = window.matchMedia('(pointer: fine)').matches;
  const isMobile = () => window.innerWidth < 768;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const html = document.documentElement;

  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.scrollTo(0, 0);

  const projects = $$('.project-data .project-card').map((el) => ({
    el,
    name: $('.project-card-title', el).textContent.trim(),
    url: el.dataset.url,
    image: el.dataset.image,
    mob: el.dataset.mob || el.dataset.image,
    tagsHTML: $('.project-card-tags', el).innerHTML,
    summary: ($('template.project-details', el).content.querySelector('p') || {}).textContent || '',
    shopify: !!$('.tag--shopify', el),
  }));
  const N = projects.length;

  $$('[data-project-count]').forEach((n) => (n.textContent = N));
  $$('[data-work-total]').forEach((n) => (n.textContent = String(N).padStart(2, '0')));
  $$('[data-year]').forEach((n) => (n.textContent = new Date().getFullYear()));
  $$('[data-count-of]').forEach((n) => {
    n.dataset.countup = n.dataset.countOf === 'shopify' ? projects.filter((p) => p.shopify).length : N;
  });

  /* ------------------------------------------------------------------------
     2. Text splitting and project modal (these work with or without WebGL)
     ------------------------------------------------------------------------ */
  $$('[data-split]').forEach((el) => {
    const parts = el.innerHTML.split(/(<br\s*\/?>)/i);
    el.innerHTML = parts.map((part) => (/^<br/i.test(part) ? part :
      part.split(/\s+/).filter(Boolean).map((w) => `<span class="w"><span class="wi">${w}</span></span>`).join(' ')
    )).join('');
    el.setAttribute('aria-label', el.textContent);
  });

  let lenis = null;
  const modal = initModal();

  function initModal() {
    const root = $('#project-modal');
    const img = $('.project-modal-img', root);
    const title = $('.project-modal-title', root);
    const tags = $('.project-modal-tags', root);
    const content = $('.project-modal-content', root);
    const view = $('.project-modal-view', root);
    const closeBtn = $('.project-modal-close', root);
    let lastFocused = null;

    function open(i) {
      const p = projects[i];
      title.textContent = p.name;
      img.src = p.image;
      img.alt = p.name + ' website screenshot';
      tags.innerHTML = p.tagsHTML;
      content.replaceChildren($('template.project-details', p.el).content.cloneNode(true));
      view.href = p.url;
      view.setAttribute('aria-label', 'Visit the ' + p.name + ' website (opens in a new tab)');
      lastFocused = document.activeElement;
      root.hidden = false;
      html.classList.add('modal-open');
      if (lenis) lenis.stop();
      $('.project-modal-panel', root).scrollTop = 0;
      $('.project-modal-media', root).scrollTop = 0;
      if (window.gsap && !reduceMotion) {
        gsap.fromTo($('.project-modal-panel', root), { y: 40, autoAlpha: 0, scale: 0.97 }, { y: 0, autoAlpha: 1, scale: 1, duration: 0.6, ease: 'expo.out' });
        gsap.fromTo($('.project-modal-backdrop', root), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.4 });
      }
      closeBtn.focus();
    }

    function close() {
      if (root.hidden) return;
      root.hidden = true;
      html.classList.remove('modal-open');
      if (lenis) lenis.start();
      if (lastFocused) lastFocused.focus({ preventScroll: true });
    }

    $$('[data-close]', root).forEach((el) => el.addEventListener('click', close));
    document.addEventListener('keydown', (e) => {
      if (root.hidden) return;
      if (e.key === 'Escape') close();
      else if (e.key === 'Tab') {
        const f = [closeBtn, view];
        const i = f.indexOf(document.activeElement);
        e.preventDefault();
        f[e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i + 1) % f.length].focus();
      }
    });

    // Fallback grid cards (no-WebGL mode)
    projects.forEach((p, i) => {
      p.el.addEventListener('click', () => open(i));
      p.el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(i); }
      });
    });

    return { open, close, isOpen: () => !root.hidden };
  }

  // Without the libraries or WebGL, show a plain page with the project grid.
  function fallback(reason) {
    console.warn('[portfolio] Falling back to the static page:', reason);
    html.classList.add('no-webgl');
    html.classList.remove('is-loading');
    if (lenis) { lenis.destroy(); lenis = null; }
    const loader = $('.loader');
    if (loader) loader.style.display = 'none';
    const canvasEl = $('#webgl');
    if (canvasEl) canvasEl.style.display = 'none';
    projects.forEach((p) => {
      if ($('.project-card-img', p.el)) return;
      const img = document.createElement('img');
      img.className = 'project-card-img';
      img.src = p.mob;
      img.alt = p.name + ' website screenshot';
      img.loading = 'lazy';
      img.decoding = 'async';
      p.el.prepend(img);
    });
  }

  if (!window.THREE || !window.gsap || !window.ScrollTrigger) return fallback('libraries missing');

  gsap.registerPlugin(ScrollTrigger);

  /* ------------------------------------------------------------------------
     3. Smooth scrolling (Lenis) wired into GSAP's ticker
     ------------------------------------------------------------------------ */
  if (!reduceMotion && typeof window.Lenis === 'function') {
    lenis = new Lenis({ lerp: 0.085, smoothWheel: true });
    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add((time) => lenis.raf(time * 1000));
    gsap.ticker.lagSmoothing(0);
    lenis.stop(); // held until the loader is done
  }

  function scrollToY(y, duration = 1.6) {
    if (lenis) lenis.scrollTo(y, { duration, easing: (t) => 1 - Math.pow(1 - t, 4) });
    else window.scrollTo({ top: y, behavior: reduceMotion ? 'auto' : 'smooth' });
  }

  $$('a[href^="#"]').forEach((link) => {
    link.addEventListener('click', (e) => {
      const target = $(link.getAttribute('href'));
      if (!target) return;
      e.preventDefault();
      const y = target.id === 'intro' ? 0 : target.getBoundingClientRect().top + window.scrollY;
      scrollToY(y);
    });
  });

  /* ------------------------------------------------------------------------
     4. Renderer, scene, camera, lights
     ------------------------------------------------------------------------ */
  const canvas = $('#webgl');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch (err) {
    return fallback(err);
  }

  const pixelRatio = () => Math.min(window.devicePixelRatio, isMobile() ? 1.5 : 2);
  renderer.setPixelRatio(pixelRatio());
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new THREE.RoomEnvironment(), 0.04).texture;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.1, 100);

  const keyLight = new THREE.DirectionalLight(0xffffff, 1.6);
  keyLight.position.set(4, 5, 6);
  scene.add(keyLight);
  const rimLight = new THREE.PointLight(0xff7ab6, 40, 25);
  rimLight.position.set(-5, -2, -3);
  scene.add(rimLight);
  const fillLight = new THREE.PointLight(0x8b93ff, 34, 25);
  fillLight.position.set(5, -3, 2);
  scene.add(fillLight);
  const greenLight = new THREE.PointLight(0x8fd14f, 18, 20);
  greenLight.position.set(0, 4, 3);
  scene.add(greenLight);

  /* ------------------------------------------------------------------------
     5. Models
        rig      → position (scroll) + pointer parallax + intro spin
          spinner  → rotation (scroll)
            bag panels (with handles + logo), page blocks, glow, rings
        gallery.root → the project helix (positioned per breakpoint)
     ------------------------------------------------------------------------ */
  const rig = new THREE.Group();
  const spinner = new THREE.Group();
  rig.add(spinner);
  scene.add(rig);

  const heroY = () => (isMobile() ? 1.6 : 1.75);
  const contactY = () => (isMobile() ? 2.3 : 2.15);
  rig.position.y = heroY();

  // 5a. The bag: five panels that separate along their normals when it explodes
  const BAG = { w: 1.5, h: 1.7, d: 0.62, t: 0.045 };
  const bagMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#3f9b1f'),
    metalness: 0.25,
    roughness: 0.28,
    clearcoat: 0.6,
    clearcoatRoughness: 0.22,
    iridescence: 0.2,
    envMapIntensity: 0.5,
    iridescenceIOR: 1.35,
    side: THREE.DoubleSide,
    transparent: true,
  });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0xe6e9f2, metalness: 1, roughness: 0.18 });

  const bagParts = [];
  function addPanel(geo, rest, explodedOffset, explodedRot) {
    const mesh = new THREE.Mesh(geo, bagMat);
    mesh.position.copy(rest);
    mesh.userData = {
      rest: rest.clone(),
      exploded: rest.clone().add(explodedOffset),
      rot: explodedRot,
    };
    spinner.add(mesh);
    bagParts.push(mesh);
    return mesh;
  }
  const { w, h, d, t } = BAG;
  const front = addPanel(new THREE.BoxGeometry(w, h, t), new THREE.Vector3(0, 0, d / 2), new THREE.Vector3(0, 1.7, 1.1), new THREE.Euler(-0.95, 0.2, 0));
  const back = addPanel(new THREE.BoxGeometry(w, h, t), new THREE.Vector3(0, 0, -d / 2), new THREE.Vector3(0, 0.15, -1.4), new THREE.Euler(0.3, -0.1, 0));
  addPanel(new THREE.BoxGeometry(t, h, d), new THREE.Vector3(-w / 2, 0, 0), new THREE.Vector3(-1.75, 0.1, 0.1), new THREE.Euler(0, -0.4, 0.2));
  addPanel(new THREE.BoxGeometry(t, h, d), new THREE.Vector3(w / 2, 0, 0), new THREE.Vector3(1.75, -0.1, 0.1), new THREE.Euler(0, 0.4, -0.2));
  addPanel(new THREE.BoxGeometry(w, t, d), new THREE.Vector3(0, -h / 2, 0), new THREE.Vector3(0, -1.55, 0.2), new THREE.Euler(0.5, 0, 0));

  // Rope handles, attached to the front and back panels so they fly with them
  function handle() {
    const pts = [];
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI;
      pts.push(new THREE.Vector3(Math.cos(a) * 0.34, h / 2 - 0.12 + Math.sin(a) * 0.55, 0));
    }
    return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.032, 10, false), metalMat);
  }
  front.add(handle());
  back.add(handle());

  // JC logo on the front panel: src/images/jc-logo-bag.png (560 × 529), the light logo
  // with a soft shadow so it reads on both the pale and the deep sides of the bag.
  // The texture is loaded with the screenshots in section 5d.
  const LOGO_SRC = 'src/images/jc-logo-bag.png';
  const monoMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false });
  const monogram = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.0 * (529 / 560)), monoMat);
  monogram.position.set(0, -0.08, t / 2 + 0.004);
  monogram.visible = false; // shown once the logo has loaded
  front.add(monogram);

  // Inner glow, visible once the bag opens
  const glowMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color('#ff7ab6'), emissiveIntensity: 0, roughness: 0.4 });
  const glow = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 3), glowMat);
  spinner.add(glow);

  // Orbit rings
  const ringMat = new THREE.MeshStandardMaterial({ color: 0xe6e9f2, metalness: 1, roughness: 0.18, transparent: true });
  const ringA = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.03, 24, 200), ringMat);
  const ringB = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.016, 24, 200), ringMat);
  ringA.rotation.x = Math.PI / 2.3;
  ringB.rotation.set(Math.PI / 3, Math.PI / 5, 0);
  spinner.add(ringA, ringB);

  // 5b. The store page hidden inside the bag: header, hero, product cards, CTA, cart badge.
  //     Packed small inside the bag at rest, laid out as a layered page when exploded.
  function roundedBox(bw, bh, bd, r) {
    const s = new THREE.Shape();
    const x = -bw / 2, y = -bh / 2;
    s.moveTo(x + r, y);
    s.lineTo(x + bw - r, y);
    s.quadraticCurveTo(x + bw, y, x + bw, y + r);
    s.lineTo(x + bw, y + bh - r);
    s.quadraticCurveTo(x + bw, y + bh, x + bw - r, y + bh);
    s.lineTo(x + r, y + bh);
    s.quadraticCurveTo(x, y + bh, x, y + bh - r);
    s.lineTo(x, y + r);
    s.quadraticCurveTo(x, y, x + r, y);
    const g = new THREE.ExtrudeGeometry(s, { depth: bd, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2, curveSegments: 6 });
    g.translate(0, 0, -bd / 2);
    return g;
  }
  const blockMat = (hex, emissive = 0) => new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(hex), metalness: 0.05, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.15,
    emissive: new THREE.Color(hex), emissiveIntensity: emissive,
  });
  const matLight = blockMat('#eef1f8', 0.05);
  const matShade = blockMat('#c9cfdd', 0.02);
  const matViolet = blockMat('#8b93ff', 0.25);
  const matGreen = blockMat('#8fd14f', 0.6);
  const matPink = blockMat('#ff7ab6', 0.8);
  const matDark = blockMat('#2a2f40', 0);

  const blocks = [];
  function addBlock(mesh, exploded, rest) {
    mesh.userData = { exploded, rest };
    mesh.position.copy(rest);
    mesh.scale.setScalar(0.38);
    spinner.add(mesh);
    blocks.push(mesh);
    return mesh;
  }
  const PY = -0.12; // vertical centring of the exploded page
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  const header = addBlock(new THREE.Mesh(roundedBox(2.3, 0.2, 0.05, 0.05), matLight), V(0, 1.3 + PY, 0), V(0, 0.55, 0));
  for (let i = 0; i < 4; i++) {
    const link = new THREE.Mesh(roundedBox(0.22, 0.04, 0.02, 0.015), matDark);
    link.position.set(0.15 + i * 0.28, 0, 0.04);
    header.add(link);
  }
  const logoDot = new THREE.Mesh(roundedBox(0.3, 0.07, 0.02, 0.03), matGreen);
  logoDot.position.set(-0.85, 0, 0.04);
  header.add(logoDot);

  const hero = addBlock(new THREE.Mesh(roundedBox(2.3, 0.85, 0.06, 0.08), matViolet), V(0, 0.68 + PY, 0.28), V(0, 0.3, 0));
  [[0.95, 0.12, 0.2], [0.65, 0.06, 0.02]].forEach(([bw, bh, by], i) => {
    const bar = new THREE.Mesh(roundedBox(bw, bh, 0.02, bh / 2.2), matLight);
    bar.position.set(-1.15 + 0.2 + bw / 2, by, 0.05);
    hero.add(bar);
    if (i === 1) {
      const cta = new THREE.Mesh(roundedBox(0.42, 0.13, 0.03, 0.06), matGreen);
      cta.position.set(-1.15 + 0.2 + 0.21, -0.2, 0.05);
      hero.add(cta);
    }
  });

  for (let i = 0; i < 3; i++) {
    const card = addBlock(new THREE.Mesh(roundedBox(0.68, 0.86, 0.05, 0.06), matLight), V(-0.8 + i * 0.8, -0.3 + PY, 0.55 + i * 0.06), V(-0.35 + i * 0.35, 0.02, 0));
    const pic = new THREE.Mesh(roundedBox(0.56, 0.48, 0.02, 0.04), i === 1 ? matViolet : matShade);
    pic.position.set(0, 0.12, 0.04);
    card.add(pic);
    const price = new THREE.Mesh(roundedBox(0.3, 0.06, 0.02, 0.025), matDark);
    price.position.set(-0.1, -0.24, 0.04);
    card.add(price);
    const add = new THREE.Mesh(roundedBox(0.14, 0.09, 0.02, 0.04), matGreen);
    add.position.set(0.18, -0.24, 0.04);
    card.add(add);
  }

  addBlock(new THREE.Mesh(roundedBox(1.0, 0.22, 0.07, 0.1), matGreen), V(0, -1.0 + PY, 0.85), V(0, -0.35, 0));
  addBlock(new THREE.Mesh(new THREE.SphereGeometry(0.12, 24, 16), matPink), V(1.25, 1.42 + PY, 0.45), V(0.4, -0.55, 0));

  // 5c. Background stars (green / violet / white)
  const STAR_COUNT = isMobile() ? 800 : 1800;
  const starPos = new Float32Array(STAR_COUNT * 3);
  const starCol = new Float32Array(STAR_COUNT * 3);
  const palette = [new THREE.Color('#ffffff'), new THREE.Color('#aab4ff'), new THREE.Color('#b9e98a'), new THREE.Color('#ffb3d4')];
  for (let i = 0; i < STAR_COUNT; i++) {
    const radius = 7 + Math.random() * 16;
    const u = Math.random() * 2 - 1;
    const phi = Math.random() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    starPos[i * 3] = Math.cos(phi) * s * radius;
    starPos[i * 3 + 1] = u * radius;
    starPos[i * 3 + 2] = Math.sin(phi) * s * radius - 4;
    const c = palette[Math.random() < 0.6 ? 0 : 1 + Math.floor(Math.random() * 3)];
    starCol.set([c.r, c.g, c.b], i * 3);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
    size: 0.04, sizeAttenuation: true, vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false,
  }));
  scene.add(stars);

  // 5d. Project helix: one card per project, spiralling around the bag
  const HELIX = { perTurn: 8, radius: 3.25, dy: 0.5, cardW: 1.6, cardH: 1.6 * (1080 / 800) };
  const STEP_ANGLE = (Math.PI * 2) / HELIX.perTurn;

  function roundedMaskTexture(wpx, hpx, rpx, blur) {
    const c = document.createElement('canvas');
    c.width = wpx; c.height = hpx;
    const g = c.getContext('2d');
    g.fillStyle = '#000';
    g.fillRect(0, 0, wpx, hpx);
    const inset = blur ? blur * 1.6 : 0;
    if (blur) { g.shadowColor = '#fff'; g.shadowBlur = blur; }
    g.fillStyle = '#fff';
    g.beginPath();
    if (g.roundRect) g.roundRect(inset, inset, wpx - inset * 2, hpx - inset * 2, rpx);
    else g.rect(inset, inset, wpx - inset * 2, hpx - inset * 2);
    g.fill();
    const tex = new THREE.CanvasTexture(c);
    return tex;
  }
  const cardMask = roundedMaskTexture(256, 346, 16, 0);
  const glowMask = roundedMaskTexture(256, 330, 40, 26);

  const gallery = { root: new THREE.Group(), spin: new THREE.Group(), cards: [] };
  gallery.root.add(gallery.spin);
  gallery.root.visible = false;
  scene.add(gallery.root);

  const cardGeo = new THREE.PlaneGeometry(HELIX.cardW, HELIX.cardH);
  const glowGeo = new THREE.PlaneGeometry(HELIX.cardW * 1.32, HELIX.cardH * 1.24);
  const backMat = new THREE.MeshStandardMaterial({ color: 0x1c2233, metalness: 0.7, roughness: 0.35, alphaMap: cardMask, transparent: true, opacity: 0.6, side: THREE.BackSide });

  const loadingManager = new THREE.LoadingManager();
  const texLoader = new THREE.TextureLoader(loadingManager);
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  projects.forEach((p, i) => {
    const pivot = new THREE.Group();
    const a = i * STEP_ANGLE;
    pivot.position.set(Math.sin(a) * HELIX.radius, -i * HELIX.dy, Math.cos(a) * HELIX.radius);
    pivot.rotation.y = a;

    const holder = new THREE.Group(); // hover tilt happens here
    pivot.add(holder);

    const frontMat = new THREE.MeshBasicMaterial({ color: 0x1a1d27, alphaMap: cardMask, transparent: true, toneMapped: false });
    const face = new THREE.Mesh(cardGeo, frontMat);
    face.userData.index = i;
    const backFace = new THREE.Mesh(cardGeo, backMat);
    const glowPlane = new THREE.Mesh(glowGeo, new THREE.MeshBasicMaterial({
      color: new THREE.Color('#8fd14f'), alphaMap: glowMask, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    glowPlane.position.z = -0.02;
    holder.add(glowPlane, face, backFace);
    gallery.spin.add(pivot);

    gallery.cards.push({ pivot, holder, face, frontMat, glowPlane, tilt: { x: 0, y: 0 }, hover: 0 });
  });

  function applyCardTexture(card, tex) {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    card.frontMat.map = tex;
    card.frontMat.color.set(0xffffff);
    card.frontMat.needsUpdate = true;
  }

  // Last resort if a screenshot can't be loaded: a card with the project's name
  function nameCardTexture(p, i) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 692;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 512, 692);
    grad.addColorStop(0, '#1d2333');
    grad.addColorStop(1, i % 2 ? '#2a2f66' : '#24401a');
    g.fillStyle = grad;
    g.fillRect(0, 0, 512, 692);
    g.fillStyle = '#8fd14f';
    g.font = '500 26px "JetBrains Mono", Consolas, monospace';
    g.fillText(String(i + 1).padStart(2, '0') + ' / ' + String(N).padStart(2, '0'), 40, 70);
    g.fillStyle = '#ffffff';
    g.font = '700 56px "Space Grotesk", "Segoe UI", Arial, sans-serif';
    const words = p.name.split(' ');
    let line = '', y = 560;
    const lines = [];
    words.forEach((word) => {
      const test = line ? line + ' ' + word : word;
      if (g.measureText(test).width > 430 && line) { lines.push(line); line = word; } else line = test;
    });
    lines.push(line);
    y -= (lines.length - 1) * 62;
    lines.forEach((l) => { g.fillText(l, 40, y); y += 62; });
    return new THREE.CanvasTexture(c);
  }

  // Browsers refuse to give WebGL images loaded from file://, so when the page is
  // opened straight from disk the screenshots come from an embedded copy instead
  // (src/js/project-thumbs.js, built by tools/build-thumbs.js). Online it's never loaded.
  function loadEmbeddedThumbs() {
    if (location.protocol !== 'file:') return Promise.resolve({});
    return new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = 'src/js/project-thumbs.js';
      s.onload = () => resolve(window.PROJECT_THUMBS || {});
      s.onerror = () => resolve({});
      document.head.appendChild(s);
    });
  }

  loadEmbeddedThumbs().then((embedded) => {
    texLoader.load(embedded[LOGO_SRC] || LOGO_SRC, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = maxAniso;
      monoMat.map = tex;
      monoMat.needsUpdate = true;
      monogram.visible = true;
    }, undefined, () => console.warn('[portfolio] Could not load the logo: ' + LOGO_SRC));

    projects.forEach((p, i) => {
      const card = gallery.cards[i];
      const path = isMobile() ? p.mob : p.image;
      const src = embedded[path] || embedded[p.image] || path;
      texLoader.load(src, (tex) => applyCardTexture(card, tex), undefined, () => {
        console.warn('[portfolio] Could not load screenshot for ' + p.name + ': ' + path);
        applyCardTexture(card, nameCardTexture(p, i));
      });
    });
  });

  const galleryX = () => (isMobile() ? 0 : window.innerWidth < 1100 ? 1.45 : 1.7);
  const galleryY = () => (isMobile() ? 1.05 : 0);

  /* ------------------------------------------------------------------------
     6. Scroll timeline
        Timeline units = viewport heights. Every panel is 1 unit, except #work,
        which is 1 + one STEP per extra project + a short hold at the end.
     ------------------------------------------------------------------------ */
  const WORK_STEP = 0.55;
  const WORK_HOLD = 0.4;
  const workEl = $('#work');
  const workUnits = 1 + Math.max(N - 1, 1) * WORK_STEP + WORK_HOLD;
  workEl.style.height = workUnits * 100 + 'vh';

  const T = { about: 0, craft: 1, process: 2, workIn: 3, work: 4, contact: 3 + workUnits };
  const galleryDur = workUnits - 1 - WORK_HOLD;

  const S = {
    explode: 0,      // 0 = bag closed, 1 = fully exploded page
    glow: 0,
    ringScale: 1,
    ringOpacity: 1,
    bagScale: 1,
    bagOpacity: 1,
    galleryIn: 0,    // 0 = helix hidden, 1 = helix shown
    gallery: 0,      // which project is at the front (fractional)
    starSpin: 0,
    cam: { x: 0, y: 0, z: 12 },
  };

  const sideX = () => (isMobile() ? 0 : window.innerWidth < 1100 ? 1.5 : 1.9);
  const midY = () => (isMobile() ? 1.7 : 0);
  const rgb = (hex) => { const c = new THREE.Color(hex); return { r: c.r, g: c.g, b: c.b }; };

  const tl = gsap.timeline({
    defaults: { ease: 'power2.inOut', duration: 1 },
    scrollTrigger: {
      trigger: '.story',
      start: 'top top',
      end: 'bottom bottom',
      scrub: reduceMotion ? true : 1.1,
      invalidateOnRefresh: true,
    },
  });

  // intro → about: move right, full turn, camera in
  tl.to(rig.position, { x: () => sideX(), y: () => midY() }, T.about)
    .to(spinner.rotation, { y: Math.PI * 2 - 0.5, x: 0.25 }, T.about)
    .to(S.cam, { z: () => (isMobile() ? 11 : 8.5) }, T.about)

  // about → craft: move left, camera closer, tilt toward the viewer, turn violet
    .to(rig.position, { x: () => -sideX() * 0.85, y: () => midY() }, T.craft)
    .to(spinner.rotation, { y: Math.PI * 2.7, x: -0.45, z: 0.35 }, T.craft)
    .to(S.cam, { z: () => (isMobile() ? 11 : 7.9), y: 0.3 }, T.craft)
    .to(bagMat.color, rgb('#5d66e6'), T.craft)

  // craft → process: explode into the store page, three-quarter view
    .to(rig.position, { x: () => sideX() * 0.9, y: () => (isMobile() ? 1.35 : 0) }, T.process)
    .to(S, { explode: 1, glow: 3, ringScale: 1.6, ringOpacity: 0.18, bagOpacity: 0.2 }, T.process)
    .to(spinner.rotation, { y: Math.PI * 4 - 0.55, x: 0.12, z: 0 }, T.process)
    .to(S.cam, { z: () => (isMobile() ? 16 : 9.5), y: 0 }, T.process)
    .to(bagMat.color, rgb('#3b2f6e'), T.process)

  // process → work: the bag shrinks into the centre of the project helix
    .to(rig.position, { x: () => galleryX(), y: () => galleryY(), z: -HELIX.radius }, T.workIn)
    .to(S, { explode: 0.25, glow: 1.6, bagScale: 0.55, bagOpacity: 1, ringScale: 1, ringOpacity: 1, galleryIn: 1 }, T.workIn)
    .to(spinner.rotation, { y: Math.PI * 6, x: 0, z: 0 }, T.workIn)
    .to(S.cam, { z: () => (isMobile() ? 8.6 : 5.7), y: 0 }, T.workIn)
    .to(bagMat.color, rgb('#3f9b1f'), T.workIn)

  // work: scroll through the projects
    .to(S, { gallery: N - 1, ease: 'none', duration: galleryDur }, T.work)
    .to(spinner.rotation, { y: Math.PI * 10, ease: 'none', duration: galleryDur }, T.work)

  // work → contact: helix spins away, bag comes back together above the CTA
    .to(rig.position, { x: 0, y: () => contactY(), z: 0 }, T.contact)
    .to(S, { explode: 0, glow: 0.5, bagScale: 0.9, galleryIn: 0 }, T.contact)
    .to(spinner.rotation, { y: Math.PI * 12, x: 0, z: 0 }, T.contact)
    .to(S.cam, { z: () => (isMobile() ? 13 : 13.5), y: 0 }, T.contact)
    .to(S, { starSpin: 1, ease: 'none', duration: T.contact + 1 }, 0);

  // Scroll position at which a timeline time is reached (for nav buttons)
  function scrollForTime(time) {
    const st = tl.scrollTrigger;
    return st.start + (time / tl.duration()) * (st.end - st.start);
  }
  function scrollToProject(i) {
    const idx = clamp(i, 0, N - 1);
    scrollToY(scrollForTime(T.work + (idx / Math.max(N - 1, 1)) * galleryDur) + 2, 1.4);
  }

  /* ------------------------------------------------------------------------
     7. DOM animations: panel reveals, headings, stats, progress, nav
     ------------------------------------------------------------------------ */
  const panels = $$('.story > .panel');
  panels.forEach((panel, i) => {
    const content = $('.content', panel);
    const isFirst = i === 0;
    const isLast = i === panels.length - 1;

    if (!isFirst) {
      gsap.fromTo(content, { autoAlpha: 0, y: 60 }, {
        autoAlpha: 1, y: 0, ease: 'power2.out',
        scrollTrigger: { trigger: panel, start: 'top 80%', end: 'top 35%', scrub: true },
      });
      const words = $$('h2 .wi', panel);
      if (words.length && !reduceMotion) {
        gsap.fromTo(words, { yPercent: 110 }, {
          yPercent: 0, duration: 1, ease: 'expo.out', stagger: 0.05,
          scrollTrigger: { trigger: panel, start: 'top 60%', toggleActions: 'play none none reverse' },
        });
      }
    }
    if (!isLast) {
      const isWork = panel.id === 'work';
      gsap.fromTo(content, { autoAlpha: 1, y: 0 }, {
        autoAlpha: 0, y: -60, ease: 'power2.in', immediateRender: false,
        scrollTrigger: { trigger: panel, start: isWork ? 'bottom 98%' : 'bottom 60%', end: isWork ? 'bottom 72%' : 'bottom 20%', scrub: true },
      });
    }

    ScrollTrigger.create({
      trigger: panel,
      start: 'top center',
      end: 'bottom center',
      onToggle: (self) => {
        if (!self.isActive) return;
        $$('.nav__steps a').forEach((a) => a.classList.toggle('is-active', Number(a.dataset.step) === i));
      },
    });
  });

  // Count-up numbers in the craft panel
  $$('[data-countup]').forEach((el) => {
    const target = Number(el.dataset.countup) || 0;
    const obj = { v: 0 };
    ScrollTrigger.create({
      trigger: '#craft',
      start: 'top 55%',
      once: true,
      onEnter: () => gsap.to(obj, {
        v: target, duration: reduceMotion ? 0 : 1.6, ease: 'power3.out',
        onUpdate: () => (el.textContent = Math.round(obj.v)),
      }),
    });
  });

  gsap.to('.progress__bar', {
    scaleX: 1, ease: 'none',
    scrollTrigger: { trigger: document.body, start: 'top top', end: 'bottom bottom', scrub: true },
  });
  gsap.to('.scroll-hint, .hero-meta', {
    autoAlpha: 0,
    scrollTrigger: { trigger: '#intro', start: 'top top', end: '+=220', scrub: true },
  });

  /* ------------------------------------------------------------------------
     8. Work overlay, card picking, pointer + cursor
     ------------------------------------------------------------------------ */
  const ui = {
    index: $('[data-work-index]'),
    name: $('[data-work-name]'),
    tags: $('[data-work-tags]'),
    summary: $('[data-work-summary]'),
    visit: $('[data-work-visit]'),
    item: $('.work-info__item'),
    prev: $('[data-work-prev]'),
    next: $('[data-work-next]'),
  };
  let active = -1;

  function fillWork(i) {
    const p = projects[i];
    ui.index.textContent = String(i + 1).padStart(2, '0');
    ui.name.textContent = p.name;
    ui.tags.innerHTML = p.tagsHTML;
    ui.summary.textContent = p.summary;
    ui.visit.href = p.url;
    ui.visit.setAttribute('aria-label', 'Visit the ' + p.name + ' website (opens in a new tab)');
    ui.prev.disabled = i === 0;
    ui.next.disabled = i === N - 1;
  }
  function setActive(i) {
    if (i === active) return;
    const first = active === -1;
    const dir = i > active ? 1 : -1;
    active = i;
    if (first || reduceMotion) { fillWork(i); return; }
    gsap.killTweensOf(ui.item);
    gsap.to(ui.item, {
      autoAlpha: 0, y: -14 * dir, duration: 0.18, ease: 'power2.in',
      onComplete: () => {
        fillWork(active);
        gsap.fromTo(ui.item, { autoAlpha: 0, y: 14 * dir }, { autoAlpha: 1, y: 0, duration: 0.45, ease: 'expo.out' });
      },
    });
  }
  setActive(0);

  $('[data-work-open]').addEventListener('click', () => modal.open(active));
  ui.prev.addEventListener('click', () => scrollToProject(active - 1));
  ui.next.addEventListener('click', () => scrollToProject(active + 1));
  document.addEventListener('keydown', (e) => {
    if (modal.isOpen() || S.galleryIn < 0.95 || /input|textarea/i.test(e.target.tagName)) return;
    if (e.key === 'ArrowRight') scrollToProject(active + 1);
    if (e.key === 'ArrowLeft') scrollToProject(active - 1);
  });

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const faces = gallery.cards.map((c) => c.face);
  function pick(clientX, clientY) {
    if (S.galleryIn < 0.9 || !gallery.root.visible) return -1;
    ndc.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects(faces, false)[0];
    if (!hit) return -1;
    // Only cards facing the camera
    const n = new THREE.Vector3(0, 0, 1).transformDirection(hit.object.matrixWorld);
    return n.dot(raycaster.ray.direction) < 0 ? hit.object.userData.index : -1;
  }

  let hovered = -1;
  window.addEventListener('click', (e) => {
    if (modal.isOpen() || e.target.closest('a, button, .content, .nav, .project-modal')) return;
    const i = pick(e.clientX, e.clientY);
    if (i < 0) return;
    if (i === active) modal.open(i);
    else scrollToProject(i);
  });

  // Pointer parallax + custom cursor
  const pointer = { x: 0, y: 0, cx: window.innerWidth / 2, cy: window.innerHeight / 2 };
  const pointerSmoothed = { x: 0, y: 0 };
  const scrim = $('.scrim');
  const cursor = $('.cursor');
  const cursorRing = $('.cursor__ring');
  const cursorDot = $('.cursor__dot');
  const cursorLabel = $('.cursor__label');
  const ring = { x: pointer.cx, y: pointer.cy };
  const useCursor = finePointer && !reduceMotion;

  if (finePointer && !reduceMotion) {
    window.addEventListener('pointermove', (e) => {
      pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
      pointer.cx = e.clientX;
      pointer.cy = e.clientY;
    }, { passive: true });
  }
  if (useCursor) {
    html.classList.add('has-cursor');
    document.addEventListener('pointerover', (e) => {
      cursor.classList.toggle('is-hover', !!e.target.closest('a, button, [role="button"]'));
    });
    document.addEventListener('pointerleave', () => (cursor.style.opacity = 0));
    document.addEventListener('pointerenter', () => (cursor.style.opacity = 1));
  }

  /* ------------------------------------------------------------------------
     9. Render loop
     ------------------------------------------------------------------------ */
  const startTime = performance.now();
  const idle = reduceMotion ? 0 : 1;
  const intro = { s: reduceMotion ? 1 : 0.001, spin: 0 };
  const tmpV = new THREE.Vector3();
  const tmpQ = new THREE.Quaternion();
  const tmpE = new THREE.Euler();
  const smooth = (x) => x * x * (3 - 2 * x);
  let frame = 0;

  function renderFrame(time) {
    const ex = S.explode;
    const exE = smooth(clamp(ex, 0, 1));

    // Bag panels: rest ↔ exploded, with a little rotation
    for (const p of bagParts) {
      const u = p.userData;
      p.position.lerpVectors(u.rest, u.exploded, exE);
      p.rotation.set(u.rot.x * exE, u.rot.y * exE, u.rot.z * exE);
    }
    bagMat.opacity = S.bagOpacity;
    bagMat.depthWrite = S.bagOpacity > 0.95;

    // Page blocks: packed in the bag ↔ laid out as a page, floating gently
    blocks.forEach((b, i) => {
      const u = b.userData;
      b.position.lerpVectors(u.rest, u.exploded, exE);
      b.position.y += Math.sin(time * 1.2 + i) * 0.03 * exE * idle;
      b.scale.setScalar(0.38 + 0.62 * exE);
      b.rotation.x = Math.sin(time * 0.8 + i * 1.3) * 0.05 * exE * idle;
      b.visible = exE > 0.02;
    });

    glowMat.emissiveIntensity = S.glow;
    glow.visible = S.glow > 0.05;
    ringA.scale.setScalar(S.ringScale);
    ringB.scale.setScalar(S.ringScale * 1.06);
    ringMat.opacity = S.ringOpacity;
    ringMat.depthWrite = S.ringOpacity > 0.95;
    ringA.rotation.z = time * 0.25 * idle;
    ringB.rotation.z = -time * 0.18 * idle;
    spinner.position.y = Math.sin(time * 0.8) * 0.08 * idle;
    monoMat.opacity = 1 - exE;

    rig.scale.setScalar(S.bagScale * intro.s);

    stars.rotation.y = time * 0.015 * idle + S.starSpin * 1.4;
    stars.rotation.x = S.starSpin * 0.35;

    // Pointer parallax
    pointerSmoothed.x += (pointer.x - pointerSmoothed.x) * 0.05;
    pointerSmoothed.y += (pointer.y - pointerSmoothed.y) * 0.05;
    rig.rotation.y = pointerSmoothed.x * 0.3 + intro.spin;
    rig.rotation.x = pointerSmoothed.y * 0.15;

    // Project helix
    const gin = S.galleryIn;
    gallery.root.visible = gin > 0.002;
    if (!gallery.root.visible) hovered = -1;
    const scrimOpacity = gin.toFixed(3);
    if (scrim && scrim.style.opacity !== scrimOpacity) scrim.style.opacity = scrimOpacity;
    if (gallery.root.visible) {
      const ginE = 1 - Math.pow(1 - gin, 3);
      const v = clamp(S.gallery, 0, N - 1);
      const base = Math.floor(v);
      const frac = v - base;
      const ge = base + smooth(clamp((frac - 0.18) / 0.64, 0, 1)); // dwell on each project
      setActive(clamp(Math.round(v), 0, N - 1));

      gallery.root.position.set(galleryX(), galleryY(), -HELIX.radius);
      gallery.root.scale.setScalar(0.001 + ginE * 0.999);
      gallery.spin.rotation.y = -ge * STEP_ANGLE + (1 - ginE) * 2.4;
      gallery.spin.position.y = ge * HELIX.dy - (1 - ginE) * 2.5;

      // Hover only on desktop, and only once the helix is in place
      hovered = useCursor && gin > 0.95 ? pick(pointer.cx, pointer.cy) : -1;

      gallery.cards.forEach((c, i) => {
        const rel = i - ge;
        const focus = clamp(1 - Math.abs(rel) * 0.85, 0, 1);
        const shade = 0.16 + 0.84 * smooth(focus);
        c.frontMat.color.setScalar(c.frontMat.map ? shade : shade * 0.12);
        c.frontMat.opacity = gin;
        c.hover += ((i === hovered ? 1 : 0) - c.hover) * 0.12;
        c.glowPlane.material.opacity = (0.55 * smooth(focus) + 0.45 * c.hover) * gin;

        // Tilt the hovered card toward the pointer, float the front card slightly
        const tx = i === hovered ? -pointerSmoothed.y * 0.18 : 0;
        const ty = i === hovered ? pointerSmoothed.x * 0.22 : 0;
        c.tilt.x += (tx - c.tilt.x) * 0.1;
        c.tilt.y += (ty - c.tilt.y) * 0.1;
        c.holder.rotation.set(c.tilt.x, c.tilt.y, 0);
        c.holder.position.z = 0.25 * smooth(focus) + 0.15 * c.hover;
        c.holder.position.y = Math.sin(time * 0.9 + i) * 0.04 * idle;
      });
    }

    // Cursor
    if (useCursor) {
      ring.x += (pointer.cx - ring.x) * 0.18;
      ring.y += (pointer.cy - ring.y) * 0.18;
      cursorDot.style.transform = `translate3d(${pointer.cx}px, ${pointer.cy}px, 0)`;
      cursorRing.style.transform = `translate3d(${ring.x}px, ${ring.y}px, 0)`;
      const view = hovered >= 0;
      if (cursor.classList.contains('is-view') !== view) {
        cursor.classList.toggle('is-view', view);
        cursorLabel.textContent = view ? (hovered === active ? 'Open' : 'Go') : '';
      }
    }

    // Camera: timeline position + a little pointer drift
    camera.position.set(S.cam.x + pointerSmoothed.x * 0.25, S.cam.y - pointerSmoothed.y * 0.15, S.cam.z);
    camera.lookAt(0, S.cam.y * 0.5, 0);

    renderer.render(scene, camera);
    frame++;
  }

  let running = true;
  renderer.setAnimationLoop(() => {
    if (running) renderFrame((performance.now() - startTime) / 1000);
  });
  document.addEventListener('visibilitychange', () => (running = !document.hidden));

  let resizeRaf = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(pixelRatio());
      renderer.setSize(window.innerWidth, window.innerHeight);
      ScrollTrigger.refresh();
    });
  });

  /* ------------------------------------------------------------------------
     10. Loader and intro
         Waits for the project screenshots (max ~4s), then plays the intro.
     ------------------------------------------------------------------------ */
  const loaderEl = $('.loader');
  const countEl = $('[data-loader-count]');
  const barEl = $('.loader__bar span');
  const load = { target: 0, shown: 0, done: false };
  const loadStart = performance.now();

  loadingManager.onProgress = (_url, loaded, total) => (load.target = loaded / total);
  loadingManager.onLoad = () => (load.target = 1);
  setTimeout(() => (load.target = 1), 4000); // never wait forever on slow networks

  gsap.ticker.add(function loaderTick() {
    // Early on, creep forward so the counter never looks stuck
    const minProgress = Math.min(0.9, (performance.now() - loadStart) / 2500);
    const target = Math.max(load.target, minProgress * 0.6);
    load.shown += (target - load.shown) * 0.08;
    if (load.target >= 1 && load.shown > 0.985) load.shown = 1;
    countEl.textContent = Math.round(load.shown * 100);
    barEl.style.transform = `scaleX(${load.shown})`;
    if (load.shown === 1 && performance.now() - loadStart > 1100 && !load.done) {
      load.done = true;
      gsap.ticker.remove(loaderTick);
      playIntro();
    }
  });

  function playIntro() {
    const heroWords = $$('#intro .wi');
    const heroBits = $$('#intro .eyebrow, #intro .lede, .hero-meta, .scroll-hint, .nav');
    const finish = () => {
      html.classList.remove('is-loading');
      if (lenis) lenis.start();
      ScrollTrigger.refresh();
    };

    if (reduceMotion) {
      loaderEl.style.display = 'none';
      finish();
      return;
    }

    gsap.set(heroWords, { yPercent: 115 });
    gsap.set(heroBits, { autoAlpha: 0, y: 18 });

    gsap.timeline({ onComplete: finish })
      .to(loaderEl, { clipPath: 'inset(0 0 100% 0)', duration: 1.1, ease: 'expo.inOut' }, 0)
      .set(loaderEl, { display: 'none' })
      .to(intro, { s: 1, duration: 2.2, ease: 'elastic.out(1, 0.6)' }, 0.45)
      .fromTo(intro, { spin: -Math.PI * 1.25 }, { spin: 0, duration: 2.4, ease: 'expo.out' }, 0.45)
      .to(heroWords, { yPercent: 0, duration: 1.3, ease: 'expo.out', stagger: 0.09 }, 0.6)
      .to(heroBits, { autoAlpha: 1, y: 0, duration: 0.9, ease: 'power3.out', stagger: 0.08 }, 0.95);
  }

  renderFrame(0);

  // Console debugging: __portfolio.tl.progress(0.5)
  window.__portfolio = { scene, camera, renderer, tl, S, T, scrollToProject };
})();
