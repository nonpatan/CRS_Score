import { schoolNameOnForm, transcriptDateParts, transcriptFullName } from "../shared/transcript.js?v=20261229-5";
import { escapeHtml as e } from "./transcript-form-2551.js?v=20261229-5";

export const CERTIFICATE_FONT = "Charm";
export const CERTIFICATE_WIDTH_MM = 210;
export const CERTIFICATE_HEIGHT_MM = 148;
const mmPerPt = 25.4 / 72;
const minSize = 9;
const digits = "๐๑๒๓๔๕๖๗๘๙";
export const certificateDigits = value => String(value ?? "").replace(/[0-9]/g, digit => digits[Number(digit)]);

export const CERTIFICATE_SIDES = {
  front:"ด้านหน้า",
  back:"ด้านหลัง",
  reverse:"ด้านหลัง เรียงจากคนสุดท้าย",
  duplex:"ทั้งสองด้าน (เครื่องพิมพ์สองหน้าเอง)"
};

export function certificatePages(people, side) {
  if (side === "duplex") return people.flatMap(person => [[person, "front"], [person, "back"]]);
  if (side === "reverse") return people.slice().reverse().map(person => [person, "back"]);
  return people.map(person => [person, side]);
}

// พิกัดจาก pp2_print_sample.py หน่วย มม. จากขอบซ้ายและขอบบน
// [ช่อง, เส้นฐาน x, เส้นฐาน y, ขนาด pt, กว้างที่ใช้ได้, ขอบเส้นประซ้าย, ขอบเส้นประขวา]
const fields = {
  front:[
    ["cert_no", 182.878, 20.281, 14, 21.909, 170.923, 194.832],
    ["name", 105.435, 56.812, 17, 106.702, 51.084, 159.786],
    ["birthDay", 73.210, 67.356, 15, 13.741, 65.340, 81.081],
    ["birthMonth", 110.187, 67.356, 15, 36.610, 90.882, 129.492],
    ["birthYear", 149.539, 67.356, 15, 19.681, 138.699, 160.380],
    ["school", 109.147, 85.175, 15, 121.255, 47.520, 170.775],
    ["province", 73.359, 94.234, 15, 39.877, 52.420, 94.297],
    ["affiliation", 138.179, 94.234, 15, 63.191, 105.583, 170.775],
    ["approvedDay", 73.210, 103.144, 15, 13.741, 65.340, 81.081],
    ["approvedMonth", 110.187, 103.144, 15, 36.610, 90.882, 129.492],
    ["approvedYear", 149.465, 103.144, 15, 19.532, 138.699, 160.231],
    ["director", 105.435, 133.447, 15, 110],
    ["position", 105.435, 142.357, 15, 110]
  ],
  back:[
    ["registrar", 143.005, 82.502, 15, 38.986, 122.512, 163.498],
    ["name", 143.005, 115.024, 15, 38.986, 122.512, 163.498],
    ["approvedDay", 118.948, 131.062, 15, 6.316, 114.790, 123.106],
    ["approvedMonth", 143.897, 131.062, 15, 24.433, 130.680, 157.113],
    ["approvedYear", 170.181, 131.062, 15, 12.553, 162.904, 177.457]
  ]
};
const labels = {
  cert_no:"เลขที่ ปพ.2", name:"ชื่อนักเรียน", school:"ชื่อโรงเรียน", province:"จังหวัด",
  affiliation:"สังกัดบน ปพ.2", director:"ชื่อผู้อำนวยการ", position:"ตำแหน่งผู้อำนวยการ", registrar:"ชื่อนายทะเบียน",
  birthDay:"วันที่เกิด", birthMonth:"เดือนเกิด", birthYear:"ปีเกิด",
  approvedDay:"วันที่อนุมัติจบ", approvedMonth:"เดือนที่อนุมัติจบ", approvedYear:"ปีที่อนุมัติจบ"
};

const clean = value => String(value ?? "").trim();
export const certificateAffiliation = value => clean(value).replace(/^(?:สังกัด\s*)+/u, "");

export function certificateValues({ student, birthDate, document, school, signers }) {
  const [birthDay, birthMonth, birthYear] = transcriptDateParts(birthDate);
  const [approvedDay, approvedMonth, approvedYear] = transcriptDateParts(document.approved_date);
  const schoolName = schoolNameOnForm(school.name);
  const position = clean(signers.director_position).replace(/\s*โรงเรียน.*$/u, "");
  return {
    cert_no:document.cert_no, name:transcriptFullName(student),
    birthDay, birthMonth, birthYear, approvedDay, approvedMonth, approvedYear,
    school:schoolName ? "โรงเรียน" + schoolName : "",
    province:clean(school.province).replace(/^(?:จังหวัด\s*)+/u, ""),
    affiliation:certificateAffiliation(school.certificate_affiliation),
    director:signers.director_name ? "(" + signers.director_name + ")" : "",
    position:schoolName ? position + "โรงเรียน" + schoolName : position,
    registrar:signers.registrar_name
  };
}

export function renderCertificateForm(values, side, measure, { guides = false, watermark = "" } = {}) {
  const issues = [];
  const fitted = fields[side].map(([key, x, y, size, width, left, right]) => {
    const value = certificateDigits(values[key]);
    const measured = measure(value, size, true) * mmPerPt;
    const fittedSize = measured > width ? size * width / measured : size;
    if (fittedSize < minSize) issues.push(labels[key] + " · ข้อความยาวเกินช่อง");
    return { key, x, y, size:Math.max(minSize, fittedSize), left, right, value };
  });
  if (side === "back") {
    const size = Math.min(fitted[0].size, fitted[1].size);
    fitted[0].size = fitted[1].size = size;
  }
  const marks = fitted.map(({ key, x, y, size, left, right, value }) => {
    const line = guides && left != null ? `<path d="M${left} ${(y + .9).toFixed(3)}H${right}"/>` : "";
    return line + `<text data-certificate-field="${key}" x="${x}" y="${y}" font-size="${(size * mmPerPt).toFixed(4)}">${e(value)}</text>`;
  }).join("");
  const label = CERTIFICATE_SIDES[side];
  const test = guides && !watermark;
  return {
    html:`<div class="certificate-sheet${test ? " certificate-test" : ""}" data-certificate-side="${side}">
      <svg class="certificate-content" viewBox="0 0 ${CERTIFICATE_WIDTH_MM} ${CERTIFICATE_HEIGHT_MM}" role="img" aria-label="ปพ.2 ${label}">${marks}</svg>
      ${watermark || test ? `<span class="certificate-watermark">${test ? "ใบทดสอบ · ข้อมูลสมมติ" : e(watermark)} · ${label}</span>` : ""}
    </div>`,
    issues
  };
}
