import { FIVE_TERM_MODE, interimPrintMode } from "../shared/transcript.js?v=20261229-4";

export const TRANSCRIPT_TITLE = "พิมพ์ ปพ.";
export const transcriptSections = {
  courses:{ label:"รายการวิชาและเกรด", page:"transcript-courses.html" },
  pp1:{ label:"ปพ.1 ระเบียนแสดงผลการเรียน", page:"transcript-print.html", doc:"pp1", grades:["ป.6", "ม.3"] },
  pp1t5:{ label:"ปพ.1 " + FIVE_TERM_MODE, page:"transcript-print.html", doc:"pp1t5", grades:["ป.6", "ม.3"] },
  pp2:{ label:"ปพ.2 ประกาศนียบัตร", page:"transcript-print.html", doc:"pp2", grades:["ม.3"] }
};

export function printSection(url) {
  const doc = url.searchParams.get("doc");
  return Object.values(transcriptSections).some(section => section.doc && section.doc === doc) ? doc : "pp1";
}

export function updateTranscriptNav(nav, active, scope) {
  // สร้างลิงก์ครั้งเดียวเพื่อรักษาโฟกัสระหว่างสลับ ปพ.1 และ ปพ.2
  if (!nav.childElementCount) {
    for (const [id, section] of Object.entries(transcriptSections)) {
      const link = nav.ownerDocument.createElement("a");
      link.dataset.transcriptSection = id;
      link.textContent = section.label;
      nav.append(link);
    }
  }
  for (const link of nav.children) {
    const id = link.dataset.transcriptSection;
    const { page, doc } = transcriptSections[id];
    if (id === "pp1t5") {
      const label = "ปพ.1 " + (interimPrintMode(scope.grade) ?? FIVE_TERM_MODE);
      if (link.textContent !== label) link.textContent = label;
    }
    const params = new URLSearchParams();
    for (const key of ["grade", "year"]) if (scope[key]) params.set(key, scope[key]);
    if (doc) params.set("doc", doc);
    link.href = params.size ? page + "?" + params : page;
    if (id === active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
}

export const ordinaryNavClick = (event, link) => event.button === 0 && !event.defaultPrevented &&
  !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !link.target;
