/* เมนูกลางของหน้าที่ต้องล็อกอิน — แก้รายการเมนูเพียงไฟล์นี้ไฟล์เดียว
   รองรับหลายฝ่าย: ดูว่าหน้าปัจจุบันอยู่ในโฟลเดอร์ไหน แล้วเลือกชุดเมนูของฝ่ายนั้น
   (โฟลเดอร์ที่ไม่รู้จักจะถือเป็นฝ่ายวิชาการ เพื่อคงพฤติกรรมเดิมของหน้าเก่าทุกหน้า) */
(function () {
  // ลงสี KPI เฉพาะหน้าที่เปิดใช้ โดยรอ main พร้อมก่อนเริ่ม observer
function syncFinanceKpiTones() {
  const options = document.querySelector("main").dataset;
  const selectors = ".metric,.stat,.summary-grid > .summary,.term-box,.ledger-summary > div,.balance:has(> b),.money-cell,.expected,.system-debt,#fee-outstanding,.revenue-value"
    + (options.kpiEntryBalances === "true" ? ",.balance,#deposit-summary" : "")
    + (options.kpiRemitRooms === "true" ? ",.room-card" : "");
  for (const box of document.querySelectorAll(selectors)) {
    const value = (box.matches(".room-card") ? box.querySelector("strong") : box.querySelector("b,strong")) || box;
    const number = Number((value.textContent.match(/[-−]?[\d,]+(?:\.\d+)?/)?.[0] || "0").replaceAll(",","").replace("−","-"));
    const label = (box.matches(".room-card") ? "ค้างส่ง " : box.matches(".term-box") ? "ค้างชำระ " : "") + (box.querySelector("span")?.textContent || (box.id === "fee-outstanding" ? "ค้างชำระ" : box.closest(".revenue-row")?.querySelector("b")?.textContent || ""));
    const tone = number === 0 ? "muted" : number < 0 ? "danger" : box.matches(".balance.pending") ? "amber" : /ค้างส่ง|ยังไม่ส่ง|รอจ่าย|รอเบิก|ต้องเตรียม/.test(label) ? "amber" : /ค้าง|หนี้/.test(label) ? "danger" : /ถอน|เบิก|หัก/.test(label) ? "amber" : /^(ทุน|เรียกเก็บ|ยอดสุทธิ|ลด\/อุดหนุน)$/.test(label) || /คน|รายการ|จำนวน/.test(label) || /คน|รายการ/.test(value.textContent) && !/บาท/.test(value.textContent) ? "muted" : "teal";
    if (box.dataset.kpiTone !== tone) box.dataset.kpiTone = tone;
  }
}
  window.crsSyncFinanceKpiTones = syncFinanceKpiTones;
  function initializeFinanceKpiTones() {
    const main = document.querySelector("main[data-kpi-tones]");
    if (!main) return;
    new MutationObserver(syncFinanceKpiTones).observe(main, {childList:true,subtree:true,characterData:true});
    syncFinanceKpiTones();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializeFinanceKpiTones, { once: true });
  } else {
    initializeFinanceKpiTones();
  }

  // กราฟโดนัทกลาง — legend ใส่ตัวเลขและสัดส่วนเสมอ สีจึงไม่ใช่ช่องทางเดียวที่สื่อความหมาย
  window.renderDonut = function ({
    svgId, legendId, heroId, titleId, title, hero, unit, segments, empty
  }) {
    const byId = id => document.getElementById(id);
    const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
      "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
    })[ch]);
    const svg = byId(svgId);
    const legend = byId(legendId);
    const heroEl = byId(heroId);
    if (!svg || !legend || !heroEl) return;

    const cx = 90, cy = 90, r = 62, thickness = 20, gap = 2;
    const circumference = 2 * Math.PI * r;
    const safeSegments = Array.isArray(segments) ? segments : [];
    const total = safeSegments.reduce((sum, segment) => sum + Number(segment.value || 0), 0);
    const drawn = empty ? [] : safeSegments.filter(segment => Number(segment.value) > 0);

    heroEl.textContent = hero;
    let arcs = "";
    if (empty || total === 0) {
      arcs = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--line)" stroke-width="${thickness}"></circle>`;
    } else {
      let offset = 0;
      for (const segment of drawn) {
        const length = (Number(segment.value) / total) * circumference;
        const visible = drawn.length === 1 ? length : Math.max(.5, length - gap);
        arcs += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none"
          stroke="${segment.color}" stroke-width="${thickness}"
          stroke-dasharray="${visible.toFixed(2)} ${(circumference - visible).toFixed(2)}"
          stroke-dashoffset="${(-offset).toFixed(2)}"
          transform="rotate(-90 ${cx} ${cy})"><title>${escapeHtml(segment.label)} ${segment.value} ${escapeHtml(unit)}</title></circle>`;
        offset += length;
      }
    }
    svg.innerHTML = `<title id="${titleId}">${escapeHtml(title)}</title>` + arcs;
    legend.innerHTML = safeSegments.map(segment => {
      const value = empty ? "—" : segment.value;
      const share = empty ? "—" : `${total > 0 ? Math.round((Number(segment.value) / total) * 100) : 0}%`;
      return `<li><span class="swatch" style="background:${segment.color}"></span>` +
        `<span class="legend-name">${escapeHtml(segment.label)}</span>` +
        `<span class="legend-value">${value} ${escapeHtml(unit)}</span>` +
        `<span class="legend-share">${share}</span></li>`;
    }).join("");
  };

  // กล่องยืนยันกลางของทุกฝ่าย — ใช้แทน confirm()/prompt() ซึ่ง webview บางตัวบล็อกเงียบ ๆ
  // requireText มีค่าเมื่อการกระทำเสี่ยงสูงและต้องพิมพ์ข้อความให้ตรงก่อนยืนยัน
  window.crsAskConfirm = function ({
    title = "ยืนยันการทำรายการ",
    message = "",
    requireText = null,
    reasonLabel = null,
    reasonValue = "",
    reasonOptional = false,
    reasonMaxLength = 500,
    checkbox = null,
    okLabel = "ยืนยัน",
    cancelLabel = "ยกเลิก",
    danger = true,
    enterConfirms = true
  } = {}) {
    return new Promise(resolve => {
      if (!document.getElementById("crs-confirm-style")) {
        const style = document.createElement("style");
        style.id = "crs-confirm-style";
        style.textContent = `
          .crs-confirm-overlay{position:fixed;inset:0;z-index:10000;display:none;align-items:center;justify-content:center;padding:20px;background:rgba(15,23,42,.58)}
          .crs-confirm-overlay.show{display:flex}
          .crs-confirm-dialog{width:min(100%,460px);max-height:calc(100vh - 40px);overflow:auto;border-radius:16px;background:var(--white,#fff);box-shadow:0 24px 70px rgba(15,23,42,.3);padding:22px}
          .crs-confirm-dialog h3{margin:0;color:var(--ink,#1f2a2e);font-size:1.15rem;line-height:1.4}
          .crs-confirm-message{margin:10px 0 0;color:var(--muted,#5f6b70);font-size:.95rem;line-height:1.65;white-space:pre-line}
          .crs-confirm-field{margin-top:16px}
          .crs-confirm-field[hidden]{display:none}
          .crs-confirm-field label{display:block;margin-bottom:6px;color:var(--ink,#1f2a2e);font-weight:600;font-size:.92rem}
          .crs-confirm-field input{box-sizing:border-box;width:100%;min-height:44px;border:1px solid var(--line,#dfe4e3);border-radius:10px;background:var(--white,#fff);color:var(--ink,#1f2a2e);font:inherit;font-size:16px;padding:9px 11px}
          .crs-confirm-field input:focus{outline:3px solid rgba(15,110,86,.18);border-color:var(--teal,#0f6e56)}
          .crs-confirm-option{display:flex;align-items:center;gap:8px;min-height:44px;margin-top:8px}
          .crs-confirm-option[hidden]{display:none}
          .crs-confirm-option input{width:18px;height:18px;min-height:0;margin:0;flex:none}
          .crs-confirm-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:20px}
          .crs-confirm-actions button{min-height:44px;border:0;border-radius:10px;font:inherit;font-weight:700;padding:9px 16px;cursor:pointer}
          .crs-confirm-cancel{background:var(--teal-soft,#e1f5ee);color:var(--ink,#1f2a2e)}
          .crs-confirm-ok{background:var(--teal,#0f6e56);color:#fff}
          .crs-confirm-ok.crs-confirm-danger{background:var(--danger,#a32d2d);color:#fff}
          .crs-confirm-actions button:disabled{cursor:not-allowed;opacity:.45}
          @media(max-width:520px){.crs-confirm-overlay{align-items:flex-end;padding:12px}.crs-confirm-dialog{width:100%;max-height:calc(100vh - 24px);border-radius:16px;padding:18px}.crs-confirm-actions{display:grid;grid-template-columns:1fr 1fr}.crs-confirm-actions button{width:100%}}
        `;
        document.head.appendChild(style);
      }

      let overlay = document.getElementById("crs-confirm-overlay");
      if (!overlay) {
        overlay = document.createElement("div");
        overlay.id = "crs-confirm-overlay";
        overlay.className = "crs-confirm-overlay";
        overlay.setAttribute("role", "presentation");
        overlay.innerHTML = `
          <div class="crs-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="crs-confirm-title" aria-describedby="crs-confirm-message">
            <h3 id="crs-confirm-title"></h3>
            <div class="crs-confirm-message" id="crs-confirm-message"></div>
            <div class="crs-confirm-field" id="crs-confirm-field" hidden>
              <label for="crs-confirm-input" id="crs-confirm-label"></label>
              <input id="crs-confirm-input" type="text" autocomplete="off">
            </div>
            <label class="crs-confirm-option" hidden><input id="crs-confirm-checkbox" type="checkbox"><span></span></label>
            <div class="crs-confirm-actions">
              <button type="button" class="crs-confirm-cancel" id="crs-confirm-cancel">ยกเลิก</button>
              <button type="button" class="crs-confirm-ok" id="crs-confirm-ok"></button>
            </div>
          </div>
        `;
        document.body.appendChild(overlay);
      }

      const titleEl = document.getElementById("crs-confirm-title");
      const messageEl = document.getElementById("crs-confirm-message");
      const field = document.getElementById("crs-confirm-field");
      const label = document.getElementById("crs-confirm-label");
      const input = document.getElementById("crs-confirm-input");
      const check = document.getElementById("crs-confirm-checkbox");
      const cancel = document.getElementById("crs-confirm-cancel");
      const ok = document.getElementById("crs-confirm-ok");
      const required = requireText == null ? null : String(requireText);
      const previousFocus = document.activeElement;

      titleEl.textContent = title;
      messageEl.textContent = message;
      field.hidden = required == null && !reasonLabel;
      label.textContent = reasonLabel || (required == null ? "" : `พิมพ์ “${required}” เพื่อยืนยัน`);
      if (reasonLabel) input.maxLength = reasonMaxLength;
      else input.removeAttribute("maxlength");
      input.value = reasonLabel ? reasonValue : "";
      if (check) {
        check.parentElement.hidden = !checkbox;
        check.nextElementSibling.textContent = checkbox?.label || "";
        check.checked = checkbox?.checked === true;
      }
      ok.textContent = okLabel;
      cancel.textContent = cancelLabel;
      // ⚠ ห้ามใช้ชื่อคลาส "danger" ตรง ๆ — app-shell.css มีกฎ `button.danger,.danger{...!important}`
      // ที่จะทับปุ่มนี้ให้กลายเป็นพื้นอ่อน ทำให้ปุ่มยืนยันการลบไม่เด่นกว่าปุ่มยกเลิก
      ok.classList.toggle("crs-confirm-danger", Boolean(danger));
      const syncButton = () => {
        ok.disabled = reasonLabel ? !reasonOptional && !input.value.trim() : required != null && input.value !== required;
      };
      syncButton();
      const finish = result => {
        overlay.classList.remove("show");
        overlay.removeEventListener("click", onOutsideClick);
        document.removeEventListener("keydown", onKeyDown);
        input.removeEventListener("input", syncButton);
        cancel.onclick = null;
        ok.onclick = null;
        if (previousFocus && typeof previousFocus.focus === "function") previousFocus.focus();
        resolve(result && reasonLabel ? { reason:input.value.trim() }
          : result && checkbox ? { checked:check.checked } : result);
      };
      const onOutsideClick = event => { if (event.target === overlay) finish(false); };
      const onKeyDown = event => {
        if (event.key === "Escape") finish(false);
        if (enterConfirms && event.key === "Enter" && !ok.disabled && (!checkbox || event.target !== check)
            && (!reasonLabel || event.target === input)) {
          if (reasonLabel) event.preventDefault();
          finish(true);
        }
      };

      cancel.onclick = () => finish(false);
      ok.onclick = () => finish(true);
      input.addEventListener("input", syncButton);
      overlay.addEventListener("click", onOutsideClick);
      document.addEventListener("keydown", onKeyDown);
      overlay.classList.add("show");
      setTimeout(() => (field.hidden ? cancel : input).focus(), 0);
    });
  };

  function initializeStaffAutoUpdate() {
    const base = Date.parse(document.lastModified);
    if (!Number.isFinite(base)) return;
    const { pathname } = window.location;
    if (pathname.endsWith("/login.html")) return;

    const storageKey = "crs.app-update:" + pathname;
    const minimumInterval = 60_000;
    const root = document.documentElement;
    const fields = 'input,textarea,select,[contenteditable]:not([contenteditable="false"])';
    const navigationKeys = new Set(["Tab", "Shift", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft",
      "ArrowRight", "PageUp", "PageDown", "Home", "End"]);
    const shellControls = ".staff-menu,.staff-bottom-nav,.shell-sidebar,header.academic-header .nav,.crs-app-update,[data-staff-edit-pins]";
    let touched = false;
    let checking = false;
    let lastCheck = -Infinity;
    let hiddenCount = 0;
    let banner;
    let offeredHead = null;
    let confirming = false;

    function rememberInteraction(event) {
      if (touched || !event.isTrusted) return;
      const target = event.target;
      if (target?.closest?.(shellControls)) return;
      const link = target?.closest?.('a[href]');
      if (link && !link.matches('[role~="button"],[onclick],[download]') &&
          !link.getAttribute("href").includes("#") && /^https?:$/.test(link.protocol)) return;
      if (event.type === "keydown" && navigationKeys.has(event.key) && !target?.closest?.(fields)) return;
      touched = true;
    }

    function dialogIsOpen() {
      // บางหน้าใช้ dialog ของเบราว์เซอร์หรือเปลี่ยน style โดยตรง จึงต้องอ่าน DOM ซ้ำ
      return Boolean(document.querySelector("#crs-confirm-overlay.show,dialog[open]")) ||
        [...document.querySelectorAll('.overlay,.modal-overlay,.crop-dialog,#detail-shade,[aria-modal="true"]')]
          .some(element => element.getClientRects().length && getComputedStyle(element).visibility === "visible");
    }

    function pageReportsUnsavedWork() {
      // หน้าที่มีฟังก์ชันตรวจงานค้างอาจคืนค่าร่างก่อนเกิดเหตุการณ์จากผู้ใช้
      try { return Boolean(window.crsHasUnsavedChanges?.()); }
      catch { return true; }
    }

    function keepFocusVisible() {
      if (!banner || dialogIsOpen()) return;
      banner.style.top = "";
      const focused = document.activeElement;
      if (!focused || focused === document.body || focused === root || banner.contains(focused)) return;
      const barBox = banner.getBoundingClientRect();
      const overlapsBar = box => box.top < barBox.bottom && box.bottom > barBox.top &&
        box.left < barBox.right && box.right > barBox.left;
      if (!overlapsBar(focused.getBoundingClientRect())) return;
      focused.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
      const focusBox = focused.getBoundingClientRect();
      // ช่องที่ตรึงไว้หรืออยู่ต้นหน้าจนเลื่อนต่อไม่ได้ ต้องยังมองเห็นขณะโฟกัส
      if (overlapsBar(focusBox)) banner.style.top = `${focusBox.bottom + 8}px`;
    }

    function reloadFor(head, automatic) {
      try {
        window.sessionStorage.setItem(storageKey, String(head));
      } catch {
        // เมื่อจำไม่ได้ว่าเคยลองหรือยัง ให้ครูเป็นผู้ตัดสินใจเท่านั้น
        if (automatic) return;
      }
      window.location.reload();
      return true;
    }

    function showBanner(head) {
      offeredHead = head;
      if (banner) return;
      if (!document.getElementById("crs-app-update-style")) {
        const style = document.createElement("style");
        style.id = "crs-app-update-style";
        style.textContent = `
          .crs-app-update {
            --update-ink:var(--ink,#1f2a2e); --update-muted:var(--muted,#5f6b70);
            --update-teal:var(--teal,#0f6e56); --update-tint:var(--teal-soft,#e1f5ee);
            --update-paper:var(--white,#fff); --update-shadow:rgba(4,36,29,.4);
            position:fixed; inset:calc(12px + env(safe-area-inset-top)) 12px auto; z-index:30;
            box-sizing:border-box; max-width:480px; margin-inline:auto; padding:10px 10px 10px 14px;
            display:flex; align-items:center; flex-wrap:wrap; gap:8px;
            border:1px solid var(--update-teal); border-radius:14px;
            color:var(--update-ink); background:var(--update-paper);
            box-shadow:0 10px 28px -8px var(--update-shadow); font:16px/1.35 Sarabun,sans-serif;
          }
          .crs-app-update [role="status"] { flex:1 1 112px; min-width:0; }
          .crs-app-update small { display:block; color:var(--update-muted); font-size:14px; }
          .crs-app-update-actions { display:flex; flex-wrap:wrap; gap:8px; margin-inline-start:auto; }
          .crs-app-update .crs-app-update-actions button {
            box-sizing:border-box; min-height:44px; min-width:44px; margin:0; padding:0 14px;
            border:0; border-radius:10px; color:var(--update-teal); background:var(--update-tint);
            font:600 15px/1.35 Sarabun,sans-serif; cursor:pointer; white-space:nowrap;
          }
          .crs-app-update .crs-app-update-actions [data-refresh] { color:var(--update-paper); background:var(--update-teal); }
          .crs-app-update button:focus-visible { outline:2px solid var(--update-teal); outline-offset:2px; }
          html.staff-nav-covered .crs-app-update { z-index:0; }
          @media (min-width:1024px) {
            body:has(.shell-sidebar:not([hidden])) > .crs-app-update { left:276px; }
            body:has(.sidebar + .main-area) > .crs-app-update { left:260px; }
          }
          @media print { .crs-app-update { display:none !important; } }
        `;
        document.head.appendChild(style);
      }
      banner = document.createElement("div");
      banner.className = "crs-app-update no-print";
      banner.innerHTML = `
        <div role="status" aria-atomic="true"></div>
        <div class="crs-app-update-actions">
          <button type="button" data-later>ไว้ก่อน</button>
          <button type="button" data-refresh>รีเฟรช</button>
        </div>
      `;
      banner.querySelector("[data-later]").addEventListener("click", () => {
        banner.remove();
        banner = null;
      });
      banner.querySelector("[data-refresh]").addEventListener("click", async () => {
        if (confirming || dialogIsOpen()) return;
        confirming = true;
        try {
          const confirmed = await window.crsAskConfirm({
            title: "รีเฟรชหน้านี้",
            message: "ข้อมูลที่ยังไม่ได้บันทึกในหน้านี้จะหาย",
            okLabel: "รีเฟรช",
            danger: false,
            enterConfirms: false
          });
          if (confirmed) reloadFor(offeredHead, false);
        } finally {
          confirming = false;
        }
      });
      const status = banner.querySelector('[role="status"]');
      document.body.appendChild(banner);
      requestAnimationFrame(() => {
        status.innerHTML = "<strong>มีเวอร์ชันใหม่</strong><small>บันทึกงานก่อนรีเฟรช</small>";
        keepFocusVisible();
      });
    }

    async function checkForUpdate() {
      const now = Date.now();
      if (document.visibilityState !== "visible" || window.navigator.onLine === false || checking ||
          now - lastCheck < minimumInterval) return;
      checking = true;
      lastCheck = now;
      const hiddenAtStart = hiddenCount;
      try {
        const response = await fetch(pathname, { method: "HEAD", cache: "no-store" });
        if (!response.ok || document.visibilityState !== "visible" || hiddenCount !== hiddenAtStart ||
            window.navigator.onLine === false) return;
        const head = Date.parse(response.headers.get("last-modified"));
        if (!Number.isFinite(head) || head <= base) return;

        let canStore = true;
        try {
          if (window.sessionStorage.getItem(storageKey) === String(head)) return;
        } catch {
          canStore = false;
        }
        // เมื่อเคยแสดงแถบแล้ว ให้ครูเป็นคนกด แม้กล่องหรือช่องที่โฟกัสจะปิดไปแล้ว
        if (offeredHead === null && !touched && canStore && !root.classList.contains("staff-nav-covered") &&
            !dialogIsOpen() && !document.activeElement?.closest(fields) && !pageReportsUnsavedWork() &&
            reloadFor(head, true)) return;
        showBanner(head);
      } catch {
        // ตรวจไม่สำเร็จให้ทำงานในหน้าเดิมต่อ
      } finally {
        checking = false;
      }
    }

    for (const type of ["input", "change", "drop", "dragstart", "click", "keydown"]) {
      document.addEventListener(type, rememberInteraction, { capture: true });
    }
    document.addEventListener("focusin", () => { if (banner) requestAnimationFrame(keepFocusVisible); });
    document.addEventListener("focusout", () => { if (banner) requestAnimationFrame(keepFocusVisible); });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") void checkForUpdate();
      else hiddenCount += 1;
    });
    window.addEventListener("pagehide", () => { hiddenCount += 1; });
    window.addEventListener("pageshow", event => { if (event.persisted) void checkForUpdate(); });
  }

  initializeStaffAutoUpdate();

  // ไฟล์ shell อยู่รากเว็บเสมอ จึงใช้สร้าง URL ที่ถูกต้องจากทุกโฟลเดอร์ฝ่าย
  const appRootUrl = new URL("./", document.currentScript.src);
  try {
    window.navigator?.serviceWorker?.register(new URL("sw.js", appRootUrl), {
      scope: appRootUrl.pathname
    }).catch(() => {});
  } catch {
    // ให้หน้าเว็บทำงานตามปกติเมื่อเบราว์เซอร์ไม่อนุญาต
  }
  const shellVersion = new URL(document.currentScript.src).searchParams.get("v");
  const dashboardUrl = new URL("dashboard.html", appRootUrl).href;

  // ---------- นิยามฝ่าย: เมนู + หน้าเริ่มต้น + workflow ของแต่ละหน้า ----------
  // workflow แยกตามฝ่าย เพื่อไม่ให้ชื่อไฟล์ซ้ำข้ามฝ่ายแล้วหยิบคำอธิบายผิดอัน
  const MODULES = {
    system: {
      label: "ระบบ",
      groups: [
        { label: "ฝ่ายงาน", items: [
          ["academic/index.html", "ฝ่ายวิชาการ", { short: "วิชาการ" }], ["finance/index.html", "ฝ่ายการเงิน", { short: "การเงิน" }],
          ["personnel/index.html", "ฝ่ายบุคคล", { short: "บุคคล" }], ["general-affairs/index.html", "บริหารทั่วไป", { short: "ทั่วไป" }]
        ] },
        { label: "ผู้ดูแลระบบ", items: [
          ["permissions.html", "จัดการสิทธิ์ผู้ใช้", { id: "link-permissions" }], ["handover.html", "ส่งมอบงานครู", { id: "link-handover" }]
        ] },
        { label: "บัญชีของฉัน", items: [["profile.html", "ข้อมูลส่วนตัว"]] }
      ],
      adminOnly: ["permissions.html", "handover.html"],
      workflows: {
        "permissions.html": { title: "จัดการสิทธิ์ผู้ใช้", steps: ["ค้นหาคน", "กำหนดสิทธิ์รายฝ่าย"] },
        "handover.html": { title: "ส่งมอบงานครู", steps: ["เลือกครู", "โอนงานค้าง", "ปิดการล็อกอิน"] }
      }
    },
    academic: {
      label: "ฝ่ายวิชาการ",
      kicker: "วิชาการ",
      // ใช้เมื่อ URL ลงท้ายด้วย / (ไม่มีชื่อไฟล์) — ตั้งแต่มี index.html เว็บเซิร์ฟเวอร์จะเสิร์ฟหน้านี้
      // ให้กับ /academic/ อยู่แล้ว ปุ่มที่ไฮไลต์จึงต้องเป็นหน้าเดียวกัน (เดิมชี้ entry.html
      // ตอนที่ /academic/ ยังเป็น 404 จึงไม่เคยมีใครเข้าถึงเส้นทางนี้ได้จริง)
      home: "index.html",
      moduleHome: ["index.html", "ภาพรวมวิชาการ"],
      groups: [
        {
          label: "ลงคะแนน",
          items: [
            ["attendance.html", "เช็คชื่อ"],
            ["entry.html", "กรอกคะแนน"],
            ["kg-entry.html", "พัฒนาการอนุบาล", { kgEntry: true }],
            ["grade-edit-requests.html", "ขอแก้คะแนน"],
            ["competency-entry.html", "กรอกสมรรถนะ"],
            ["theme-works.html", "ผลงานตามธีม"],
            ["lesson-plans.html", "แผนการสอนของฉัน"],
            ["traits.html", "คุณลักษณะฯ"]
          ]
        },
        {
          label: "งานทะเบียน",
          items: [
            ["student-registry.html", "ระเบียนนักเรียน"],
            ["students.html", "รายชื่อนักเรียน"],
            ["rollover.html", "ขึ้นปีใหม่"],
            ["transfer-results.html", "โอนผลย้ายเข้า"],
            ["transcript-print.html", "พิมพ์ ปพ.", { academicDepartment:true }]
          ]
        },
        {
          label: "กำหนดค่า",
          items: [
            ["manage.html", "จัดการโครงสร้าง"],
            ["competency-manage.html", "กิจกรรม/กิจวัตร"],
            ["competency-core.html", "สมรรถนะหลัก"],
            ["academic-settings.html", "ตั้งค่าวิชาการ"],
            ["timetable-import.html", "นำเข้าตารางสอน"],
            ["special-results.html", "ผลนักเรียนพิเศษ"]
          ]
        },
        {
          label: "รายงาน",
          items: [
            ["timetable.html", "ตารางสอน"],
            ["summary.html", "สรุปผลการเรียน"],
            ["warning.html", "เฝ้าระวัง มส."],
            ["remark-report.html", "นักเรียนติด ร."],
            ["exam-close-report.html", "ค้างปิดคะแนนสอบ"],
            ["retention.html", "เรียนซ้ำชั้น"],
            ["lesson-logs.html", "บันทึกหลังสอน"],
            ["kg-book.html", "สมุดรายงานอนุบาล", { kgBook: true }]
          ]
        },
        {
          label: "งานฝ่าย",
          items: [
            ["calendar.html", "ปฏิทินปฏิบัติงาน"],
            ["projects.html", "โครงการ/กิจกรรม"],
            ["awards.html", "ผลงานนักเรียน"],
            ["okr.html", "OKR ของโรงเรียน"],
            ["project-approval.html", "อนุมัติโครงการ"],
            ["project-report.html", "รายงานโครงการ"],
            ["makeup-approval.html", "อนุมัติสอนชดเชย"],
            ["timetable-swaps.html", "อนุมัติสลับคาบ"],
            ["lesson-plan-review.html", "ตรวจแผนการสอน"]
          ]
        }
      ],
      workflows: {
        "kg-entry.html": {
          title: "กรอกพัฒนาการระดับอนุบาล",
          steps: ["เลือกภาค", "เลือกเด็ก", "กรอกพัฒนาการหรือความเห็นครู"]
        },
        "kg-book.html": {
          title: "พิมพ์สมุดรายงานอนุบาล",
          steps: ["เลือกห้องและตรวจความพร้อม", "ดูตัวอย่างหรือพิมพ์"]
        },
        "calendar.html": {
          title: "จัดการปฏิทินปฏิบัติงาน",
          description: "เลือกปีและเดือน แล้วตรวจ เพิ่ม หรือแก้กำหนดการของฝ่ายวิชาการ",
          steps: ["เลือกช่วงเวลา", "ตรวจรายการ", "บันทึก"]
        },
        "projects.html": {
          title: "จัดการโครงการและกิจกรรม",
          description: "กรองรายการ ตรวจงบและ OKR แล้วบันทึกรายละเอียดโครงการ",
          steps: ["เลือกปี", "ตรวจภาพรวม", "บันทึก"]
        },
        "awards.html": {
          title: "บันทึกผลการแข่งขันของนักเรียน",
          steps: ["เลือกปี", "ดูผลงาน", "บันทึกผล"]
        },
        "okr.html": {
          title: "OKR ของโรงเรียน",
          description: "ตั้ง Objective และ Key Result บันทึกผลวัด และดูว่าโครงการไหนรองรับ KR ตัวใด",
          steps: ["เลือกปี", "ตั้ง OKR", "บันทึกผลวัด"]
        },
        "project-approval.html": {
          title: "อนุมัติโครงการ/กิจกรรม",
          description: "ตรวจรายละเอียดที่ผู้รับผิดชอบส่งมา แล้วอนุมัติ ส่งกลับให้แก้ หรือไม่อนุมัติ",
          steps: ["เลือกรายการ", "ตรวจรายละเอียด", "บันทึกผลพิจารณา"]
        },
        "lesson-logs.html": {
          title: "บันทึกหลังสอน",
          description: "บันทึกหลังสอนของฉัน · ค้นหาและพิมพ์หลักฐานการจัดการเรียนรู้",
          steps: ["เลือกช่วงที่ต้องการ", "ดูบันทึกของฉัน", "พิมพ์"]
        },
        "project-report.html": {
          title: "รายงานโครงการ/กิจกรรม",
          description: "สรุปทั้งปีว่าทำอะไรไปบ้าง ใช้งบเท่าไหร่ และมีอะไรค้างต้องตาม",
          steps: ["เลือกปี", "ดูสิ่งที่ต้องตาม", "ดูรายการทั้งหมด"]
        },
        "grade-edit-requests.html": {
          title: "คำขอแก้คะแนนหลังอนุมัติผล",
          description: "ติดตามคำขอแก้คะแนนและผลพิจารณา",
          steps: []
        },
        "entry.html": {
          title: "กรอกคะแนนระดับพื้นฐาน",
          description: "เลือกวิชาของฉัน แล้วแตะครั้งที่ที่ต้องการกรอก",
          steps: ["เลือกวิชา", "เลือกครั้งที่", "กรอกคะแนน"]
        },
        "attendance.html": {
          title: "เช็คชื่อรายวิชาระดับพื้นฐาน",
          description: "แตะวิชาของฉัน แล้วเช็คสถานะให้ครบทุกคน",
          steps: ["เลือกวิชา", "แตะสถานะ", "บันทึก"]
        },
        "summary.html": {
          title: "เลือกข้อมูลสำหรับรายงาน",
          description: "กำหนดปี ชั้น ห้อง และวิชา เพื่อดูผลของนักเรียนได้ตรงกลุ่ม",
          steps: ["เลือกมุมมอง", "กรองข้อมูล", "ดูผลสรุป"]
        },
        "manage.html": {
          title: "เลือกวิชาที่ต้องการจัดการ",
          description: "ค้นหาวิชาเดิม หรือเริ่มสร้างโครงสร้างรายวิชาใหม่",
          steps: ["เลือกวิชา", "แก้โครงสร้าง", "บันทึก"]
        },
        "timetable.html": {
          title: "ตารางสอน",
          steps: ["เลือกมุม", "เลือกครู/ห้อง", "ดูหรือพิมพ์"]
        },
        "timetable-import.html": {
          title: "นำเข้าตารางสอน",
          steps: ["เลือกไฟล์ FET", "จับคู่ครู/วิชา/ห้อง", "ตรวจและนำเข้า"]
        },
        "academic-settings.html": {
          title: "ตั้งค่างานวิชาการ",
          description: "ปีการศึกษา วันที่ภาคเรียน และอัตราส่วนคะแนนเก็บ:สอบ ของทั้งโรงเรียน",
          steps: ["ตรวจปีการศึกษา", "ตั้งอัตราส่วน", "บันทึก"]
        },
        "students.html": {
          title: "จัดการรายชื่อนักเรียน",
          description: "กรองรายชื่อก่อนเพิ่ม แก้ไข หรือนำข้อมูลจาก Excel เข้าระบบ",
          steps: ["เลือกชั้น", "ตรวจรายชื่อ", "บันทึก"]
        },
        "transcript-courses.html": {
          title: "พิมพ์ ปพ.",
          description: "ตรวจความพร้อม ลงเกรด และจัดรายการวิชาของรุ่นที่จะจบ",
          steps: []
        },
        "transcript-print.html": {
          title: "พิมพ์ ปพ.",
          description: "ตรวจความพร้อม กำหนดเลขที่ และพิมพ์ระเบียนแสดงผลการเรียนกับประกาศนียบัตร",
          steps: []
        },
        "student-registry.html": {
          title: "ระเบียนนักเรียน",
          description: "ตรวจความครบของประวัตินักเรียนตามห้อง",
          steps: ["เลือกห้อง", "เลือกนักเรียน", "กรอกประวัติ"]
        },
        "student-profile.html": {
          title: "ประวัตินักเรียน",
          description: "กรอกข้อมูลนักเรียน ผู้ปกครอง ที่อยู่ และสุขภาพ",
          steps: ["ตรวจข้อมูลทะเบียน", "กรอกประวัติ", "บันทึก"]
        },
        "rollover.html": {
          title: "เตรียมขึ้นปีการศึกษาใหม่",
          description: "ตรวจข้อมูลต้นทางก่อนเลื่อนชั้นและสร้างวิชาของปีใหม่",
          steps: ["เลือกปี", "ตรวจพรีวิว", "ยืนยัน"]
        },
        "makeup-approval.html": {
          title: "อนุมัติคำขอสอนชด",
          description: "คำขอสอนชดที่ครูส่งมาเอง ตรวจวันเวลาและจำนวนคาบก่อนตัดสิน",
          steps: ["อ่านคำขอ", "ตรวจวันเวลา", "อนุมัติหรือให้เหตุผล"]
        },
        "timetable-swaps.html": {
          title: "อนุมัติสลับคาบ",
          description: "ตรวจคาบทั้งสองขาและผลตรวจชน แล้วอนุมัติหรือไม่อนุมัติ",
          steps: ["เลือกคำขอ", "ตรวจคาบและผลตรวจชน", "บันทึกผลพิจารณา"]
        },
        "warning.html": {
          title: "กรองกลุ่มที่ต้องติดตาม",
          description: "เลือกปี ชั้น และห้อง เพื่อดูความเสี่ยงการขาดเรียน",
          steps: ["เลือกกลุ่ม", "ตรวจความเสี่ยง", "ติดตาม"]
        },
        "remark-report.html": {
          title: "เลือกชั้นที่ต้องการรายงาน",
          description: "ดูรายชื่อนักเรียนติด ร. แล้วพิมพ์แจกครูประจำชั้น",
          steps: ["เลือกปี/ภาค", "เลือกชั้น", "พิมพ์รายห้อง"]
        },
        "exam-close-report.html": {
          title: "เลือกปีและภาคเรียน",
          description: "ตรวจวิชาที่ยังไม่ปิดคะแนนสอบ แล้วพิมพ์แจกครูผู้สอน",
          steps: ["เลือกปี/ภาค", "ตรวจรายการ", "พิมพ์แจกครู"]
        },
        "retention.html": {
          title: "เลือกเกณฑ์รายงาน",
          description: "กำหนดปีและชั้น เพื่อดูนักเรียนที่เข้าเกณฑ์เรียนซ้ำชั้น",
          steps: ["เลือกปี", "เลือกชั้น", "ดูรายงาน"]
        },
        "competency-manage.html": {
          title: "กำหนดกิจกรรม/กิจวัตร",
          description: "เลือกปีการศึกษา แล้วสร้างหรือแก้ไขรายการประเมิน",
          steps: ["เลือกปี", "กำหนดรายการ", "เพิ่มผู้เรียน"]
        },
        "competency-core.html": {
          title: "ตั้งค่าสมรรถนะหลัก",
          description: "จัดการรายการและองค์ประกอบ แล้วตั้งน้ำหนัก 3 แหล่งกับเกณฑ์แปลผลกลาง",
          steps: ["จัดการรายการ", "ตั้งน้ำหนัก", "ตั้งเกณฑ์"]
        },
        "competency-entry.html": {
          title: "กรอกสมรรถนะจากกิจกรรม/กิจวัตร",
          description: "เลือกรายการเพื่อกรอกคะแนนสมรรถนะ และบันทึกผลผ่าน/ไม่ผ่านสำหรับกิจกรรมพัฒนาผู้เรียน",
          steps: ["เลือกรายการ", "กรอกคะแนน", "บันทึกผลกิจกรรม"]
        },
        "lesson-plans.html": {
          title: "แผนการสอนของฉัน",
          description: "กำหนดจำนวนแผนของแต่ละวิชา แล้วส่งลิงก์ PDF แผนการสอนและเอกสารวัดผล",
          steps: ["เลือกวิชา", "ตั้งจำนวนแผน", "ส่งแผน"]
        },
        "traits.html": {
          title: "ประเมินคุณลักษณะอันพึงประสงค์",
          description: "ครูประจำชั้นให้ระดับคุณลักษณะอันพึงประสงค์รายข้อ",
          steps: ["เลือกห้องและช่วง", "ให้ระดับรายข้อ", "บันทึก"]
        },
        "special-results.html": {
          title: "สุ่มผลนักเรียนพิเศษ",
          description: "ตั้งช่วงคะแนน สุ่มและตรวจผลของนักเรียนฝากเรียน/โปรแกรมพิเศษ",
          steps: ["ตั้งช่วงคะแนน", "เลือกชั้นและภาค", "กดสุ่มและตรวจผล"]
        },
        "transfer-results.html": {
          title: "โอนผลนักเรียนย้ายเข้า",
          description: "กรอกผลการเรียนจากโรงเรียนเดิมของนักเรียนปกติที่ย้ายเข้า",
          steps: ["ค้นหานักเรียน", "กรอกผลจากโรงเรียนเดิม", "บันทึก"]
        },
        "lesson-plan-review.html": {
          title: "ตรวจแผนการสอน",
          description: "ตรวจแผนและเอกสารวัดผลที่ครูส่ง ให้ดาวและข้อเสนอแนะ และดูว่าวิชาไหนยังไม่มีแผน",
          steps: ["เลือกแผน", "ตรวจสองเอกสาร", "บันทึกผล"]
        },
        "theme-works.html": {
          title: "ส่งผลงานตามธีม",
          description: "ระบุผลงานแต่ละวิชา แนบลิงก์เอกสารธีม แล้วบอกว่าตรงธีมหรือไม่",
          steps: ["เลือกวิชา", "กรอกผลงาน", "ส่ง"]
        }
      }
    },

    personnel: {
      label: "ฝ่ายบุคคล",
      kicker: "บุคคล",
      home: "index.html",
      moduleHome: ["index.html", "ภาพรวมบุคลากร"],
      // หน้าที่เป็นงานของฝ่ายบุคคลโดยเฉพาะ — ครูทั่วไปเห็นตารางเวรรวมและข้อมูลของตัวเอง
      // ซ่อนไว้ก่อนเสมอ (fail-closed) แล้วให้หน้าเว็บเรียก applyPersonnelMenuAccess() เปิดให้
      // ถ้าลืมเรียก คนมีสิทธิ์จะเห็นเมนูไม่ครบ (สังเกตได้ทันที) ดีกว่าเผลอเปิดให้คนไม่มีสิทธิ์
      hrOnly: ["index.html", "leave.html", "field-duty.html", "late-permission.html", "coverage.html", "duty.html", "staff.html", "hr-settings.html", "teaching-gap.html", "work-summary.html", "eval-rounds.html", "eval-result.html"],
      groups: [
        {
          label: "บันทึก",
          items: [
            ["leave-request.html", "ยื่นใบลา"],
            ["leave-approve.html", "อนุมัติใบลา", { leaveApproval: true }],
            ["leave.html", "บันทึกการลา (ใบกระดาษ)"],
            ["field-duty.html", "ออกปฏิบัติหน้าที่"],
            ["late-permission.html", "ขอเข้าสาย"],
            ["coverage.html", "จัดคนแทนประจำวัน"]
          ]
        },
        {
          label: "กำหนดค่า",
          items: [
            ["staff.html", "ทะเบียนบุคลากร"],
            ["duty.html", "ตารางเวร"],
            ["hr-settings.html", "ตั้งค่าบุคคล"]
          ]
        },
        {
          label: "รายงาน",
          items: [
            ["teaching-gap.html", "คาบที่ครูไม่ได้สอน"],
            ["work-summary.html", "สรุปเวลาทำงาน"],
            ["duty-board.html", "ตารางเวรของทุกคน"],
            ["my-work.html", "การทำงานของฉัน"]
          ]
        },
        {
          label: "ประเมิน",
          items: [["eval-my.html", "งานประเมินของฉัน"], ["eval-rounds.html", "ประเมินครู 360°"], ["eval-result.html", "สรุปผลประเมิน"]]
        }
      ],
      workflows: {
        "eval-my.html": {
          title: "งานประเมินของฉัน",
          description: "แบบประเมินที่ได้รับมอบหมาย และแบบประเมินตนเอง",
          steps: ["เลือกแบบ", "กรอกทีละด้าน", "ส่ง"]
        },
        "eval-fill.html": {
          title: "กรอกแบบประเมิน",
          description: "ให้คะแนนตามตัวอย่างพฤติกรรม บันทึกร่างได้ ส่งเมื่อครบ",
          steps: ["ให้คะแนน", "ตรวจหลักฐาน", "ส่ง"]
        },
        "eval-rounds.html": {
          title: "ประเมินครู 360°",
          description: "เปิดรอบ จัดผู้ประเมิน ติดตามการส่ง และคีย์ผลส่วนที่ 4",
          steps: ["เปิดรอบ", "จัดผู้ประเมิน", "ติดตามและปิดรับ"]
        },
        "eval-result.html": {
          title: "สรุปผลประเมิน",
          description: "ตาราง ก ข ค ผลที่เข้าเงื่อนไข และยืนยันผลการพิจารณา",
          steps: ["เลือกรอบ", "ดูผลรายคน", "ยืนยันผล"]
        },
        "eval-print.html": {
          title: "พิมพ์ผลประเมิน",
          description: "ตรวจเอกสารและพิมพ์แบบลงนาม",
          steps: ["ตรวจผล", "พิมพ์แบบลงนาม"]
        },
        "leave-request.html": {
          title: "ยื่นใบลา",
          description: "ยื่นใบลา ติดตามคนแทน และตอบคำขอให้แทน",
          steps: ["กรอกใบลา", "ยื่นใบลา", "ติดตามสถานะ"],
          card: "#request-card"
        },
        "leave-approve.html": {
          title: "อนุมัติใบลา",
          description: "ตรวจรายละเอียด สถิติ และความเห็นก่อนดำเนินการ",
          steps: ["เปิดใบลา", "ตรวจรายละเอียด", "บันทึกผล"],
          card: "#queue"
        },
        "leave-print.html": {
          title: "พิมพ์ใบลา",
          description: "ตรวจรายละเอียดและพิมพ์ใบสำหรับลงนาม",
          steps: ["ตรวจใบลา", "พิมพ์ใบลา"]
        },
        "leave.html": {
          title: "บันทึกการลา",
          description: "เลือกบุคลากร ช่วงวันที่ และประเภทการลา ก่อนบันทึก",
          steps: ["เลือกคน", "ระบุวันลา", "บันทึก"],
          card: "#form-card"
        },
        "field-duty.html": {
          title: "บันทึกออกปฏิบัติหน้าที่",
          description: "เลือกบุคลากร ช่วงวันที่ ประเภท และหัวข้อ พร้อมติดตามลิงก์รายงานสรุป",
          steps: ["เลือกคน", "ระบุรายละเอียด", "ติดตามรายงาน"]
        },
        "late-permission.html": {
          title: "บันทึกคำขอเข้าสาย",
          description: "บันทึกคำขอวันนี้หรือย้อนหลังในเดือนปัจจุบัน แล้วตรวจรายการผู้ขอเข้าสาย",
          steps: ["เลือกคนและวันที่", "บันทึกคำขอ", "ตรวจรายการ"]
        },
        "coverage.html": {
          title: "จัดคนแทนประจำวัน",
          description: "เลือกวันที่ ดูว่าใครไม่มา แล้วจัดคนแทนทั้งวิชา ครูประจำชั้น และเวร",
          steps: ["เลือกวันที่", "ดูของค้างรายคน", "เลือกคนแทน"]
        },
        "duty.html": {
          title: "จัดตารางเวร",
          description: "กำหนดรูปแบบวัน × งาน แล้วสร้างหรือสลับเวรจริงของเดือน",
          steps: ["ตั้งรูปแบบวัน × งาน", "สร้างรายเดือน", "ตรวจและสลับเวร"]
        },
        "staff.html": {
          title: "จัดการทะเบียนบุคลากร",
          description: "ตรวจรายชื่อ จับคู่กับ Jibble และตั้งค่าเฉพาะรายคน",
          steps: ["ดึงรายชื่อ", "ตรวจข้อมูล", "บันทึก"]
        },
        "hr-settings.html": {
          title: "ตั้งค่างานบุคคล",
          description: "กำหนดช่วงผ่อนผันเข้าสาย ปีการศึกษา และโควตาวันลา",
          steps: ["เวลาทำงาน", "ปีการศึกษา", "โควตาวันลา"]
        },
        "teaching-gap.html": {
          title: "คาบที่ครูไม่ได้สอน",
          description: "ดูว่าครูขาดสอนวิชาไหนไปกี่คาบ เกินเกณฑ์แล้วต้องสอนชดกี่คาบ",
          steps: ["เลือกปีการศึกษา", "ดูวิชาที่เกินเกณฑ์", "บันทึกการสอนชด"]
        },
        "work-summary.html": {
          title: "เลือกรอบรายงาน",
          description: "เลือกรายเดือนหรือสะสมทั้งปี เพื่อดูภาพรวมเวลาทำงาน",
          steps: ["เลือกรอบ", "ดูภาพรวม", "เจาะรายคน"]
        },
        "duty-board.html": {
          title: "ตารางเวรของทุกคน",
          description: "ดูว่าใครเวรวันไหน เพื่อไปตกลงสลับเวรกันเองก่อนส่งคำขอ",
          steps: ["เลือกเดือน", "ดูตารางเวร", "ตกลงและส่งคำขอ"]
        }
      }
    },

    "general-affairs": {
      label: "ฝ่ายบริหารทั่วไป",
      kicker: "บริหารทั่วไป",
      home: "index.html",
      moduleHome: ["index.html", "ภาพรวมบริหารทั่วไป"],
      // รายงานนี้มีข้อมูลการทำงานรายครู — ซ่อนไว้ก่อน แล้วให้หน้าเว็บเปิดเฉพาะ
      // admin / ฝ่ายบริหารทั่วไป / ฝ่ายบุคลากรผ่าน applyRestrictedMenuAccess()
      reportOnly: ["homeroom-audit.html", "attendance-report.html", "absence-follow.html", "special-order.html", "sdq-report.html", "home-visit-report.html", "home-visit-settings.html",
        "pickup-settings.html", "saraban-receive.html", "saraban-order.html", "saraban-register.html"],
      groups: [
        {
          label: "สารบรรณ",
          saraban: true,
          items: [
            ["saraban-receive.html", "ลงรับหนังสือ"],
            ["saraban-order.html", "หนังสือรอสั่งการ"],
            ["saraban-register.html", "ทะเบียนหนังสือรับ"]
          ]
        },
        {
          label: "พัสดุ",
          supply: true,
          items: [
            ["supply-stock.html", "คลังวัสดุ"],
            ["assets.html", "ทะเบียนครุภัณฑ์"]
          ]
        },
        {
          label: "บันทึก",
          items: [
            ["daily-attendance.html", "เช็คชื่อรายวัน"],
            ["pickup.html", "รับนักเรียนกลับบ้าน"],
            ["sdq.html", "บันทึก SDQ"],
            ["home-visit.html", "บันทึกเยี่ยมบ้าน"],
            ["special-order.html", "สั่งพิเศษ (วัดตัว)"]
          ]
        },
        {
          label: "งานอนามัย",
          items: [
            ["kg-growth.html", "น้ำหนัก/ส่วนสูง", { kgHealth: "growth" }],
            ["kg-health.html", "บริการสุขภาพ", { kgHealth: "health" }]
          ]
        },
        {
          label: "บัตรนักเรียน",
          items: [
            ["student-cards.html", "พิมพ์บัตรนักเรียน"],
            ["card.html", "สแกนบัตรนักเรียน"]
          ]
        },
        {
          label: "กำหนดค่า",
          items: [
            ["homeroom.html", "ครูประจำชั้น"],
            ["home-visit-settings.html", "ขอบเขตเยี่ยมบ้าน"],
            ["pickup-settings.html", "ตั้งค่าการรับนักเรียน"]
          ]
        },
        {
          label: "รายงาน",
          items: [
            ["homeroom-audit.html", "รายงานเช็คชื่อ"],
            ["attendance-report.html", "การมาเรียนรายคน", { attendanceReport: true }],
            ["absence-follow.html", "ขาดเรียนติดต่อกัน"],
            ["sdq-report.html", "รายงาน SDQ"],
            ["home-visit-report.html", "รายงานเยี่ยมบ้าน"]
          ]
        }
      ],
      workflows: {
        "saraban-receive.html": { title:"ลงรับหนังสือ", card:"#file-card", description:"เลือก PDF กรอกรายละเอียด และวางตำแหน่งเกษียนก่อนส่งถึง ผอ.", steps:["เลือกไฟล์","กรอกรายละเอียด","ลงรับ"] },
        "saraban-order.html": { title:"หนังสือรอสั่งการ", card:"#waiting-card", description:"เปิดหนังสือ ตรวจตัวอย่างเกษียน แล้วบันทึกคำสั่ง", steps:["เลือกหนังสือ","เขียนเกษียน","ยืนยัน"] },
        "saraban-view.html": { title:"ดูหนังสือ", card:"#receipt-card", description:"เปิดหนังสือและติดตามการรับทราบหรือรายงานผล", steps:["เปิดหนังสือ","ดูความคืบหน้า"] },
        "saraban-register.html": { title:"ทะเบียนหนังสือรับ", card:"#register-filters", description:"ค้นหนังสือตามช่วงวันที่ และพิมพ์ทะเบียนที่แสดง", steps:["เลือกช่วงวันที่","ค้นหรือพิมพ์"] },
        "supply-stock.html": { title:"คลังวัสดุ", card:"#stock-workspace", steps:["ดูยอดคงเหลือ","รับเข้า จ่ายออก หรือตรวจนับ","ดูประวัติ"] },
        "assets.html": { title:"ทะเบียนครุภัณฑ์", card:"#asset-workspace", steps:["ค้นและเปิดทะเบียน","ลงทะเบียน","ติดตามซ่อมและตรวจสอบ"] },
        "asset.html": { title:"ครุภัณฑ์", card:"#asset-card", steps:["ดูข้อมูลครุภัณฑ์","แจ้งชำรุด"] },
        "student-cards.html": { title:"พิมพ์บัตรนักเรียน", card:"#print-controls", steps:["เลือกห้องและนักเรียน","พิมพ์บัตร"] },
        "card.html": { title:"สแกนบัตรนักเรียน", card:"#scanner-panel", steps:["เปิดกล้อง","ตรวจข้อมูลจากบัตร"] },
        "kg-growth.html": {
          title: "น้ำหนัก/ส่วนสูง (อนุบาล–ประถม)",
          description: "เลือกห้องและวันที่วัด ระบบแปลผลและบันทึกเมื่อออกจากช่อง",
          steps: ["เลือกห้องและวันที่", "กรอกค่าวัด", "ตรวจผล"]
        },
        "kg-health.html": {
          title: "บริการสุขภาพ (อนุบาล–ประถม)",
          description: "ดูและบันทึกรายการป้องกันโรคและตรวจสุขภาพรายห้อง",
          steps: ["เลือกปีและห้อง", "เปิดหรือเพิ่มรายการ", "ตรวจรายชื่อเด็ก"]
        },
        "home-visit-settings.html": { title:"ขอบเขตเยี่ยมบ้าน", description:"กำหนดกลุ่มนักเรียนที่ต้องเยี่ยมในแต่ละปีการศึกษา", steps:["เลือกปี","กำหนดกลุ่มเป้าหมาย","บันทึกขอบเขต"] },
        "pickup-settings.html": { title:"ตั้งค่าการรับนักเรียน", steps:["เปิดหรือปิดระบบ","กำหนดเวลา","บันทึกการตั้งค่า"] },
        "home-visit.html": { title:"บันทึกเยี่ยมบ้าน", description:"เลือกห้องและนักเรียน แล้วบันทึกผลเยี่ยมบ้าน", steps:["เลือกห้อง","เลือกนักเรียน","กรอกและบันทึก"] },
        "home-visit-report.html": { title:"รายงานเยี่ยมบ้าน", description:"ดูความคืบหน้าและผลเยี่ยมบ้านรายปี รายห้อง และรายคน", steps:["เลือกปี","ดูรายห้อง","ดูรายคน"] },
        "sdq.html": { title:"บันทึก SDQ", description:"เลือกห้อง แล้วกรอกแบบประเมินจุดแข็งและจุดอ่อนทีละคน ทั้งฉบับครู ผู้ปกครอง และนักเรียน", steps:["เลือกห้อง","เลือกนักเรียนและฉบับ","กรอกและบันทึก"] },
        "sdq-report.html": { title:"รายงาน SDQ", description:"ดูผลคัดกรองทั้งโรงเรียน รายห้อง และรายคน", steps:["เลือกปีและฉบับ","ดูภาพรวมและห้อง","ดูรายคน"] },
        "special-order.html": { title:"สั่งพิเศษ (วัดตัว)", description:"วัดขนาดนักเรียนเพื่อส่งรายการให้ฝ่ายการเงินสั่งร้าน", steps:["เลือกนักเรียน","กรอกขนาด","บันทึก"] },
        "daily-attendance.html": {
          title: "เช็คชื่อประจำวัน",
          description: "เลือกวันที่และห้อง แล้วเปลี่ยนเฉพาะนักเรียนที่ไม่ได้มา ก่อนบันทึกทั้งห้อง",
          steps: ["เลือกห้อง", "เปลี่ยนสถานะ", "บันทึก"]
        },
        "pickup.html": {
          title: "รับนักเรียนกลับบ้าน", card: "#pickup-workspace",
          steps: ["ดูรายการแจ้ง", "ตรวจผู้แจ้ง", "ยืนยันการส่งตัว"]
        },
        "homeroom.html": {
          title: "กำหนดครูประจำชั้น",
          description: "เลือกปี ตรวจทุกห้อง และผูกครูที่มีบัญชีพร้อมเช็คชื่อ",
          steps: ["เลือกปี", "ตรวจบัญชี", "กำหนดครู"]
        },
        "homeroom-audit.html": {
          title: "รายงานการเช็คชื่อประจำชั้น",
          description: "เลือกช่วงวัน แล้วตรวจข้อเท็จจริงรายห้อง รายครู และคนแทน",
          steps: ["เลือกช่วง", "เลือกมุมมอง", "ตรวจรายการ"]
        },
        "attendance-report.html": {
          title: "การมาเรียนรายคน",
          card: "#year-card",
          description: "เลือกห้อง แล้วกดชื่อนักเรียนเพื่อดูวันที่มาเรียนจากการเช็คชื่อของครูประจำชั้น",
          steps: ["เลือกห้อง", "เลือกช่วง", "ดูรายคน"]
        },
        "absence-follow.html": {
          title: "นักเรียนขาดเรียนติดต่อกัน",
          description: "เลือกปี ดูรายชื่อที่ขาดติดต่อกันถึงเกณฑ์ และพิมพ์หนังสือเตือนผู้ปกครอง",
          steps: ["เลือกปีการศึกษา", "ดูรายชื่อที่เข้าเกณฑ์", "พิมพ์หนังสือเตือน"]
        }
      }
    },

    finance: {
      label: "ฝ่ายการเงิน",
      kicker: "การเงิน",
      home: "index.html",
      moduleHome: ["index.html", "ภาพรวมการเงิน"],
      groups: [
        {
          label: "บันทึก",
          items: [
            ["savings-entry.html", "รับฝากออมทรัพย์"],
            ["savings-withdraw.html", "แจ้งเบิกออมทรัพย์"],
            ["transport-entry.html", "รับเงินค่ารถ"],
            ["purchase-request.html", "ขอซื้อของ"]
          ]
        },
        {
          label: "ฝ่ายการเงิน",
          items: [
            ["savings-payout.html", "จ่ายเงินคืนนักเรียน"],
            ["savings-remit.html", "รับเงินส่งจากครู"],
            ["transport-remit.html", "รับเงินค่ารถจากครู"],
            ["fee-assign.html", "ตั้งหนี้นักเรียน"],
            ["fee-payment.html", "รับเงินค่าใช้จ่าย"],
            ["special-orders.html", "สั่งพิเศษ"],
            ["scholarship-grant.html", "บันทึกทุนการศึกษา"],
            ["purchase-approve.html", "อนุมัติและจัดซื้อ"]
          ]
        },
        {
          label: "บัญชีโรงเรียน",
          items: [
            ["acc-entry.html", "บันทึกรับ-จ่าย"],
            ["acc-book.html", "สมุดเงินสด/ธนาคาร"],
            ["acc-report.html", "รายงานบัญชี"],
            ["acc-assets.html", "ค่าเสื่อมราคาครุภัณฑ์"],
            ["acc-accounts.html", "ผังบัญชี"]
          ]
        },
        {
          label: "กำหนดค่า",
          items: [
            ["savings-opening.html", "ยอดยกมาออมทรัพย์"],
            ["transport-settings.html", "ตั้งค่าค่ารถ"],
            ["transport-opening.html", "หนี้ค่ารถยกมา"],
            ["fee-settings.html", "ตั้งค่าค่าใช้จ่าย"],
            ["fee-stock.html", "คลังสินค้า"],
            ["scholarship-sources.html", "ทะเบียนแหล่งทุน"]
          ]
        },
        {
          label: "รายงาน",
          items: [
            ["savings-report.html", "รายงานออมทรัพย์"],
            ["transport-report.html", "รายงานค่ารถ"],
            ["fee-report.html", "รายงานค่าใช้จ่าย"],
            ["fee-profit.html", "รายงานกำไรสินค้า"],
            ["scholarship-report.html", "รายงานทุนการศึกษา"]
          ]
        }
      ],
      workflows: {
        "purchase-request.html": { title:"ขอซื้อของ", card:"#my-requests", description:"แจ้งของที่ต้องการและติดตามใบขอซื้อ", steps:["ระบุรายการ","ส่งให้ผู้จัดการ","รับของ"] },
        "purchase-approve.html": { title:"อนุมัติและจัดซื้อ", card:"#purchase-queue", description:"พิจารณาใบขอซื้อและบันทึกการจัดซื้อ", steps:["พิจารณา","จัดซื้อ","บันทึกยอด"] },
        "acc-entry.html": { title:"บันทึกรับ-จ่าย", card:"#entry-card", description:"ลงใบสำคัญและตรวจรายการบัญชีล่าสุด", steps:["เลือกชนิด","ระบุรายการ","บันทึก"] },
        "acc-book.html": { title:"สมุดเงินสด/ธนาคาร", card:"#book-filters", description:"ตรวจรับ จ่าย และยอดคงเหลือรายบัญชี", steps:["เลือกบัญชี","เลือกช่วงวันที่","ตรวจยอด"] },
        "acc-report.html": { title:"รายงานบัญชี", card:"#report-filters", description:"ดูรายรับ-รายจ่าย งบดุล และงบทดลองของโรงเรียน", steps:["เลือกงบ","เลือกช่วงเวลา","ตรวจยอด"] },
        "acc-assets.html": { title:"ค่าเสื่อมราคาครุภัณฑ์", card:"#asset-accounting", description:"ลงค่าเสื่อมประจำปีและตรวจยอดครุภัณฑ์กับบัญชี", steps:["เลือกงาน","ตรวจยอด","ลงบัญชีหรือออกรายงาน"] },
        "acc-accounts.html": { title:"ผังบัญชี", card:"#chart-card", description:"ดูผังบัญชีและยอดคงเหลือของโรงเรียน", steps:["ตรวจยอดตั้งต้น","ดูผังบัญชี"] },
        "savings-entry.html": {
          title: "รับฝากออมทรัพย์",
          description: "เลือกห้อง ตรวจการเช็คชื่อ และบันทึกยอดฝากของนักเรียนที่มาโรงเรียนวันนี้",
          steps: ["เลือกห้อง", "กรอกยอดฝาก", "บันทึกทั้งห้อง"]
        },
        "savings-opening.html": {
          title: "ยอดยกมาออมทรัพย์",
          description: "เลือกชั้นและห้อง แล้วนำเข้ายอดจากสมุดเดิมให้ครบก่อนเริ่มรับฝาก",
          steps: ["เลือกห้อง", "กรอกยอดยกมา", "บันทึก"]
        },
        "savings-withdraw.html": {
          title: "แจ้งเบิกออมทรัพย์",
          description: "เลือกห้อง ตรวจยอดที่เบิกได้ แล้วส่งคำขอเข้าคิวของฝ่ายการเงิน",
          steps: ["เลือกนักเรียน", "กรอกคำขอ", "ส่งเข้าคิว"]
        },
        "transport-entry.html": {
          title: "รับเงินค่ารถ",
          description: "เลือกห้อง ตรวจยอดค้างรายคน แล้วรับเงินสด หักออมทรัพย์ หรือหักทุน",
          steps: ["เลือกห้อง", "ตรวจยอดค้าง", "ยืนยันรายการ"]
        },
        "savings-payout.html": {
          title: "จ่ายเงินคืนนักเรียน",
          description: "จ่ายตามคิวเบิกออมทรัพย์ และคืนเงินที่ค้างของนักเรียนที่ออกแล้ว ทั้งสมุดออมทรัพย์และบัญชีทุน",
          steps: ["ตรวจคิว", "ยืนยันผู้รับ", "จ่ายเงิน"]
        },
        "savings-remit.html": {
          title: "รับเงินส่งจากครู",
          description: "เลือกห้อง ตรวจรายการฝากและเงินสด แล้วบันทึกการรับเงินด้วยยอดที่ตรงกัน",
          steps: ["เลือกห้อง", "นับเงิน", "ยืนยันรับเงิน"]
        },
        "savings-report.html": {
          title: "รายงานออมทรัพย์",
          description: "เลือกช่วงวัน ดูภาพรวมระดับโรงเรียน ห้อง และสมุดรายคน",
          steps: ["เลือกช่วง", "ดูรายห้อง", "ดูรายคน"]
        },
        "transport-remit.html": {
          title: "รับเงินค่ารถจากครู",
          description: "เลือกห้อง ตรวจรายการรับเงินสดค่ารถ แล้วบันทึกการรับเงินด้วยยอดที่ตรงกัน",
          steps: ["เลือกห้อง", "นับเงิน", "ยืนยันรับเงิน"]
        },
        "transport-report.html": {
          title: "รายงานค่ารถ",
          description: "เลือกช่วงวัน ดูยอดที่เก็บได้และยอดค้างชำระสะสมระดับโรงเรียนถึงรายคน",
          steps: ["เลือกช่วง", "ดูรายห้อง", "ดูรายคน"]
        },
        "transport-settings.html": {
          title: "ตั้งค่าค่ารถ",
          description: "ตั้งโซนและอัตรา ผูกนักเรียน แล้วประกาศยอดที่จะเก็บรายเดือน",
          steps: ["ตั้งโซน", "ผูกนักเรียน", "ประกาศยอด"]
        },
        "transport-opening.html": {
          title: "หนี้ค่ารถยกมา",
          description: "เลือกปี ชั้น และห้อง แล้วบันทึกเฉพาะหนี้ค่ารถที่แก้จากข้อมูลต้นทางไม่ได้",
          steps: ["เลือกห้อง", "ตรวจยอดระบบ", "บันทึกหนี้ยกมา"],
          card: "#selector-card"
        },
        "fee-settings.html": {
          title: "ตั้งค่าค่าใช้จ่าย",
          description: "กำหนดรายการ อัตรา ราคา เงินอุดหนุน และโปรโมชั่นก่อนตั้งหนี้ให้นักเรียน",
          steps: ["เลือกรายการ", "กำหนดอัตรา", "ตรวจและบันทึก"]
        },
        "fee-stock.html": {
          title: "คลังสินค้า",
          description: "ตรวจยอดคงเหลือ ตั้งยอดยกมา รับสินค้าเข้า และปรับยอดพร้อมเหตุผล",
          steps: ["ตรวจยอดยกมา", "บันทึกการเคลื่อนไหว", "ดูประวัติ"]
        },
        "fee-assign.html": {
          title: "ตั้งหนี้นักเรียน",
          description: "เลือกห้องและชนิดรายการ ตรวจรายชื่อ อัตรา และยอดรวมก่อนตั้งหนี้",
          steps: ["เลือกห้อง", "เลือกรายการ", "ตรวจและบันทึก"]
        },
        "fee-payment.html": {
          title: "รับเงินค่าใช้จ่ายนักเรียน",
          description: "เลือกนักเรียน ตรวจรายการค้าง แล้วผูกเงินที่รับเข้ากับแต่ละบรรทัด",
          steps: ["เลือกนักเรียน", "จัดยอดที่รับ", "ยืนยันและเปิดเอกสาร"]
        },
        "fee-report.html": {
          title: "รายงานค่าใช้จ่ายนักเรียน",
          description: "ดูยอดเรียกเก็บ ส่วนลด และยอดค้างจากระดับห้องถึงรายการรายคน",
          steps: ["ดูรายห้อง", "ดูรายคน", "ตรวจรายการ"]
        },
        "fee-profit.html": {
          title: "รายงานกำไรสินค้า",
          description: "ดูยอดรับจริง ทุน กำไร และยอดค้างเก็บของสินค้าคลังปกติกับสั่งพิเศษ",
          steps: ["เลือกช่วงเวลา", "เลือกชนิดสินค้า", "ตรวจผลรายสินค้า"]
        },
        "scholarship-grant.html": {
          title: "บันทึกทุนการศึกษา",
          description: "เลือกปี ห้อง และนักเรียน แล้วบันทึกรับทุนหรือยอดยกมาพร้อมตรวจประวัติ",
          steps: ["เลือกนักเรียน", "กรอกรายการ", "ยืนยันบันทึก"]
        },
        "scholarship-report.html": {
          title: "รายงานทุนการศึกษา",
          description: "ดูยอดทุนจากระดับห้องถึงรายคน และสรุปรายแหล่งทุนโดยไม่แยกการใช้เงิน",
          steps: ["ดูรายห้อง", "ดูรายคน", "ดูแหล่งทุน"]
        },
        "scholarship-sources.html": {
          title: "ทะเบียนแหล่งทุน",
          description: "เพิ่ม แก้ และปิดใช้งานรายชื่อผู้ให้ทุนก่อนบันทึกรายการรับทุน",
          steps: ["เพิ่มแหล่งทุน", "ตรวจรายการ", "เปิดหรือปิดใช้"]
        }
      }
    }
  };

  // ---------- หาว่าหน้านี้อยู่ฝ่ายไหน จากโฟลเดอร์ใน URL ----------
  // ไอคอนภาพรวมใช้ชุดเดียวกับ dashboard — ลิงก์งานอื่นคงข้อความเดิม
  const icon = paths => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
  const dashboardIcon = icon('<rect x="3" y="3" width="7.5" height="9" rx="2"/><rect x="13.5" y="3" width="7.5" height="5.5" rx="2"/><rect x="13.5" y="11.5" width="7.5" height="9.5" rx="2"/><rect x="3" y="15" width="7.5" height="6" rx="2"/>');
  const moduleIcons = {
    academic: icon('<path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M7 9v5c0 1.7 2.2 3 5 3s5-1.3 5-3V9"/>'),
    finance: icon('<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M16 15h2"/>'),
    personnel: icon('<circle cx="9" cy="8" r="3.2"/><path d="M3 19c.6-3 3-5 6-5s5.4 2 6 5"/><path d="M16 5.5a3 3 0 0 1 0 5.6M18 14.5c1.6.7 2.6 2.3 3 4.5"/>'),
    "general-affairs": icon('<path d="M4 21V10l8-6 8 6v11"/><path d="M9 21v-6h6v6"/>')
  };
  const signoutIcon = icon('<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H4"/>');
  const signoutLabel = "ออกจากระบบ";
  const adminIcons = {
    "link-permissions": icon('<path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6z"/><path d="m9 12 2 2 4-4"/>'),
    "link-handover": icon('<path d="M7 7h13l-3-3M17 17H4l3 3"/>')
  };
  const menuUrl = href => {
    const target = new URL(href, appRootUrl);
    if (shellVersion) target.searchParams.set("v", shellVersion);
    return target.href;
  };
  const [departmentGroup, adminGroup] = MODULES.system.groups;
  const [scanPage, scanLabel] = MODULES["general-affairs"].groups
    .flatMap(group => group.items).find(([href]) => href === "card.html");
  const scan = Object.freeze({
    href: menuUrl("general-affairs/" + scanPage),
    label: scanLabel,
    icon: icon('<path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/><path d="M8 8h3v3H8zM14 8h2v2M8 14h2v2M14 14h2v2"/>')
  });
  // เปิดข้อมูลก่อน guard: dashboard ใช้หน้าตาเดิม แต่เมนูมาจาก MODULES ที่เดียว
  Object.defineProperty(window, "crsShellMenu", { value: Object.freeze({
    dashboard: Object.freeze({ href: menuUrl("dashboard.html"), label: "ภาพรวม", icon: dashboardIcon }),
    scan,
    signout: Object.freeze({ label: signoutLabel, icon: signoutIcon, className: "crs-signout" }),
    departmentsLabel: departmentGroup.label,
    departments: Object.freeze(departmentGroup.items.map(([href, label, metadata]) => Object.freeze({
      href: menuUrl(href), label, short: metadata.short, icon: moduleIcons[href.split("/")[0]]
    }))),
    admin: Object.freeze({ label: adminGroup.label, items: Object.freeze(adminGroup.items.map(([href, label, metadata]) => Object.freeze({
      id: metadata.id, href: menuUrl(href), label, icon: adminIcons[metadata.id]
    }))) })
  }) });

  // ปุ่มกลางใช้ได้ทั้ง shell และ dashboard ที่ไม่มี header .nav
  if (!document.getElementById("crs-signout-style")) {
    const style = document.createElement("style");
    style.id = "crs-signout-style";
    style.textContent = `
      a.crs-signout, button.crs-signout { box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 7px; flex: 0 0 auto; min-height: 44px; margin: 0; padding: 0 12px; border: 1px solid rgba(255,140,130,.35); border-radius: 11px; color: #ffc9c4; background: rgba(163,45,45,.22); font: 600 14px/1.6 Sarabun, sans-serif; text-decoration: none; white-space: nowrap; cursor: pointer; transition: color .16s ease, background .16s ease; }
      .academic-shell .nav a.crs-signout { color: #ffc9c4 !important; background: rgba(163,45,45,.22) !important; border: 1px solid rgba(255,140,130,.35); }
      a.crs-signout:hover, button.crs-signout:hover, .academic-shell .nav a.crs-signout:hover { background: rgba(163,45,45,.42) !important; color: #fff !important; }
      a.crs-signout svg, button.crs-signout svg, .academic-shell .nav a.crs-signout svg { width: 18px; height: 18px; flex: 0 0 auto; color: currentColor; }
      a.crs-signout--light, button.crs-signout--light { color: var(--danger,#a32d2d); background: var(--danger-soft,#fceaea); border-color: rgba(163,45,45,.28); }
      a.crs-signout--light:hover, button.crs-signout--light:hover { background: #f7dada !important; color: var(--danger,#a32d2d) !important; }
      a.crs-signout:focus-visible, button.crs-signout:focus-visible { outline: 2px solid var(--mint,#7fe0c4); outline-offset: 2px; }
      a.crs-signout--light:focus-visible, button.crs-signout--light:focus-visible { outline-color: var(--danger,#a32d2d); }
    `;
    document.head.appendChild(style);
  }

  const staffClient = () => import(new URL("supabase-client.js?v=20261227-7", appRootUrl).href);
  async function getStaffUser() {
    const { sb } = await staffClient();
    const { data: { session } } = await sb.auth.getSession();
    return session?.user ?? null;
  }

  function initializeStaffBottomBar() {
    if (!window.matchMedia || !document.body) return;
    const narrow = window.matchMedia("(max-width: 1023px)");
    const isHome = window.location.pathname === new URL(dashboardUrl).pathname;
    const isScanPage = window.location.pathname === new URL(scan.href).pathname;
    const countPrefix = "crs.my-alerts-count:";
    const maxCountAge = 30 * 60 * 1000;
    const styles = document.createElement("style");
    styles.textContent = `
      .staff-bottom-nav, a.crs-side-scan { display:none; }
      @media screen and (min-width:1024px) {
        a.crs-side-scan {
          --scan-mint:var(--shell-mint,var(--mint,#7fe0c4));
          --scan-ink:var(--shell-emerald-night,var(--emerald-night,#04241d));
          position:relative; box-sizing:border-box; display:flex; align-items:center; gap:10px; flex:none;
          min-height:46px; margin:0 0 8px; padding:0 12px; border-radius:13px;
          background:var(--scan-mint); color:var(--scan-ink); font-size:15px; font-weight:700; text-decoration:none;
        }
        .shell-sidebar a.crs-side-scan { margin:12px 4px 0; }
        a.crs-side-scan svg { width:22px; height:22px; flex:none; }
        a.crs-side-scan:hover { text-decoration:underline; }
        a.crs-side-scan:focus-visible { outline:2px solid var(--scan-mint); outline-offset:2px; }
      }
      @media screen and (max-width:1023px) {
        .staff-nav-ready { --shell-bottom-bar:calc(92px + env(safe-area-inset-bottom)); scroll-padding-bottom:var(--shell-bottom-bar); }
        .staff-nav-ready body:not(:has(#dashboard-title))::after { content:""; display:block; height:var(--shell-bottom-bar); }
        .staff-nav-ready main:has(> .dash-grid) { padding-bottom:var(--shell-bottom-bar); }
        .staff-menu-ready header .nav, .staff-menu-ready main button[data-dashboard-signout] { display:none !important; }
        .staff-bottom-nav {
          --staff-nav-bg:#04241d; --staff-nav-active:#7fe0c4; --staff-nav-ink:#fff;
          box-sizing:border-box; position:fixed; inset:auto 12px calc(12px + env(safe-area-inset-bottom));
          z-index:8; display:grid; grid-template-columns:repeat(5,minmax(0,1fr));
          gap:4px; max-width:560px; margin-inline:auto; padding:6px; border-radius:22px;
          background:var(--staff-nav-bg); box-shadow:0 12px 30px -12px var(--staff-nav-bg);
          font-family:Sarabun,sans-serif;
        }
        .staff-nav-editing .staff-bottom-nav { display:none; }
        .staff-nav-covered .staff-bottom-nav { display:none; }
        .staff-bottom-nav a, .staff-bottom-nav button {
          box-sizing:border-box; position:relative; display:grid; place-content:center; justify-items:center; gap:2px;
          min-width:0; min-height:52px; margin:0; padding:4px 2px; border:0; border-radius:16px;
          background:none; color:var(--staff-nav-ink); font:600 12px/1.25 Sarabun,sans-serif;
          text-decoration:none; white-space:nowrap; cursor:pointer;
        }
        .staff-bottom-nav svg { width:22px; height:22px; }
        .staff-bottom-nav [aria-current="page"], .staff-bottom-nav [data-staff-open="menu"][aria-expanded="true"] {
          background:var(--staff-nav-active); color:var(--staff-nav-bg);
        }
        .staff-bottom-nav a.staff-nav-scan { margin-top:-17px; align-content:end; padding-top:0; }
        .staff-nav-scan-icon {
          --scan-green:#159a7c;
          box-sizing:border-box; display:grid; place-items:center; width:48px; height:48px;
          border:3px solid var(--shell-bg,var(--bg,#f7f8f7)); border-radius:50%;
          background:linear-gradient(145deg,var(--scan-green),var(--teal,#0f6e56)); color:var(--staff-nav-ink);
        }
        .staff-nav-scan-icon svg { width:24px; height:24px; }
        .staff-bottom-nav a.staff-nav-scan[aria-current="page"] {
          background:none; color:var(--staff-nav-active); font-weight:700;
        }
        .staff-nav-scan[aria-current="page"] .staff-nav-scan-icon { box-shadow:0 0 0 2px var(--staff-nav-active); }
        .staff-bottom-nav :focus-visible { outline:2px solid var(--staff-nav-active); outline-offset:2px; }
        .staff-nav-count {
          position:absolute; top:2px; left:calc(50% + 5px); min-width:18px; padding:2px 4px; border-radius:20px;
          background:var(--staff-nav-active); color:var(--staff-nav-bg); font-size:11px; text-align:center;
        }
        .staff-nav-count[hidden] { display:none; }
      }
      @media print { .staff-bottom-nav { display:none !important; } }
    `;
    document.head.appendChild(styles);
    const bar = document.createElement("nav");
    bar.className = "staff-bottom-nav";
    bar.setAttribute("aria-label", "เมนูด้านล่าง");
    bar.innerHTML = `
      <a href="${menuUrl("dashboard.html")}" aria-label="หน้าแรก"${isHome ? ' aria-current="page"' : ""}>${dashboardIcon}<span>หน้าแรก</span></a>
      <button type="button" data-staff-open="search" aria-label="ค้นหา" aria-expanded="false" disabled>${icon('<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>')}<span>ค้นหา</span></button>
      <a class="staff-nav-scan" href="${scan.href}" aria-label="${scan.label}"${isScanPage ? ' aria-current="page"' : ""}><span class="staff-nav-scan-icon">${scan.icon}</span><span>สแกนบัตร</span></a>
      <a href="${isHome ? "#my-alerts" : menuUrl("dashboard.html") + "#my-alerts"}" aria-label="แจ้งเตือน">${icon('<path d="M5 17h14l-2-4V9a5 5 0 0 0-10 0v4zm4 3a3 3 0 0 0 6 0"/>')}<span>แจ้งเตือน</span><span class="staff-nav-count" aria-hidden="true" hidden></span></a>
      <button type="button" data-staff-open="menu" aria-label="เมนู" aria-expanded="false" disabled>${icon('<path d="M4 6h16M4 12h16M4 18h16"/>')}<span>เมนู</span></button>
    `;
    document.body.appendChild(bar);
    document.documentElement.classList.add("staff-nav-ready");
    const observeForms = () => {
      const forms = [...document.querySelectorAll(".overlay, .modal-overlay, .crop-dialog, #detail-shade")];
      if (!forms.length) return;
      const syncCoverage = () => {
        const covered = forms.some(form => window.getComputedStyle(form).display !== "none");
        document.documentElement.classList.toggle("staff-nav-covered", covered);
      };
      const observer = new MutationObserver(syncCoverage);
      forms.forEach(form => observer.observe(form, { attributes: true, attributeFilter: ["hidden", "class"] }));
      window.addEventListener("resize", syncCoverage);
      syncCoverage();
    };
    // สคริปต์ในส่วนหัวทำงานก่อนเบราว์เซอร์อ่านถึงฟอร์มในหน้า
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", observeForms, { once: true });
    } else {
      observeForms();
    }
    const countBadge = bar.querySelector(".staff-nav-count");
    const alertLink = countBadge.parentElement;
    let expiresTimer;
    function displayCount(count, at) {
      clearTimeout(expiresTimer);
      const age = Date.now() - at;
      const visible = Number.isInteger(count) && count > 0 && age >= 0 && age <= maxCountAge;
      countBadge.hidden = !visible;
      countBadge.textContent = visible ? (count > 99 ? "99+" : String(count)) : "";
      alertLink.setAttribute("aria-label", visible ? `แจ้งเตือน ${count} รายการ` : "แจ้งเตือน");
      if (visible) expiresTimer = setTimeout(() => displayCount(0), maxCountAge - age + 1);
    }
    async function readCount() {
      if (!narrow.matches) return;
      try {
        if (!Object.keys(sessionStorage).some(key => key.startsWith(countPrefix))) {
          displayCount(0);
          return;
        }
        const user = await getStaffUser();
        const saved = user && JSON.parse(sessionStorage.getItem(countPrefix + user.id));
        displayCount(saved?.count, saved?.at);
      } catch {
        displayCount(0);
      }
    }
    window.crsStaffNavigation = {
      publishAlertCount(userId, count) {
        if (!userId) return;
        const at = Date.now();
        try { sessionStorage.setItem(countPrefix + userId, JSON.stringify({ count, at })); } catch { /* ยังแสดงในหน้าปัจจุบัน */ }
        displayCount(count, at);
      }
    };
    const editable = 'input:not([type="checkbox"],[type="radio"],[type="button"],[type="range"],[type="submit"],[type="reset"],[type="image"],[type="file"],[type="hidden"]),textarea,select,[contenteditable]:not([contenteditable="false"])';
    const syncFocus = () => {
      const editing = Boolean(document.activeElement?.closest(editable));
      document.documentElement.classList.toggle("staff-nav-editing", narrow.matches && editing);
    };
    document.addEventListener("focusin", syncFocus);
    document.addEventListener("focusout", () => queueMicrotask(syncFocus));
    narrow.addEventListener("change", () => { syncFocus(); void readCount(); });
    window.addEventListener("pageshow", readCount);
    return bar;
  }

  const staffBottomBar = initializeStaffBottomBar();

  const staffModuleLabels = {
    academic: "วิชาการ", finance: "การเงิน", personnel: "บุคคล",
    "general-affairs": "บริหารทั่วไป", system: MODULES.system.label
  };

  function staffLocation() {
    const path = window.location.pathname;
    const segments = path.split("/").filter(Boolean);
    const directory = path.endsWith("/");
    const folder = segments.at(directory ? -1 : -2);
    const page = directory ? "" : segments.at(-1);
    const isSystem = MODULES.system.groups.some(group => group.items.some(([href]) => href === page));
    const moduleKey = Object.hasOwn(MODULES, folder) ? folder : isSystem ? "system" : "academic";
    return { moduleKey, current: page || MODULES[moduleKey].home };
  }

  const currentMenuPage = (moduleKey, page) =>
    moduleKey === "academic" && page === "transcript-courses.html" ? "transcript-print.html" : page;

  let academicUsesCompetency = true;
  let syncAcademicCompetencyNav = () => {};
  const menuItemLabel = (moduleKey, name, label) =>
    moduleKey === "academic" && !academicUsesCompetency && name === "competency-entry.html" ? "กรอกผลกิจกรรม" : label;

  function staffMenuGroups(moduleKey) {
    const module = MODULES[moduleKey];
    const groups = module.moduleHome ? [{ label: "ภาพรวม", items: [module.moduleHome] }, ...module.groups] : module.groups;
    return groups.map(group => ({
      label: group.label,
      items: group.items.map(([name, label, metadata]) => ({
        name,
        label: menuItemLabel(moduleKey, name, label),
        metadata,
        href: moduleKey === "system" ? name : moduleKey + "/" + name,
        supply: group.supply,
        saraban: group.saraban
      }))
    }));
  }

  const staffGateChecks = new Map();
  const incompleteMenuResults = new WeakSet();
  // ด่านการเงินปกติอิง FINANCE_PAGES · กรณีโหลดโมดูลไม่ได้ แสดงเฉพาะหน้าที่รู้ว่าไม่มีด่านในเมนู
  const staffFinanceUngated = new Set([
    "savings-entry.html", "savings-withdraw.html", "transport-entry.html", "purchase-request.html"
  ]);
  const leaveMenuPages = new Set(["leave-request.html", "leave-approve.html", "leave-print.html"]);
  let currentKgEntryVisibility;

  function readStaffMenuCache(key) {
    try { return sessionStorage.getItem(key); } catch { return null; }
  }

  function saveStaffMenuCache(key, value) {
    try { sessionStorage.setItem(key, value); } catch { /* ยังใช้ผลในหน้านี้ได้ */ }
  }

  async function loadAcademicCompetencyMenu(userId) {
    const key = "crs.competency-menu:" + userId;
    const saved = readStaffMenuCache(key);
    if (saved === "1" || saved === "0") return { visible: saved === "1", failed: false };
    try {
      const client = await staffClient();
      const visible = await client.hasActiveCompetencyCurriculum();
      saveStaffMenuCache(key, visible ? "1" : "0");
      return { visible, failed: false };
    } catch {
      return { visible: true, failed: true };
    }
  }

  window.crsClearCompetencyMenuCache = nextVisible => {
    try {
      for (const key of Object.keys(sessionStorage)) {
        if (key.startsWith("crs.competency-menu:") || (key.startsWith("crs.menu-visible:") && key.endsWith(":academic"))) {
          sessionStorage.removeItem(key);
        }
      }
    } catch { /* ข้ามเมื่อ sessionStorage ใช้งานไม่ได้ */ }
    for (const key of [...staffGateChecks.keys()]) {
      if (key.endsWith(":competencyMenu")) staffGateChecks.delete(key);
    }
    if (typeof nextVisible === "boolean") {
      academicUsesCompetency = nextVisible;
      syncAcademicCompetencyNav();
    }
  };

  function staffGate(userId, key, load) {
    const cacheKey = userId + ":" + key;
    if (!staffGateChecks.has(cacheKey)) {
      const task = Promise.resolve().then(load).catch(error => {
        staffGateChecks.delete(cacheKey);
        throw error;
      });
      staffGateChecks.set(cacheKey, task);
    }
    return staffGateChecks.get(cacheKey);
  }

  function staffProjectApproval(userId) {
    return staffGate(userId, "projectApproval", async () => (await staffClient()).isProjectApprover());
  }

  function staffMenuRequirements(key, item, legacyPage) {
    const legacy = legacyPage !== undefined;
    const gates = [];
    const { name, metadata } = item;
    const mod = MODULES[key];
    if (key === "academic") {
      if (metadata?.kgEntry && legacyPage !== "kg-entry.html") gates.push("kgEntry");
      if (metadata?.kgBook) gates.push("kgBook");
      if (metadata?.academicDepartment) gates.push("academicDepartment");
      if (!legacy && name === "project-approval.html") gates.push("projectApproval");
    } else if (key === "personnel") {
      if (metadata?.leaveApproval) gates.push("leaveApproval");
      if (mod.hrOnly?.includes(name) && (!legacy || leaveMenuPages.has(legacyPage))) gates.push("hr");
    } else if (key === "general-affairs") {
      if (metadata?.attendanceReport) {
        if (legacyPage !== "attendance-report.html") gates.push("attendance");
      } else if (!legacy && mod.reportOnly?.includes(name)) {
        gates.push("reports");
      }
      if (item.supply) gates.push("supply");
      if (item.saraban && !legacyPage?.startsWith("saraban-")) gates.push("saraban");
      if (metadata?.kgHealth) gates.push("kgHealth");
    } else if (key === "system" && !legacy && mod.adminOnly?.includes(name)) {
      gates.push("admin");
    }
    return gates;
  }

  function fallbackStaffMenu(moduleKey) {
    const items = staffMenuGroups(moduleKey).flatMap(group => group.items);
    const ungated = moduleKey === "finance"
      ? items.filter(item => staffFinanceUngated.has(item.name))
      : items.filter(item => staffMenuRequirements(moduleKey, item).length === 0);
    const result = new Set(ungated.map(item => item.href));
    incompleteMenuResults.add(result);
    return result;
  }

  async function resolveMenuVisibility(moduleKey, { legacyPage, user: knownUser, hrefs } = {}) {
    if (!Object.hasOwn(staffModuleLabels, moduleKey)) return new Set();
    const items = staffMenuGroups(moduleKey).flatMap(group => group.items).filter(item => !hrefs || hrefs.has(item.href));
    const user = knownUser ?? await getStaffUser();
    if (!user) return new Set();
    // ให้สร้างเมนูฝ่ายที่มีรายการใหม่ตามสิทธิ์อีกครั้งในแท็บที่เคยเปิด
    const menuRevision = moduleKey === "academic" ? "v5" : moduleKey === "general-affairs" ? "v5" : "v2";
    const cacheKey = "crs.menu-visible:" + menuRevision + ":" + user.id + ":" + moduleKey;
    const persistent = legacyPage === undefined && !hrefs;
    const cached = legacyPage === undefined || moduleKey === "finance" ? readStaffMenuCache(cacheKey) : null;
    if (cached) {
      try {
        const stored = JSON.parse(cached);
        if (Array.isArray(stored)) {
          const cachedSet = new Set(items.filter(item => stored.includes(item.href)).map(item => item.href));
          if (moduleKey === "academic") {
            const savedComp = readStaffMenuCache("crs.competency-menu:" + user.id);
            if (savedComp === "0") {
              academicUsesCompetency = false;
              cachedSet.delete("academic/competency-core.html");
            } else if (savedComp === "1") {
              academicUsesCompetency = true;
            }
          }
          return cachedSet;
        }
      } catch { /* ตรวจสิทธิ์อีกครั้งเมื่อแคชอ่านไม่ได้ */ }
    }

    const client = await staffClient();
    const { sb } = client;
    const userId = user.id;
    const check = (key, load) => staffGate(userId, key, load);
    let complete = true;
    const maybe = async promise => {
      try { return await promise; }
      catch { complete = false; return false; }
    };
    let visible;
    if (moduleKey === "finance") {
      const ordinary = items.filter(item => !Object.hasOwn(client.FINANCE_PAGES, item.name) &&
        !["purchase-approve.html", "acc-assets.html"].includes(item.name)).map(item => item.name);
      const allowed = new Set(ordinary);
      const needsFinance = items.some(item => Object.hasOwn(client.FINANCE_PAGES, item.name) || item.name === "acc-assets.html");
      const needsPurchase = items.some(item => item.name === "purchase-approve.html");
      if (needsFinance || needsPurchase) {
        const roles = await maybe(check("financeRoles", () => client.getFinanceRoles()));
        if (roles?.failed) complete = false;
        if (roles && needsFinance) {
          const verified = await maybe(check("financeHrefs", () => client.financeVisibleHrefs(roles, userId)));
          for (const name of verified || []) allowed.add(name);
          if (allowed.has("acc-entry.html")) allowed.add("acc-assets.html");
        }
        if (roles && needsPurchase) {
          const purchase = await maybe(check("purchase", async () => {
            const { getPurchaseAccess } = await import(new URL("finance/purchase-core.js?v=20261215-1", appRootUrl).href);
            return getPurchaseAccess(roles);
          }));
          if (purchase?.failed) complete = false;
          if (purchase?.view) allowed.add("purchase-approve.html");
        }
      }
      visible = new Set(items.filter(item => allowed.has(item.name)).map(item => item.href));
    } else {
      const department = name => check("department:" + name, () => client.checkDepartment(name));
      const leave = () => check("leave", () => client.getLeaveApprovalRoles());
      const rpcAllowed = async result => {
        const { data, error } = await result;
        if (error) throw error;
        return data === true;
      };
      const rooms = activeOnly => check("rooms:" + activeOnly, () =>
        client.loadMyHomeroomRooms(userId, activeOnly ? { activeOnly: true } : undefined));
      const kgAccess = () => check("kgAccess", () => client.getKgEntryAccess(userId));
      const hasKgRoom = async () => [...(await rooms(true)).values()].some(year => [...year].some(room => room.startsWith("อ.")));
      const gates = {
        academicDepartment: () => check("department:วิชาการ", () => rpcAllowed(sb.rpc("has_department", { p_department:"วิชาการ" }))),
        kgEntry: async () => {
          const { allowed, failed } = await check("kgEntry", async () => {
            if (currentKgEntryVisibility !== undefined) return { allowed: currentKgEntryVisibility };
            const key = "crs.kg-entry-menu:" + userId;
            const saved = readStaffMenuCache(key);
            if (saved === "1" || saved === "0") return { allowed: saved === "1" };
            const { data, error } = await sb.from("subjects").select("id").eq("level", "อนุบาล").eq("owner_id", userId).limit(1);
            const allowed = Boolean(data?.length) || (await kgAccess()).canViewAll || await hasKgRoom();
            if (!error) saveStaffMenuCache(key, allowed ? "1" : "0");
            return { allowed, failed: Boolean(error) };
          });
          if (failed) complete = false;
          return allowed;
        },
        kgBook: () => check("kgBook", async () => {
          const key = "crs.kg-book-menu:" + userId;
          const saved = readStaffMenuCache(key);
          if (saved === "1" || saved === "0") return saved === "1";
          const allowed = (await kgAccess()).canViewAll || await hasKgRoom();
          saveStaffMenuCache(key, allowed ? "1" : "0");
          return allowed;
        }),
        leaveApproval: async () => (await leave()).view,
        hr: async () => (await leave()).hr,
        attendance: () => check("attendance", async () =>
          await department("บริหารทั่วไป") || [...(await rooms(false)).values()].some(byYear => byYear.size)),
        reports: async () => {
          const [general, personnel] = await Promise.all([department("บริหารทั่วไป"), department("บุคลากร")]);
          return general || personnel;
        },
        supply: () => check("supply_can_read", () => rpcAllowed(sb.rpc("supply_can_read"))),
        saraban: () => check("saraban_is_clerk", () => rpcAllowed(sb.rpc("saraban_is_clerk"))),
        kgHealth: () => check("kgHealth", async () => {
          const key = "crs.ga-health-menu:v3:" + userId;
          const saved = readStaffMenuCache(key);
          if (saved === "11" || saved === "00") return saved === "11";
          let allowed = (await client.getKgHealthAccess(userId)).canViewAll;
          if (!allowed) {
            const [years, byYear] = await Promise.all([sb.from("academic_years").select("year,start_date"), rooms(true)]);
            if (years.error) throw years.error;
            const today = client.toDateStr(client.bangkokNow());
            const year = (years.data || []).filter(row => row.start_date && row.start_date <= today)
              .sort((a, b) => b.start_date.localeCompare(a.start_date))[0]?.year;
            allowed = [...(byYear.get(String(year)) || [])].some(room => room.startsWith("อ.") || room.startsWith("ป."));
          }
          saveStaffMenuCache(key, allowed ? "11" : "00");
          return allowed;
        }),
        projectApproval: () => staffProjectApproval(userId),
        admin: () => check("admin", async () => (await client.getProfile(userId))?.role === "admin"),
      };
      const checks = new Map();
      const decisions = await Promise.all(items.map(async item => {
        const required = staffMenuRequirements(moduleKey, item, legacyPage);
        const results = await Promise.all(required.map(key => {
          if (!checks.has(key)) checks.set(key, maybe(gates[key]()));
          return checks.get(key);
        }));
        return results.every(Boolean) ? item.href : null;
      }));
      visible = new Set(decisions.filter(Boolean));
      if (moduleKey === "academic") {
        const comp = await check("competencyMenu", () => loadAcademicCompetencyMenu(userId));
        academicUsesCompetency = comp.visible;
        if (comp.failed) complete = false;
        if (!comp.visible) visible.delete("academic/competency-core.html");
      }
    }
    if (!complete) incompleteMenuResults.add(visible);
    if (persistent && complete) saveStaffMenuCache(cacheKey, JSON.stringify([...visible]));
    return visible;
  }

  function initializeStaffMenu(bar) {
    if (!bar) return;
    const dialog = document.createElement("dialog");
    if (typeof dialog.showModal !== "function") return;
    const styles = document.createElement("style");
    styles.textContent = `
      html.staff-menu-open, html.staff-menu-open body { overflow:hidden !important; }
      .staff-menu {
        --menu-ink:var(--ink,#1f2a2e); --menu-muted:var(--muted,#5f6b70);
        --menu-line:var(--line,#dfe4e3); --menu-teal:var(--teal,#0f6e56);
        --menu-tint:var(--teal-soft,#e1f5ee); --menu-paper:var(--white,#fff);
        box-sizing:border-box; position:fixed; inset:0; margin:0; padding:0; border:0;
        width:100%; height:100%; max-width:none; max-height:none;
        color:var(--menu-ink); background:var(--menu-paper); font:16px/1.5 Sarabun,sans-serif;
      }
      .staff-menu[open] { display:flex; flex-direction:column; overflow:hidden; }
      .staff-menu::backdrop { background:rgba(4,36,29,.44); }
      @media (min-width:700px) { .staff-menu { width:380px; inset-inline-end:auto; } }
      .staff-menu-head, .staff-menu-footer { flex:none; padding:12px max(16px,env(safe-area-inset-right)) 12px max(16px,env(safe-area-inset-left)); }
      .staff-menu-head { padding-top:max(12px,env(safe-area-inset-top)); border-bottom:1px solid var(--menu-line); }
      .staff-menu-footer { padding-bottom:max(12px,env(safe-area-inset-bottom)); border-top:1px solid var(--menu-line); }
      .staff-menu-title-row, .staff-menu-chips { display:flex; gap:8px; }
      .staff-menu-title-row { justify-content:space-between; align-items:center; }
      .staff-menu h2 { margin:0; font-size:19px; }
      .staff-menu button:not(.crs-signout), .staff-menu a {
        box-sizing:border-box; min-height:44px; color:inherit; font:inherit; cursor:pointer;
      }
      .staff-menu button:not(.crs-signout) { border:1px solid var(--menu-line); border-radius:10px; background:var(--menu-paper); padding:6px 10px; }
      .staff-menu :focus-visible { outline:2px solid var(--menu-teal); outline-offset:2px; }
      .staff-menu-account { display:flex; align-items:center; gap:8px; color:var(--menu-teal) !important; font-weight:700 !important; overflow-wrap:anywhere; }
      .staff-menu svg { width:18px; height:18px; flex:none; vertical-align:middle; }
      .staff-menu label { display:block; margin:2px 0 4px; font-size:14px; color:var(--menu-muted); }
      .staff-menu input { box-sizing:border-box; width:100%; min-height:44px; padding:8px 10px; border:1px solid var(--menu-line); border-radius:10px; background:var(--menu-paper); color:var(--menu-ink); font:inherit; }
      .staff-menu-chips { flex-wrap:wrap; margin-top:10px; }
      .staff-menu-chips button[aria-pressed="true"] { background:var(--menu-teal); border-color:var(--menu-teal); color:var(--menu-paper); }
      .staff-menu [hidden] { display:none !important; }
      .staff-menu-results { min-height:0; flex:1; overflow:auto; overscroll-behavior:contain; padding:12px 16px 16px; }
      .staff-menu-results section { margin-bottom:8px; }
      .staff-menu-results h3 { margin:0; }
      .staff-menu-results .staff-group-toggle { display:flex; align-items:center; justify-content:space-between; width:100%; font-weight:700; text-align:start; }
      .staff-group-toggle[aria-expanded="true"] svg { transform:rotate(180deg); }
      .staff-menu-results a, .staff-menu-results .staff-menu-entry {
        display:flex; flex-direction:column; justify-content:center; min-height:48px; margin-top:4px;
        padding:6px 10px; border-radius:10px; overflow-wrap:anywhere; text-decoration:none;
      }
      .staff-menu-results a:hover, .staff-menu-results a[aria-current="page"] { background:var(--menu-tint); color:var(--menu-teal); }
      .staff-menu-results a[aria-current="page"] { font-weight:700; }
      .staff-menu-results button.staff-menu-entry {
        display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:0 8px;
        width:100%; min-height:48px; text-align:start; color:var(--menu-ink);
      }
      .staff-menu-results button.staff-menu-entry[aria-pressed="true"] {
        border-color:var(--menu-teal); background:var(--menu-tint);
      }
      .staff-menu-entry small:not(.staff-pin-action) { grid-column:1 / -1; }
      .staff-pin-action { color:var(--menu-teal) !important; font-weight:700; }
      .staff-menu-results small, .staff-menu-status { color:var(--menu-muted); font-size:14px; }
      .staff-menu-status { display:block; margin:0 0 6px; }
      .staff-menu mark { background:var(--menu-tint); color:var(--menu-teal); font-weight:700; }
      .staff-menu-footer .crs-signout { width:100%; }
      .staff-menu-pin-tools { display:flex; align-items:center; justify-content:space-between; gap:8px; }
      .staff-menu .staff-menu-pin-tools button { color:var(--menu-paper); background:var(--menu-teal); border-color:var(--menu-teal); }
      @media print { .staff-menu { display:none !important; } }
    `;
    document.head.appendChild(styles);
    dialog.className = "staff-menu";
    dialog.id = "crs-staff-menu";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "staff-menu-title");
    dialog.innerHTML = `
      <div class="staff-menu-head">
        <div class="staff-menu-title-row"><h2 id="staff-menu-title">เมนู</h2><button type="button" data-staff-close>ปิด</button></div>
        <a class="staff-menu-account" href="${menuUrl("profile.html")}">${moduleIcons.personnel}<span>ข้อมูลส่วนตัว</span></a>
        <label for="staff-menu-search">ค้นหาเมนูทุกฝ่าย</label>
        <input id="staff-menu-search" type="search" placeholder="เช่น เช็คชื่อ ค่ารถ" autocomplete="off">
        <div class="staff-menu-chips" role="group" aria-label="เลือกฝ่าย"></div>
      </div>
      <div class="staff-menu-results">
        <p class="staff-menu-status" role="status" hidden></p>
        <div class="staff-menu-groups"></div>
      </div>
      <div class="staff-menu-footer">
        <button type="button" class="crs-signout crs-signout--light">${signoutIcon}${signoutLabel}</button>
        <div class="staff-menu-pin-tools" hidden>
          <span role="status"></span><button type="button" data-staff-done>เสร็จ</button>
        </div>
      </div>
    `;
    document.body.appendChild(dialog);
    const { moduleKey, current } = staffLocation();
    const currentHref = moduleKey === "system" ? current : moduleKey + "/" + currentMenuPage(moduleKey, current);
    const modules = Object.keys(staffModuleLabels);
    const search = dialog.querySelector("#staff-menu-search");
    const chips = dialog.querySelector(".staff-menu-chips");
    const content = dialog.querySelector(".staff-menu-groups");
    const status = dialog.querySelector(".staff-menu-status");
    const closeButton = dialog.querySelector("[data-staff-close]");
    const account = dialog.querySelector(".staff-menu-account");
    const title = dialog.querySelector("#staff-menu-title");
    const signout = dialog.querySelector(".crs-signout");
    const pinTools = dialog.querySelector(".staff-menu-pin-tools");
    const pinStatus = pinTools.querySelector('[role="status"]');
    const buttons = [...bar.querySelectorAll("[data-staff-open]")];
    const visible = new Map();
    const pending = new Map();
    const rememberedGroups = new Map();
    const chevron = icon('<path d="m6 9 6 6 6-6"/>');
    let selected = moduleKey;
    let opener, closeAfterBack;
    let revertingHistory = false;
    let loadedAccount;
    let editor;
    for (const key of modules) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.dataset.staffModule = key;
      chips.appendChild(chip);
    }

    function openGroups(key) {
      if (rememberedGroups.has(key)) return rememberedGroups.get(key);
      let names;
      try {
        const saved = JSON.parse(sessionStorage.getItem("crs.menu-groups:" + key));
        if (Array.isArray(saved)) names = saved;
      } catch { /* เปิดกลุ่มของหน้าปัจจุบัน */ }
      const groups = staffMenuGroups(key);
      const activeGroup = groups.find(group => group.items.some(item => item.href === currentHref));
      names ??= activeGroup || !groups.length ? [] : [groups[0].label];
      if (activeGroup) names.push(activeGroup.label);
      const opened = new Set(names);
      rememberedGroups.set(key, opened);
      return opened;
    }
    function highlight(text, query) {
      const fragment = document.createDocumentFragment();
      const at = query ? text.toLocaleLowerCase("th").indexOf(query) : -1;
      if (at === -1) {
        fragment.append(text);
      } else {
        const mark = document.createElement("mark");
        mark.textContent = text.slice(at, at + query.length);
        fragment.append(text.slice(0, at), mark, text.slice(at + query.length));
      }
      return fragment;
    }
    function appendItem(container, item, key, group, query) {
      const link = document.createElement(editor ? "button" : "a");
      if (editor) {
        link.type = "button";
        link.className = "staff-menu-entry";
        link.dataset.staffPin = item.href;
        link.setAttribute("aria-pressed", String(editor.hrefs.has(item.href)));
      } else {
        link.href = menuUrl(item.href);
        if (item.href === currentHref) link.setAttribute("aria-current", "page");
      }
      const label = document.createElement("span");
      label.append(highlight(item.label, query));
      link.appendChild(label);
      if (editor) {
        const action = document.createElement("small");
        action.className = "staff-pin-action";
        action.textContent = editor.hrefs.has(item.href) ? "ถอด" : "ปักหมุด";
        action.setAttribute("aria-hidden", "true");
        link.appendChild(action);
      }
      if (query) {
        const detail = document.createElement("small");
        detail.append(highlight(staffModuleLabels[key] + " › " + group.label, query));
        link.appendChild(detail);
      }
      container.appendChild(link);
    }
    function render() {
      if (!dialog.open) return;
      const query = search.value.trim().toLocaleLowerCase("th");
      const displayedModules = query ? modules : [selected];
      for (const chip of chips.children) {
        const key = chip.dataset.staffModule;
        const result = visible.get(key);
        const count = result?.size;
        chip.hidden = count === 0 && !incompleteMenuResults.has(result);
        chip.setAttribute("aria-pressed", String(key === selected && !query));
        chip.textContent = staffModuleLabels[key] + (count ? " " + count : "");
      }
      content.replaceChildren();
      const loading = displayedModules.some(key => !visible.has(key));
      const incomplete = displayedModules.some(key => incompleteMenuResults.has(visible.get(key)));
      status.textContent = loading ? "กำลังตรวจสิทธิ์เมนู…" : incomplete ? "ตรวจสิทธิ์บางเมนูไม่สำเร็จ" : "";
      status.hidden = !status.textContent;
      for (const key of displayedModules) {
        const allowed = visible.get(key);
        if (!allowed?.size) continue;
        for (const group of staffMenuGroups(key)) {
          const items = group.items.filter(item => allowed.has(item.href) &&
            !(editor && key === "system" && item.href.includes("/")) && (!query ||
            item.label.toLocaleLowerCase("th").includes(query) || group.label.toLocaleLowerCase("th").includes(query)));
          if (!items.length) continue;
          if (query) {
            for (const item of items) appendItem(content, item, key, group, query);
            continue;
          }
          const section = document.createElement("section");
          const heading = document.createElement("h3");
          const toggle = document.createElement("button");
          const list = document.createElement("div");
          const expanded = openGroups(key).has(group.label);
          toggle.type = "button";
          toggle.className = "staff-group-toggle";
          toggle.dataset.staffGroup = group.label;
          toggle.setAttribute("aria-expanded", String(expanded));
          list.id = "staff-menu-group-" + content.children.length;
          toggle.setAttribute("aria-controls", list.id);
          toggle.textContent = group.label;
          toggle.insertAdjacentHTML("beforeend", chevron);
          list.hidden = !expanded;
          for (const item of items) appendItem(list, item, key, group, "");
          heading.appendChild(toggle);
          section.append(heading, list);
          content.appendChild(section);
        }
      }
      if (!content.children.length && !loading && !incomplete) {
        status.textContent = query ? "ไม่พบเมนูนี้ในสิทธิ์ของคุณ ลองใช้คำค้นที่สั้นลง" : "ฝ่ายนี้ไม่มีเมนูในสิทธิ์ของคุณ";
        status.hidden = false;
      }
    }
    function requestModule(key) {
      if (visible.has(key)) return;
      if (!pending.has(key)) {
        pending.set(key, resolveMenuVisibility(key).catch(() => fallbackStaffMenu(key)).then(result => {
          visible.set(key, result);
          pending.delete(key);
          if (!result.size && !incompleteMenuResults.has(result) && selected === key && !search.value.trim()) {
            const next = modules.find(option => visible.get(option)?.size > 0);
            if (next) selected = next;
          }
          render();
        }));
      }
    }
    function updatePinStatus() {
      const { size } = editor.hrefs;
      pinStatus.textContent = size === staffPinLimit
        ? `ครบ ${staffPinLimit} ช่องแล้ว ถอดทางลัดก่อนเพิ่ม`
        : `เลือก ${size} จาก ${staffPinLimit} ช่อง`;
    }
    function openMenu(trigger, focusSearch = false, pinEditor = null) {
      if (revertingHistory || bar.offsetWidth === 0 || dialog.open) return;
      opener = trigger;
      editor = pinEditor;
      title.textContent = editor ? "แก้ไขเมนูใช้บ่อย" : "เมนู";
      closeButton.textContent = editor ? "ยกเลิก" : "ปิด";
      account.hidden = signout.hidden = Boolean(editor);
      pinTools.hidden = !editor;
      if (editor) updatePinStatus();
      selected = moduleKey;
      search.value = "";
      try { history.pushState({ ...history.state, crsStaffMenu: true }, ""); } catch { /* ยังปิดด้วยปุ่มและ Esc ได้ */ }
      dialog.showModal();
      document.documentElement.classList.add("staff-menu-open");
      for (const button of buttons) button.setAttribute("aria-expanded", "true");
      (focusSearch ? search : closeButton).focus();
      dialog.querySelector(".staff-menu-results").scrollTop = 0;
      requestModule(selected);
      render();
      loadedAccount ??= getStaffUser().then(async user => {
        if (!user) return;
        const { getMyProfilePresentation } = await staffClient();
        account.querySelector("span").textContent = (await getMyProfilePresentation(user)).displayName;
      }).catch(() => {});
    }
    function hideMenu() {
      dialog.close();
      document.documentElement.classList.remove("staff-menu-open", "staff-nav-editing");
      for (const button of buttons) button.setAttribute("aria-expanded", "false");
      opener?.focus({ preventScroll: true });
    }
    function closeMenu(after) {
      if (!dialog.open) return;
      hideMenu();
      if (history.state?.crsStaffMenu) {
        closeAfterBack = after;
        revertingHistory = true;
        history.back();
      } else after?.();
    }
    window.addEventListener("popstate", event => {
      if (!dialog.open && !revertingHistory) return;
      // เหตุการณ์นี้เป็นของแผ่นเมนู ไม่ใช่การย้อนฟอร์ม/เปลี่ยนข้อมูลของหน้าที่เปิดอยู่
      event.stopImmediatePropagation();
      if (dialog.open) hideMenu();
      const after = closeAfterBack;
      closeAfterBack = null;
      revertingHistory = false;
      after?.();
    }, { capture: true });
    window.matchMedia("(min-width: 1024px)").addEventListener("change", event => {
      if (event.matches) closeMenu();
    });
    dialog.addEventListener("cancel", event => { event.preventDefault(); closeMenu(); });
    dialog.addEventListener("keydown", event => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeMenu();
    });
    dialog.addEventListener("click", event => {
      if (event.target !== dialog) return;
      const bounds = dialog.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX >= bounds.right) closeMenu();
    });
    dialog.addEventListener("click", event => {
      const link = event.target.closest("a[href]");
      if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      closeMenu(() => window.location.assign(link.href));
    });
    closeButton.addEventListener("click", () => closeMenu());
    signout.addEventListener("click", () =>
      closeMenu(() => { void staffClient().then(({ signOut }) => signOut()); }));
    dialog.querySelector("[data-staff-done]").addEventListener("click", () => {
      if (!editor) return;
      editor.save([...editor.hrefs]);
      closeMenu();
    });
    chips.addEventListener("click", event => {
      const chip = event.target.closest("[data-staff-module]");
      if (!chip) return;
      selected = chip.dataset.staffModule;
      search.value = "";
      requestModule(selected);
      render();
    });
    content.addEventListener("click", event => {
      const pin = event.target.closest("[data-staff-pin]");
      if (editor && pin) {
        const href = pin.dataset.staffPin;
        if (editor.hrefs.has(href)) editor.hrefs.delete(href);
        else if (editor.hrefs.size < staffPinLimit) editor.hrefs.add(href);
        const pinned = editor.hrefs.has(href);
        pin.setAttribute("aria-pressed", String(pinned));
        pin.querySelector(".staff-pin-action").textContent = pinned ? "ถอด" : "ปักหมุด";
        updatePinStatus();
        return;
      }
      const toggle = event.target.closest("[data-staff-group]");
      if (!toggle) return;
      const opened = openGroups(selected);
      const name = toggle.dataset.staffGroup;
      const expand = !opened.has(name);
      if (expand) opened.add(name);
      else opened.delete(name);
      toggle.setAttribute("aria-expanded", String(expand));
      document.getElementById(toggle.getAttribute("aria-controls")).hidden = !expand;
      try { sessionStorage.setItem("crs.menu-groups:" + selected, JSON.stringify([...opened])); } catch { /* จำไว้ในหน้านี้ */ }
    });
    search.addEventListener("input", () => {
      if (search.value.trim()) modules.forEach(requestModule);
      render();
    });
    for (const trigger of buttons) {
      trigger.disabled = false;
      trigger.setAttribute("aria-controls", dialog.id);
      trigger.addEventListener("click", () => openMenu(trigger, trigger.dataset.staffOpen === "search"));
    }
    document.documentElement.classList.add("staff-menu-ready");
    return { openMenu };
  }
  const staffMobileMenu = initializeStaffMenu(staffBottomBar);

  const staffPinLimit = 8;
  const staffPinSuggestions = [
    "หนังสือรอสั่งการ", "อนุมัติใบลา", "อนุมัติโครงการ", "เช็คชื่อ", "กรอกคะแนน", "บันทึกหลังสอน",
    "เช็คชื่อรายวัน", "ยื่นใบลา", "ตารางสอน", "รับฝากออมทรัพย์", "การทำงานของฉัน", "สรุปผลการเรียน",
    "สรุปเวลาทำงาน", "อนุมัติและจัดซื้อ", "บันทึกรับ-จ่าย", "รายงานค่ารถ"
  ];

  function initializeQuickPins(user) {
    const section = document.getElementById("staff-quick-pins");
    if (!staffMobileMenu || !section || !user?.id) return;
    const list = section.querySelector(".staff-quick-grid");
    const edit = section.querySelector("[data-staff-edit-pins]");
    const status = section.querySelector('[role="status"]');
    const narrow = window.matchMedia("(max-width: 1023px)");
    const key = "crs.quick-pins:v1:" + user.id;
    const checkmark = '<path d="m5 12 4 4L19 6"/>';
    const clipboard = '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M8 10h8m-8 5h6"/>';
    const chart = '<path d="M4 20h16M7 16v-4m5 4V7m5 9V4"/>';
    const glyphs = {
      "general-affairs/saraban-order.html": '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
      "personnel/leave-approve.html": '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="m9 13 2 2 4-5"/>',
      "academic/project-approval.html": '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V4h8v3m-13 6h18"/>',
      "academic/attendance.html": checkmark,
      "academic/entry.html": '<path d="m5 16 11-11 3 3L8 19H5zM14 7l3 3"/>',
      "academic/lesson-logs.html": clipboard,
      "general-affairs/daily-attendance.html": checkmark,
      "general-affairs/pickup-settings.html": '<path d="M4 7h6m4 0h6M4 17h10m4 0h2"/><circle cx="12" cy="7" r="2"/><circle cx="16" cy="17" r="2"/>',
      "personnel/leave-request.html": clipboard,
      "academic/timetable.html": '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',
      "academic/summary.html": chart,
      "personnel/work-summary.html": chart,
      "finance/transport-report.html": chart,
    };
    const catalogue = new Map();
    for (const moduleKey of Object.keys(staffModuleLabels)) {
      for (const item of staffMenuGroups(moduleKey).flatMap(group => group.items)) {
        if (!catalogue.has(item.href)) catalogue.set(item.href, { ...item, moduleKey });
      }
    }
    let pins, load;

    function renderPins(routes) {
      pins = routes;
      list.replaceChildren();
      for (let index = 0; index < staffPinLimit; index++) {
        const cell = document.createElement("li");
        const item = catalogue.get(pins[index]);
        if (item) {
          const link = document.createElement("a");
          link.href = menuUrl(item.href);
          link.dataset.staffPinModule = item.moduleKey;
          const badge = document.createElement("span");
          badge.className = "staff-pin-icon";
          badge.innerHTML = glyphs[item.href] ? icon(glyphs[item.href]) : moduleIcons[item.moduleKey] || dashboardIcon;
          const label = document.createElement("span");
          label.textContent = menuItemLabel(item.moduleKey, item.name, item.label);
          link.append(badge, label);
          cell.appendChild(link);
        } else {
          cell.className = "staff-pin-empty";
          cell.setAttribute("aria-hidden", "true");
        }
        list.appendChild(cell);
      }
      status.hidden = true;
      edit.disabled = false;
    }
    function save(routes) {
      try { localStorage.setItem(key, JSON.stringify(routes)); } catch { /* ยังใช้หมุดที่แก้ในหน้านี้ได้ */ }
    }
    async function loadPins() {
      let stored;
      try { stored = JSON.parse(localStorage.getItem(key)); } catch { /* ใช้ค่าแนะนำถ้าไม่มีค่าที่อ่านได้ */ }
      const hasSaved = Array.isArray(stored);
      const ordered = hasSaved
        ? [...new Set(stored.filter(href => catalogue.has(href)))].slice(0, staffPinLimit)
        : staffPinSuggestions.map(label => [...catalogue.values()].find(item => item.label === label)?.href).filter(Boolean);
      const byModule = new Map();
      for (const href of ordered) {
        const { moduleKey } = catalogue.get(href);
        if (!byModule.has(moduleKey)) byModule.set(moduleKey, new Set());
        byModule.get(moduleKey).add(href);
      }
      let complete = true;
      const results = await Promise.all([...byModule].map(async ([moduleKey, hrefs]) => {
        try {
          const visible = await resolveMenuVisibility(moduleKey, { user, hrefs: hasSaved ? hrefs : undefined });
          if (incompleteMenuResults.has(visible)) complete = false;
          return visible;
        } catch { complete = false; return new Set(); }
      }));
      const allowed = new Set(results.flatMap(set => [...set]));
      const routes = ordered.filter(href => allowed.has(href)).slice(0, staffPinLimit);
      if (complete && (!hasSaved || JSON.stringify(stored) !== JSON.stringify(routes))) save(routes);
      renderPins(routes);
    }
    function syncLayout() {
      section.hidden = !narrow.matches;
      if (narrow.matches) load ??= loadPins();
    }
    edit.addEventListener("click", () => staffMobileMenu.openMenu(edit, false, {
      hrefs: new Set(pins),
      save(routes) { save(routes); renderPins(routes); }
    }));
    narrow.addEventListener("change", syncLayout);
    syncLayout();
  }
  if (window.crsStaffNavigation) {
    window.crsStaffNavigation.initializeQuickPins = initializeQuickPins;
    window.crsStaffNavigation.projectApproval = staffProjectApproval;
  }

  const nav = document.querySelector("header .nav");
  if (!nav) return;
  const header = nav.closest("header");
  if (header) header.classList.add("academic-header");

  const { moduleKey, current } = staffLocation();
  const mod = MODULES[moduleKey];
  const menuPage = currentMenuPage(moduleKey, current);

  nav.setAttribute("aria-label", "เมนู" + mod.label);

  const pageName = current.replace(/\.html$/i, "").replace(/[^a-z0-9-]/gi, "-");
  // คง class เดิม (academic-*) ไว้ทุกฝ่าย — จริง ๆ คือ class ของ "โครงแอป" ไม่ใช่ของฝ่ายวิชาการ
  // การรีเนมกระทบ CSS ของหน้าที่ใช้งานจริงโดยไม่ได้ประโยชน์ทางสายตา จึงเพิ่ม class ฝ่ายไว้แทน
  document.body.classList.add("academic-shell", "academic-" + pageName, "shell-module-" + moduleKey);

  const buildLink = (href, label, extraClass, metadata) => {
    const target = new URL((moduleKey === "system" ? "" : moduleKey + "/") + href, appRootUrl);
    // ส่ง cache version ไปกับลิงก์หน้า HTML ด้วย เพื่อให้การนำทางหลัง deploy
    // ไม่ดึง document รุ่นเก่าจาก browser/GitHub Pages cache
    if (shellVersion) target.searchParams.set("v", shellVersion);
    const classes = [extraClass, href === menuPage ? "active" : ""].filter(Boolean).join(" ");
    // รายงานรายคนตรวจสิทธิ์ครูประจำชั้นแยกจากสิทธิ์รายงานทั่วไปในเมนูกลาง
    const attendanceReport = metadata?.attendanceReport ? ' data-attendance-report hidden' : "";
    const restricted = [...(mod.hrOnly || []), ...(mod.reportOnly || []), ...(mod.adminOnly || [])].includes(href)
      ? (attendanceReport || ' data-restricted="1" hidden')
      : "";
    const kgAccess = metadata?.kgEntry ? ' data-kg-entry hidden'
      : metadata?.kgBook ? ' data-kg-book hidden' : metadata?.kgHealth ? ` data-kg-health="${metadata.kgHealth}" hidden` : "";
    const finance = moduleKey === "finance" ? ` data-finance-href="${href}" hidden` : "";
    const leaveApproval = metadata?.leaveApproval ? " data-leave-approval hidden" : "";
    const academicDepartment = metadata?.academicDepartment ? " data-academic-department hidden" : "";
    return `<a href="${target.href}"${classes ? ` class="${classes}"` : ""}${href === menuPage ? ' aria-current="page"' : ""}${restricted}${kgAccess}${finance}${leaveApproval}${academicDepartment}>${label}</a>`;
  };

  const dashboardLink = `<a href="${dashboardUrl}" class="dashboard-link">${dashboardIcon}ภาพรวม</a>`;
  const moduleHomeLink = mod.moduleHome
    ? buildLink(mod.moduleHome[0], moduleIcons[moduleKey] + mod.moduleHome[1], "dashboard-link")
    : "";

  nav.innerHTML = dashboardLink + moduleHomeLink + mod.groups.map(group => {
    const isCurrent = group.items.some(([href]) => href === menuPage);
    const scoringGroup = moduleKey === "academic" && group.label === "ลงคะแนน" ? " shell-scoring-group" : "";
    const links = group.items.map(([href, label, metadata]) => buildLink(href, label, "", metadata)).join("");
    const saraban = group.saraban ? " data-saraban-menu" : "";
    const supply = group.supply ? ' data-supply-menu hidden style="display:none"' : "";
    return `<span class="shell-nav-sep" aria-hidden="true"${saraban}${supply}></span><div class="nav-group${isCurrent ? " current" : ""}${scoringGroup}"${saraban}${supply}><span class="nav-group-label">${group.label}</span><div class="nav-group-links">${links}</div></div>`;
  }).join("") + `<div class="shell-side-foot"><a href="#" id="btn-signout" class="crs-signout">${signoutIcon}${signoutLabel}</a></div>`;

  // แบรนด์ไม่ใช้ heading และ crumb ไม่ใช้ p เพื่อคง selector ของหน้าเดิม
  const brandMarkup = `<a class="shell-brand" href="${dashboardUrl}"><span class="shell-badge"><img src="${new URL("logo.png", appRootUrl).href}" alt=""></span><span><b>โรงเรียนเจริญศึกษา</b><span class="shell-brand-module">${mod.label}</span></span></a>`;
  if (header) {
    const top = document.createElement("div");
    top.className = "shell-top";
    top.innerHTML = brandMarkup;
    header.insertBefore(top, header.firstChild);
    const crumb = document.createElement("div");
    crumb.className = "shell-crumb";
    const group = mod.groups.find(group => group.items.some(([href]) => href === current));
    crumb.textContent = mod.label + (group ? " · " + group.label : "");
    top.insertAdjacentElement("afterend", crumb);
    const stars = document.createElement("span");
    stars.className = "shell-stars";
    stars.setAttribute("aria-hidden", "true");
    header.appendChild(stars);
  }

  // ย้าย node เมนูเดิมไป-กลับ จึงรักษา listener และสิทธิ์ hidden ของแต่ละหน้า
  const initializeSidebar = () => {
    const wrap = header && header.parentElement;
    if (!wrap || !wrap.classList.contains("wrap")) return;
    if (moduleKey === "academic") {
      const style = document.createElement("style");
      style.textContent = ".shell-sidebar .nav .shell-scoring-group a { white-space:normal; overflow-wrap:anywhere; }";
      document.head.appendChild(style);
    }
    if (moduleKey === "general-affairs") {
      const style = document.createElement("style");
      style.textContent = '.academic-shell .nav a[data-kg-health] { white-space:normal; max-inline-size:14rem; }';
      document.head.appendChild(style);
    }
    const sidebar = document.createElement("aside");
    sidebar.className = "shell-sidebar emerald";
    sidebar.setAttribute("aria-label", mod.label);
    sidebar.innerHTML = '<div class="shell-top">' + brandMarkup + '</div>' +
      `<a class="crs-side-scan" href="${scan.href}">${scan.icon}${scan.label}</a>`;
    wrap.insertBefore(sidebar, header);
    const desktop = window.matchMedia("(min-width: 1024px)");
    const moveNav = () => {
      sidebar.hidden = !desktop.matches;
      if (desktop.matches) sidebar.appendChild(nav);
      else header.appendChild(nav);
    };
    desktop.addEventListener("change", moveNav);
    moveNav();
    // applyRestrictedMenuAccess() ลบกลุ่มว่างเฉพาะใน "header .nav" เมื่อเมนูอยู่ใน sidebar ต้องลบเองที่นี่
    new MutationObserver(() => {
      nav.querySelectorAll(".nav-group").forEach(group => {
        if (!group.querySelector(".nav-group-links a")) group.remove();
      });
    }).observe(nav, { childList:true, subtree:true });
  };
  // สร้าง sidebar ทันทีระหว่างอ่านหน้า (header กับ .wrap มีอยู่แล้ว) ไม่รอ DOMContentLoaded
  // เพราะ DOMContentLoaded ต้องรอ module script ของหน้าก่อน จอคอมจึงเคยเห็นเมนูด้านบนแวบหนึ่ง
  initializeSidebar();

  // บนมือถือ/แท็บเล็ต เมนูเป็นแถบเลื่อนแนวนอน จึงเลื่อนปุ่มหน้าปัจจุบันให้เห็นเอง
  const active = nav.querySelector("a.active");
  if (active) requestAnimationFrame(() => active.scrollIntoView({ block: "nearest", inline: "nearest" }));

  if (moduleKey === "academic" && current === "kg-entry.html") {
    window.addEventListener("crs-kg-entry-access", event => {
      currentKgEntryVisibility = event.detail === true;
      for (const link of nav.querySelectorAll("[data-kg-entry]")) link.hidden = !currentKgEntryVisibility;
    }, { once: true });
  }

  if (moduleKey === "academic") {
    const gradeLink = [...nav.querySelectorAll("a")].find(link => new URL(link.href).pathname.endsWith("/grade-edit-requests.html"));
    if (gradeLink) {
      const badge = document.createElement("span");
      badge.hidden = true;
      badge.setAttribute("aria-hidden", "true");
      gradeLink.append(badge);
      window.addEventListener("crs-grade-queue-counts", event => {
        const counts = event.detail || {};
        const labels = [
          counts.academic > 0 ? `รอวิชาการ ${counts.academic} รายการ` : "",
          counts.director > 0 ? `รอ ผอ. ${counts.director} รายการ` : "",
          counts.mine_returned > 0 ? `คำขอถูกส่งกลับ ${counts.mine_returned} รายการ` : "",
          counts.mine_open > 0 ? `ได้รับอนุมัติให้แก้ ${counts.mine_open} รายการ` : ""
        ].filter(Boolean);
        const total = (counts.academic || 0) + (counts.director || 0) + (counts.mine_returned || 0) + (counts.mine_open || 0);
        badge.hidden = !total;
        badge.textContent = total ? " (" + total + ")" : "";
        gradeLink.setAttribute("aria-label", ["คำขอแก้คะแนน", ...labels].join(" · "));
      });
      if (!["index.html", "grade-edit-requests.html"].includes(current)) {
        const readCount = async () => {
          try {
            const { sb } = await import(new URL("supabase-client.js?v=20261227-7", appRootUrl).href);
            const { data } = await sb.auth.getSession();
            if (!data.session) return;
            const { gradeQueueCounts } = await import(new URL("academic/grade-lock.js?v=9", appRootUrl).href);
            await gradeQueueCounts();
          } catch { /* ตัวนับขัดข้องยังเปิดเมนูได้ */ }
        };
        void readCount();
        document.addEventListener("visibilitychange", () => { if (!document.hidden) void readCount(); });
      }
    }
  }

  // กฎเฉพาะหน้าที่ยังเรียก applyRestrictedMenuAccess เองคงอยู่ตามเดิม
  // โหมดเมนูเดิมตรวจเฉพาะด่านที่ shell เคยตรวจตอนเปิดหน้านี้
  function applyLegacyStaffMenu() {
    const menuHref = name => moduleKey + "/" + name;
    const gates = nav.querySelectorAll("[data-finance-href], [data-academic-department], [data-kg-entry], [data-kg-book], [data-kg-health], [data-leave-approval], [data-attendance-report], [data-supply-menu], [data-saraban-menu]");
    if (!gates.length) return;
    let sarabanAccessStyle;
    if (moduleKey === "general-affairs") {
      const style = document.createElement("style");
      style.textContent = '.nav-group[data-saraban-menu]:not(:has(a:not([hidden]))), .shell-nav-sep[data-saraban-menu]:not(:has(+ .nav-group a:not([hidden]))) { display:none !important; }';
      document.head.appendChild(style);
      if (!pageName.startsWith("saraban-") && nav.querySelector(".nav-group[data-saraban-menu]")) {
        sarabanAccessStyle = document.createElement("style");
        sarabanAccessStyle.textContent = ".nav [data-saraban-menu] { display:none !important; }";
        document.head.appendChild(sarabanAccessStyle);
      }
      for (const link of nav.querySelectorAll("[data-kg-health]")) {
        const group = link.closest(".nav-group");
        if (!group) continue;
        group.style.display = "none";
        if (group.previousElementSibling) group.previousElementSibling.style.display = "none";
      }
    }

    syncAcademicCompetencyNav = () => {
      if (moduleKey !== "academic") return;
      for (const link of nav.querySelectorAll("a")) {
        if (link.id === "btn-signout") continue;
        const rawHref = (link.getAttribute("href") || "").trim();
        if (!rawHref || rawHref.startsWith("#")) continue;
        const pathname = new URL(link.href).pathname;
        if (pathname.endsWith("/competency-core.html")) {
          link.hidden = !academicUsesCompetency;
        } else if (pathname.endsWith("/competency-entry.html")) {
          const nextText = academicUsesCompetency ? "กรอกสมรรถนะ" : "กรอกผลกิจกรรม";
          if (link.textContent !== nextText) link.textContent = nextText;
        }
      }
    };

    void resolveMenuVisibility(moduleKey, { legacyPage: current }).then(async allowed => {
      if (!allowed.size) return;
      syncAcademicCompetencyNav();
      if (moduleKey === "finance") {
        const { FINANCE_PAGES, applyRestrictedMenuAccess } = await staffClient();
        for (const link of nav.querySelectorAll("[data-finance-href]")) {
          if (Object.hasOwn(FINANCE_PAGES, link.dataset.financeHref)) link.dataset.restricted = "1";
          else link.hidden = !allowed.has(menuHref(link.dataset.financeHref));
        }
        applyRestrictedMenuAccess(false, [...allowed], nav);
        return;
      }
      const itemAllowed = link => allowed.has(new URL(link.href).pathname.slice(appRootUrl.pathname.length));
      for (const link of nav.querySelectorAll("[data-kg-book], [data-kg-entry], [data-leave-approval], [data-attendance-report], [data-academic-department]")) {
        if (link.hasAttribute("data-kg-entry") && current === "kg-entry.html") continue;
        if (link.hasAttribute("data-attendance-report") && current === "attendance-report.html") continue;
        link.hidden = !itemAllowed(link);
      }
      if (moduleKey === "personnel" && leaveMenuPages.has(current)) {
        const { applyRestrictedMenuAccess } = await staffClient();
        applyRestrictedMenuAccess(allowed.has(menuHref("index.html")), [], nav);
      }
      if (moduleKey === "general-affairs") {
        if (allowed.has(menuHref("saraban-register.html"))) sarabanAccessStyle?.remove();
        for (const element of nav.querySelectorAll("[data-supply-menu]")) {
          if (allowed.has(menuHref("supply-stock.html"))) {
            element.hidden = false;
            element.style.removeProperty("display");
          }
        }
        for (const link of nav.querySelectorAll("[data-kg-health]")) {
          link.hidden = !itemAllowed(link);
          if (link.hidden) continue;
          const group = link.closest(".nav-group");
          if (!group) continue;
          group.style.removeProperty("display");
          group.previousElementSibling?.style.removeProperty("display");
        }
      }
    }).catch(() => { /* ลิงก์ที่รอตรวจยังคงซ่อน */ });
  }
  applyLegacyStaffMenu();

  // ให้หน้าเริ่มแสดงอย่างนุ่มนวล โดยข้ามทันทีหากผู้ใช้ตั้งค่าให้ลดการเคลื่อนไหว
  const preparePageReveal = () => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    document.body.classList.add("academic-motion");
    const revealItems = Array.from(document.querySelectorAll(".wrap > header, .academic-content > .card"));
    revealItems.forEach((element, index) => {
      element.classList.add("shell-reveal");
      element.style.setProperty("--shell-reveal-delay", `${Math.min(index * 55, 280)}ms`);
    });

    requestAnimationFrame(() => document.body.classList.add("academic-motion-ready"));

    // rollover.html และบางหน้าจะแสดง #main หลังตรวจสิทธิ์ จึงเริ่ม reveal หลังกล่องถูกเปิดจริง
    const deferredMain = document.querySelector("#main");
    if (!deferredMain) return;
    Array.from(deferredMain.querySelectorAll(":scope > .card")).forEach((element, index) => {
      element.style.setProperty("--shell-reveal-delay", `${Math.min(index * 55, 280)}ms`);
    });
    const revealMain = () => {
      if (deferredMain.classList.contains("shell-main-revealed") || getComputedStyle(deferredMain).display === "none") return;
      requestAnimationFrame(() => requestAnimationFrame(() => deferredMain.classList.add("shell-main-revealed")));
    };
    new MutationObserver(revealMain).observe(deferredMain, { attributes: true, attributeFilter: ["style", "class"] });
    revealMain();
  };

  // เติมบริบทการทำงานให้การ์ดแรกของแต่ละหน้า โดยไม่ยุ่งกับ form, id หรือ event เดิม
  const workflow = mod.workflows[current];

  // รวมเนื้อหาที่อยู่ถัดจาก header ไว้ในคอลัมน์เดียวกันทั้งหมด
  // เพื่อให้ sidebar desktop ไม่กำหนดความสูงของแถวแรกแล้วดันการ์ดใบถัดไปลงไปไกล
  const wrapAcademicContent = () => {
    const wrap = header && header.parentElement;
    if (!wrap || !wrap.classList.contains("wrap")) return;
    const existing = Array.from(wrap.children).find(element =>
      element.classList && element.classList.contains("academic-content")
    );
    if (existing) return;

    const movable = Array.from(wrap.children).filter(element =>
      element !== header && element.tagName !== "SCRIPT" && !element.classList.contains("shell-sidebar")
    );
    if (movable.length === 0) return;

    const content = document.createElement("div");
    content.className = "academic-content";
    wrap.insertBefore(content, movable[0]);
    movable.forEach(element => content.appendChild(element));
  };

  const decorateWorkspace = () => {
    // หน้าที่ไม่ได้นิยาม workflow ไว้ ก็ยังต้องได้ layout wrapper + reveal ตามปกติ
    if (!workflow) return;
    const gridCard = document.querySelector(".wrap .card:not(.report-tabs)");
    if (!gridCard || document.querySelector(".wrap .workspace-card-heading")) return;
    gridCard.classList.add("workspace-primary-card");
    const railCard = (workflow.card && document.querySelector(".wrap " + workflow.card))
      || Array.from(document.querySelectorAll(".wrap .card:not(.report-tabs)"))
      .find(element => !element.hidden && element.style.display !== "none");
    if (!railCard) return;
    const normalize = text => text.trim().replace(/\s+/g, " ");
    const pageTitle = document.querySelector("header h1");
    const heading = !pageTitle || normalize(workflow.title) !== normalize(pageTitle.textContent)
      ? '<h2>' + workflow.title + '</h2>' : "";
    const steps = workflow.steps.map((label, index) =>
      '<li class="workspace-step"><b>' + (index + 1) + '</b>' + label + '</li>'
    ).join("");
    railCard.insertAdjacentHTML("afterbegin",
      '<div class="workspace-card-heading workspace-rail">' + heading +
      '<ol class="workspace-steps" aria-label="ลำดับงาน">' + steps + '</ol></div>'
    );
  };
  const initializeWorkspace = () => {
    wrapAcademicContent();
    decorateWorkspace();
    preparePageReveal();
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializeWorkspace, { once: true });
  } else {
    initializeWorkspace();
  }

})();
