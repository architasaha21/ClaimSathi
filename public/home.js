'use strict';

// 1. Live Gnani connection badge from /api/health
fetch('/api/health').then((r) => r.json()).then((h) => {
  const dot = document.getElementById('gnaniDot');
  const txt = document.getElementById('gnaniText');
  if (!dot || !txt) return;
  if (h.hasKey) {
    dot.classList.add('ok');
    txt.textContent = `Gnani Live · ${h.voice || 'Shivani'}`;
  } else {
    txt.textContent = 'Gnani Setup Ready';
  }
}).catch(() => {
  const txt = document.getElementById('gnaniText');
  if (txt) txt.textContent = 'Preview Ready';
});

// 2. Scroll progress bar + active navbar link spy
const scrollBar = document.getElementById('scrollBar');
const navAnchors = [...document.querySelectorAll('#navLinks a')];
const sections = navAnchors.map((a) => document.querySelector(a.getAttribute('href'))).filter(Boolean);

function onScroll() {
  const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  const pct = Math.min(100, Math.max(0, (window.scrollY / max) * 100));
  if (scrollBar) scrollBar.style.width = pct.toFixed(2) + '%';

  let current = sections[0]?.id;
  for (const sec of sections) {
    if (sec.getBoundingClientRect().top <= 180) current = sec.id;
  }
  navAnchors.forEach((a) => a.classList.toggle('active', a.getAttribute('href') === '#' + current));
}
window.addEventListener('scroll', onScroll, { passive: true });
onScroll();

// 3. Scroll-driven float + zoom-in reveals
const zoomEls = [...document.querySelectorAll('[data-zoom]')];
if ('IntersectionObserver' in window) {
  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('in-view');
      }
    });
  }, { threshold: 0.14, rootMargin: '0px 0px -40px 0px' });
  zoomEls.forEach((el, i) => {
    el.style.transitionDelay = `${(i % 3) * 70}ms`;
    io.observe(el);
  });
} else {
  zoomEls.forEach((el) => el.classList.add('in-view'));
}

// 4. 3D mouse tilt on hero preview card
const tiltCard = document.getElementById('tiltCard');
if (tiltCard && window.matchMedia('(pointer:fine)').matches) {
  tiltCard.addEventListener('mousemove', (e) => {
    const r = tiltCard.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    tiltCard.style.transform = `rotateY(${(x * 10).toFixed(2)}deg) rotateX(${(-y * 10).toFixed(2)}deg)`;
  });
  tiltCard.addEventListener('mouseleave', () => {
    tiltCard.style.transform = 'rotateY(0deg) rotateX(0deg)';
  });
}

// 5. Three.js 3D Acoustic Mesh Hero Backdrop (with seamless 2D Canvas fallback if offline)
async function initHeroVisual() {
  const canvas = document.getElementById('hero3d');
  if (!canvas) return;
  let mouseX = 0, mouseY = 0;
  window.addEventListener('mousemove', (e) => {
    mouseX = (e.clientX / window.innerWidth - 0.5) * 2;
    mouseY = (e.clientY / window.innerHeight - 0.5) * 2;
  }, { passive: true });

  try {
    const THREE = await import('https://unpkg.com/three@0.170.0/build/three.module.js');
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, canvas.clientWidth / Math.max(1, canvas.clientHeight), 0.1, 100);
    camera.position.z = 5.4;

    const group = new THREE.Group();
    group.position.x = 1.45;
    scene.add(group);

    // Wireframe acoustic core
    const geo = new THREE.IcosahedronGeometry(1.75, 3);
    const basePos = geo.attributes.position.array.slice();
    const mat = new THREE.MeshBasicMaterial({ color: 0xffb020, wireframe: true, transparent: true, opacity: 0.22 });
    const mesh = new THREE.Mesh(geo, mat);
    group.add(mesh);

    // Outer orbital ring
    const ringGeo = new THREE.TorusGeometry(2.35, 0.015, 12, 96);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x58a6ff, transparent: true, opacity: 0.3 });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = 1.1;
    group.add(ring);

    // Particle halo
    const count = 260;
    const pPos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const phi = Math.acos(2 * Math.random() - 1);
      const theta = Math.random() * Math.PI * 2;
      const r = 2.1 + Math.random() * 1.4;
      pPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pPos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      pPos[i * 3 + 2] = r * Math.cos(phi);
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    const pMat = new THREE.PointsMaterial({ color: 0x2fe09a, size: 0.035, transparent: true, opacity: 0.65 });
    group.add(new THREE.Points(pGeo, pMat));

    const onResize = () => {
      const w = canvas.clientWidth, h = Math.max(1, canvas.clientHeight);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    window.addEventListener('resize', onResize);

    const clock = new THREE.Clock();
    function tick() {
      const t = clock.getElapsedTime();
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const ix = i * 3;
        const bx = basePos[ix], by = basePos[ix + 1], bz = basePos[ix + 2];
        const wave = 1 + 0.06 * Math.sin(t * 2.1 + bx * 2.2 + by * 1.8);
        pos.array[ix] = bx * wave;
        pos.array[ix + 1] = by * wave;
        pos.array[ix + 2] = bz * wave;
      }
      pos.needsUpdate = true;

      group.rotation.y = t * 0.16 + mouseX * 0.25;
      group.rotation.x = Math.sin(t * 0.25) * 0.14 - mouseY * 0.18;
      ring.rotation.z = t * 0.12;
      renderer.render(scene, camera);
      requestAnimationFrame(tick);
    }
    tick();
  } catch {
    // Graceful 2D Canvas acoustic particle fallback
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const resize = () => { canvas.width = canvas.clientWidth; canvas.height = canvas.clientHeight; };
    resize();
    window.addEventListener('resize', resize);
    const pts = Array.from({ length: 48 }, (_, i) => ({ a: (i / 48) * Math.PI * 2, r: 120 + (i % 4) * 42 }));
    function draw2d(now) {
      const t = now * 0.001;
      const w = canvas.width, h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      const cx = w * 0.72 + mouseX * 18, cy = h * 0.5 + mouseY * 14;
      pts.forEach((p, idx) => {
        const ang = p.a + t * 0.18;
        const rad = p.r + Math.sin(t * 2 + idx) * 14;
        const x = cx + Math.cos(ang) * rad;
        const y = cy + Math.sin(ang) * rad;
        ctx.fillStyle = idx % 3 === 0 ? 'rgba(255,176,32,0.38)' : 'rgba(88,166,255,0.28)';
        ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.fill();
      });
      requestAnimationFrame(draw2d);
    }
    requestAnimationFrame(draw2d);
  }
}

initHeroVisual();
