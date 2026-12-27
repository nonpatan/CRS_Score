import { evalFormWeights, evalParentUnscoredText, evalWeightsMatch, evalWeightsProblems,
  evalThaiDateStr, thaiShortDateText } from "../supabase-client.js?v=20261227-7";

const esc = value => String(value ?? "").replace(/[&<>"']/g, ch =>
  ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[ch]);
const weightedSections = form => form.sections.filter(section => !["self", "parent_survey"].includes(section.kind));
const versionLabel = form => /^(v|ฉบับ)/i.test(form.code) ? form.code : "v" + form.code;

export const evalWeightsDocumentWarning = form =>
  "ค่านี้ต่างจากเอกสารแบบประเมิน " + versionLabel(form) + " ต้องแก้เอกสารและแจ้งครูก่อนเริ่มรอบ";

export function evalWeightsAuditText(label, at, name) {
  if (!at) return "";
  return label + " " + thaiShortDateText(evalThaiDateStr(at)) + (name ? " โดย " + name : "");
}

function homeroomWeightText(form, weights) {
  const split = form.rules?.homeroom_split;
  if (!split) return "";
  const part = "ครูประจำชั้น · นักเรียน / สังเกตการสอน ";
  if (weights.parent === 0) return part + weights.sections[split.section] + "% · " + evalParentUnscoredText();
  return part + (weights.sections[split.section] - weights.parent) + "% ผู้ปกครอง " + weights.parent +
    "% เมื่อผู้ปกครองตอบถึง " + weights.min_percent + "% ของห้อง";
}

export function evalWeightsConfirmationText(form, weights) {
  return [...weightedSections(form).map(part => part.title + " " + weights.sections[part.code] + "%"),
    homeroomWeightText(form, weights)].filter(Boolean).join("\n");
}

export function evalWeightsSummaryHtml(form, weights) {
  const homeroom = homeroomWeightText(form, weights);
  return '<dl class="evalw-summary">' + weightedSections(form).map(part =>
    '<dt>' + esc(part.title) + '</dt><dd>' + esc(weights.sections[part.code]) + '%</dd>').join("") +
    '</dl>' + (homeroom ? '<p class="hint">' + esc(homeroom) + '</p>' : "");
}

function comparisonTable(parts, split, weights) {
  const base = parts.map(part => weights.sections[part.code]);
  const rows = [[split ? "ครูทั่วไป" : "ครูทุกคน", base, null]];
  if (split && weights.parent === 0) rows.push(["ครูประจำชั้น", base, 0]);
  else if (split) {
    rows.push(["ครูประจำชั้น ผู้ปกครองตอบถึง " + weights.min_percent + "%",
      parts.map((part, index) => part.code === split.section ? base[index] - weights.parent : base[index]), weights.parent]);
    rows.push(["ครูประจำชั้น ผู้ปกครองตอบไม่ถึง " + weights.min_percent + "%", base, null]);
  }
  const titles = parts.map(part => part.title).concat(split ? ["ผู้ปกครอง"] : []);
  return '<table class="evalw-cases" role="table" aria-label="ครูแต่ละแบบจะได้น้ำหนักเท่านี้">' +
    '<thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">ครู</th>' +
    titles.map(title => '<th scope="col" role="columnheader">' + esc(title) + '</th>').join("") +
    '</tr></thead><tbody role="rowgroup">' + rows.map(([label, values, parent]) =>
      '<tr role="row"><th scope="row" role="rowheader">' + esc(label) + '</th>' +
      values.concat(split ? [parent] : []).map((value, index) => '<td role="cell"><span aria-hidden="true" class="evalw-mobile-label">' +
        esc(titles[index]) + '</span><b>' + (value == null ? "ไม่คิด" : value + "%") + '</b></td>').join("") +
      '</tr>').join("") + '</tbody></table>';
}

export function createEvalWeightsEditor({ form, weights, prefix, saveLabel, saveHelp = "",
  auditText = "", onSave, onCancel, onError }) {
  const base = evalFormWeights(form);
  const parts = weightedSections(form);
  const split = form.rules?.homeroom_split;
  const fields = parts.map((part, index) => ({ key:part.code, title:part.title, index, step:5 }));
  if (split) fields.push(
    { key:"parent", title:"ผู้ปกครอง (" + split.parent_section + ")", step:1 },
    { key:"min_percent", title:"ผู้ปกครองต้องตอบอย่างน้อย", step:5 }
  );
  const editor = document.createElement("form");
  editor.className = "evalw-editor";
  editor.noValidate = true;
  const id = key => prefix + "-" + key;
  const get = key => editor.querySelector("#" + CSS.escape(id(key)));
  const renderField = ({ key, title, index, step }) => {
    const stepper = (delta, label, symbol) => '<button type="button" class="ghost" data-weight-step="' + delta +
      '" aria-label="' + esc(label + title + " " + step + "%") + '">' + symbol + '</button>';
    return '<div class="evalw-row"><label for="' + esc(id(key)) + '">' +
      (index == null ? "" : '<span class="evalw-dot evalw-part-' + index % 4 + '" aria-hidden="true"></span>') + esc(title) + '</label>' +
      '<div class="evalw-step">' + stepper(-step, "ลด", "−") +
      '<input type="text" inputmode="numeric" autocomplete="off" id="' + esc(id(key)) +
      '" aria-describedby="' + esc(id(key + "-help") + " " + id(key + "-error")) + '"><span aria-hidden="true">%</span>' +
      stepper(step, "เพิ่ม", "+") + '</div><p class="hint" id="' + esc(id(key + "-help")) + '"></p>' +
      '<p class="evalw-error" id="' + esc(id(key + "-error")) + '" hidden></p></div>';
  };
  editor.innerHTML = '<p class="evalw-tag" id="' + id("match") + '"></p>' +
    '<div class="evalw-mix" id="' + id("mix") + '" aria-hidden="true"></div>' +
    fields.slice(0, parts.length).map(renderField).join("") +
    '<p class="evalw-total" id="' + id("sum") + '" role="status" aria-atomic="true"></p>' +
    (split ? '<fieldset class="evalw-group"><legend>เฉพาะครูประจำชั้น</legend>' + renderField(fields.at(-2)) +
      '<p class="hint evalw-remainder" id="' + id("remainder") + '"></p>' + renderField(fields.at(-1)) + '</fieldset>' : "") +
    '<section class="evalw-group"><h3>ครูแต่ละแบบจะได้น้ำหนักเท่านี้</h3><div id="' + id("cases") + '"></div></section>' +
    '<div class="evalw-footer"><p class="evalw-warning" id="' + id("warning") + '" hidden>' +
    esc(evalWeightsDocumentWarning(form)) + '</p><div class="evalw-actions">' +
    '<button class="primary" type="submit" aria-describedby="' + id("save-help") + '">' + esc(saveLabel) + '</button>' +
    '<button class="ghost" type="button" data-weight-reset>คืนค่าตามแบบ ' + esc(versionLabel(form)) + '</button>' +
    (onCancel ? '<button class="ghost" type="button" data-weight-cancel>ยกเลิก</button>' : "") + '</div>' +
    '<p class="hint" id="' + id("save-help") + '"></p>' +
    (auditText ? '<p class="hint">' + esc(auditText) + '</p>' : "") + '</div>';

  const save = editor.querySelector('[type="submit"]');
  const controls = fields.map(field => {
    const input = get(field.key);
    return { ...field, input, buttons:[...input.parentElement.querySelectorAll("button")] };
  });
  let busy = false;
  let adjusted = false;
  let previousSectionWeight;
  const parse = value => /^-?\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : NaN;
  const read = () => {
    const values = Object.fromEntries(controls.map(({ key, input }) => [key, parse(input.value)]));
    const sections = Object.fromEntries(parts.map(({ code }) => [code, values[code]]));
    return split ? { sections, parent:values.parent, min_percent:values.min_percent } : { sections };
  };
  const fill = values => controls.forEach(({ key, input }) => { input.value = values.sections[key] ?? values[key] ?? ""; });
  function limits(key, current) {
    if (key === "parent") {
      const part = current.sections[split.section];
      return [0, Number.isInteger(part) && part >= 5 && part <= 85 ? part - 1 : null];
    }
    return key === "min_percent" ? [10, 100] : [5, 85];
  }
  function draw(validate = true) {
    const current = read(), problems = evalWeightsProblems(form, current);
    const partsValues = Object.values(current.sections);
    const total = partsValues.every(Number.isFinite) ? partsValues.reduce((sum, value) => sum + value, 0) : null;
    const sumProblem = problems.find(problem => problem.field === "sum");
    for (const { key, input, buttons } of controls) {
      const [min, max] = limits(key, current);
      const value = current.sections[key] ?? current[key];
      get(key + "-help").textContent = key === "parent" ?
        (adjusted ? "ปรับน้ำหนักผู้ปกครองลงตามส่วนที่ " + split.section + " · " : "") +
        (max == null ? "กรอกน้ำหนักส่วนที่ " + split.section + " ให้ถูกต้องก่อน" : "ตั้งได้ 0 ถึง " + max + "%") +
        (value === 0 ? " · " + evalParentUnscoredText() : "") :
        key === "min_percent" ? current.parent === 0 ? "ใช้เกณฑ์นี้เมื่อให้น้ำหนักผู้ปกครองมากกว่า 0%" :
          "คิดจากนักเรียนประเภทปกติในห้อง เมื่อไม่ถึงเกณฑ์ ส่วนที่ " + split.section + " คิดเต็ม" :
          "กรอกจำนวนเต็ม 5 ถึง 85%";
      if (validate) {
        const error = problems.find(problem => problem.field === key);
        get(key + "-error").textContent = error?.message || "";
        get(key + "-error").hidden = !error;
        if (error) input.setAttribute("aria-invalid", "true");
        else input.removeAttribute("aria-invalid");
      }
      input.disabled = busy;
      buttons[0].disabled = busy || max == null || !Number.isInteger(value) || value <= min;
      buttons[1].disabled = busy || max == null || !Number.isInteger(value) || value >= max;
    }
    save.disabled = busy || problems.length > 0;
    save.textContent = busy ? "กำลังบันทึก…" : saveLabel;
    save.setAttribute("aria-busy", String(busy));
    get("save-help").textContent = problems.length ? "ตรวจน้ำหนักและปรับยอดให้ครบ 100% ก่อนบันทึก" : saveHelp;
    editor.querySelectorAll("[data-weight-reset], [data-weight-cancel]").forEach(button => { button.disabled = busy; });
    if (!validate) return;

    const matches = evalWeightsMatch(current, base);
    get("match").textContent = (matches ? "ตรงกับแบบ " : "ต่างจากแบบ ") + versionLabel(form);
    get("match").classList.toggle("evalw-different", !matches);
    get("warning").hidden = matches;
    const sum = get("sum");
    const sumText = total == null ? "กรอกน้ำหนักทุกส่วนเพื่อดูยอดรวม" :
      "รวมทั้ง " + parts.length + " ส่วน " + Number(total.toFixed(8)) + "% · " +
        (sumProblem?.message || (total === 100 ? "รวมครบแล้ว" : "ตรวจน้ำหนักอีกครั้ง"));
    if (sum.textContent !== sumText) sum.textContent = sumText;
    sum.classList.toggle("evalw-error", Boolean(sumProblem));
    const barValues = partsValues.map(value => value >= 0 && value <= 100 ? value : 0);
    const barTotal = Math.max(100, barValues.reduce((sum, value) => sum + value, 0));
    get("mix").innerHTML = barValues.map((value, index) =>
      '<span class="evalw-part-' + index % 4 + '" style="flex-basis:' + value / barTotal * 100 + '%">' + value + '</span>').join("");
    if (split) {
      const remaining = current.sections[split.section] - current.parent;
      get("remainder").textContent = "นักเรียน / สังเกตการสอน · " +
        (Number.isFinite(remaining) && remaining > 0 ? remaining + "%" : "—") + " · คิดจากน้ำหนักส่วนที่ " + split.section + " ที่เหลือ";
    }
    const canPreview = problems.every(problem => problem.field === "sum") && total != null;
    get("cases").innerHTML = canPreview ? comparisonTable(parts, split, current) : '<p class="hint">ตรวจค่าของแต่ละช่องเพื่อดูน้ำหนักของครูแต่ละแบบ</p>';
  }
  function commit(key) {
    if (key === "parent") adjusted = false;
    if (key === split?.section) {
      const current = read();
      const [, max] = limits("parent", current);
      const part = current.sections[key];
      if (max != null) {
        if (part < previousSectionWeight && Number.isInteger(current.parent) && current.parent > max) {
          get("parent").value = max;
          adjusted = true;
        }
        previousSectionWeight = part;
      }
    }
    draw();
  }
  controls.forEach(({ key, input, buttons, step }) => {
    input.addEventListener("input", () => draw(false));
    input.addEventListener("blur", () => commit(key));
    for (const button of buttons) button.addEventListener("click", () => {
      const current = read(), value = current.sections[key] ?? current[key];
      const [min, max] = limits(key, current);
      input.value = Math.max(min, Math.min(max, value + Math.sign(Number(button.dataset.weightStep)) * step));
      commit(key);
      if (button.disabled) input.focus({ preventScroll:true });
    });
  });
  editor.querySelector("[data-weight-reset]").addEventListener("click", () => {
    adjusted = false;
    fill(base);
    previousSectionWeight = base.sections[split?.section];
    draw();
  });
  editor.querySelector("[data-weight-cancel]")?.addEventListener("click", onCancel);
  editor.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy) return;
    if (controls.some(({ input }) => input === document.activeElement))
      document.activeElement.blur();
    const current = read();
    if (evalWeightsProblems(form, current).length) return;
    busy = true;
    draw();
    try { await onSave(current); }
    catch (error) { onError(error); }
    finally {
      busy = false;
      draw();
      if (editor.isConnected && document.activeElement === document.body) save.focus({ preventScroll:true });
    }
  });
  fill(weights ?? base);
  previousSectionWeight = (weights ?? base).sections[split?.section];
  draw();
  return editor;
}
