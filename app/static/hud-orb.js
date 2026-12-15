export function createHudOrb(canvas) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return { setState() {}, setLevel() {} };

  let currentState = "idle";
  let audioLevel = 0;

  const stars = Array.from({ length: 260 }, () => ({
    angle: Math.random() * Math.PI * 2,
    radius: 0.4 + Math.random() * 1.9,
    yFactor: (Math.random() - 0.5) * 1.35,
    speed: (0.08 + Math.random() * 0.35) * (Math.random() < 0.5 ? 1 : -1),
    size: 0.45 + Math.random() * 1.6,
    alpha: 0.12 + Math.random() * 0.75,
  }));

  const orbits = [
    { tiltZ: -0.26, rx: 2.15, ry: 0.46, speed: 0.38, width: 1.15 },
    { tiltZ: 0.34, rx: 2.38, ry: 0.42, speed: -0.28, width: 0.9 },
    { tiltZ: 0.12, rx: 1.78, ry: 0.34, speed: 0.52, width: 0.85 },
    { tiltZ: -0.48, rx: 2.55, ry: 0.32, speed: -0.22, width: 0.65 },
  ];

  const wisps = Array.from({ length: 7 }, (_, i) => ({
    phase: i * 0.95,
    speed: 0.4 + i * 0.08,
    amp: 0.18 + (i % 3) * 0.08,
  }));

  function stateColor() {
    if (currentState === "thinking") return [230, 185, 75];
    if (currentState === "speaking") return [85, 225, 130];
    if (currentState === "error") return [255, 85, 75];
    if (currentState === "listening") return [225, 242, 255];
    return [195, 222, 250];
  }

  function drawFlare(x, y, r, rgba) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, "rgba(255,255,255,0.95)");
    g.addColorStop(0.25, rgba(0.65));
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  function draw(now) {
    const t = now * 0.001;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = canvas.clientWidth || 620;
    const ch = canvas.clientHeight || 460;
    const bw = Math.max(1, Math.round(cw * dpr));
    const bh = Math.max(1, Math.round(ch * dpr));
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    const cx = cw / 2;
    const cy = ch * 0.43;
    const baseR = Math.min(cw * 0.185, ch * 0.255);
    const speedMult =
      currentState === "thinking"
        ? 2.2
        : currentState === "speaking"
          ? 1.65
          : currentState === "listening"
            ? 1.4
            : 1.0;

    const pulse =
      currentState === "speaking"
        ? 1 + 0.045 * Math.sin(t * 9) + audioLevel * 0.06
        : currentState === "listening"
          ? 1 + audioLevel * 0.075
          : 1 + 0.012 * Math.sin(t * 2);

    const R = baseR * pulse;
    const [cr, cg, cb] = stateColor();
    const rgba = (a) => `rgba(${cr},${cg},${cb},${a})`;

    // Vertical light pillar above and below orb
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const beamGrad = ctx.createLinearGradient(cx, 0, cx, ch);
    beamGrad.addColorStop(0, "rgba(0,0,0,0)");
    beamGrad.addColorStop(0.25, rgba(0.08));
    beamGrad.addColorStop(0.5, rgba(0.2));
    beamGrad.addColorStop(0.78, rgba(0.28));
    beamGrad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = beamGrad;
    ctx.fillRect(cx - 2.5, 0, 5, ch * 0.88);
    ctx.fillStyle = rgba(0.06);
    ctx.fillRect(cx - 18, 0, 36, ch * 0.85);
    ctx.restore();

    // Soft atmospheric halo
    const halo = ctx.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 2.3);
    halo.addColorStop(0, rgba(0.22));
    halo.addColorStop(0.45, rgba(0.07));
    halo.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 2.3, 0, Math.PI * 2);
    ctx.fill();

    // Glowing layered pedestal below orb
    const pedY = cy + R * 1.48;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const pedGlow = ctx.createRadialGradient(cx, pedY, 2, cx, pedY, R * 1.4);
    pedGlow.addColorStop(0, rgba(0.45));
    pedGlow.addColorStop(0.4, rgba(0.14));
    pedGlow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = pedGlow;
    ctx.beginPath();
    ctx.ellipse(cx, pedY, R * 1.4, R * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 5; i++) {
      const rx = R * (0.55 + i * 0.28);
      const ry = rx * 0.14;
      ctx.beginPath();
      ctx.ellipse(cx, pedY, rx, ry, 0, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(0.45 - i * 0.08);
      ctx.lineWidth = i === 1 ? 1.6 : 0.9;
      ctx.stroke();
    }
    ctx.restore();

    // Back half of wide orbital rings
    orbits.forEach((orb, idx) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(orb.tiltZ + Math.sin(t * 0.25 + idx) * 0.03);
      ctx.beginPath();
      ctx.ellipse(0, 0, R * orb.rx, R * orb.ry, 0, Math.PI, Math.PI * 2);
      ctx.strokeStyle = rgba(0.2);
      ctx.lineWidth = orb.width;
      ctx.stroke();
      ctx.restore();
    });

    // 3D particle dust field
    stars.forEach((p) => {
      const a = p.angle + t * p.speed * speedMult;
      const px = cx + Math.cos(a) * R * p.radius;
      const py = cy + Math.sin(a) * R * p.radius * 0.42 + p.yFactor * R * 0.72;
      ctx.fillStyle = rgba(p.alpha * (0.55 + 0.45 * Math.sin(t * 2.2 + p.angle)));
      ctx.beginPath();
      ctx.arc(px, py, p.size, 0, Math.PI * 2);
      ctx.fill();
    });

    // Deep glossy black sphere
    const sphereGrad = ctx.createRadialGradient(
      cx - R * 0.3,
      cy - R * 0.32,
      R * 0.05,
      cx,
      cy,
      R
    );
    sphereGrad.addColorStop(0, "#121720");
    sphereGrad.addColorStop(0.5, "#05070a");
    sphereGrad.addColorStop(0.88, "#020305");
    sphereGrad.addColorStop(1, rgba(0.35));

    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fillStyle = sphereGrad;
    ctx.fill();

    // Internal swirling plasma wisps clipped inside the sphere
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.98, 0, Math.PI * 2);
    ctx.clip();
    ctx.globalCompositeOperation = "lighter";

    wisps.forEach((w, idx) => {
      const a = t * w.speed * speedMult + w.phase;
      ctx.beginPath();
      for (let s = 0; s <= 28; s++) {
        const u = s / 28;
        const ang = u * Math.PI * 2;
        const rad = R * (0.55 + 0.36 * Math.sin(ang * 2 + a) * w.amp + 0.1 * Math.cos(ang * 3 - a));
        const px = cx + Math.cos(ang + a * 0.25) * rad;
        const py = cy + Math.sin(ang + a * 0.25) * rad * (0.68 + 0.2 * Math.sin(a + idx));
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = rgba(0.11);
      ctx.lineWidth = 1.8;
      ctx.stroke();
    });
    ctx.restore();

    // Crisp outer rim + bright specular flares
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.strokeStyle = rgba(currentState === "idle" ? 0.55 : 0.85);
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Top-left and bottom-right rim arc highlights
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.99, -Math.PI * 0.85, -Math.PI * 0.32);
    ctx.strokeStyle = "rgba(255,255,255,0.58)";
    ctx.lineWidth = 2.4;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.99, Math.PI * 0.15, Math.PI * 0.55);
    ctx.strokeStyle = rgba(0.65);
    ctx.lineWidth = 2.0;
    ctx.stroke();

    drawFlare(cx - R * 0.72, cy - R * 0.68, R * 0.26, rgba);
    drawFlare(cx + R * 0.64, cy + R * 0.76, R * 0.22, rgba);
    ctx.restore();

    // Front half of wide orbital rings + bright orbiting star nodes
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    orbits.forEach((orb, idx) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(orb.tiltZ + Math.sin(t * 0.25 + idx) * 0.03);
      ctx.beginPath();
      ctx.ellipse(0, 0, R * orb.rx, R * orb.ry, 0, 0, Math.PI);
      ctx.strokeStyle = rgba(0.48);
      ctx.lineWidth = orb.width;
      ctx.stroke();

      const nodeAngle = t * orb.speed * speedMult * 2.1 + idx * 1.7;
      const nx = Math.cos(nodeAngle) * R * orb.rx;
      const ny = Math.sin(nodeAngle) * R * orb.ry;
      if (Math.sin(nodeAngle) > -0.15) {
        drawFlare(nx, ny, 9, rgba);
      }
      ctx.restore();
    });
    ctx.restore();

    requestAnimationFrame(draw);
  }

  requestAnimationFrame(draw);

  return {
    setState(s) {
      currentState = s;
    },
    setLevel(lvl) {
      audioLevel = lvl;
    },
  };
}
