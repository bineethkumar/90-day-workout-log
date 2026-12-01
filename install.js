// Install-as-app support: registers the service worker and shows the right
// install prompt for the phone (Android/Chrome button, iPhone instructions).
(function () {
  let deferred = null;
  const standalone = () => window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  const ua = navigator.userAgent;
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isIOSSafari = isIOS && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
  const dismissed = () => { try { return localStorage.getItem("wl90-install-dismissed") === "1"; } catch (e) { return false; } };

  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  }
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; render(); });
  window.addEventListener("appinstalled", () => { deferred = null; render(); });

  const shareIcon = `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" style="vertical-align:-3px"><path d="M12 3v12M7 8l5-5 5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;

  function card(slot) {
    const always = slot.hasAttribute("data-always");
    if (standalone()) return always ? `<div class="installcard ok"><b>✓ Installed</b><span>You're using the app version.</span></div>` : "";
    if (!always && dismissed()) return "";
    const close = always ? "" : `<button class="ix" data-install-dismiss aria-label="Hide">×</button>`;
    const icon = `<img src="icons/icon-192.png" alt="" width="44" height="44">`;
    if (deferred) return `<div class="installcard">${icon}<div><b>Install the app</b><span>Opens full screen from your home screen, works offline.</span></div><button class="ib" data-install-go>Install</button>${close}</div>`;
    if (isIOSSafari) return `<div class="installcard">${icon}<div><b>Add to your home screen</b><span>Tap ${shareIcon} Share at the bottom of Safari, then <b>Add to Home Screen</b>.</span></div>${close}</div>`;
    if (isIOS) return `<div class="installcard">${icon}<div><b>Install on iPhone</b><span>Open this page in <b>Safari</b>, tap ${shareIcon} Share, then <b>Add to Home Screen</b>.</span></div>${close}</div>`;
    return always ? `<div class="installcard">${icon}<div><b>Install the app</b><span>In Chrome, open the ⋮ menu and choose <b>Install app</b> or <b>Add to Home screen</b>.</span></div></div>` : "";
  }
  function render() { document.querySelectorAll("[data-install-slot]").forEach((s) => { s.innerHTML = card(s); }); }
  document.addEventListener("click", async (e) => {
    if (e.target.closest("[data-install-go]") && deferred) {
      deferred.prompt();
      try { await deferred.userChoice; } catch (err) {}
      deferred = null; render();
    } else if (e.target.closest("[data-install-dismiss]")) {
      try { localStorage.setItem("wl90-install-dismissed", "1"); } catch (err) {}
      render();
    }
  });
  // Block pinch and double-tap zoom on iOS, which ignores user-scalable=no.
  ["gesturestart", "gesturechange", "gestureend"].forEach((ev) => document.addEventListener(ev, (e) => e.preventDefault(), { passive: false }));
  let lastTouch = 0;
  document.addEventListener("touchend", (e) => { const now = Date.now(); if (now - lastTouch < 300 && !e.target.closest("input,textarea,select")) e.preventDefault(); lastTouch = now; }, { passive: false });
  window.renderInstall = render;
  document.addEventListener("DOMContentLoaded", render);
})();
