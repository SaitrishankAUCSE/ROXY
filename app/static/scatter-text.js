const VERT = `#version 300 es
in vec2 aPos;
uniform vec4 uRect;
uniform vec4 uSlot;
uniform vec2 uView;
uniform vec2 uLead;
uniform float uBack;
out vec2 vUv;
void main() {
  vec2 local = aPos * uRect.zw;
  vec2 p = uRect.xy + local;
  float len = length(uLead);
  if (len > 0.001) {
    vec2 dir = uLead / len;
    vec2 side = vec2(-dir.y, dir.x);
    vec2 c = local - uRect.zw * 0.5;
    float along = 0.5 * (abs(dir.x) * uRect.z + abs(dir.y) * uRect.w);
    float across = 0.5 * (abs(side.x) * uRect.z + abs(side.y) * uRect.w);
    float t = clamp(0.5 - dot(c, dir) / (2.0 * along), 0.0, 1.0);
    float s = clamp(dot(c, side) / across, -1.0, 1.0);
    float lag = t * t * 0.85 + s * s * 0.15 * (0.4 + 0.6 * t);
    p -= uLead * (lag + uBack);
  }
  vUv = mix(uSlot.xy, uSlot.zw, aPos);
  gl_Position = vec4(p.x / uView.x * 2.0 - 1.0, 1.0 - p.y / uView.y * 2.0, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uAtlas;
uniform vec3 uInk;
uniform float uAlpha;
uniform vec2 uSplit;
out vec4 o;
void main() {
  float r = texture(uAtlas, vUv + uSplit).a;
  float g = texture(uAtlas, vUv).a;
  float b = texture(uAtlas, vUv - uSplit).a;
  o = vec4(uInk * vec3(r, g, b), max(r, max(g, b))) * uAlpha;
}`;

const PAD = 8;
const GX = 32;
const GY = 8;
const COPIES = 8;

function easeOut4(t) {
  return 1 - Math.pow(1 - t, 4);
}

