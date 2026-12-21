// ไม่เก็บแคช เพื่อให้บุคลากรใช้หน้าเว็บรุ่นปัจจุบันเมื่อบันทึกเกรดหรือข้อมูลการเงิน
// ขั้น 4 จะเพิ่มการแจ้งเตือน push ในไฟล์นี้
self.addEventListener("install", event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
});
