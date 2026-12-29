// พิกัดหน่วย pt ตามแบบ ปพ.1 เดิม ทั้งสองระดับแปลงเป็น A4 ที่ CSS
import { FIVE_TERM_MODE, FIVE_YEAR_MODE, isInterimPrintMode, GENERAL_TRANSCRIPT, IS_AREA, ADDITIONAL_AREA, LEARNING_AREAS, assessmentLabel, displayGrade, schoolNameOnForm,
  transcriptDate, transcriptDateParts, transcriptCitizenId } from "../shared/transcript.js?v=20261229-6";

export const FORM_FONT = "CRS Transcript Sarabun";
export const GARUDA_URL = new URL("./print-assets/garuda.png", import.meta.url).href;
export const SCHOOL_LOGO_URL = new URL("../logo.png", import.meta.url).href;
export const SHEET_WIDTH_PT = 595.276;
const X = [74, 191.6, 215, 238.7, 356, 379.6, 403.3, 520.7, 544.3, 568];
const MIN_SIZE = 7.5;
const MIN_ROW = 9;
const labelForGrade = grade => (grade.startsWith("ป.") ? "ประถมศึกษาปีที่ " : "มัธยมศึกษาปีที่ ") + grade.at(-1);
const show = value => value == null || value === "" ? "-" : value;
const credits = value => value == null ? "-" : value.toLocaleString("en-US", {
  minimumFractionDigits:1, maximumFractionDigits:3, useGrouping:false
});

export const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char =>
  ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[char]);

function text(x, y, h, size, value, { bold = false, width, align = "left", rotate = false } = {}) {
  const style = `left:${x}pt;top:${y}pt;height:${h}pt;line-height:${h}pt;font-size:${size}pt;` +
    (width == null ? "" : `width:${width}pt;text-align:${align};`);
  return `<div class="pp-text${bold ? " pp-bold" : ""}${rotate ? " pp-rotate" : ""}" style="${style}">${escapeHtml(value)}</div>`;
}

const line = (x, right, y, dotted = false) =>
  `<div class="pp-line${dotted ? " pp-dotted" : ""}" style="left:${x}pt;top:${y}pt;width:${right - x}pt"></div>`;
const under = (x, right, y) => line(x, right, y, true);
const vertical = (x, y, bottom) =>
  `<div class="pp-vertical" style="left:${x}pt;top:${y}pt;height:${bottom - y}pt"></div>`;
const center = (x, right, y, h, size, value, bold = false) => text(x, y, h, size, value, {
  width:right - x, align:"center", bold
});
const rotated = (x, y, size, value) => text(x, y, size, size, value, { bold:true, rotate:true });
const bold = (x, y, h, size, value) => text(x, y, h, size, value, { bold:true });

function makeFitter(measure, issues) {
  return (x, right, y, h, start, value, { title, strong = false, aligned = false } = {}) => {
    const textValue = String(value ?? "");
    let size = start;
    while (size >= MIN_SIZE && measure(textValue, size, strong) > right - x) {
      size = Math.round((size - .1) * 10) / 10;
    }
    if (size < MIN_SIZE || /[\r\n]/.test(textValue)) {
      issues.add(title || textValue);
      return "";
    }
    return text(x, y, h, size, textValue, { width:right - x, align:aligned ? "center" : "left", bold:strong });
  };
}

function worksheetColumns(periods, primary, activities, form) {
  const scopes = periods.flatMap(({ grade, year, courses, terms = primary ? [null] : ["1", "2"] }) => {
    return terms.map(term => {
      const rows = [{ title:`ปีการศึกษา ${year}` + (primary ? activities ? "" : " " + labelForGrade(grade)
        : "  ภาคเรียนที่ " + term) }];
      const sorted = courses.filter(row => row.term === term)
        .slice().sort((a, b) => a.seq - b.seq || String(a.id).localeCompare(String(b.id)));
      if (activities) {
        for (const row of sorted.filter(row => row.course_type === "กิจกรรม")) rows.push({ row });
      } else if (form.url && !primary) {
        for (const row of sorted.filter(row => row.course_type !== "กิจกรรม")) rows.push({ row });
      } else {
        for (const type of ["พื้นฐาน", "เพิ่มเติม"]) {
          rows.push({ title:"รายวิชา" + type });
          for (const row of sorted.filter(row => row.course_type === type)) rows.push({ row });
        }
      }
      return { year, term, rows };
    });
  });
  return [scopes.slice(0, 2), scopes.slice(2, 4), scopes.slice(4, 6)];
}

