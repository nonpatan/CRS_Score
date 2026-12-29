(() => {
  const WAIT_BEFORE_SPINNER = 200;
  const QUIET_PERIOD = 250;
  const LONG_WAIT = 4000;
  const MAX_WAIT = 12000;
  const FADE_DURATION = 220;
  const root = document.documentElement;
  const originalFetch = window.fetch;
  const listeners = new AbortController();
  const { signal } = listeners;
  const dialogSelector = 'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"], .overlay, .modal-overlay, .crs-confirm-overlay, .crop-dialog, #detail-shade';
  const layoutSelector = 'header.academic-header, header.hero, .shell-sidebar, .app > .sidebar';
  const style = document.createElement("style");

  style.textContent = `
    @media screen {
      html.crs-page-loading main { opacity: 0 !important; }
      html.crs-page-loading main, html.crs-page-loading main * { pointer-events: none !important; }
      html.crs-page-fading main { animation: crs-page-reveal ${FADE_DURATION}ms ease-out; }
    }
    @keyframes crs-page-reveal { from { opacity: 0; } }
    .crs-page-spinner {
      position: fixed;
      inset: min(50%, var(--crs-page-spinner-top, 0px)) 0
        var(--shell-bottom-bar, 0px) 0;
      z-index: 20;
      display: grid;
      place-content: center;
      justify-items: center;
      gap: 14px;
      box-sizing: border-box;
      padding-inline: 16px;
      text-align: center;
      pointer-events: none;
      color: var(--muted, #5f6b70);
      font: 600 16px/1.5 Sarabun, sans-serif;
    }
    .crs-page-spinner-ring {
      box-sizing: border-box;
      width: 52px;
      height: 52px;
      border: 5px solid var(--teal-soft, #e1f5ee);
      border-top-color: var(--teal, #0f6e56);
      border-radius: 50%;
      animation: crs-page-spin .8s linear infinite;
    }
    @keyframes crs-page-spin { to { transform: rotate(1turn); } }
    @media (min-width: 1024px) {
      .crs-page-spinner { left: var(--crs-page-spinner-sidebar, 0px); bottom: 0; }
    }
    @media (prefers-reduced-motion: reduce) {
      html.crs-page-fading main { animation: none; }
      .crs-page-spinner-ring { animation-duration: 2.4s; }
    }
    @media print { .crs-page-spinner { display: none !important; } }
  `;

  let main, previousBusy, spinner, status, layoutObserver, departing;
  let quietTimer, spinnerTimer, longWaitTimer, capTimer, statusFrame;
  let domReady = false;
  let spinnerDelayElapsed = false;
  let waitingLong = false;
  let finished = false;
  let inflight = 0;

  function finish(fade = false) {
    if (finished) return;
    finished = true;
    for (const timer of [quietTimer, spinnerTimer, longWaitTimer, capTimer]) clearTimeout(timer);
    cancelAnimationFrame(statusFrame);
    listeners.abort();
    observer.disconnect();
    layoutObserver?.disconnect();
    if (window.fetch === trackedFetch) window.fetch = originalFetch;
    if (main?.getAttribute("aria-busy") === "true") {
      if (previousBusy === null) main.removeAttribute("aria-busy");
      else main.setAttribute("aria-busy", previousBusy);
    }
    spinner?.remove();
    if (fade) {
      root.classList.add("crs-page-fading");
      setTimeout(() => {
        root.classList.remove("crs-page-fading");
        style.remove();
      }, FADE_DURATION);
    } else {
      style.remove();
    }
    root.classList.remove("crs-page-loading");
  }

  function updateIdleTimer() {
    clearTimeout(quietTimer);
    if (!finished && !departing && domReady && inflight === 0) {
      quietTimer = setTimeout(() => finish(true), QUIET_PERIOD);
    }
  }

  function ignoreFetch(input, init) {
    try {
      const method = init?.method ?? input?.method;
      return String(method).toUpperCase() === "HEAD" ||
        new URL(input?.url ?? input, document.baseURI).pathname.includes("/functions/v1/");
    } catch {
      // การตีความ URL เพื่อจับเวลาไม่ควรเปลี่ยนผลของ fetch
      return false;
    }
  }

  function trackedFetch(input, init) {
    const request = Reflect.apply(originalFetch, this, arguments);
    if (finished || ignoreFetch(input, init)) return request;

    inflight++;
    updateIdleTimer();
    showSpinnerWhenWaiting();
    // ให้คำขอที่ผู้เรียกไม่จับ error ยังส่ง unhandledrejection ได้ตามเดิม
    return request.finally(() => {
      inflight--;
      updateIdleTimer();
    });
  }

  function positionSpinner() {
    const sidebar = document.querySelector(".shell-sidebar, .app > .sidebar");
    const header = document.querySelector("header.academic-header, header.hero");
    const top = Math.max(0, header?.getBoundingClientRect().bottom ?? 0);
    spinner.style.setProperty("--crs-page-spinner-top", `${top}px`);
    spinner.style.setProperty("--crs-page-spinner-sidebar", `${sidebar?.offsetWidth ?? 0}px`);
  }

  function observeLayout() {
    if (layoutObserver) {
      layoutObserver.disconnect();
      document.querySelectorAll(layoutSelector).forEach(element => layoutObserver.observe(element));
    }
    positionSpinner();
  }

  function announceStatus() {
    if (status) status.textContent = waitingLong ? "ข้อมูลเยอะ รออีกสักครู่…" : "กำลังโหลดข้อมูล…";
  }

  function showSpinnerWhenWaiting() {
    // หน้าเร็วที่เหลือเพียงช่วงเงียบ 250 ms ไม่ต้องกะพริบวงกลม
    if (finished || spinner || !spinnerDelayElapsed || !document.body ||
        (domReady && inflight === 0 && !departing)) return;

    spinner = document.createElement("div");
    spinner.className = "crs-page-spinner";
    const ring = document.createElement("span");
    ring.className = "crs-page-spinner-ring";
    ring.setAttribute("aria-hidden", "true");
    status = document.createElement("div");
    status.setAttribute("role", "status");
    spinner.append(ring, status);
    document.body.append(spinner);

    if (typeof ResizeObserver === "function") layoutObserver = new ResizeObserver(positionSpinner);
    observeLayout();
    window.addEventListener("resize", positionSpinner, { signal });
    window.addEventListener("scroll", positionSpinner, { passive: true, signal });
    statusFrame = requestAnimationFrame(announceStatus);
  }

  function markMainBusy() {
    if (main) return;
    main = document.querySelector("main");
    if (main) {
      previousBusy = main.getAttribute("aria-busy");
      main.setAttribute("aria-busy", "true");
    }
  }

  function checkDialogs() {
    // กล่องเดิมมีทั้ง native dialog และ overlay ที่เปิดด้วย class, style หรือ hidden
    const open = Array.from(document.querySelectorAll(dialogSelector)).some(dialog =>
      dialog.getClientRects().length && getComputedStyle(dialog).visibility === "visible");
    if (open) finish();
  }

  function affects(changes, selector) {
    const containsMatch = node => node.nodeType === 1 &&
      (node.matches(selector) || node.querySelector(selector));
    return changes.some(change => change.type === "attributes"
      ? containsMatch(change.target)
      : Array.from(change.addedNodes).some(containsMatch));
  }

  const observer = new MutationObserver(changes => {
    markMainBusy();
    if (affects(changes, dialogSelector)) checkDialogs();
    if (finished) return;
    if (spinner && affects(changes, layoutSelector)) observeLayout();
    showSpinnerWhenWaiting();
  });

  function onDomReady() {
    domReady = true;
    markMainBusy();
    checkDialogs();
    updateIdleTimer();
  }

  function onNavigate(event) {
    // เก็บวงกลมไว้ระหว่างเปลี่ยนเอกสาร รวมถึง requireAuth พาไปหน้าเข้าสู่ระบบ
    if (event.destination.sameDocument || event.downloadRequest != null || event.signal.aborted) return;
    departing = event.signal;
    updateIdleTimer();
    showSpinnerWhenWaiting();
    departing.addEventListener("abort", () => {
      if (departing !== event.signal) return;
      departing = null;
      if (capTimer === undefined) finish();
      else updateIdleTimer();
    }, { once: true, signal });
  }

  window.addEventListener("error", event => {
    if (event.message?.startsWith("ResizeObserver loop")) return;
    // รวมสคริปต์ที่โหลดไม่ได้ ส่วนรูปที่เสียยังปล่อยให้หน้าจัดการตามเดิม
    if (event.target === window || event.target?.localName === "script") finish();
  }, { capture: true, signal });
  window.addEventListener("unhandledrejection", () => finish(), { signal });
  window.addEventListener("beforeprint", () => finish(), { signal });
  window.addEventListener("pageshow", event => {
    if (event.persisted) finish();
  }, { signal });
  window.navigation?.addEventListener("navigate", onNavigate, { signal });
  observer.observe(root, {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ["class", "style", "hidden", "open", "role", "aria-modal"]
  });

  document.head.append(style);
  window.fetch = trackedFetch;
  root.classList.add("crs-page-loading");
  spinnerTimer = setTimeout(() => {
    spinnerDelayElapsed = true;
    showSpinnerWhenWaiting();
  }, WAIT_BEFORE_SPINNER);
  longWaitTimer = setTimeout(() => {
    waitingLong = true;
    announceStatus();
  }, LONG_WAIT);
  capTimer = setTimeout(() => {
    capTimer = undefined;
    if (!departing) finish();
  }, MAX_WAIT);
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", onDomReady, { once: true, signal });
  } else {
    onDomReady();
  }
})();
