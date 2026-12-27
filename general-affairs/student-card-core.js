export const CARDS_PER_SHEET = 10;
export const CARD_BATCH_SIZE = 200;
export const CARD_CODE_PATTERN = /^[0-9A-F]{12}$/;
export const STUDENT_PHOTO_BUCKET = "student-photos";

export function studentCardUrl(page, studentNo, code) {
  const url = new URL("card.html", page);
  url.searchParams.set("s", studentNo);
  url.searchParams.set("c", code);
  return url;
}

export function readScannedCardCode(rawValue) {
  try {
    const url = new URL(rawValue);
    const code = url.searchParams.get("c");
    if (["http:", "https:"].includes(url.protocol) &&
        url.pathname.endsWith("/general-affairs/card.html") && CARD_CODE_PATTERN.test(code)) {
      return code;
    }
  } catch { /* ให้กล้องอ่านใบถัดไปเมื่อ QR ไม่ใช่ URL */ }
  return null;
}

export function publicStudentNo(params) {
  return Array.from(params.get("s") ?? "").slice(0, 20).join("");
}

export function cardIneligibleReason(student, isTempStudentNo, isAutoAbsentStudent) {
  if (student.status !== "กำลังศึกษา") return student.status || "ไม่ได้กำลังศึกษา";
  if (isTempStudentNo(student.student_no)) return "เลขประจำตัวชั่วคราว";
  if (isAutoAbsentStudent(student)) return "กำลังติดตาม";
  return "";
}

export const roomKey = ({ grade_level, classroom }) => grade_level + "\u0000" + classroom;

export function sortCardRoster(students, placements, rooms) {
  const roomOrder = new Map(rooms.map((room, index) => [
    roomKey(room), { index, label: room.grade_level + "/" + room.classroom }
  ]));
  const roomOf = new Map();
  for (const placement of placements) {
    const room = roomOrder.get(roomKey(placement));
    const previous = roomOf.get(placement.student_id);
    // ถ้ามีหลาย placement ให้ใช้ห้องแรกตามลำดับเดียวกับตัวเลือกห้อง
    if (room && (!previous || room.index < previous.index)) roomOf.set(placement.student_id, room);
  }
  const compareNumbers = new Intl.Collator("th", { numeric: true }).compare;
  return [...students].sort((a, b) =>
    (roomOf.get(a.id)?.index ?? rooms.length) - (roomOf.get(b.id)?.index ?? rooms.length) ||
    compareNumbers(a.student_no, b.student_no) || a.id.localeCompare(b.id)
  ).map(student => ({ ...student, roomLabel: roomOf.get(student.id)?.label ?? "" }));
}

export function printSheets(students, includeBacks) {
  const sheets = [];
  for (let start = 0; start < students.length; start += CARDS_PER_SHEET) {
    sheets.push({ side: "front", students: students.slice(start, start + CARDS_PER_SHEET) });
    if (includeBacks) sheets.push({ side: "back", count: CARDS_PER_SHEET });
  }
  return sheets;
}

export async function issueStudentCards(sb, studentIds, onBatch = () => {}) {
  const codes = new Map();
  for (let start = 0; start < studentIds.length; start += CARD_BATCH_SIZE) {
    const ids = studentIds.slice(start, start + CARD_BATCH_SIZE);
    const { data, error } = await sb.rpc("student_cards_issue", { p_student_ids: ids });
    if (error) throw error;
    const batchCodes = new Map((data ?? []).map(row => [row.student_id, row.code]));
    for (const id of ids) {
      const code = batchCodes.get(id);
      if (!CARD_CODE_PATTERN.test(code)) throw new Error("ระบบส่งรหัสบัตรกลับมาไม่ครบ กรุณาลองพิมพ์อีกครั้ง");
      codes.set(id, code);
    }
    onBatch(codes.size);
  }
  return codes;
}