function worksheet(periods, primary, activities, fit, issues, layoutOnly = false, interim = false, form = GENERAL_TRANSCRIPT) {
  const columns = worksheetColumns(periods, primary, activities, form);
  const [top, head, bottom, start, normal] = activities ? [90.8, 118.6, 267.2, 118.8, 12.35]
    : [238.8, 266.6, 755, 265.9, 11.04];
  const endFor = index => activities ? bottom : index === 2 ? 699 : bottom;
  const limit = (sections, index) => {
    const count = sections.reduce((sum, section) => sum + section.rows.length, 0);
    const room = endFor(index) - start - 1;
    return count ? Math.min(normal, room / count) : normal;
  };
  const limits = columns.map(limit);
  // คงระยะแถวของแบบเต็มที่มีจำนวนแถวต่อช่วงเท่ากัน โดยใช้ช่วงสุดท้ายที่พิมพ์เป็นตัวเทียบ
  const [lastPeriod] = columns[2];
  if (interim && lastPeriod) limits.push(Math.max(MIN_ROW, limit([lastPeriod, lastPeriod], 2)));
  const rowHeight = Math.floor(Math.min(...limits) * 100) / 100;
  for (const [index, sections] of columns.entries()) {
    if (limit(sections, index) >= MIN_ROW) continue;
    for (const section of sections) issues.add(
      `${activities ? "กิจกรรม" : "รายวิชา"} ปี ${section.year}${section.term ? " ภาค " + section.term : ""} มีแถวเกินพื้นที่`
    );
  }
  let html = layoutOnly ? "" : line(74, 568, top) + line(74, 568, head) + line(74, 568, bottom) +
    (activities ? "" : line(403.3, 568, 699)) +
    X.map((x, i) => vertical(x, top, !activities && (i === 7 || i === 8) ? 699 : bottom)).join("");
  for (const [index, sections] of columns.entries()) {
    const [left, amount, grade, right] = X.slice(index * 3, index * 3 + 4);
    if (!layoutOnly) {
      html += center(left, amount, activities ? 96.6 : 243.6, 14.2, 12.9, activities ? "กิจกรรม" : "รหัส/รายวิชา", true);
      if (activities || primary) {
        const y = activities ? 105 : 252.8;
        html += rotated(amount + 5.8, y, 11, "เวลา") + rotated(amount + 17, y, 10.7, "(ชั่วโมง)");
      } else {
        html += rotated(amount + 11, 252.6, 10, "หน่วยกิต");
      }
      html += activities ? rotated(grade + 5.8, 105, 11, "ผลการ") + rotated(grade + 17.4, 105, 11, "ประเมิน")
        : rotated(grade + 11.8, 252.8, 7.8, "ผลการเรียน");
    }
    let y = start;
    for (const section of sections) {
      for (const entry of section.rows) {
        const height = Math.min(rowHeight + (activities ? 0 : .01), activities ? 11.1 : 11.05);
        const row = entry.row;
        if (row) {
          const value = (row.code ? row.code + "  " : "") + row.name;
          const size = !activities && row.learning_area === LEARNING_AREAS[3] ? 9.7
            : !primary && !activities && row.name.length > 30 ? 9.2 : 10.1;
          const name = fit(left + 1.4, amount - 1.2, y, height, Math.max(MIN_SIZE, Math.min(size, height)), value, {
            title:`ชื่อ${activities ? "กิจกรรม" : "วิชา"} ${row.name} (ปี ${section.year}${interim && section.term ? " ภาค " + section.term : ""}) ยาวเกินช่อง`
          });
          if (!layoutOnly && rowHeight >= MIN_ROW) {
            html += name +
              center(amount, grade, y, height, Math.min(10.1, height), activities || primary ? row.hours : Number(row.hours) / 40) +
              center(grade, right, y, height, Math.min(10.1, height), show(displayGrade(row.grade)));
          }
        } else if (!layoutOnly && rowHeight >= MIN_ROW) {
          html += fit(left + 1.4, amount - 1.2, y, height, Math.min(10.1, height), entry.title, { strong:true });
        }
        y += rowHeight;
      }
    }
  }
  return html;
}

