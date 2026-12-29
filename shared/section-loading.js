// ใช้ค่าเดียวกับ page-loading.js สำหรับการโหลดข้อมูลในหน้าเดิม
const WAIT_BEFORE_SPINNER = 200;
const LONG_WAIT = 4000;
const MAX_WAIT = 12000;
const FADE_DURATION = 220;

const LOADING_CLASS = "crs-section-loading";
const FADING_CLASS = "crs-section-fading";
const styles = `
  @media screen {
    .${LOADING_CLASS} { opacity: 0 !important; }
    .${LOADING_CLASS}, .${LOADING_CLASS} * { pointer-events: none !important; }
    .${FADING_CLASS} { animation: crs-section-reveal ${FADE_DURATION}ms ease-out; }
  }
  @keyframes crs-section-reveal { from { opacity: 0; } }
  .crs-section-spinner {
    position: fixed;
    inset: var(--crs-section-spinner-top, 0px) 0 var(--shell-bottom-bar, 0px) 0;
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
  .crs-section-spinner-ring {
    box-sizing: border-box;
    width: 52px;
    height: 52px;
    border: 5px solid var(--teal-soft, #e1f5ee);
    border-top-color: var(--teal, #0f6e56);
    border-radius: 50%;
    animation: crs-section-spin .8s linear infinite;
  }
  @keyframes crs-section-spin { to { transform: rotate(1turn); } }
  @media (min-width: 1024px) {
    .crs-section-spinner { left: var(--crs-section-spinner-sidebar, 0px); bottom: 0; }
  }
  @media (prefers-reduced-motion: reduce) {
    .${FADING_CLASS} { animation: none; }
    .crs-section-spinner-ring { animation-duration: 2.4s; }
  }
  @media print { .crs-section-spinner { display: none !important; } }
`;

let cancelCurrent;

export function beginSectionLoading(regions, { below } = {}) {
  if (document.documentElement.classList.contains("crs-page-loading")) return () => {};
  cancelCurrent?.();

  const elements = [...regions];
  const style = document.createElement("style");
  style.textContent = styles;
  document.head.append(style);
  for (const element of elements) element.classList.add(LOADING_CLASS);

  let spinner, status, sidebar, topBar, layoutObserver, statusFrame, fadeTimer;
  let revealed = false;

  function positionSpinner() {
    const top = Math.max(0, topBar?.getBoundingClientRect().bottom ?? 0);
    spinner.style.setProperty("--crs-section-spinner-top", `${top}px`);
    spinner.style.setProperty("--crs-section-spinner-sidebar", `${sidebar?.offsetWidth ?? 0}px`);
  }

  function showSpinner() {
    spinner = document.createElement("div");
    spinner.className = "crs-section-spinner";
    const ring = document.createElement("span");
    ring.className = "crs-section-spinner-ring";
    ring.setAttribute("aria-hidden", "true");
    status = document.createElement("div");
    status.setAttribute("role", "status");
    spinner.append(ring, status);
    document.body.append(spinner);

    topBar = below ?? document.querySelector("header.academic-header, header.hero");
    sidebar = document.querySelector(".shell-sidebar, .app > .sidebar");
    positionSpinner();
    if (typeof ResizeObserver === "function") {
      layoutObserver = new ResizeObserver(positionSpinner);
      if (topBar) layoutObserver.observe(topBar);
      if (sidebar) layoutObserver.observe(sidebar);
    }
    window.addEventListener("resize", positionSpinner);
    window.addEventListener("scroll", positionSpinner, { passive:true });
    // ใส่ข้อความหลังสร้าง role เพื่อให้โปรแกรมอ่านหน้าจอประกาศสถานะ
    statusFrame = requestAnimationFrame(() => { status.textContent ||= "กำลังโหลดข้อมูล…"; });
  }

  function reveal() {
    if (revealed) return;
    revealed = true;
    for (const timer of [spinnerTimer, longWaitTimer, capTimer]) clearTimeout(timer);
    cancelAnimationFrame(statusFrame);
    layoutObserver?.disconnect();
    window.removeEventListener("resize", positionSpinner);
    window.removeEventListener("scroll", positionSpinner);
    spinner?.remove();
    for (const element of elements) element.classList.remove(LOADING_CLASS);
  }

  function cancel() {
    reveal();
    clearTimeout(fadeTimer);
    window.removeEventListener("beforeprint", cancel);
    for (const element of elements) element.classList.remove(FADING_CLASS);
    style.remove();
    cancelCurrent = undefined;
  }

  function end() {
    if (revealed) return;
    reveal();
    for (const element of elements) element.classList.add(FADING_CLASS);
    fadeTimer = setTimeout(cancel, FADE_DURATION);
  }

  const spinnerTimer = setTimeout(showSpinner, WAIT_BEFORE_SPINNER);
  const longWaitTimer = setTimeout(() => {
    if (status) status.textContent = "ข้อมูลเยอะ รออีกสักครู่…";
  }, LONG_WAIT);
  const capTimer = setTimeout(cancel, MAX_WAIT);
  window.addEventListener("beforeprint", cancel);
  cancelCurrent = cancel;
  return end;
}
