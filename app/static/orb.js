(function () {
  const VALID_STATES = [
    "off",
    "standby",
    "wake",
    "listening",
    "thinking",
    "executing",
    "speaking",
    "error",
  ];

  const STATE_COLORS = {
    off: [195, 224, 255],
    standby: [195, 224, 255],
    wake: [225, 244, 255],
    listening: [235, 248, 255],
    thinking: [230, 185, 75],
    executing: [120, 200, 255],
    speaking: [85, 230, 135],
    error: [255, 85, 75],
  };

  function createRoxyOrb(canvas) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return { setState() {}, setLevel() {}, wakeUp() {}, getState: () => "off" };

    let currentState = "off";
    let audioLevel = 0;
    let bootProgress = 0;
    let bootStart = 0;
    let isBooting = false;

    const particles = Array.from({ length: 280 }, () => ({
      angle: Math.random() * Math.PI * 2,
      radius: 0.42 + Math.random() * 1.95,
      yFactor: (Math.random() - 0.5) * 1.35,
      speed: (0.08 + Math.random() * 0.34) * (Math.random() < 0.5 ? 1 : -1),
      size: 0.45 + Math.random() * 1.65,
      alpha: 0.14 + Math.random() * 0.78,
    }));

    const orbits = [
      { tiltZ: -0.25, rx: 2.15, ry: 0.44, speed: 0.42, width: 1.2 },
      { tiltZ: 0.32, rx: 2.38, ry: 0.4, speed: -0.32, width: 0.95 },
      { tiltZ: 0.1, rx: 1.78, ry: 0.32, speed: 0.56, width: 0.9 },
      { tiltZ: -0.46, rx: 2.55, ry: 0.3, speed: -0.24, width: 0.7 },
    ];

    const wisps = Array.from({ length: 9 }, (_, i) => ({
      phase: i * 0.85,
      speed: 0.42 + i * 0.08,
      amp: 0.16 + (i % 3) * 0.09,
    }));

    function drawFlare(x, y, r, rgba) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, "rgba(255,255,255,0.98)");
      g.addColorStop(0.22, rgba(0.75));
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    function draw(now) {
      const t = now * 0.001;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cw = canvas.clientWidth || 680;
      const ch = canvas.clientHeight || 420;
      const bw = Math.max(1, Math.round(cw * dpr));
      const bh = Math.max(1, Math.round(ch * dpr));
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw;
        canvas.height = bh;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);

      const cx = cw / 2;
      const cy = ch * 0.42;

      if (isBooting) {
        const elapsed = (now - bootStart) / 1800;
        if (elapsed >= 1) {
          bootProgress = 1;
          isBooting = false;
        } else {
          // Smooth cubic ease-out
          bootProgress = 1 - Math.pow(1 - elapsed, 3);
        }
      } else {
        bootProgress = currentState === "off" ? 0 : 1;
      }

      if (bootProgress <= 0.005) {
        requestAnimationFrame(draw);
        return;
      }

      const baseR = Math.min(cw * 0.165, ch * 0.27) * (0.08 + 0.92 * bootProgress);

      const speedMap = {
        standby: 0.9,
        wake: 1.6,
        listening: 1.5 + audioLevel * 1.4,
        thinking: 2.3,
        executing: 2.7,
        speaking: 1.7 + audioLevel * 1.1,
        error: 0.5,
      };
      const speedMult = speedMap[currentState] || 1.0;

      const pulse =
        currentState === "speaking"
          ? 1 + 0.045 * Math.sin(t * 9) + audioLevel * 0.08
          : currentState === "listening" || currentState === "wake"
            ? 1 + audioLevel * 0.11
            : currentState === "thinking" || currentState === "executing"
              ? 1 + 0.025 * Math.sin(t * 6.5)
              : 1 + 0.012 * Math.sin(t * 1.9);

      const R = baseR * pulse;
      const [cr, cg, cb] = STATE_COLORS[currentState] || STATE_COLORS.standby;
      const rgba = (a) => `rgba(${cr},${cg},${cb},${Math.min(1, a * bootProgress)})`;

      // Vertical light pillar
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const beamGrad = ctx.createLinearGradient(cx, 0, cx, ch);
      beamGrad.addColorStop(0, "rgba(0,0,0,0)");
      beamGrad.addColorStop(0.22, rgba(0.11));
      beamGrad.addColorStop(0.5, rgba(0.26));
      beamGrad.addColorStop(0.78, rgba(0.34));
      beamGrad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = beamGrad;
      ctx.fillRect(cx - 2.5, 0, 5, ch * 0.9);
      ctx.fillStyle = rgba(0.08);
      ctx.fillRect(cx - 18, 0, 36, ch * 0.88);
      ctx.restore();

      // Atmospheric halo
      const halo = ctx.createRadialGradient(cx, cy, R * 0.65, cx, cy, R * 2.35);
      halo.addColorStop(0, rgba(0.26 + audioLevel * 0.16));
      halo.addColorStop(0.42, rgba(0.09));
      halo.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 2.35, 0, Math.PI * 2);
      ctx.fill();

      // Glowing pedestal rings
      const pedY = cy + R * 1.46;
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const pedGlow = ctx.createRadialGradient(cx, pedY, 2, cx, pedY, R * 1.45);
      pedGlow.addColorStop(0, rgba(0.55));
      pedGlow.addColorStop(0.4, rgba(0.18));
      pedGlow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = pedGlow;
      ctx.beginPath();
      ctx.ellipse(cx, pedY, R * 1.45, R * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();

      for (let i = 0; i < 5; i++) {
        const rx = R * (0.52 + i * 0.28);
        const ry = rx * 0.135;
        ctx.beginPath();
        ctx.ellipse(cx, pedY, rx, ry, 0, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(0.52 - i * 0.09);
        ctx.lineWidth = i === 1 ? 1.7 : 0.95;
        ctx.stroke();
      }
      ctx.restore();

      // Back half of orbital rings
      orbits.forEach((orb, idx) => {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(orb.tiltZ + Math.sin(t * 0.25 + idx) * 0.03);
        ctx.beginPath();
        ctx.ellipse(0, 0, R * orb.rx, R * orb.ry, 0, Math.PI, Math.PI * 2);
        ctx.strokeStyle = rgba(0.22 + audioLevel * 0.15);
        ctx.lineWidth = orb.width;
        ctx.stroke();
        ctx.restore();
      });

      // Particle dust field
      particles.forEach((p) => {
        const a = p.angle + t * p.speed * speedMult;
        const px = cx + Math.cos(a) * R * p.radius;
        const py = cy + Math.sin(a) * R * p.radius * 0.42 + p.yFactor * R * 0.72;
        ctx.fillStyle = rgba(p.alpha * (0.55 + 0.45 * Math.sin(t * 2.1 + p.angle)));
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
      sphereGrad.addColorStop(0, "#121822");
      sphereGrad.addColorStop(0.5, "#05070a");
      sphereGrad.addColorStop(0.88, "#020305");
      sphereGrad.addColorStop(1, rgba(0.42));

      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.fillStyle = sphereGrad;
      ctx.fill();

      // Swirling plasma wisps inside sphere
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.98, 0, Math.PI * 2);
      ctx.clip();
      ctx.globalCompositeOperation = "lighter";

      wisps.forEach((w, idx) => {
        const a = t * w.speed * speedMult + w.phase;
        ctx.beginPath();
        for (let s = 0; s <= 32; s++) {
          const u = s / 32;
          const ang = u * Math.PI * 2;
          const rad =
            R *
            (0.56 +
              0.36 * Math.sin(ang * 2 + a) * w.amp +
              0.12 * Math.cos(ang * 3 - a) +
              audioLevel * 0.08 * Math.sin(ang * 5 + t * 8));
          const px = cx + Math.cos(ang + a * 0.25) * rad;
          const py = cy + Math.sin(ang + a * 0.25) * rad * (0.68 + 0.2 * Math.sin(a + idx));
          if (s === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = rgba(0.14 + audioLevel * 0.14);
        ctx.lineWidth = 1.9;
        ctx.stroke();
      });
      ctx.restore();

      // Luminous rim and specular flares
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.strokeStyle = rgba((currentState === "standby" ? 0.6 : 0.88) + audioLevel * 0.12);
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.99, -Math.PI * 0.85, -Math.PI * 0.3);
      ctx.strokeStyle = "rgba(255,255,255,0.68)";
      ctx.lineWidth = 2.6;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.99, Math.PI * 0.14, Math.PI * 0.56);
      ctx.strokeStyle = rgba(0.7);
      ctx.lineWidth = 2.1;
      ctx.stroke();

      drawFlare(cx - R * 0.72, cy - R * 0.68, R * (0.28 + audioLevel * 0.12), rgba);
      drawFlare(cx + R * 0.64, cy + R * 0.76, R * (0.22 + audioLevel * 0.1), rgba);
      ctx.restore();

      // Front half of orbital rings + orbiting star nodes
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      orbits.forEach((orb, idx) => {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(orb.tiltZ + Math.sin(t * 0.25 + idx) * 0.03);
        ctx.beginPath();
        ctx.ellipse(0, 0, R * orb.rx, R * orb.ry, 0, 0, Math.PI);
        ctx.strokeStyle = rgba(0.52 + audioLevel * 0.2);
        ctx.lineWidth = orb.width;
        ctx.stroke();

        const nodeAngle = t * orb.speed * speedMult * 2.1 + idx * 1.7;
        const nx = Math.cos(nodeAngle) * R * orb.rx;
        const ny = Math.sin(nodeAngle) * R * orb.ry;
        if (Math.sin(nodeAngle) > -0.15) {
          drawFlare(nx, ny, 9 + audioLevel * 4, rgba);
        }
        ctx.restore();
      });
      ctx.restore();

      // Expanding formation shockwave ring during wake-up
      if (isBooting && bootProgress < 0.95) {
        const waveR = R * (1 + (1 - bootProgress) * 1.4);
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.beginPath();
        ctx.arc(cx, cy, waveR, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(220, 240, 255, ${(1 - bootProgress) * 0.7})`;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }

      requestAnimationFrame(draw);
    }

    requestAnimationFrame(draw);

    return {
      setState(next) {
        if (!VALID_STATES.includes(next)) {
          console.warn("Invalid ROXY orb state:", next);
          return false;
        }
        currentState = next;
        if (next === "off") {
          bootProgress = 0;
          isBooting = false;
        }
        const stateEl = document.getElementById("console-state");
        const subEl = document.getElementById("orb-sub");
        if (stateEl) stateEl.textContent = next.toUpperCase();
        if (subEl) subEl.textContent = next === "standby" ? "AT YOUR SERVICE" : next.toUpperCase();
        return true;
      },
      wakeUp() {
        currentState = "wake";
        bootProgress = 0;
        bootStart = performance.now();
        isBooting = true;
        const stateEl = document.getElementById("console-state");
        const subEl = document.getElementById("orb-sub");
        if (stateEl) stateEl.textContent = "WAKE";
        if (subEl) subEl.textContent = "INITIALIZING";
      },
      setLevel(lvl) {
        audioLevel = Math.max(0, Math.min(1, lvl));
      },
      getState() {
        return currentState;
      },
      states: VALID_STATES,
    };
  }

  window.createRoxyOrb = createRoxyOrb;
})();