export function transcriptLayoutIssues(periods, primary, measure, mode, form = GENERAL_TRANSCRIPT) {
  const issues = new Set();
  const fit = makeFitter(measure, issues);
  for (const activities of [false, true]) worksheet(periods, primary, activities, fit, issues, true, isInterimPrintMode(mode), form);
  return [...issues];
}

function header(data, primary, second, fit) {
  if (data.mode === "ใบจริง") return "";
  const form = data.form ?? GENERAL_TRANSCRIPT;
  const y = second ? 47.8 : 48.8;
  let html = "";
  if (!second) {
    const schoolLogo = form.url && !primary;
    const image = primary ? [76.4, 30.7, 36.2, 36.2] : schoolLogo ? [78, 32.4, 36.2, 36.2] : [79.2, 34.2, 35.4, 36.8];
    const title = form.url
      ? "ระเบียนแสดงผลการเรียนหลักสูตรอิสลามศึกษา ระดับ" + form.gradeName(primary) +
        (primary ? " (อิบติดาอียะฮ์)" : " (มุตะวัสสิเฏาะฮ์)")
      : "ระเบียนแสดงผลการเรียนหลักสูตรแกนกลางการศึกษาขั้นพื้นฐาน ระดับ" + (primary ? "ประถมศึกษา" : "มัธยมศึกษาตอนต้น");
    html += `<img class="pp-garuda" alt="${schoolLogo ? "ตราโรงเรียน" : "ครุฑ"}" src="${escapeHtml(schoolLogo ? SCHOOL_LOGO_URL : GARUDA_URL)}" style="left:${image[0]}pt;top:${image[1]}pt;width:${image[2]}pt;height:${image[3]}pt">` +
      bold(122.9, 29.4, 16.2, 14.7, title);
  }
  return html + bold(122.9, y, 16.2, 14.7, form.short + (primary ? ":ป" : ":บ")) +
    bold(206.2, y - .5, 16.2, 14.7, "ชุดที่") + bold(322.8, y, 16.2, 14.7, "เลขที่") +
    (isInterimPrintMode(data.mode) ? "" :
      fit(227, 321, y - 4, 22.3, 20.2, show(data.document.set_no), { strong:true, aligned:true, title:"ชุดที่ยาวเกินช่อง" }) +
      fit(345, 462, y - 4, 22.3, 20.2, show(data.document.doc_no), { strong:true, aligned:true, title:"เลขที่ยาวเกินช่อง" })) +
    under(227, 321, y + 20) + under(345, 462, y + 20);
}

