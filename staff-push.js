// จัดการการรับแจ้งเตือน push ของแอปบุคลากร CRS Staff บนหน้าแรก
export const VAPID_PUBLIC_KEY = "BAAa-Zq03kKgH3G3TMUhG5eL0a1oTNdHSD7cwWimCT69-gbDbAkjFzDqkdiK59o8H4PcoAkBZeeA4zA0n345qvA";
export const PUSH_DISMISSED_KEY = "crs.push-card-dismissed:v1";
export const PUSH_OWNER_KEY = "crs.push-owner:v1";

export function isIosDevice(nav = globalThis.navigator) {
  const ua = nav?.userAgent || "";
  // iPad ในโหมดเว็บไซต์เดสก์ท็อปใช้ UA ของ Mac
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav?.maxTouchPoints || 0) > 1);
}

export function isStandaloneMode(win = globalThis) {
  try {
    return Boolean(win?.matchMedia?.("(display-mode: standalone)")?.matches || win?.navigator?.standalone);
  } catch {
    return Boolean(win?.navigator?.standalone);
  }
}

export function hasPushSupport(win = globalThis) {
  return Boolean(win && "PushManager" in win && "Notification" in win && win.navigator?.serviceWorker);
}

export function resolvePushCardState({
  ios = false,
  standalone = false,
  supported = false,
  permission = "default",
  hasSubscription = false
}) {
  if (ios && !standalone) return "install";
  if (!supported) return "unsupported";
  if (permission === "denied") return "denied";
  if (hasSubscription) return "enabled";
  return "off";
}

export function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}

export function extractSubscriptionData(subscription) {
  const json = typeof subscription?.toJSON === "function" ? subscription.toJSON() : subscription;
  return {
    endpoint: json?.endpoint || subscription?.endpoint || "",
    p256dh: json?.keys?.p256dh || "",
    auth: json?.keys?.auth || ""
  };
}

