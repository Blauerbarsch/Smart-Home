// Kleine Effekte: animierter Wetterhintergrund für Kacheln (Regen, Schnee, Sterne, Sonne, Wolken).
// Läuft nur, solange die Kachel sichtbar ist, und gar nicht bei „Bewegung reduzieren“.

const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Art des Effekts aus dem Bright-Sky-Symbol */
export function fxKind(icon = '') {
  if (/thunder/.test(icon)) return 'storm';
  if (/snow|sleet|hail/.test(icon)) return 'snow';
  if (/rain/.test(icon)) return 'rain';
  if (/fog/.test(icon)) return 'fog';
  if (/clear-night|partly-cloudy-night/.test(icon)) return 'night';
  if (/clear-day/.test(icon)) return 'sun';
  if (/cloud|wind/.test(icon)) return 'clouds';
  return 'clouds';
}

export function weatherFx(host, icon) {
  host.querySelector(':scope > canvas.wx-fx')?.remove();
  const kind = fxKind(icon);
  const cv = document.createElement('canvas');
  cv.className = 'wx-fx fx-' + kind;
  host.prepend(cv);
  if (reduce()) return;
  const ctx = cv.getContext('2d');
  let W = 0, H = 0, raf = 0, visible = true, t0 = performance.now(), parts = [];
  const dpr = Math.min(2, devicePixelRatio || 1);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const resize = () => {
    W = cv.clientWidth; H = cv.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round((W * H) / ({ rain: 900, storm: 700, snow: 1600, night: 2600, clouds: 30000, fog: 26000, sun: 1e9 }[kind] || 1e9));
    parts = Array.from({ length: Math.min(n, 260) }, () => ({ x: rnd(0, W), y: rnd(0, H), s: rnd(0.4, 1), p: rnd(0, 6.28) }));
  };
  const frame = (now) => {
    raf = 0;
    if (!cv.isConnected) return;
    const dt = Math.min(50, now - t0) / 16.7; t0 = now;
    ctx.clearRect(0, 0, W, H);
    if (kind === 'rain' || kind === 'storm') {
      ctx.strokeStyle = 'rgba(140, 200, 255, 0.35)'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (const q of parts) {
        q.y += 9 * q.s * dt; q.x -= 1.6 * q.s * dt;
        if (q.y > H) { q.y = -10; q.x = rnd(0, W + 40); }
        ctx.moveTo(q.x, q.y); ctx.lineTo(q.x + 2.2 * q.s, q.y - 11 * q.s);
      }
      ctx.stroke();
      if (kind === 'storm' && Math.random() < 0.004 * dt) { ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(0, 0, W, H); }
    } else if (kind === 'snow') {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      for (const q of parts) {
        q.y += 0.7 * q.s * dt; q.p += 0.02 * dt; q.x += Math.sin(q.p) * 0.4;
        if (q.y > H + 4) { q.y = -4; q.x = rnd(0, W); }
        ctx.beginPath(); ctx.arc(q.x, q.y, 1.6 * q.s, 0, 6.29); ctx.fill();
      }
    } else if (kind === 'night') {
      for (const q of parts) {
        q.p += 0.03 * dt;
        ctx.fillStyle = `rgba(255, 255, 255, ${0.15 + 0.35 * (0.5 + 0.5 * Math.sin(q.p)) * q.s})`;
        ctx.fillRect(q.x, q.y * 0.7, 1.4 * q.s, 1.4 * q.s);
      }
    } else if (kind === 'sun') {
      const g = ctx.createRadialGradient(W * 0.85, H * 0.1, 0, W * 0.85, H * 0.1, Math.max(W, H) * 0.7);
      const pulse = 0.16 + 0.04 * Math.sin(now / 1400);
      g.addColorStop(0, `rgba(255, 200, 90, ${pulse})`); g.addColorStop(1, 'rgba(255, 200, 90, 0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    } else {
      // Wolken / Nebel: weiche, langsam ziehende Flecken
      for (const q of parts) {
        q.x += 0.15 * q.s * dt; if (q.x - 120 > W) q.x = -120;
        const r = (kind === 'fog' ? 110 : 80) * q.s;
        const g = ctx.createRadialGradient(q.x, q.y * 0.6, 0, q.x, q.y * 0.6, r);
        g.addColorStop(0, `rgba(200, 215, 230, ${kind === 'fog' ? 0.1 : 0.07})`); g.addColorStop(1, 'rgba(200, 215, 230, 0)');
        ctx.fillStyle = g; ctx.fillRect(q.x - r, q.y * 0.6 - r, r * 2, r * 2);
      }
    }
    if (visible) raf = requestAnimationFrame(frame);
  };
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting && !document.hidden; if (visible && !raf) { t0 = performance.now(); raf = requestAnimationFrame(frame); } });
  io.observe(cv);
  new ResizeObserver(resize).observe(cv);
  resize();
  raf = requestAnimationFrame(frame);
}