function identity(data, fit) {
  const s = data.school;
  const d = data.document;
  const p = data.profile;
  const label = (x, y, value) => text(x, y, 14.2, 12.9, value);
  const entry = (x, right, y, value, aligned = false, title) =>
    fit(x, right, y + .5, 13.2, 12, show(value), { aligned, title });
  const school = [
    [73.8, "โรงเรียน", schoolNameOnForm(s.name), 110, 122.5],
    [88.7, "สังกัด", s.affiliation, 97, 122.5],
    [103.5, "ตำบล/แขวง", s.subdistrict, 122, 122.5],
    [118, "อำเภอ/เขต", s.district, 121, 122.5],
    [132.5, "จังหวัด", s.province, 109, 122.5],
    [147.8, "สำนักงานเขตพื้นที่การศึกษา", s.area_office, 180, 181.3],
    [162.9, "วันเข้าเรียน", null, 121, 146],
    [177.4, "โรงเรียนเดิม", d.prev_school, 121, 146],
    [191.9, "จังหวัด", d.prev_school_province, 109, 146],
    [206.4, "ชั้นเรียนสุดท้าย", d.prev_school_grade, 133, 146]
  ];
  let html = school.map(([y, title, value, x, left], i) => {
    const right = i < 2 ? 509 : 309;
    return label(75.6, y, title) + under(x, right, y + 15.6) +
      (i === 6 ? "" : entry(left, right, y, value, false, title + "ยาวเกินช่อง"));
  }).join("");
  const [day, month, year] = transcriptDateParts(d.entry_date);
  html += entry(146, 166, 162.4, day, true) + (day ? entry(181, 227, 162.4, month) + entry(228.4, 309, 162.4, year) : "");
  for (const [y, title, value, x, left] of [
    [103.5, "ชื่อ", p.given_name, 344, 357.7], [118, "ชื่อสกุล", p.last_name, 350, 357.7],
    [132.5, "เลขประจำตัวนักเรียน", p.student_no, 403, 416.5],
    [147.8, "เลขประจำตัวประชาชน", transcriptCitizenId(p.citizen_id), 403, 416.5],
    [191.9, "ชื่อ-ชื่อสกุลบิดา", p.father, 391, 393], [206.4, "ชื่อ-ชื่อสกุลมารดา", p.mother, 391, 393]
  ]) {
    const right = y < 190 ? 509 : 568;
    html += label(322.6, y, title) + entry(left, right, y, value, false, title + "ยาวเกินช่อง") + under(x, right, y + 15.6);
  }
  const birth = transcriptDateParts(p.birth_date);
  for (const [y, x, title, left, right, u1, u2, value] of [
    [162.9, 322.6, "เกิดวันที่", 360, 388, 356, 390, birth[0]],
    [162.9, 393.1, "เดือน", 420, 482, 416, 484, birth[1]],
    [162.9, 487.2, "พ. ศ.", 515, 563, 511, 568, birth[2]],
    [177.4, 322.6, "เพศ", 345, 390, 344, 390, p.gender],
    [177.4, 393.1, "สัญชาติ", 426, 482, 424, 484, p.nationality],
    [177.4, 487.2, "ศาสนา", 520, 568, 519, 568, p.religion]
  ]) {
    html += label(x, y, title) + entry(left, right, y, value, true, title + "ยาวเกินช่อง") + under(u1, u2, y + 15.6);
  }
  return html + '<div class="pp-photo" style="left:509.5pt;top:56.4pt;width:57.8pt;height:78.7pt"><span>3x4 ซม.</span></div>';
}

function registrarOnFront(signers, fit) {
  return text(411.6, 731, 11.1, 10.1, "(") + text(557.5, 731, 11.1, 10.1, ")") +
    fit(415, 557, 728.3, 12.1, 11, show(signers.registrar_name), { aligned:true, title:"ชื่อนายทะเบียนยาวเกินช่อง" }) +
    under(415, 557, 743) +
    fit(415, 557, 741.8, 12.1, 11, show(signers.registrar_position), { aligned:true, title:"ตำแหน่งนายทะเบียนยาวเกินช่อง" });
}

