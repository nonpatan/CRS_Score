const MINUTE = 60_000;
const thaiClock = new Intl.DateTimeFormat("th-TH", {
  timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
});
const thaiName = /^(เด็กชาย|เด็กหญิง|นางสาว|ด\s*\.\s*ช\s*\.|ด\s*\.\s*ญ\s*\.|น\s*\.\s*ส\s*\.)\s*/u;
const segmenter = Intl.Segmenter ? new Intl.Segmenter("th", { granularity: "grapheme" }) : null;
const graphemes = text => segmenter ? Array.from(segmenter.segment(text), item => item.segment) : Array.from(text);
const nameTitles = { "ด.ช.": "เด็กชาย", "ด.ญ.": "เด็กหญิง", "น.ส.": "นางสาว" };
const gradeTitles = { อ: "อนุบาล", ป: "ประถมศึกษาปีที่", ม: "มัธยมศึกษาปีที่" };
const digits = ["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"];

export function pickupClock(value) {
  const time = typeof value === "number" ? value : Date.parse(value);
  return Number.isFinite(time) ? thaiClock.format(time) : "—";
}

export function pickupRoom(row) {
  return [row.grade_level, row.classroom].filter(Boolean).join("/") || "ไม่ระบุชั้น/ห้อง";
}

export function pickupInitials(name) {
  const words = name.trim().replace(thaiName, "").split(/\s+/u, 2);
  return words.map(word => {
    if (/^\p{Script=Thai}/u.test(word)) return word.match(/[ก-รลว-ฮ]/u)?.[0] ?? "";
    return graphemes(word)[0] ?? "";
  }).join("") || "•";
}

export function pickupTiming(eta, now) {
  const seconds = Math.ceil(Math.abs(Date.parse(eta) - now) / 1000);
  const minutes = Math.ceil(seconds / 60);
  const remaining = Date.parse(eta) - now;
  return {
    tone: remaining < 0 ? "late" : remaining <= 5 * MINUTE ? "near" : "coming",
    label: remaining < 0 ? `เลย ${minutes} นาที` : remaining === 0 ? "ถึงเวลานัด" : `อีก ${minutes} นาที`,
    countdown: `${remaining < 0 ? "+" : ""}${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
  };
}

export function isPickupExpired(row, now, expireMinutes) {
  return row.state === "หมดเวลา" || Date.parse(row.eta) + expireMinutes * MINUTE < now;
}

export function canUndoPickup(row, now) {
  return row.can_undo && Date.parse(row.picked_up_at) + 15 * MINUTE > now;
}

export function splitPickupRows(rows, now, expireMinutes) {
  const active = new Map(), expired = new Map(), pickedUp = [];
  const ordered = [...rows].sort((a, b) => Date.parse(a.eta) - Date.parse(b.eta));
  for (const row of ordered) {
    if (row.state === "รับแล้ว") {
      pickedUp.push(row);
      continue;
    }
    const groups = isPickupExpired(row, now, expireMinutes) ? expired : active;
    const key = row.group_key || row.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  pickedUp.sort((a, b) => Date.parse(b.picked_up_at) - Date.parse(a.picked_up_at));
  return { active: [...active.values()], expired: [...expired.values()], pickedUp };
}

export function pickupPages(rows) {
  const pages = [];
  for (let offset = 0; offset < rows.length; offset += 5) pages.push(rows.slice(offset, offset + 5));
  return pages;
}

export function pickupIdentity(row) {
  return JSON.stringify([row.id, row.requested_at]);
}

function reminderKey(row) {
  return JSON.stringify([row.id, row.eta]);
}

// Retain keys while the TV is running, including across reconnects and disappeared rows.
export function pickupAnnouncements(rows, now, previous = null) {
  const first = new Set(previous?.first), near = new Set(previous?.near);
  const jobs = [];
  for (const row of [...rows].sort((a, b) => Date.parse(a.requested_at) - Date.parse(b.requested_at))) {
    const firstKey = pickupIdentity(row);
    if (!first.has(firstKey)) {
      first.add(firstKey);
      if (previous || now - Date.parse(row.requested_at) <= 2 * MINUTE) {
        jobs.push({ kind: "first", id: row.id, key: firstKey });
      }
    }
    const key = reminderKey(row);
    if (Date.parse(row.eta) - now <= 5 * MINUTE && !near.has(key)) {
      near.add(key);
      if (previous) jobs.push({ kind: "near", id: row.id, key });
    }
  }
  return { first, near, jobs };
}

export function announcedRow(rows, job) {
  const key = job.kind === "first" ? pickupIdentity : reminderKey;
  return rows.find(row => row.id === job.id && key(row) === job.key);
}

function spokenNumber(raw) {
  const value = Number(String(raw).replace(/[๐-๙]/gu, digit => "๐๑๒๓๔๕๖๗๘๙".indexOf(digit)));
  if (!Number.isInteger(value) || value < 0 || value >= 100) return raw;
  if (value < 10) return digits[value];
  const tens = Math.floor(value / 10), ones = value % 10;
  return (tens === 1 ? "" : tens === 2 ? "ยี่" : digits[tens]) + "สิบ"
    + (ones === 1 ? "เอ็ด" : ones > 0 ? digits[ones] : "");
}

export function pickupSpeech(row, kind, now) {
  const name = row.name.trim().replace(thaiName, title => nameTitles[title.replace(/\s/g, "")] ?? title);
  const grade = row.grade_level?.replace(/^([อปม])\s*\.\s*/u, (_, prefix) => gradeTitles[prefix]);
  const where = [
    grade ? "ชั้น" + grade.replace(/[0-9๐-๙]+/gu, spokenNumber) : "",
    row.classroom ? "ห้อง" + String(row.classroom).replace(/[0-9๐-๙]+/gu, spokenNumber) : ""
  ].filter(Boolean).join(" ");
  const minutes = Math.ceil((Date.parse(row.eta) - now) / MINUTE);
  const status = kind === "near" ? "ผู้ปกครองใกล้ถึงแล้ว"
    : minutes > 0 ? `ผู้ปกครองจะมาถึงในอีก ${minutes} นาที` : "ถึงเวลานัดรับแล้ว";
  return [name, where, "เตรียมตัวกลับบ้าน", status].filter(Boolean).join(" ");
}

export function latestPickupLoad() {
  let sequence = 0;
  return {
    begin() {
      const started = ++sequence;
      return () => started === sequence;
    },
    invalidate() { sequence++; }
  };
}

export function pickupAuthError(error, status = error?.status) {
  return Number(status) === 401 || ["401", "42501", "PGRST301", "session_not_found", "bad_jwt", "user_not_found"]
    .includes(error?.code);
}

export async function withPickupDeadline(action, ms, onTimeout = () => {}) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(action),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error("หมดเวลารอคำตอบ"));
          onTimeout();
        }, ms);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}
