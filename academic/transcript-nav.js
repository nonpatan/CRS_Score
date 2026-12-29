import { FIVE_TERM_MODE, GENERAL_TRANSCRIPT, ISLAMIC_TRANSCRIPT, interimPrintMode } from "../shared/transcript.js?v=20261229-6";

export const TRANSCRIPT_TITLE = "พิมพ์ ปพ.";
export const transcriptSections = {
  courses:{ label:"รายการวิชาและเกรด", page:"transcript-courses.html" },
  pp1:{ label:"ปพ.1 ระเบียนแสดงผลการเรียน", doc:"pp1", form:GENERAL_TRANSCRIPT, kind:"final", grades:["ป.6", "ม.3"] },
  pp1t5:{ doc:"pp1t5", form:GENERAL_TRANSCRIPT, kind:"interim", grades:["ป.6", "ม.3"] },
  pp2:{ label:"ปพ.2 ประกาศนียบัตร", doc:"pp2", form:GENERAL_TRANSCRIPT, kind:"certificate", grades:["ม.3"] },
  po1:{ label:ISLAMIC_TRANSCRIPT.label, doc:"po1", form:ISLAMIC_TRANSCRIPT, kind:"final", grades:["ป.6", "ม.3"] },
  po1t5:{ doc:"po1t5", form:ISLAMIC_TRANSCRIPT, kind:"interim", grades:["ป.6", "ม.3"] }
};

export function printSection(url) {
  const doc = url.searchParams.get("doc");
  return Object.hasOwn(transcriptSections, doc) && transcriptSections[doc].doc ? doc : "pp1";
}

export function updateTranscriptNav(nav, active, scope) {
  const current = transcriptSections[active];
  const labelFor = section => section.kind === "interim"
    ? section.form.short + " " + (interimPrintMode(scope.grade) ?? FIVE_TERM_MODE)
    : section.label;
  // สร้างลิงก์ครั้งเดียวเพื่อรักษาโฟกัสระหว่างสลับแถบ
  if (!nav.childElementCount) {
    for (const [id, section] of Object.entries(transcriptSections)) {
      const link = nav.ownerDocument.createElement("a");
      link.dataset.transcriptSection = id;
      link.textContent = labelFor(section);
      nav.append(link);
    }
  }
  for (const link of nav.children) {
    const id = link.dataset.transcriptSection;
    const section = transcriptSections[id];
    const label = labelFor(section);
    if (link.textContent !== label) link.textContent = label;
    const params = new URLSearchParams();
    for (const key of ["grade", "year"]) if (scope[key]) params.set(key, scope[key]);
    if (section.doc) params.set("doc", section.doc);
    else if (current.form?.url) params.set("form", current.form.url);
    const page = section.page ?? "transcript-print.html";
    link.href = params.size ? page + "?" + params : page;
    if (id === active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
}

export const ordinaryNavClick = (event, link) => event.button === 0 && !event.defaultPrevented &&
  !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !link.target;