function evaluation(data, primary, fit) {
  const interim = isInterimPrintMode(data.mode);
  const bottom = primary ? 383 : 386.6;
  let html = center(74, 332.7, primary ? 273 : 272.7, 14.2, 12.9, "สรุปผลการประเมิน", true) +
    center(332.7, 403.3, primary ? 273 : 272.7, 14.2, 12.9, "ผลการตัดสิน", true) +
    line(74, 403.3, primary ? 291.9 : 291.6) + vertical(332.7, 271.7, bottom) + line(74, 403.3, bottom);
  if (primary) {
    const rows = [
      ["ผลการประเมินรายวิชาพื้นฐาน", data.basePassed ? "ผ่านทุกรายวิชา" : "-", data.basePassed],
      ["ผลการประเมินการอ่าน คิดวิเคราะห์ และเขียน", assessmentLabel(data.assessments.literacy), data.assessments.literacy],
      ["ผลการประเมินคุณลักษณะอันพึงประสงค์", assessmentLabel(data.assessments.trait), data.assessments.trait],
      ["ผลการประเมินกิจกรรมพัฒนาผู้เรียน", data.activitiesPassed ? (data.form?.url ? "ผ่าน" : "ผ่านทุกกิจกรรม") : "-", data.activitiesPassed]
    ];
    for (const [index, [title, value, result]] of rows.entries()) {
      const y = 306.2 + 15.1 * index;
      html += bold(75.7, y, 14.2, 12.9, (index + 1) + ".  " + title) + text(275.5, y, 14.2, 12.9, interim ? "-" : value) +
        center(332.7, 403.3, y, 14.2, 12.9, interim ? "-" : result ? "ผ่าน" : result === 0 ? "ไม่ผ่าน" : "-") +
        under(273, 332.7, y + 15.9) + under(332.7, 403, y + 15.9);
    }
  } else {
    const rows = [
      [292.8, 75.7, "1.  จำนวนหน่วยกิตรายวิชาพื้นฐานที่เรียน", credits(data.baseCredits), credits(data.passedBaseCredits), data.basePassed],
      [310.1, 87.5, "จำนวนหน่วยกิตรายวิชาเพิ่มเติมที่เรียน", credits(data.extraCredits), credits(data.passedExtraCredits), data.extraPassed],
      [324.8, 75.7, "2.  ผลการประเมินการอ่าน คิดวิเคราะห์ และเขียน", "", assessmentLabel(data.assessments.literacy), data.assessments.literacy],
      [339.9, 75.7, "3.  ผลการประเมินคุณลักษณะอันพึงประสงค์", "", assessmentLabel(data.assessments.trait), data.assessments.trait],
      [355, 75.7, "4.  ผลการประเมินกิจกรรมพัฒนาผู้เรียน", "", data.activitiesPassed ? "ผ่าน" : "-", data.activitiesPassed]
    ];
    for (const [y, x, title, full, got, result] of rows) {
      html += bold(x, y, 14.2, 12.9, title) + bold(281.8, y, 14.2, 12.9, "ได้") +
        center(298, 332.7, y - .3, 14.2, 12.9, interim && !full ? "-" : got) +
        center(332.7, 403.3, y - .3, 14.2, 12.9, interim ? "-" : result ? "ผ่าน" : result === 0 ? "ไม่ผ่าน" : "-") +
        under(298, 332.7, y + 16) + under(332.7, 403, y + 16);
      if (full) html += center(239, 274, y - .3, 14.2, 12.9, full) + under(239, 274, y + 16);
    }
  }
  for (const [y, title, x, value] of [
    [primary ? 398.8 : 402.3, "วันอนุมัติการจบ", 133, data.document.approved_date],
    [primary ? 413.9 : 417.4, "วันออกจากโรงเรียน", 156, data.document.left_date]
  ]) {
    html += bold(75.6, y, 13.2, 12, title) + under(x, 403, y + (primary ? 14.9 : 14.6));
    if (primary && !data.form?.url) {
      html += text(169.6, y, 13.2, 12, interim ? "-" : transcriptDate(value));
    } else {
      const [day, month, year] = interim ? [] : transcriptDateParts(value);
      html += text(175.6, y, 13.2, 12, show(day)) + text(209.4, y, 13.2, 12, month) + text(251.9, y, 13.2, 12, year);
    }
  }
  const leftY = primary ? 429 : 432.5;
  return html + bold(75.6, leftY, 13.2, 12, "สาเหตุที่ออกจากโรงเรียน") +
    fit(169.6, 403, leftY, 13.2, 12, interim ? "-" : show(data.document.left_reason), { title:"สาเหตุที่ออกยาวเกินช่อง" }) +
    under(168, 403, leftY + (primary ? 14.9 : 14.6));
}

