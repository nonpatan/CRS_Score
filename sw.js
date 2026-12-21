// ไม่เก็บแคช เพื่อให้บุคลากรใช้หน้าเว็บรุ่นปัจจุบันเมื่อบันทึกเกรดหรือข้อมูลการเงิน
// รองรับการแจ้งเตือน push ของแอป CRS Staff
self.addEventListener("install", event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
});

function safeNotificationPath(value) {
  return typeof value === "string" &&
    /^(?:[a-z0-9-]+\/)?[a-z0-9-]+\.html(?:\?[^#\s]*)?(?:#[^\s]*)?$/.test(value)
    ? value
    : "dashboard.html";
}

self.addEventListener("push", event => {
  let payload;
  try {
    payload = event.data?.json();
  } catch {
    // แสดงข้อความสำรองเมื่อข้อมูลไม่ถูกต้อง
  }
  const valid = typeof payload?.id === "string" && typeof payload.title === "string" &&
    !!payload.title.trim() && typeof payload.body === "string";
  const title = valid ? payload.title : "มีการแจ้งเตือนใหม่";
  const body = valid ? payload.body : "เปิดแอปเพื่อดู";
  const url = valid ? safeNotificationPath(payload.url) : "dashboard.html";
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: new URL("icons/icon-192.png", self.registration.scope).href,
    ...(valid ? { tag: payload.id } : {}),
    data: { url }
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const scope = self.registration.scope;
  const destination = new URL(safeNotificationPath(event.notification.data?.url), scope).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const appWindow = windows.find(client => typeof client.url === "string" && client.url.startsWith(scope));
    if (appWindow) {
      try {
        await appWindow.focus();
        if (typeof appWindow.navigate === "function") await appWindow.navigate(destination);
        return;
      } catch {
        // เปิดหน้าใหม่ถ้าหน้าเดิมปิดไประหว่างดำเนินการ
      }
    }
    await self.clients.openWindow(destination);
  })());
});