export async function signStudentPhotos(bucket, paths) {
  const uniquePaths = [...new Set(paths.filter(Boolean))];
  const urls = new Map();
  for (let start = 0; start < uniquePaths.length; start += CARD_BATCH_SIZE) {
    const chunk = uniquePaths.slice(start, start + CARD_BATCH_SIZE);
    const { data, error } = await bucket.createSignedUrls(chunk, 3600);
    if (error) continue;
    for (const row of data ?? []) {
      if (!row.error && row.signedUrl) urls.set(row.path, row.signedUrl);
    }
  }
  return urls;
}

export async function preparePrintPhotos(students, urls, decodePhoto, onProgress) {
  let prepared = 0;
  const failed = [];
  // จำกัดรูปที่ถอดรหัสพร้อมกัน แม้จะเลือกพิมพ์ทั้งโรงเรียน
  for (let start = 0; start < students.length; start += 24) {
    await Promise.all(students.slice(start, start + 24).map(async student => {
      if (student.photoPath) {
        try {
          const url = urls.get(student.photoPath);
          if (!url) throw new Error("ไม่พบลิงก์รูป");
          await decodePhoto(student, url);
        } catch { failed.push(student.id); }
      }
      onProgress(++prepared);
    }));
  }
  return failed;
}

export async function createQrReader(loadJsQR, Detector = globalThis.BarcodeDetector) {
  let detector;
  try {
    const formats = await Detector?.getSupportedFormats();
    if (formats?.includes("qr_code")) detector = new Detector({ formats: ["qr_code"] });
  } catch { /* ใช้ jsQR เมื่อเบราว์เซอร์ตรวจชนิด QR ไม่ได้ */ }

  let fallback;
  async function loadFallback() {
    const jsQR = await loadJsQR();
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("เปิดตัวอ่าน QR ไม่สำเร็จ");
    return video => {
      const scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight));
      const width = Math.max(1, Math.round(video.videoWidth * scale));
      const height = Math.max(1, Math.round(video.videoHeight * scale));
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      ctx.drawImage(video, 0, 0, width, height);
      const frame = ctx.getImageData(0, 0, width, height);
      const result = jsQR(frame.data, width, height, { inversionAttempts: "dontInvert" });
      return result ? [result.data] : [];
    };
  }

  if (!detector) fallback = await loadFallback();
  return async video => {
    if (detector) {
      try {
        return (await detector.detect(video)).map(result => result.rawValue);
      } catch {
        detector = null;
        fallback = await loadFallback();
      }
    }
    return fallback(video);
  };
}

export function createCardScanner(video, {
  createReader, getStream, isHidden, onPreview, onCode, onInvalid, onError
}) {
  let current;
  const stopTracks = stream => stream?.getTracks().forEach(track => track.stop());

  function stop() {
    if (!current) return;
    clearTimeout(current.timer);
    current = null;
    stopTracks(video.srcObject);
    video.srcObject = null;
  }

  async function nextFrame(run, read) {
    if (current !== run) return;
    try {
      if (isHidden()) {
        stop();
        return;
      }
      if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
        const values = await read(video);
        if (current !== run) return;
        const code = values.map(readScannedCardCode).find(Boolean);
        if (code) {
          stop();
          onCode(code);
          return;
        }
        if (values.length) onInvalid();
      }
      run.timer = setTimeout(() => void nextFrame(run, read), 120);
    } catch (error) {
      if (current !== run) return;
      stop();
      onError(error);
    }
  }

  async function start() {
    if (current || isHidden()) return;
    const run = {};
    current = run;
    try {
      const read = await createReader();
      if (current !== run) return;
      const stream = await getStream({ audio: false, video: { facingMode: { ideal: "environment" } } });
      if (current !== run) {
        stopTracks(stream);
        return;
      }
      video.srcObject = stream;
      await video.play();
      if (current !== run) return;
      onPreview();
      void nextFrame(run, read);
    } catch (error) {
      if (current !== run) return;
      stop();
      onError(error);
    }
  }

  return { start, stop, get active() { return Boolean(current); } };
}