function averageSection(data, primary, fit) {
  const { areas, total } = data.averages;
  const fiveYears = data.mode === FIVE_YEAR_MODE;
  const primaryRange = fiveYears ? "(ป.4-5)" : "(ป.4-6)";
  const start = primary ? 322.4 : 326;
  const bottom = primary ? 472 : 476.6;
  const y = primary ? 297 : 298.8;
  let html = center(403.3, 520.7, primary ? 279.3 : 281.1, 14.2, 12.9, "กลุ่มสาระการเรียนรู้/", true) +
    center(403.3, 520.7, primary ? 297.2 : 299, 14.2, 12.9, "การศึกษาค้นคว้าด้วยตนเอง", true) +
    line(403.3, 568, start) + vertical(520.7, 271.7, bottom) + vertical(544.3, 271.7, bottom) +
    rotated(525.5, y, primary ? 10.1 : 12, primary ? "หน่วยน้ำหนัก" : "หน่วยกิต") +
    rotated(primary ? 537.3 : 537.2, y, primary ? 10.1 : 12, primary ? "รวม " + primaryRange : "รวม") +
    rotated(549, y, primary ? 10.1 : 12, "ผลการเรียน") +
    rotated(primary ? 560.8 : 560.7, y, primary ? 10.1 : 12, primary ? "เฉลี่ย " + primaryRange : "เฉลี่ย");
  const form = data.form ?? GENERAL_TRANSCRIPT;
  const rows = data.averages.areaRows ?? [...LEARNING_AREAS, IS_AREA];
  for (const [index, area] of rows.entries()) {
    const y = start + index * (primary ? 15.1 : 15.13);
    const result = areas.get(form.url ? form.areas[index] ?? (primary ? ADDITIONAL_AREA : IS_AREA) : area);
    const isLong = !form.url && area === LEARNING_AREAS[3];
    const resultY = result && !primary ? y - .6 : y;
    html += fit(isLong ? 407 : 414.5, 520.2, y, 13.2, isLong ? 10.4 : 11, area, { strong:true }) +
      fit(520.7, 544.3, resultY, 13.2, 12, credits(result?.credits), { aligned:true }) +
      center(544.3, 568, resultY, 13.2, 12, result?.gpa ?? "-");
  }
  return html + line(74, 568, primary ? 457.3 : 462) + line(403.3, 568, bottom) +
    bold(primary ? 408.2 : 415.1, primary ? 458.4 : 462.6, 13.2, 11,
      primary ? (fiveYears ? "ผลการเรียนเฉลี่ย 2 ปี (ป.4-5)" : "ผลการเรียนเฉลี่ยตลอด 3 ปี (ป.4-6)")
        : data.mode === FIVE_TERM_MODE ? "ผลการเรียนเฉลี่ย 5 ภาคเรียน" : "ผลการเรียนเฉลี่ยตลอดหลักสูตร") +
    fit(520.7, 544.3, primary ? 458.2 : 462.4, 13.2, 12, credits(total.credits), { aligned:true }) +
    center(544.3, 568, primary ? 458.2 : 462.4, 13.2, 12, total.gpa);
}

function nationalSection(data, primary, fit) {
  const interim = isInterimPrintMode(data.mode);
  const form = data.form ?? GENERAL_TRANSCRIPT;
  let html = center(74, 403.3, primary ? 457.8 : 461.8, 14.2, 12.9, "ผลการทดสอบระดับชาติ", true) +
    text(75.5, primary ? 471.5 : 476.3, 13.2, 12, form.exam + " ระดับชั้น" + labelForGrade(data.grade));
  const shift = primary ? 0 : 4.8;
  const scores = form.url
    ? form.examSubjects.map((name, i) => [i < 4 ? 75.5 : 240.1, 486.3 + 14.55 * (i % 4), name])
    : [
    [75.5, 486.3, "ภาษาไทย"], [240.1, 486.3, "วิทยาศาสตร์"],
    [75.5, 500.9, "คณิตศาสตร์"], [240.1, 500.9, "ภาษาอังกฤษ"]
  ];
  // ช่องว่างใต้คะแนนสี่วิชาใช้เฉพาะกรณีที่มีคะแนนสังคมศึกษาจริง
  if (!form.url && !interim && data.onet.get("สังคมศึกษา") != null) scores.push([75.5, 515.5, "สังคมศึกษา"]);
  for (const [x, top, subject] of scores) {
    const y = top + shift;
    const q = x === 75.5 ? 0 : 176.4;
    const name = form.examPrintLabels?.[subject] ?? subject;
    const label = form.url ? fit(x, x === 75.5 ? 121 : 296, y, 12.1, 11, name) : text(x, y, 12.1, 11, name);
    html += label + text(122.5 + q, y, 12.1, 11, "คะแนนเต็ม") +
      text(174.2 + q, y, 12.1, 11, interim ? "-" : "100") + text(193.1 + q, y, 12.1, 11, "ได้") +
      fit(203.6 + q, 227 + q, y, 12.1, 11, interim ? "-" : show(data.onet.get(subject)), { aligned:true }) +
      under(203.6 + q, 227 + q, y + 14.7);
  }
  html += line(74, 403.3, primary ? 547.3 : 552) +
    center(74, 403.3, primary ? 547.8 : 551.8, 14.2, 12.9, "สัดส่วนผลการเรียนและผลการทดสอบระดับชาติ", true);
  const a = data.averages;
  for (const [y, label, percent, explanation, value] of [
    [primary ? 560.7 : 565.1, "1. ร้อยละ", a.schoolPercent,
      primary ? "ของผลการเรียนเฉลี่ยตลอด 3 ปี (ป.4-6)" : "ของผลการเรียนเฉลี่ยตลอดหลักสูตร", a.total.gpa],
    [primary ? 574.5 : 578.2, "2. ร้อยละ", a.onetPercent, "ของผลการทดสอบทางการศึกษาระดับชาติขั้นพื้นฐาน", a.onetGpa],
    [primary ? 588.3 : 591.3, "3. ผลการเรียนเฉลี่ยรวม", "", "", a.combined]
  ]) {
    html += bold(75.5, y, 12.1, 11, label) + center(108, 134, y, 12.1, 11, interim && percent !== "" ? "-" : percent) +
      bold(134.2, y, 12.1, 11, explanation) + text(325, y, 12.1, 11, "=") +
      center(333, 380, y, 12.1, 11, interim ? "-" : value) + under(333, 380, y + (primary ? 14 : 13.4));
  }
  return html;
}