function readStorage(storage, key) {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeStorage(storage, key, value) {
  try {
    storage?.setItem(key, value);
  } catch {
    // พื้นที่จัดเก็บอาจถูกปิดไว้
  }
}

function removeStorage(storage, key) {
  try {
    storage?.removeItem(key);
  } catch {
    // พื้นที่จัดเก็บอาจถูกปิดไว้
  }
}

async function getExistingSubscription(serviceWorker) {
  if (!serviceWorker) return null;
  try {
    const registration = typeof serviceWorker.getRegistration === "function"
      ? await serviceWorker.getRegistration()
      : await serviceWorker.ready;
    if (!registration?.pushManager) return null;
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function initStaffPushCard({
  sb,
  userId,
  win = globalThis,
  doc = globalThis.document,
  storage = globalThis.localStorage,
  setTimer = globalThis.setTimeout?.bind(globalThis),
  clearTimer = globalThis.clearTimeout?.bind(globalThis)
}) {
  const card = doc?.getElementById("push-card");
  if (!card) return null;

  const titleEl = doc.getElementById("push-card-title");
  const hintEl = doc.getElementById("push-card-hint");
  const actionsEl = doc.getElementById("push-actions");
  const enableBtn = doc.getElementById("push-enable");
  const dismissBtn = doc.getElementById("push-dismiss");
  const testBtn = doc.getElementById("push-test");
  const disableBtn = doc.getElementById("push-disable");
  const statusEl = doc.getElementById("push-status");

  let busy = false;
  let statusTimer = null;
  let currentSub = null;
  let dismissed = readStorage(storage, PUSH_DISMISSED_KEY) === "1";

  function clearStatus() {
    if (statusTimer != null && clearTimer) clearTimer(statusTimer);
    statusTimer = null;
    statusEl.hidden = true;
    statusEl.textContent = "";
    statusEl.classList.remove("is-error");
  }

  function showStatus(message, { isError = false, autoDismissMs = 0 } = {}) {
    clearStatus();
    statusEl.textContent = message;
    statusEl.classList.toggle("is-error", isError);
    statusEl.hidden = false;
    if (autoDismissMs > 0 && setTimer) {
      statusTimer = setTimer(() => {
        statusTimer = null;
        statusEl.hidden = true;
        statusEl.textContent = "";
        statusEl.classList.remove("is-error");
      }, autoDismissMs);
    }
  }

  function setBusy(nextBusy) {
    busy = nextBusy;
    enableBtn.disabled = busy;
    dismissBtn.disabled = busy;
    testBtn.disabled = busy;
    disableBtn.disabled = busy;
  }

  function renderState(state) {
    card.dataset.pushState = state;
    card.classList.toggle("is-enabled", state === "enabled");

    if (state === "unsupported" || (state === "off" && dismissed)) {
      card.hidden = true;
      return state;
    }

    card.hidden = false;
    enableBtn.hidden = state !== "off";
    dismissBtn.hidden = state !== "off";
    testBtn.hidden = state !== "enabled";
    disableBtn.hidden = state !== "enabled";
    actionsEl.hidden = state !== "off" && state !== "enabled";

    if (state === "install") {
      titleEl.textContent = "ติดตั้งแอปก่อนจึงรับแจ้งเตือนได้";
      hintEl.textContent = "";
      hintEl.hidden = true;
    } else if (state === "denied") {
      titleEl.textContent = "แจ้งเตือนถูกปิดในการตั้งค่าเครื่อง";
      hintEl.textContent = isStandaloneMode(win)
        ? "iPhone: ตั้งค่า → การแจ้งเตือน → CRS Staff\nAndroid: ตั้งค่า → การแจ้งเตือน → การแจ้งเตือนของแอป → CRS Staff"
        : "แตะไอคอนหน้าที่อยู่เว็บ → การแจ้งเตือน → อนุญาต";
      hintEl.hidden = false;
    } else if (state === "enabled") {
      titleEl.textContent = "แจ้งเตือนเปิดอยู่บนเครื่องนี้";
      hintEl.textContent = "";
      hintEl.hidden = true;
    } else {
      titleEl.textContent = "รับแจ้งเตือนงานเข้ามือถือ";
      hintEl.textContent = "ใบลา หนังสือราชการ คำขออนุมัติ";
      hintEl.hidden = false;
    }
    return state;
  }

  async function evaluateState() {
    const ios = isIosDevice(win.navigator);
    const standalone = isStandaloneMode(win);
    const supported = hasPushSupport(win);
    const permission = supported ? win.Notification.permission : "default";
    let subscription = null;
    if (!(ios && !standalone) && supported && permission !== "denied") {
      subscription = await getExistingSubscription(win.navigator.serviceWorker);
    }
    currentSub = subscription;
    const state = resolvePushCardState({
      ios,
      standalone,
      supported,
      permission,
      hasSubscription: Boolean(subscription)
    });
    return { state, subscription };
  }

  async function refresh() {
    const { state } = await evaluateState();
    return renderState(state);
  }

  // โหลดครั้งแรก: ตรวจสถานะ และย้ายเจ้าของเครื่องเฉพาะกรณีเปลี่ยนคนล็อกอิน
  const initial = await evaluateState();
  if (initial.state === "enabled" && initial.subscription && userId) {
    const savedOwner = readStorage(storage, PUSH_OWNER_KEY);
    if (savedOwner !== userId) {
      const keys = extractSubscriptionData(initial.subscription);
      if (keys.endpoint && keys.p256dh && keys.auth) {
        try {
          const { error } = await sb.rpc("register_staff_push_subscription", {
            p_endpoint: keys.endpoint,
            p_p256dh: keys.p256dh,
            p_auth: keys.auth,
            p_user_agent: win.navigator?.userAgent || null
          });
          if (!error) writeStorage(storage, PUSH_OWNER_KEY, userId);
        } catch {
          // ย้ายเจ้าของไม่สำเร็จรอบนี้ ค่อยลองใหม่เมื่อโหลดหน้าครั้งถัดไป
        }
      }
    }
  }
  renderState(initial.state);

  enableBtn.addEventListener("click", async () => {
    if (busy) return;
    setBusy(true);
    clearStatus();
    try {
      // เรียกขอสิทธิ์ใน handler ของคลิกโดยตรงก่อน await อื่น (Safari บังคับ)
      const permission = await win.Notification.requestPermission();
      if (permission !== "granted") {
        await refresh();
        if (permission === "default") {
          showStatus("ยังไม่ได้อนุญาตการแจ้งเตือน", { isError: true });
        }
        return;
      }
      const registration = await win.navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
        });
      }
      const keys = extractSubscriptionData(subscription);
      const { error } = await sb.rpc("register_staff_push_subscription", {
        p_endpoint: keys.endpoint,
        p_p256dh: keys.p256dh,
        p_auth: keys.auth,
        p_user_agent: win.navigator?.userAgent || null
      });
      if (error) {
        try {
          await subscription.unsubscribe();
        } catch {
          // ถอนไม่สำเร็จยังคงแจ้งข้อผิดพลาดเดิม
        }
        await refresh();
        showStatus("เปิดแจ้งเตือนไม่สำเร็จ กรุณาลองอีกครั้ง", { isError: true });
        return;
      }
      dismissed = false;
      removeStorage(storage, PUSH_DISMISSED_KEY);
      if (userId) writeStorage(storage, PUSH_OWNER_KEY, userId);
      await refresh();
    } catch {
      await refresh();
      showStatus("เปิดแจ้งเตือนไม่สำเร็จ กรุณาลองอีกครั้ง", { isError: true });
    } finally {
      setBusy(false);
    }
  });

  dismissBtn.addEventListener("click", () => {
    if (busy) return;
    dismissed = true;
    writeStorage(storage, PUSH_DISMISSED_KEY, "1");
    clearStatus();
    renderState("off");
  });

  disableBtn.addEventListener("click", async () => {
    if (busy) return;
    setBusy(true);
    clearStatus();
    try {
      const subscription = currentSub || await getExistingSubscription(win.navigator?.serviceWorker);
      if (subscription) {
        const { endpoint } = extractSubscriptionData(subscription);
        if (endpoint) {
          try {
            await sb.rpc("unregister_push_subscription", { p_endpoint: endpoint });
          } catch {
            // ล้มก็ถอนบนเครื่องต่อ
          }
        }
        await subscription.unsubscribe();
      }
      removeStorage(storage, PUSH_OWNER_KEY);
      dismissed = false;
      await refresh();
    } catch {
      await refresh();
      showStatus("ปิดแจ้งเตือนไม่สำเร็จ กรุณาลองอีกครั้ง", { isError: true });
    } finally {
      setBusy(false);
    }
  });

  testBtn.addEventListener("click", async () => {
    if (busy) return;
    setBusy(true);
    clearStatus();
    try {
      const { data, error } = await sb.rpc("send_staff_test_notification");
      if (error) throw error;
      const count = Number(data) || 0;
      if (count <= 0) {
        showStatus("ยังไม่พบเครื่องนี้ในระบบ ลองปิดแล้วเปิดใหม่", { isError: true });
      } else {
        showStatus("ส่งแล้ว จะเด้งภายในประมาณ 5 นาที", { autoDismissMs: 5000 });
      }
    } catch {
      showStatus("ส่งแจ้งเตือนทดสอบไม่สำเร็จ กรุณาลองอีกครั้ง", { isError: true });
    } finally {
      setBusy(false);
    }
  });

  return { refresh, renderState };
}