function easeInOut3(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function createScatterOutput(container, options = {}) {
  const settings = {
    stretch: options.stretch ?? 1,
    blur: options.blur ?? 1,
    aberration: options.aberration ?? 1,
    duration: options.duration ?? 0.9,
  };

  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.className = "scatter-canvas";
  container.appendChild(canvas);

  const list = document.createElement("ul");
  list.className = "scatter-list";
  container.appendChild(list);

  const gl = canvas.getContext("webgl2", {
    premultipliedAlpha: true,
    alpha: true,
    antialias: false,
  });

  let mode = "list";
  let items = [];
  let entryEls = [];
  let entryPos = [];
  let follow = [];
  let slots = [];
  let atlasW = 1;
  let atlasH = 1;
  let dpr = Math.min(2, window.devicePixelRatio || 1);
  let raf = 0;
  let busyUntil = 0;
  let lastFrame = 0;
  let tweens = [];

  let prog = null;
  let vao = null;
  let vbo = null;
  let ibo = null;
  let atlas = null;
  let u = {};
  let idxCount = 0;
  const inkRGB = [0.89, 0.9, 0.91];

  if (gl) {
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const vs = compile(gl.VERTEX_SHADER, VERT);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG);
    prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, "aPos");
    gl.linkProgram(prog);
    u = Object.fromEntries(
      ["uRect", "uSlot", "uView", "uLead", "uBack", "uAtlas", "uInk", "uAlpha", "uSplit"].map(
        (n) => [n, gl.getUniformLocation(prog, n)]
      )
    );

    const verts = [];
    for (let y = 0; y <= GY; y++) {
      for (let x = 0; x <= GX; x++) verts.push(x / GX, y / GY);
    }
    const idx = [];
    for (let y = 0; y < GY; y++) {
      for (let x = 0; x < GX; x++) {
        const a = y * (GX + 1) + x;
        idx.push(a, a + 1, a + GX + 1, a + 1, a + GX + 2, a + GX + 1);
      }
    }
    idxCount = idx.length;
    vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);

    atlas = gl.createTexture();
    list.style.color = "transparent";
  }

  function paintAtlas() {
    if (!gl || entryEls.length === 0) return;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const sizes = entryEls.map((el) => ({
      w: Math.max(16, Math.ceil(el.offsetWidth * dpr) + PAD * 2),
      h: Math.max(16, Math.ceil(el.offsetHeight * dpr) + PAD * 2),
    }));
    const width = Math.min(4096, Math.max(1024, ...sizes.map((s) => s.w)));
    let x = 0;
    let y = 0;
    let row = 0;
    slots = sizes.map((s) => {
      if (x + s.w > width) {
        x = 0;
        y += row;
        row = 0;
      }
      const slot = { x, y, w: s.w, h: s.h };
      x += s.w;
      row = Math.max(row, s.h);
      return slot;
    });
    atlasW = width;
    atlasH = Math.max(1, y + row);

    const c = document.createElement("canvas");
    c.width = atlasW;
    c.height = atlasH;
    const g = c.getContext("2d");
    g.fillStyle = "#fff";
    g.textBaseline = "alphabetic";
    const range = document.createRange();

    entryEls.forEach((el, i) => {
      const at = el.getBoundingClientRect();
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walk.nextNode(); node; node = walk.nextNode()) {
        const cs = getComputedStyle(node.parentElement);
        const size = parseFloat(cs.fontSize);
        g.font = `${cs.fontStyle} ${cs.fontWeight} ${size * dpr}px ${cs.fontFamily}`;
        const content = node.textContent ?? "";
        for (const m of content.matchAll(/\S+/g)) {
          range.setStart(node, m.index);
          range.setEnd(node, m.index + m[0].length);
          const r = range.getClientRects()[0];
          if (!r) continue;
          const mt = g.measureText(m[0]);
          const asc = (mt.fontBoundingBoxAscent || size * 0.8 * dpr) / dpr;
          const desc = (mt.fontBoundingBoxDescent || size * 0.2 * dpr) / dpr;
          const base = r.top - at.top + (r.height - asc - desc) / 2 + asc;
          g.fillText(
            m[0],
            slots[i].x + PAD + (r.left - at.left) * dpr,
            slots[i].y + PAD + base * dpr
          );
        }
      }
    });
    range.detach();

    gl.bindTexture(gl.TEXTURE_2D, atlas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  function resizeCanvas() {
    if (!gl) return;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(container.clientWidth * dpr));
    canvas.height = Math.max(1, Math.round(container.clientHeight * dpr));
  }

  function computeSpots(targetMode) {
    const W = container.clientWidth || 640;
    const H = container.clientHeight || 220;
    const n = entryEls.length;
    if (n === 0) return [];

    if (targetMode === "scatter") {
      const cols = Math.min(3, Math.max(1, n));
      const rows = Math.ceil(n / cols);
      const cw = W / cols;
      const ch = H / rows;
      return entryEls.map((el, i) => {
        const c = i % cols;
        const r = Math.floor(i / cols);
        const roomX = Math.max(0, cw - el.offsetWidth - 16);
        const roomY = Math.max(0, ch - el.offsetHeight - 8);
        return {
          x: c * cw + 8 + Math.random() * roomX,
          y: r * ch + 4 + Math.random() * roomY,
        };
      });
    }

    // List mode: clean stacked conversation/output centered in container
    let yCursor = 8;
    return entryEls.map((el) => {
      const x = Math.max(8, (W - el.offsetWidth) / 2);
      const pos = { x, y: yCursor };
      yCursor += el.offsetHeight + 12;
      return pos;
    });
  }

  function applyDomPos(i) {
    const el = entryEls[i];
    const p = entryPos[i];
    if (!el || !p) return;
    el.style.transform = `translate3d(${p.x}px, ${p.y}px, 0)`;
    el.style.opacity = String(p.o);
  }

  const K = 140;
  const C = 2 * Math.sqrt(K) * 0.62;

  function stepSpring(dt) {
    let moving = false;
    for (let i = 0; i < entryEls.length; i++) {
      const p = entryPos[i];
      const f = follow[i];
      if (!p || !f) continue;
      if (f.fresh || Math.hypot(p.x - f.x, p.y - f.y) > 600) {
        f.x = p.x;
        f.y = p.y;
        f.vx = 0;
        f.vy = 0;
        f.fresh = false;
        continue;
      }
      const n = Math.ceil(dt / (1 / 240));
      const h = dt / n;
      for (let k = 0; k < n; k++) {
        f.vx += (K * (p.x - f.x) - C * f.vx) * h;
        f.vy += (K * (p.y - f.y) - C * f.vy) * h;
        f.x += f.vx * h;
        f.y += f.vy * h;
      }
      if (Math.abs(p.x - f.x) + Math.abs(p.y - f.y) > 0.05 || Math.abs(f.vx) + Math.abs(f.vy) > 0.5) {
        moving = true;
      }
    }
    return moving;
  }

  function drawGL() {
    if (!gl || !prog || entryEls.length === 0) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(prog);
    gl.bindVertexArray(vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, atlas);
    gl.uniform1i(u.uAtlas, 0);
    gl.uniform3f(u.uInk, inkRGB[0], inkRGB[1], inkRGB[2]);
    gl.uniform2f(u.uView, canvas.width, canvas.height);

    for (let i = 0; i < entryEls.length; i++) {
      const s = slots[i];
      const p = entryPos[i];
      const f = follow[i];
      const el = entryEls[i];
      if (!s || !p || !f || p.o <= 0.001) continue;

      let lx = (p.x - f.x) * 0.5 * settings.stretch;
      let ly = (p.y - f.y) * 0.5 * settings.stretch;
      const len = Math.hypot(lx, ly);
      const most = el.offsetHeight * Math.max(settings.stretch, 0.01);
      if (len > most) {
        lx *= most / len;
        ly *= most / len;
      }

      gl.uniform4f(u.uRect, Math.round(p.x * dpr) - PAD, Math.round(p.y * dpr) - PAD, s.w, s.h);
      gl.uniform4f(u.uSlot, s.x / atlasW, s.y / atlasH, (s.x + s.w) / atlasW, (s.y + s.h) / atlasH);
      gl.uniform2f(u.uLead, lx * dpr, ly * dpr);

      const stretched = Math.hypot(lx, ly) * dpr;
      const split = Math.min(stretched * 0.12 * settings.aberration, 6);
      gl.uniform2f(
        u.uSplit,
        stretched > 0.001 ? ((lx * dpr) / stretched) * (split / atlasW) : 0,
        stretched > 0.001 ? ((ly * dpr) / stretched) * (split / atlasH) : 0
      );

      const copies = Math.hypot(lx, ly) > 0.5 && settings.blur > 0 ? COPIES : 1;
      gl.uniform1f(u.uAlpha, p.o / copies);
      for (let k = 0; k < copies; k++) {
        gl.uniform1f(u.uBack, copies > 1 ? (k / (copies - 1)) * 0.22 * settings.blur : 0);
        gl.drawElements(gl.TRIANGLES, idxCount, gl.UNSIGNED_SHORT, 0);
      }
    }
    gl.disable(gl.BLEND);
  }

  function tick(now) {
    const dt = Math.min(1 / 20, Math.max(1 / 240, (now - lastFrame) / 1000));
    lastFrame = now;

    let tweening = false;
    for (let i = 0; i < tweens.length; i++) {
      const tw = tweens[i];
      if (now < tw.start) {
        tweening = true;
        continue;
      }
      const p = Math.min(1, (now - tw.start) / tw.dur);
      const e = tw.ease(p);
      entryPos[tw.idx].x = tw.fromX + (tw.toX - tw.fromX) * e;
      entryPos[tw.idx].y = tw.fromY + (tw.toY - tw.fromY) * e;
      entryPos[tw.idx].o = tw.fromO + (tw.toO - tw.fromO) * e;
      applyDomPos(tw.idx);
      if (p < 1) tweening = true;
    }

    const moving = stepSpring(dt);
    drawGL();

    if (now < busyUntil || tweening || moving) {
      raf = requestAnimationFrame(tick);
    } else {
      raf = 0;
    }
  }

  function kick(ms) {
    const now = performance.now();
    busyUntil = Math.max(busyUntil, now + ms);
    if (!raf) {
      lastFrame = now;
      raf = requestAnimationFrame(tick);
    }
  }

  function setItems(nextItems) {
    items = nextItems.slice(-4);
    list.innerHTML = "";
    entryEls = [];
    entryPos = [];
    follow = [];
    tweens = [];

    const W = container.clientWidth || 640;
    const H = container.clientHeight || 220;

    items.forEach((it) => {
      const li = document.createElement("li");
      li.className = "scatter-entry";
      const title = document.createElement("span");
      title.className = "scatter-title";
      title.textContent = it.title;
      li.appendChild(title);

      if (it.note) {
        const note = document.createElement("span");
        note.className = "scatter-note";
        note.textContent = it.note;
        li.appendChild(note);
      }

      list.appendChild(li);
      entryEls.push(li);
    });

    resizeCanvas();
    paintAtlas();

    const targets = computeSpots(mode);
    const now = performance.now();

    entryEls.forEach((el, i) => {
      const startX = W / 2 - el.offsetWidth / 2;
      const startY = -20;
      entryPos.push({ x: startX, y: startY, o: 0 });
      follow.push({ x: startX, y: startY, vx: 0, vy: 0, fresh: false });
      applyDomPos(i);

      tweens.push({
        idx: i,
        fromX: startX,
        fromY: startY,
        fromO: 0,
        toX: targets[i].x,
        toY: targets[i].y,
        toO: 1,
        start: now + i * 55,
        dur: 850,
        ease: easeOut4,
      });
    });

    kick(1200 + entryEls.length * 60);
  }

  function arrange(nextMode) {
    mode = nextMode;
    const targets = computeSpots(mode);
    const now = performance.now();
    tweens = entryEls.map((_, i) => ({
      idx: i,
      fromX: entryPos[i].x,
      fromY: entryPos[i].y,
      fromO: entryPos[i].o,
      toX: targets[i].x,
      toY: targets[i].y,
      toO: 1,
      start: now + i * 30,
      dur: settings.duration * 1000,
      ease: easeInOut3,
    }));
    kick(settings.duration * 1000 + entryEls.length * 35 + 300);
  }

  const ro = new ResizeObserver(() => {
    resizeCanvas();
    paintAtlas();
    const targets = computeSpots(mode);
    entryPos.forEach((p, i) => {
      if (targets[i]) {
        p.x = targets[i].x;
        p.y = targets[i].y;
        p.o = 1;
        follow[i].fresh = true;
        applyDomPos(i);
      }
    });
    drawGL();
  });
  ro.observe(container);

  return {
    setItems,
    arrange,
    shuffle: () => arrange("scatter"),
    getMode: () => mode,
  };
}

window.createScatterOutput = createScatterOutput;