function criteriaSection(data, primary, fit, issues) {
  let html = line(74, 403.3, primary ? 605.3 : 608) +
    center(74, 403.3, primary ? 606 : 608, 14.2, 12.9, "เกณฑ์การประเมินของสถานศึกษา", true) +
    bold(75.5, primary ? 621 : 623.2, 12.1, 11, data.form?.url ? "เกณฑ์การจบระดับ" + data.form.gradeName(primary)
      : "เกณฑ์การจบการศึกษาระดับ" + (primary ? "ประถมศึกษา" : "มัธยมศึกษาตอนต้น"));
  if (data.criteria.length > 5) issues.add("ข้อความเกณฑ์จบเกิน 5 บรรทัด");
  for (const [i, value] of data.criteria.slice(0, 5).entries()) {
    const label = /^\s*\d+[.)]\s*/u.test(value) ? value : (i + 1) + ".  " + value;
    html += fit(primary ? 85.1 : 85, 402, (primary ? 633.4 : 637.4) + (primary ? 12.2 : 12.4) * i,
      primary ? 11.1 : 10.4, primary ? 10.1 : 9.7, label, { title:`เกณฑ์จบข้อ ${i + 1} ยาวเกินช่อง` });
  }
  html += bold(75.5, primary ? 694.6 : 699.1, 12.1, 11, "คำอธิบายเกณฑ์ ผลการประเมินรายวิชา");
  for (const [r, row] of [
    [["4","ดีเยี่ยม"], ["2.5","ค่อนข้างดี"], ["1","ผ่านเกณฑ์ขั้นต่ำ"], ["ผ","ผ่าน"]],
    [["3.5","ดีมาก"], ["2","ปานกลาง"], ["0","ต่ำกว่าเกณฑ์"], ["มผ","ไม่ผ่าน"]],
    [["3","ดี"], ["1.5","พอใช้"], ["ร","รอการตัดสินผลการเรียน"]]
  ].entries()) {
    const y = (primary ? 708 : 712.6) + (primary ? 12.2 : 12.3) * r;
    for (const [index, [grade, name]] of row.entries()) {
      const x = [87, 145.8, primary ? 214 : 216.4, 322.1][index];
      html += text(x, y, 10.1, 9.2, grade) + text(x + (primary ? 12.6 : 12.2), y, 10.1, 9.2, "หมายถึง " + name);
    }
  }
  return html;
}

