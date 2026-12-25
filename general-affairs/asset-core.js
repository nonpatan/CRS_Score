// กติกาที่ใช้ร่วมกันในทะเบียนและหน้าสแกน QR
export const STATUS = Object.freeze({
  "ใช้งาน": "good",
  "ชำรุด": "bad",
  "ส่งซ่อม": "wait",
  "สูญหาย": "bad",
  "จำหน่ายแล้ว": "neutral"
});

export const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function escapeHtml(value) {
  const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value ?? "").replace(/[&<>"']/g, char => entities[char]);
}

export function statusChip(status) {
  const tone = Object.hasOwn(STATUS, status) ? STATUS[status] : "neutral";
  return `<span class="chip ${tone}">${escapeHtml(status)}</span>`;
}

const dayFormat = new Intl.DateTimeFormat("th-TH", {
  dateStyle: "medium", timeZone: "Asia/Bangkok"
});
const timeFormat = new Intl.DateTimeFormat("th-TH", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok"
});

export function displayDate(value, withTime = false) {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? (withTime ? timeFormat : dayFormat).format(date) : "—";
}

export function assetUrl(id, base = location) {
  const url = new URL("asset.html", base.href ?? base);
  url.searchParams.set("id", id);
  return url.href;
}

export function sourceText(source) {
  return source === "สำรวจ" ? "ของเดิม (ไม่ทราบที่มา/ซื้อก่อนมีระบบ)" : source;
}

export function eventText({ kind, detail = {} }) {
  const info = detail ?? {};
  const note = value => value ? ` · ${value}` : "";
  switch (kind) {
    case "ลงทะเบียน":
      return `ลงทะเบียน${note(sourceText(info.source))}`;
    case "ย้ายที่":
    case "เปลี่ยนผู้ดูแล":
    case "เปลี่ยนสถานะ":
      return `${kind} ${info.from || "ไม่ระบุ"} → ${info.to || "ไม่ระบุ"}${note(info.note)}`;
    case "แจ้งชำรุด":
      return `แจ้งชำรุด${note(info.detail)}`;
    case "ซ่อม":
      return `ซ่อม${note(info.status)}${note(info.note)}`;
    case "ตรวจสอบ":
      return `ตรวจสอบปี ${info.year} · ${info.found ? "พบ" + note(info.condition) : "ไม่พบ"}`;
    case "แก้ข้อมูล":
      return `แก้ข้อมูล${note(info.fields?.join(", "))}`;
    default:
      return kind;
  }
}

const clean = value => String(value ?? "").trim() || null;

export function groupLines(rows) {
  if (!rows.length) throw new Error("เพิ่มรายการที่จะลงทะเบียนอย่างน้อย 1 รายการ");
  return rows.map((row, index) => {
    const name = clean(row.name);
    const category = clean(row.category_code);
    const count = Number(row.count);
    const serial = clean(row.serial_no);
    const price = clean(row.cost);
    const purchaseItem = clean(row.purchase_item_id);
    function invalid(field, message) {
      throw Object.assign(new Error(`รายการที่ ${index + 1} ${message}`), { index, field });
    }
    if (!name || name.length > 200) invalid("name", "กรอกชื่อครุภัณฑ์ 1–200 ตัวอักษร");
    if (!category) invalid("category_code", "เลือกหมวดครุภัณฑ์");
    if (!Number.isInteger(count) || count < 1 || count > 200) {
      invalid("count", "กรอกจำนวนเต็ม 1–200 ชิ้น");
    }
    if (serial && count !== 1) invalid("serial_no", "ใส่หมายเลขเครื่องได้เมื่อลงทีละชิ้น");
    if (purchaseItem && !price) invalid("cost", "กรอกราคาต่อชิ้นตามใบเสร็จ");
    if (price && (!/^\d+(?:\.\d{1,2})?$/.test(price) || Number(price) >= 1e10)) {
      invalid("cost", "กรอกราคาไม่ติดลบและใช้ทศนิยมได้ไม่เกิน 2 ตำแหน่ง");
    }
    return {
      name, category_code: category, count,
      brand_model: clean(row.brand_model), serial_no: serial,
      location: clean(row.location), custodian_staff_id: clean(row.custodian_staff_id),
      acquired_on: clean(row.acquired_on), cost: price === null ? null : Number(price),
      source: purchaseItem ? null : (clean(row.source) ?? "สำรวจ"),
      purchase_item_id: purchaseItem, note: clean(row.note)
    };
  });
}

export function checkProgress(assets, checks) {
  const checkedIds = new Set(checks.map(check => check.asset_id));
  const rooms = new Map();
  let total = 0;
  let checked = 0;
  for (const asset of assets) {
    if (asset.status === "จำหน่ายแล้ว") continue;
    const room = asset.location || "";
    if (!rooms.has(room)) rooms.set(room, { checked: 0, total: 0 });
    const counts = rooms.get(room);
    counts.total++;
    total++;
    if (checkedIds.has(asset.id)) {
      counts.checked++;
      checked++;
    }
  }
  return { checked, total, rooms };
}
