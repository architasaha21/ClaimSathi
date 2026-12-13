'use strict';

// Live Gnani connection status from /api/health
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

// Scroll progress bar & active nav link
const scrollBar = document.getElementById('scrollBar');
const navAnchors = [...document.querySelectorAll('#navLinks a')];
const sections = navAnchors.map((a) => document.querySelector(a.getAttribute('href'))).filter(Boolean);

function onScroll() {
  const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  const pct = Math.min(100, Math.max(0, (window.scrollY / max) * 100));
  if (scrollBar) scrollBar.style.width = pct.toFixed(2) + '%';

  let current = '';
  for (const sec of sections) {
    if (sec.getBoundingClientRect().top <= 200) current = sec.id;
  }
  navAnchors.forEach((a) => a.classList.toggle('active', current && a.getAttribute('href') === '#' + current));
}
window.addEventListener('scroll', onScroll, { passive: true });
onScroll();

// Scroll-triggered float & zoom-in animations
const zoomEls = [...document.querySelectorAll('[data-zoom]')];
if ('IntersectionObserver' in window) {
  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) entry.target.classList.add('in-view');
    });
  }, { threshold: 0.14, rootMargin: '0px 0px -30px 0px' });
  zoomEls.forEach((el, i) => {
    el.style.transitionDelay = `${(i % 3) * 65}ms`;
    io.observe(el);
  });
} else {
  zoomEls.forEach((el) => el.classList.add('in-view'));
}