function signatures(data, primary, fit) {
  const s = data.signers;
  let notes = "";
  if (isInterimPrintMode(data.mode)) {
    const first = data.periods[0].grade;
    const last = data.periods.at(-1).grade;
    const noteLines = [
      "ผลการเรียน " + data.mode,
      data.mode === FIVE_YEAR_MODE ? `(${first} – ${last})` : `(${first} ภาคเรียนที่ 1 – ${last} ภาคเรียนที่ 1)`,
      "ยังไม่จบการศึกษา"
    ];
    notes = noteLines.map((value, index) => fit(404.8, 564, 662 + 13 * index, 12.1, 11, value,
      { strong:true, title:"หมายเหตุผลการเรียน " + data.mode + "ยาวเกินช่อง" })).join("");
  } else if (data.mode === "ให้นักเรียน") {
    notes = bold(404.8, primary ? 706.3 : 711, 12.1, 11, "เอกสารฉบับนี้เป็นเอกสารคู่ฉบับของเอกสารต้นฉบับ") +
      fit(404.8, 568, primary ? 718.7 : 723.4, 12.1, 11,
        `ชุดที่  ${show(data.document.set_no)}  เลขที่  ${show(data.document.doc_no)}`,
        { strong:true, title:"ชุดที่และเลขที่ยาวเกินช่องเอกสารคู่ฉบับ" });
  }
  const signature = (y, nameY, lineY, titleY, name, title, role) =>
    text(420, y, 14.2, 12.9, "(") + text(549.4, y, 14.2, 12.9, ")") +
    fit(425, 547, nameY, 14.2, 12.9, show(name), { aligned:true, title:"ชื่อ" + role + "ยาวเกินช่อง" }) +
    under(425, 547, lineY) +
    fit(425, 547, titleY, 14.2, 12.9, show(title), { aligned:true, title:"ตำแหน่ง" + role + "ยาวเกินช่อง" });
  return (primary ? signature(498.3, 499, 516, 514.5, s.registrar_name, s.registrar_position, "นายทะเบียน") +
      (data.form?.url ? "" : line(415, 556, 561)) + signature(588, 588.2, 605.5, 604, s.director_name, s.director_position, "ผู้อำนวยการ")
    : signature(503.1, 502.6, 520.3, 518.9, s.registrar_name, s.registrar_position, "นายทะเบียน") +
      signature(590.7, 590.7, 608, 606.6, s.director_name, s.director_position, "ผู้อำนวยการ")) +
    text(primary ? 417 : 416.6, primary ? 621.5 : 623.7, primary ? 13.5 : 14.2, primary ? 12 : 12.9, "วันที่") +
    (data.form?.url && !isInterimPrintMode(data.mode)
      ? transcriptDateParts(data.document.approved_date)
        .map((value, i) => text([445.6, 478.3, 529.2][i], primary ? 621.5 : 623.7, 14.2, 12.9, value)).join("") : "") +
    under(439, 556, primary ? 635.4 : 638) + line(403.3, 568, primary ? 638.8 : 643.2) +
    bold(405, primary ? 639.5 : 644.2, 14.2, 12.9, "หมายเหตุ") + notes;
}

export function renderTranscriptForm(data, measure) {
  const primary = data.grade === "ป.6";
  const issues = new Set();
  const fit = makeFitter(measure, issues);
  const interim = isInterimPrintMode(data.mode);
  const front = header(data, primary, false, fit) + identity(data, fit) +
    center(74, 568, 221.6, 14.2, 12.9, "ผลการเรียนรายวิชา", true) +
    worksheet(data.periods, primary, false, fit, issues, false, interim, data.form) + registrarOnFront(data.signers, fit);
  const bottom = primary ? 745 : 749.8;
  const back = header(data, primary, true, fit) +
    center(74, 568, 73.5, 14.2, 12.9, "ผลการประเมินกิจกรรมพัฒนาผู้เรียน", true) +
    worksheet(data.periods, primary, true, fit, issues, false, interim, data.form) + line(74, 568, 271.7) + vertical(74, 271.7, bottom) +
    vertical(568, 271.7, bottom) + line(74, 568, bottom) + vertical(403.3, 271.7, bottom) +
    evaluation(data, primary, fit) + averageSection(data, primary, fit) + nationalSection(data, primary, fit) +
    criteriaSection(data, primary, fit, issues) + signatures(data, primary, fit);
  const watermark = data.watermark ? `<div class="pp-watermark">${escapeHtml(data.watermark)}</div>` : "";
  return { issues:[...issues], html:[front, back].map(page => `<div class="pp-sheet"><div class="pp-page-content">${page}${watermark}</div></div>`).join("") };
}
