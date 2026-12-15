(function () {
  const topDot = document.getElementById("top-dot");
  const topStatus = document.getElementById("top-status");
  const clockTime = document.getElementById("clock-time");
  const clockDate = document.getElementById("clock-date");
  const devPc = document.getElementById("dev-pc");
  const devIphone = document.getElementById("dev-iphone");
  const pairIphoneBtn = document.getElementById("pair-iphone-btn");
  const devMic = document.getElementById("dev-mic");
  const devSpeakers = document.getElementById("dev-speakers");
  const aiModel = document.getElementById("ai-model");
  const aiMemory = document.getElementById("ai-memory");
  const aiDot = document.getElementById("ai-dot");
  const aiStatus = document.getElementById("ai-status");
  const consoleCaption = document.getElementById("console-caption");
  const promptForm = document.getElementById("prompt-form");
  const promptInput = document.getElementById("prompt-input");
  const micBtn = document.getElementById("mic-btn");
  const orbCanvas = document.getElementById("orb-canvas");
  const waveCanvas = document.getElementById("wave-canvas");
  const outputStage = document.getElementById("output-stage");
  const dormantHint = document.getElementById("dormant-hint");
  const cpuChart = document.getElementById("cpu-chart");
  const statCpu = document.getElementById("stat-cpu");
  const statRam = document.getElementById("stat-ram");
  const statDisk = document.getElementById("stat-disk");
  const statNetwork = document.getElementById("stat-network");
  const statBattery = document.getElementById("stat-battery");
  const batteryFill = document.getElementById("battery-fill");
  const activityList = document.getElementById("activity-list");

  const cpuHistory = Array(24).fill(0);
  const ramHistory = Array(24).fill(0);

  let orb = null;
  let scatter = null;
  let audioCtx = null;
  let analyser = null;
  let micStream = null;
  let mediaRecorder = null;
  let audioChunks = [];
  let isAwake = true;
  let isHoldingMic = false;
  let wakeMode = true;
  let recognition = null;
  let isRecognizing = false;
  let speakingTimer = null;
  let cachedVoices = [];

  if ("speechSynthesis" in window) {
    cachedVoices = window.speechSynthesis.getVoices();
    window.speechSynthesis.onvoiceschanged = () => {
      cachedVoices = window.speechSynthesis.getVoices();
    };
  }

  function updateClock() {
    const now = new Date();
    clockTime.textContent = now.toLocaleTimeString("en-GB", { hour12: false });
    clockDate.textContent = now.toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }

  function showElasticOutput(title, note = "") {
    if (scatter) {
      scatter.setItems([{ title, note }]);
    }
  }

  function drawWaveBars(now) {
    const ctx = waveCanvas.getContext("2d");
    if (!ctx) return;
    const w = waveCanvas.width;
    const h = waveCanvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = "rgba(190, 215, 245, 0.22)";
    ctx.fillRect(0, h / 2 - 0.5, w, 1);

    const state = orb ? orb.getState() : "standby";
    let level = 0.14;

    if ((state === "listening" || state === "wake") && analyser) {
      const data = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i];
      level = Math.min(1, 0.12 + sum / (data.length * 52));
    } else if (state === "speaking") {
      level = 0.4 + 0.52 * Math.abs(Math.sin(now * 0.01) * Math.cos(now * 0.004));
    } else if (state === "thinking" || state === "executing") {
      level = 0.32 + 0.18 * Math.sin(now * 0.006);
    }

    orb?.setLevel(level);

    const bars = 68;
    const gap = w / bars;
    const t = now * 0.0055;

    for (let i = 0; i < bars; i++) {
      const norm = Math.abs((i - bars / 2) / (bars / 2));
      const envelope = Math.max(0.08, Math.pow(1 - norm, 1.35));
      const wave = Math.abs(Math.sin(t + i * 0.42) * Math.cos(t * 0.5 - i * 0.22));
      const barH = Math.max(2, (h - 4) * level * envelope * (0.25 + 0.9 * wave));
      const x = i * gap + gap * 0.3;
      const y = (h - barH) / 2;

      ctx.fillStyle =
        state === "speaking"
          ? "rgba(85, 230, 135, 0.9)"
          : state === "thinking"
            ? "rgba(230, 185, 75, 0.9)"
            : "rgba(215, 234, 255, 0.88)";
      ctx.fillRect(x, y, Math.max(1.8, gap * 0.38), barH);
    }

    requestAnimationFrame(drawWaveBars);
  }

  async function initMic() {
    if (micStream && analyser) return true;
    if (!navigator.mediaDevices?.getUserMedia) return false;
    try {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const source = audioCtx.createMediaStreamSource(micStream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      devMic.textContent = "Active";
      devMic.className = "stat-val green";
      return true;
    } catch {
      analyser = null;
      devMic.textContent = "Blocked";
      devMic.className = "stat-val red";
      return false;
    }
  }

  function playBase64Wav(b64) {
    return new Promise((resolve) => {
      const audio = new Audio(`data:audio/wav;base64,${b64}`);
      orb?.setState("speaking");
      devSpeakers.textContent = "Active";
      devSpeakers.className = "stat-val green";
      audio.onended = () => {
        orb?.setState("standby");
        resolve(true);
      };
      audio.onerror = () => resolve(false);
      audio.play().catch(() => resolve(false));
    });
  }

  function speakBrowserFallback(text) {
    if (!("speechSynthesis" in window)) {
      orb?.setState("standby");
      return;
    }
    devSpeakers.textContent = "Active";
    devSpeakers.className = "stat-val green";

    window.speechSynthesis.cancel();
    if (speakingTimer) clearTimeout(speakingTimer);

    setTimeout(() => {
      window.speechSynthesis.resume();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.0;
      utterance.pitch = 1.0;

      const voices = cachedVoices.length ? cachedVoices : window.speechSynthesis.getVoices();
      const preferred =
        voices.find((v) => /en[-_]GB/i.test(v.lang) && /george|ryan|daniel|arthur|oliver|alan|male/i.test(v.name)) ||
        voices.find((v) => /en[-_]GB/i.test(v.lang)) ||
        voices.find((v) => /en/i.test(v.lang));
      if (preferred) utterance.voice = preferred;

      utterance.onstart = () => orb?.setState("speaking");
      utterance.onend = () => {
        orb?.setState("standby");
        if (wakeMode) startWakeLoop();
      };
      utterance.onerror = () => {
        orb?.setState("standby");
        if (wakeMode) startWakeLoop();
      };

      orb?.setState("speaking");
      window.speechSynthesis.speak(utterance);

      speakingTimer = setTimeout(() => {
        if (orb?.getState() === "speaking" && !window.speechSynthesis.speaking) {
          orb?.setState("standby");
        }
      }, 15000);
    }, 60);
  }

  async function speakReply(text, audioB64 = null) {
    if (audioB64) {
      const ok = await playBase64Wav(audioB64);
      if (ok) {
        if (wakeMode) startWakeLoop();
        return;
      }
    }
    try {
      const res = await fetch("/api/voice/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.audio_wav_b64) {
          const ok = await playBase64Wav(data.audio_wav_b64);
          if (ok) {
            if (wakeMode) startWakeLoop();
            return;
          }
        }
      }
    } catch {
      // fall back to browser TTS
    }
    speakBrowserFallback(text);
  }

  async function sendAudioBlob(blob) {
    orb?.setState("thinking");
    consoleCaption.textContent = "Transcribing with faster-whisper...";
    showElasticOutput("Transcribing...", "Hold-to-talk audio received");

    const formData = new FormData();
    formData.append("audio", blob, "voice.webm");

    try {
      const res = await fetch("/api/voice/talk", {
        method: "POST",
        body: formData,
      });
      if (!res.ok) {
        orb?.setState("error");
        consoleCaption.textContent = "Voice server error.";
        return;
      }

      const data = await res.json();
      if (data.status === "empty") {
        orb?.setState("standby");
        consoleCaption.textContent = "I did not hear anything. Hold Mic or Space to talk.";
        showElasticOutput("No speech detected.");
        return;
      }

      const reply = data.reply || "I did not receive a response.";
      const heard = data.transcript ? `You: ${data.transcript}` : "";
      consoleCaption.textContent = reply;
      showElasticOutput(reply, heard);

      if (data.status === "ok") {
        await speakReply(reply, data.audio_wav_b64);
      } else {
        orb?.setState("error");
      }
    } catch {
      orb?.setState("error");
      consoleCaption.textContent = "Connection to ROXY was interrupted.";
    }
  }

  async function sendTypedToRoxy(message) {
    const trimmed = message.trim();
    if (!trimmed) return;

    orb?.setState("thinking");
    consoleCaption.textContent = `Processing: "${trimmed}"`;
    showElasticOutput("Thinking...", `You: ${trimmed}`);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: trimmed }),
      });

      if (!res.ok) {
        orb?.setState("error");
        consoleCaption.textContent = "Server error reaching ROXY.";
        showElasticOutput("Server unavailable.", "Check uvicorn on 127.0.0.1:8000");
        return;
      }

      const data = await res.json();
      const reply = data.reply || "I did not receive a response.";
      consoleCaption.textContent = reply;
      showElasticOutput(reply, `You: ${trimmed}`);

      if (data.status === "ok") {
        await speakReply(reply);
      } else {
        orb?.setState("error");
      }
    } catch {
      orb?.setState("error");
      consoleCaption.textContent = "Connection to ROXY was interrupted.";
      showElasticOutput("Connection interrupted.");
    }
  }

  async function startHoldRecording() {
    if (isHoldingMic) return;
    isHoldingMic = true;

    const ok = await initMic();
    if (!ok || !micStream) {
      isHoldingMic = false;
      consoleCaption.textContent = "Microphone access blocked or unavailable.";
      return;
    }

    if (recognition && isRecognizing) {
      try {
        recognition.stop();
      } catch {}
    }

    window.speechSynthesis?.cancel();
    audioChunks = [];
    mediaRecorder = new MediaRecorder(micStream);
    mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) audioChunks.push(e.data);
    };
    mediaRecorder.onstop = () => {
      const blob = new Blob(audioChunks, { type: mediaRecorder.mimeType || "audio/webm" });
      if (blob.size > 500) {
        sendAudioBlob(blob);
      } else {
        orb?.setState("standby");
      }
    };

    mediaRecorder.start();
    micBtn.classList.add("active");
    orb?.setState("listening");
    consoleCaption.textContent = "Listening... release when finished.";
  }

  function stopHoldRecording() {
    if (!isHoldingMic) return;
    isHoldingMic = false;
    micBtn.classList.remove("active");
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      mediaRecorder.stop();
    }
  }

  function setupWakeRecognition() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) return null;

    const rec = new SpeechRec();
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.continuous = true;

    let lastSentAt = 0;

    rec.onstart = () => {
      isRecognizing = true;
    };

    rec.onresult = (event) => {
      let transcript = "";
      let isFinal = false;
      for (let i = event.resultIndex; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
        if (event.results[i].isFinal) isFinal = true;
      }
      const clean = transcript.trim();
      if (!clean) return;

      const lower = clean.toLowerCase();
      if (!isAwake) {
        if (dormantHint) dormantHint.textContent = `Heard: "${clean}"`;
        const hasName = lower.includes("roxy") || lower.includes("rocky") || lower.includes("roxie");
        if (lower.includes("wake up") || (hasName && lower.includes("wake"))) {
          try {
            rec.stop();
          } catch {}
          triggerWakeUp();
        }
        return;
      }

      // While speaking, ignore self-echo
      if (orb?.getState() === "speaking" || orb?.getState() === "thinking") return;

      const hasWake = lower.includes("hey roxy") || lower.startsWith("roxy");
      const command = hasWake
        ? clean.replace(/^(?:hey\s+)?roxy[,:\s]*/i, "").trim()
        : clean;

      if (hasWake) {
        orb?.setState("listening");
        consoleCaption.textContent = command || "Listening...";
      } else if (orb?.getState() === "listening") {
        consoleCaption.textContent = clean;
      }

      if (isFinal && command && (hasWake || orb?.getState() === "listening")) {
        const now = Date.now();
        if (now - lastSentAt < 1200) return;
        lastSentAt = now;
        try {
          rec.stop();
        } catch {}
        if (command.toLowerCase().includes("wake up")) {
          triggerWakeUp();
        } else {
          sendTypedToRoxy(command);
        }
      }
    };

    rec.onerror = (e) => {
      isRecognizing = false;
      if (!isAwake && dormantHint && (e.error === "not-allowed" || e.error === "service-not-allowed")) {
        dormantHint.textContent = 'Click anywhere once to enable mic, then say "Hey ROXY, wake up"';
      }
    };

    rec.onend = () => {
      isRecognizing = false;
      const st = orb?.getState();
      if (wakeMode && !isHoldingMic && st !== "speaking" && st !== "thinking") {
        setTimeout(startWakeLoop, 350);
      }
    };

    return rec;
  }

  async function startWakeLoop() {
    if (!wakeMode || isHoldingMic) return;
    await initMic();
    if (!recognition) recognition = setupWakeRecognition();
    if (!recognition) {
      consoleCaption.textContent = 'Wake word needs Chrome/Edge SpeechRecognition, or hold Mic/Space.';
      return;
    }
    if (isRecognizing) return;
    try {
      recognition.start();
    } catch {
      if (!isAwake && dormantHint) {
        dormantHint.textContent = 'Click anywhere once to enable mic & audio';
      }
    }
  }

  async function checkApiHealth() {
    try {
      const res = await fetch("/health");
      const data = res.ok ? await res.json() : null;
      if (data && data.status === "ok") {
        topDot.className = "status-dot online";
        topStatus.textContent = "ONLINE";
        devPc.textContent = "Online";
        devPc.className = "stat-val green";
        return;
      }
    } catch {}
    topDot.className = "status-dot offline";
    topStatus.textContent = "OFFLINE";
    devPc.textContent = "Offline";
    devPc.className = "stat-val red";
  }

  async function checkDbHealth() {
    try {
      const res = await fetch("/health/db");
      const data = res.ok ? await res.json() : null;
      if (data && data.status === "ok") {
        aiMemory.textContent = "MySQL";
        return;
      }
    } catch {}
    aiMemory.textContent = "Unavailable";
  }

  async function checkOllama() {
    try {
      const res = await fetch("http://127.0.0.1:11434/api/tags");
      if (!res.ok) throw new Error("Ollama error");
      const data = await res.json();
      const models = Array.isArray(data.models) ? data.models : [];
      aiModel.textContent = models.length > 0 ? models[0].name : "No models";
      aiDot.className = "mini-dot green";
      aiStatus.textContent = "Ready";
    } catch {
      aiModel.textContent = "—";
      aiDot.className = "mini-dot red";
      aiStatus.textContent = "Offline";
    }
  }

  micBtn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    startHoldRecording();
  });
  window.addEventListener("pointerup", stopHoldRecording);
  window.addEventListener("pointercancel", stopHoldRecording);

  promptForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = promptInput.value.trim();
    if (!text) return;
    promptInput.value = "";
    sendTypedToRoxy(text);
  });

  document.addEventListener("keydown", (e) => {
    if (e.code === "Space" && !e.repeat && document.activeElement !== promptInput) {
      e.preventDefault();
      startHoldRecording();
    }
  });
  document.addEventListener("keyup", (e) => {
    if (e.code === "Space" && document.activeElement !== promptInput) {
      e.preventDefault();
      stopHoldRecording();
    }
  });

  async function refreshSystemStatus() {
    try {
      const res = await fetch("/api/system");
      if (!res.ok) return;
      const s = await res.json();
      statCpu.textContent = `${s.cpu_percent}%`;
      statRam.textContent = `${s.ram_percent}%`;
      statDisk.textContent = `${s.disk_percent}%`;
      statNetwork.textContent = "127.0.0.1";
      statBattery.textContent = `${s.battery_percent}%`;
      batteryFill.style.width = `${s.battery_percent}%`;

      cpuHistory.push(s.cpu_percent);
      cpuHistory.shift();
      ramHistory.push(s.ram_percent);
      ramHistory.shift();

      const ctx = cpuChart.getContext("2d");
      if (!ctx) return;
      const w = cpuChart.width;
      const h = cpuChart.height;
      ctx.clearRect(0, 0, w, h);

      ctx.strokeStyle = "rgba(185, 212, 240, 0.08)";
      ctx.lineWidth = 1;
      for (let x = 24; x < w; x += 28) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }

      const drawSeries = (data, stroke, fill) => {
        ctx.beginPath();
        data.forEach((val, idx) => {
          const x = (idx / (data.length - 1)) * w;
          const y = h - 4 - (val / 100) * (h - 10);
          if (idx === 0) ctx.moveTo(x, y);
          else {
            const px = ((idx - 1) / (data.length - 1)) * w;
            const py = h - 4 - (data[idx - 1] / 100) * (h - 10);
            ctx.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2);
          }
        });
        ctx.lineTo(w, h - 4 - (data[data.length - 1] / 100) * (h - 10));
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.lineTo(w, h);
        ctx.lineTo(0, h);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      };

      drawSeries(ramHistory, "rgba(135, 170, 210, 0.45)", "rgba(135, 170, 210, 0.08)");
      drawSeries(cpuHistory, "rgba(220, 238, 255, 0.9)", "rgba(200, 225, 250, 0.12)");
    } catch {}
  }

  async function refreshActivity() {
    try {
      const res = await fetch("/api/activity");
      if (!res.ok) return;
      const data = await res.json();
      const items = Array.isArray(data.items) ? data.items : [];
      activityList.innerHTML = "";
      if (items.length === 0) {
        const li = document.createElement("li");
        li.className = "muted";
        li.textContent = "No activity yet";
        activityList.appendChild(li);
        return;
      }
      items.forEach((item) => {
        const li = document.createElement("li");
        li.textContent = item.detail;
        activityList.appendChild(li);
      });
    } catch {}
  }

  document.querySelectorAll(".action-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const action = btn.dataset.action;
      let confirm = false;
      if (action === "shutdown_pc") {
        confirm = window.confirm("Are you sure you want to shut down your PC?");
        if (!confirm) return;
      }
      orb?.setState("executing");
      try {
        const res = await fetch("/api/action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, confirm }),
        });
        const data = await res.json();
        consoleCaption.textContent = data.message || "Action executed.";
        showElasticOutput(data.message || "Done.");
        refreshActivity();
      } catch {
        orb?.setState("error");
      } finally {
        if (orb?.getState() === "executing") orb?.setState("standby");
      }
    });
  });

  async function refreshPairedDevices() {
    try {
      const res = await fetch("/api/mobile/devices");
      if (!res.ok) return;
      const data = await res.json();
      if (data.paired_count > 0) {
        devIphone.textContent = "Paired";
        devIphone.className = "green";
      } else {
        devIphone.textContent = "Not paired";
        devIphone.className = "muted";
      }
    } catch {}
  }

  pairIphoneBtn?.addEventListener("click", async () => {
    try {
      const res = await fetch("/api/mobile/pair/start", { method: "POST" });
      if (!res.ok) return;
      const data = await res.json();
      consoleCaption.textContent = `iPhone pairing code: ${data.code} (valid 5 min) — open /mobile over Tailscale`;
      showElasticOutput(`Pairing Code: ${data.code}`, "Open /mobile on iPhone over Tailscale");
      refreshActivity();
    } catch {}
  });

  async function triggerWakeUp() {
    if (isAwake) return;
    isAwake = true;
    document.body.classList.remove("roxy-off");
    orb?.wakeUp();
    await initMic();
    setTimeout(async () => {
      const greeting = "Hi Bannu";
      consoleCaption.textContent = greeting;
      showElasticOutput(greeting, "ROXY is online.");
      await speakReply(greeting);
      if (orb?.getState() !== "standby") orb?.setState("standby");
      startWakeLoop();
    }, 900);
  }

  let localWakeTimer = null;

  async function startLocalWakeMonitor() {
    if (isAwake || !micStream) return;
    if (localWakeTimer) return;

    const loop = () => {
      if (isAwake || !micStream) {
        localWakeTimer = null;
        return;
      }
      const rec = new MediaRecorder(micStream);
      const chunks = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      rec.onstop = async () => {
        if (isAwake) return;
        const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        if (blob.size > 400) {
          const fd = new FormData();
          fd.append("audio", blob, "wake.webm");
          try {
            const res = await fetch("/api/voice/wake", { method: "POST", body: fd });
            if (res.ok) {
              const data = await res.json();
              if (data.text && dormantHint) {
                dormantHint.textContent = `Heard: "${data.text}"`;
              }
              if (data.wake) {
                triggerWakeUp();
                return;
              }
            }
          } catch {}
        }
        if (!isAwake) localWakeTimer = setTimeout(loop, 80);
      };
      rec.start();
      setTimeout(() => {
        if (rec.state !== "inactive") rec.stop();
      }, 1400);
    };

    loop();
  }

  dormantHint?.addEventListener("click", async () => {
    const ok = await initMic();
    if (ok) {
      dormantHint.textContent = 'Listening locally... say "wake up"';
      startLocalWakeMonitor();
    } else {
      triggerWakeUp();
    }
  });

  document.addEventListener("DOMContentLoaded", () => {
    orb = window.createRoxyOrb(orbCanvas);
    orb.wakeUp();
    setTimeout(() => {
      if (orb?.getState() === "wake") orb.setState("standby");
    }, 1800);
    window.roxyOrb = orb;

    if (window.createScatterOutput && outputStage) {
      scatter = window.createScatterOutput(outputStage, {
        stretch: 1,
        blur: 1,
        aberration: 1,
        duration: 0.9,
      });
      showElasticOutput("ROXY at your service.", "Hold Mic/Space to talk, or type below.");
    }

    updateClock();
    setInterval(updateClock, 1000);
    requestAnimationFrame(drawWaveBars);

    checkApiHealth();
    checkDbHealth();
    checkOllama();
    refreshSystemStatus();
    refreshActivity();
    refreshPairedDevices();
    setInterval(refreshSystemStatus, 3000);
    setInterval(refreshPairedDevices, 5000);
    startWakeLoop();
  });
})();
