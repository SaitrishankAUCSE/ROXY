(function () {
  const TOKEN_KEY = "roxy_mobile_token";
  const DEV_KEY = "roxy_mobile_device";

  const pairForm = document.getElementById("pair-form");
  const chatForm = document.getElementById("chat-form");
  const deviceNameInput = document.getElementById("device-name");
  const pairCodeInput = document.getElementById("pair-code");
  const chatInput = document.getElementById("chat-input");
  const mobileReply = document.getElementById("mobile-reply");
  const mobileState = document.getElementById("mobile-state");
  const mobileDev = document.getElementById("mobile-dev");
  const unpairBtn = document.getElementById("unpair-btn");

  function updateView() {
    const token = localStorage.getItem(TOKEN_KEY);
    const dev = localStorage.getItem(DEV_KEY);
    if (token) {
      pairForm.classList.add("hidden");
      chatForm.classList.remove("hidden");
      mobileDev.textContent = (dev || "IPHONE").toUpperCase();
      mobileReply.textContent = "Connected to ROXY.";
    } else {
      pairForm.classList.remove("hidden");
      chatForm.classList.add("hidden");
      mobileDev.textContent = "UNPAIRED";
      mobileReply.textContent = "Enter the 6-digit code from your ROXY desktop screen.";
    }
  }

  pairForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    mobileState.textContent = "PAIRING";
    try {
      const res = await fetch("/api/mobile/pair/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          device_name: deviceNameInput.value.trim() || "iPhone",
          code: pairCodeInput.value.trim(),
        }),
      });
      if (!res.ok) {
        mobileState.textContent = "ERROR";
        mobileReply.textContent = "Invalid or expired pairing code.";
        return;
      }
      const data = await res.json();
      localStorage.setItem(TOKEN_KEY, data.token);
      localStorage.setItem(DEV_KEY, data.device_name);
      mobileState.textContent = "STANDBY";
      updateView();
    } catch {
      mobileState.textContent = "ERROR";
      mobileReply.textContent = "Could not reach ROXY.";
    }
  });

  chatForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = chatInput.value.trim();
    const token = localStorage.getItem(TOKEN_KEY);
    if (!msg || !token) return;
    chatInput.value = "";
    mobileState.textContent = "THINKING";
    mobileReply.textContent = `"${msg}"`;

    try {
      const res = await fetch("/api/mobile/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: msg }),
      });
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        updateView();
        return;
      }
      const data = await res.json();
      mobileReply.textContent = data.reply || "No reply.";
      if (data.audio_wav_b64) {
        mobileState.textContent = "SPEAKING";
        const audio = new Audio(`data:audio/wav;base64,${data.audio_wav_b64}`);
        audio.onended = () => (mobileState.textContent = "STANDBY");
        audio.play().catch(() => (mobileState.textContent = "STANDBY"));
      } else {
        mobileState.textContent = "STANDBY";
      }
    } catch {
      mobileState.textContent = "ERROR";
      mobileReply.textContent = "Connection interrupted.";
    }
  });

  unpairBtn.addEventListener("click", () => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(DEV_KEY);
    updateView();
  });

  updateView();
})();
