import {
  sb, fetchAllRows, fetchAllRowsByIds, ID_CHUNK, loadMyHomeroomRooms,
  KG_HALF_LABEL, KG_LEVELS, kgCodeOf, kgIsGrowthState, kgStateTermResult, kgStandardSuggestion
} from "../supabase-client.js?v=20261214-12";

const $ = id => document.getElementById(id);
const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
}[char]));

const phrases = ["ปฏิบัติได้คล่องแคล่ว", "ปฏิบัติได้", "ปฏิบัติได้บางครั้ง", "ควรส่งเสริม"];
const commentColumns = "id,student_id,standard_no,body";
const commentConflict = "student_id,year,half,standard_no";
const paragraphTitle = "พฤติกรรมที่ควรส่งเสริมและพัฒนา";
const roomName = room => room.grade_level + "/" + room.classroom;
const roomKey = room => room.grade_level + "\u0000" + room.classroom;
const charLength = text => [...text].length;
function rows({ data, error }) {
  if (error) throw error;
  return data || [];
}

export function createKgComments(userId) {
  const rooms = new Map();
  const roomLists = new Map();
  let ownRooms, screen, pending = 0;

  function getOwnRooms() {
    ownRooms ??= loadMyHomeroomRooms(userId, { activeOnly:true }).catch(error => {
      ownRooms = null;
      throw error;
    });
    return ownRooms;
  }

  async function loadRoomChoices(year, access, subject, studentId) {
    const own = access.isHead ? new Map() : await getOwnRooms();
    const assigned = [...(own.get(year) || [])].filter(key => key.startsWith("อ.")).map(key => key.replace("\u0000", "/"));
    const choices = new Set(assigned);
    if (access.canViewAll) {
      if (!roomLists.has(year)) {
        const available = await Promise.all(["homeroom_teachers", "student_year_placements"].map(table =>
          fetchAllRows(() => sb.from(table).select("grade_level,classroom").eq("year", year).like("grade_level", "อ.%"))));
        roomLists.set(year, available.flatMap(rows).map(roomName));
      }
      for (const room of roomLists.get(year)) choices.add(room);
    }
    let studentRoom;
    if (studentId && (subject || access.canViewAll || assigned.length)) {
      const placement = rows(await sb.from("student_year_placements").select("grade_level,classroom")
        .eq("year", year).eq("student_id", studentId).like("grade_level", "อ.%"))[0];
      if (placement && (choices.has(roomName(placement)) || placement.grade_level === subject?.grade_level)) {
        studentRoom = roomName(placement);
        choices.add(studentRoom);
      }
    }
    return { choices:[...choices].sort(new Intl.Collator("th", { numeric:true }).compare), studentRoom };
  }

  async function open({ year, label, studentId, half, access }) {
    const [grade, classroom] = label.split("/");
    const key = year + ":" + label;
    const own = access.isHead ? null : await getOwnRooms();
    if (!rooms.has(key)) {
      const load = fetchAllRows(() => sb.from("student_year_placements").select("id,student:student_id(id,name,student_no)")
        .eq("year", year).eq("grade_level", grade).eq("classroom", classroom)).then(result => {
        const compare = new Intl.Collator("th", { numeric:true }).compare;
        const roster = rows(result).map(row => row.student).filter(Boolean).sort((a, b) =>
          compare(a.student_no || "", b.student_no || "") || compare(a.name, b.name));
        return { year, grade, roster, ids:roster.map(student => student.id), comments:new Map(),
          canEdit:access.isHead || Boolean(own?.get(year)?.has(roomKey({ grade_level:grade, classroom }))) };
      }).catch(error => {
        rooms.delete(key);
        throw error;
      });
      rooms.set(key, load);
    }
    const room = await rooms.get(key);
    const student = room.roster.find(child => child.id === studentId);
    const [data, curriculum] = await Promise.all([loadComments(room, half), student ? loadCurriculum(room) : null]);
    return { room, student, half, data, curriculum };
  }

  function hasUnsavedChanges() {
    return pending > 0 || drafts.size > 0;
  }

  const drafts = new Set();
  function trackDraft(data, edit) {
    if (edit.needsReload || edit.draft.trim() !== (data.saved.get(edit.key)?.body || "")) drafts.add(edit);
    else drafts.delete(edit);
  }

  async function loadCurriculum(room) {
    if (room.curriculum) return room.curriculum;
    const matches = rows(await sb.from("subjects").select("id,curriculum_id").eq("name", "การจัดประสบการณ์")
      .eq("level", "อนุบาล").eq("grade_level", room.grade).eq("year", room.year).limit(2));
    const subject = matches.length === 1 ? matches[0] : null;
    const curriculumId = subject?.curriculum_id || rows(await sb.from("curricula").select("id")
      .eq("kind", "ปฐมวัย").eq("edition", "2560"))[0]?.id;
    if (!curriculumId) throw new Error("curriculum unavailable");
    const [labels, states] = await Promise.all([
      fetchAllRows(() => sb.from("curriculum_items").select("id,kind,code,parent_code,text,seq")
        .eq("curriculum_id", curriculumId).in("kind", ["ด้าน", "มาตรฐาน"])),
      fetchAllRows(() => sb.from("curriculum_items").select("id,code")
        .eq("curriculum_id", curriculumId).eq("kind", "สภาพที่พึงประสงค์").eq("grade_level", room.grade))
    ]);
    const items = rows(labels).sort((a, b) => a.seq - b.seq);
    const standards = items.filter(row => row.kind === "มาตรฐาน");
    const domains = items.filter(row => row.kind === "ด้าน").map(domain => ({
      ...domain, standards:standards.filter(standard => standard.parent_code === domain.code)
    }));
    if (!domains.length || new Set(domains.flatMap(domain => domain.standards.map(standard => standard.code))).size !== 12) {
      throw new Error("curriculum standards unavailable");
    }
    room.curriculum = { subject, domains, expected:rows(states).map(row => row.code) };
    return room.curriculum;
  }

  const commentKey = (studentId, standard) => studentId + ":" + (standard ?? "paragraph");

  async function loadComments(room, half) {
    if (room.comments.has(half)) return room.comments.get(half);
    const data = rows(await fetchAllRowsByIds(ids => sb.from("kg_comments").select(commentColumns)
      .eq("year", room.year).eq("half", half).in("student_id", ids), room.ids));
    const notes = {
      saved:new Map(data.map(row => [commentKey(row.student_id, row.standard_no), row])),
      edits:new Map()
    };
    if (!room.comments.has(half)) room.comments.set(half, notes);
    return room.comments.get(half);
  }


  function count(view, studentId) {
    let count = Number(view.data.saved.has(commentKey(studentId, null)));
    for (let standard = 1; standard <= 12; standard++) count += Number(view.data.saved.has(commentKey(studentId, standard)));
    return count;
  }

  function paintProgress(view) {
    if (screen?.data !== view.data || !screen.student) return;
    $("student-progress").textContent = "เขียนแล้ว " + count(view, screen.student.id) + " / 13 ช่อง";
  }

  function reflectComment(data, key, row, message) {
    const old = data.saved.get(key);
    const original = old?.body || "";
    const value = row?.body || "";
    if (row) data.saved.set(key, row);
    else data.saved.delete(key);
    if (old?.id === row?.id && original === value) return;
    const edit = data.edits.get(key);
    if (edit && !edit.saving && !edit.needsReload && edit.draft === original) {
      edit.draft = value;
      edit.state = value ? "ok" : "";
      edit.message = value ? message : "";
      edit.paint?.();
      trackDraft(data, edit);
    }
  }

  function commentToast(message, { error = false, undo = null } = {}) {
    const panel = document.createElement("div");
    panel.classList.toggle("error", error);
    const status = document.createElement("span");
    status.setAttribute("role", "status");
    panel.append(status);
    $("comment-toasts").append(panel);
    status.textContent = message;
    let timeout = setTimeout(() => panel.remove(), 12000);
    if (undo) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "ghost";
      button.textContent = "ย้อนกลับ";
      button.addEventListener("click", async () => {
        clearTimeout(timeout);
        button.disabled = true;
        const result = await undo();
        if (result.retry) {
          status.textContent = result.message;
          panel.classList.add("error");
          button.disabled = false;
          timeout = setTimeout(() => panel.remove(), 12000);
        } else {
          panel.remove();
          commentToast(result.message);
        }
      });
      panel.append(button);
    }
  }


  async function applySuggestions(view) {
    const { data, room, half, curriculum } = view;
    if (screen !== view || !room.canEdit || data.bulkPending) return;
    data.bulkPending = true;
    pending++;
    paintBulk(view);
    const inserted = [];
    let conflicts = 0;
    let failed = false;
    try {
      const suggestions = await loadSuggestions(view, curriculum, room.ids);
      const eligible = [];
      for (const [studentId, standards] of suggestions) {
        for (const [standard, result] of standards) {
          const key = commentKey(studentId, standard);
          const edit = data.edits.get(key);
          if (result.text && !data.saved.has(key) && !edit?.draft && !edit?.saving && !edit?.needsReload) {
            eligible.push({ student_id:studentId, year:room.year, half, standard_no:Number(standard), body:result.text });
          }
        }
      }
      for (let offset = 0; offset < eligible.length; offset += ID_CHUNK) {
        const batch = eligible.slice(offset, offset + ID_CHUNK).filter(row => {
          const key = commentKey(row.student_id, row.standard_no);
          const edit = data.edits.get(key);
          return !data.saved.has(key) && !edit?.draft && !edit?.saving && !edit?.needsReload;
        });
        if (!batch.length) continue;
        const written = rows(await sb.from("kg_comments").upsert(batch, { onConflict:commentConflict, ignoreDuplicates:true }).select(commentColumns));
        inserted.push(...written);
        conflicts += batch.length - written.length;
        for (const row of written) {
          const key = commentKey(row.student_id, row.standard_no);
          if (!data.saved.has(key)) reflectComment(data, key, row, "✓ บันทึกแล้ว · จากคำแนะนำ");
        }
      }
      if (conflicts) await reloadComments(view);
    } catch {
      failed = true;
    } finally {
      data.bulkPending = false;
      pending--;
      if (screen?.data === data) {
        paintBulk(screen);
        paintProgress(screen);
      }
    }
    let message = inserted.length ? "เติมคำแนะนำแล้ว " + inserted.length + " ช่อง" : "ไม่มีช่องว่างที่มีคำแนะนำ";
    if (conflicts) message += " · คงความเห็นที่มีอยู่ " + conflicts + " ช่อง";
    if (failed) message = (inserted.length ? message + " · " : "") + "เติมคำแนะนำไม่สำเร็จครบทุกช่อง กรุณาลองใหม่";
    commentToast(message, { error:failed, undo:inserted.length ? () => undoSuggestions(view, inserted) : null });
  }

  async function reloadComments({ data, room, half }) {
    const before = new Map(data.saved);
    const loaded = rows(await fetchAllRowsByIds(ids => sb.from("kg_comments").select(commentColumns)
      .eq("year", room.year).eq("half", half).in("student_id", ids), room.ids));
    const current = new Map(loaded.map(row => [commentKey(row.student_id, row.standard_no), row]));
    for (const key of new Set([...before.keys(), ...current.keys()])) {
      if (data.saved.get(key) === before.get(key)) reflectComment(data, key, current.get(key), "✓ บันทึกแล้ว");
    }
  }

  function paintBulk(view) {
    const button = $("apply-suggestions");
    if (!button) return;
    button.disabled = Boolean(view.data.bulkPending);
    button.textContent = button.disabled ? "กำลังเติมข้อความแนะนำ…" : "เติมข้อความแนะนำทั้งห้อง";
  }

  async function undoSuggestions(view, batch) {
    const { data } = view;
    const groups = new Map();
    for (const row of batch) {
      const key = commentKey(row.student_id, row.standard_no);
      const edit = data.edits.get(key);
      if (edit?.saving || edit?.needsReload || (edit && edit.draft !== row.body)) continue;
      if (!groups.has(row.body)) groups.set(row.body, []);
      groups.get(row.body).push(row);
    }
    const attempts = [...groups.values()].flatMap(group => Array.from({ length:Math.ceil(group.length / ID_CHUNK) }, (_, index) => group.slice(index * ID_CHUNK, (index + 1) * ID_CHUNK)));
    pending++;
    try {
      const writes = await Promise.allSettled(attempts.map(async attempt => rows(await sb.from("kg_comments").delete()
        .in("id", attempt.map(row => row.id)).eq("body", attempt[0].body).select("id"))));
      const removed = new Set(writes.flatMap(result => result.status === "fulfilled" ? result.value.map(row => row.id) : []));
      const failed = attempts.flatMap((attempt, index) => writes[index].status === "rejected" ? attempt : []);
      const kept = batch.length - removed.size - failed.length;
      for (const row of batch) {
        const key = commentKey(row.student_id, row.standard_no);
        const current = data.saved.get(key);
        if (removed.has(row.id) && current?.id === row.id && current.body === row.body) reflectComment(data, key, null, "");
      }
      if (kept) {
        try { await reloadComments(view); }
        catch { /* ค่าที่เปลี่ยนในฐานยังอยู่ครบแม้โหลดกลับมาแสดงไม่ได้ */ }
      }
      batch.splice(0, batch.length, ...failed);
      let message = "ย้อนกลับแล้ว " + removed.size + " ช่อง";
      if (kept) message += " · คงไว้ " + kept + " ช่องที่ข้อความเปลี่ยนแล้วหรือไม่มีแถวเดิม";
      if (failed.length) message += " · ย้อนกลับไม่สำเร็จ " + failed.length + " ช่อง กรุณาลองใหม่";
      return { message, retry:failed.length > 0 };
    } finally {
      pending--;
      paintProgress(view);
    }
  }


  function commentField(view, standard, student) {
    const key = commentKey(student.id, standard?.code);
    const number = standard?.code ?? "paragraph";
    const name = escapeHtml(student.id + "-" + number);
    const title = standard ? number + ". " + standard.text : paragraphTitle;
    const value = view.data.edits.get(key)?.draft ?? view.data.saved.get(key)?.body ?? "";
    return `<div class="note-field ${standard ? "std" : "para"}" data-standard="${number}" data-student="${escapeHtml(student.id)}">
      <label for="note-${name}">${escapeHtml(title)}</label>
      ${standard ? "" : `<p id="paragraph-hint-${name}" class="hint">เขียนทั้งสิ่งที่ควรส่งเสริม และสิ่งที่ควรพัฒนา</p>`}
      <textarea id="note-${name}" rows="${standard ? 1 : 6}"
        aria-describedby="status-${name} count-${name} ${standard ? `suggestion-${name}` : `paragraph-hint-${name}`}"
        ${view.room.canEdit ? "" : "readonly"}>${"\n" + escapeHtml(value)}</textarea>
      <p id="count-${name}" class="hint count"></p>
      ${standard ? `<p id="suggestion-${name}" class="hint suggestion-note" hidden></p>
        ${view.room.canEdit ? `<div class="chips" role="group" aria-label="ข้อความสำเร็จรูปสำหรับมาตรฐาน ${number}">
          ${phrases.map(text => `<button type="button" class="chip" data-phrase="${escapeHtml(text)}">${escapeHtml(text)}</button>`).join("")}
        </div>` : ""}` : ""}
      <p id="status-${name}" class="field-status" role="status" aria-atomic="true"></p>
      <button type="button" class="retry" hidden>ลองใหม่</button>
    </div>`;
  }

  function render(view, panel) {
    const { room, student, curriculum } = view;
    screen = view;
    panel.innerHTML = `
      <div class="card kg-comment-tools">
        <h3>ความเห็นครู · ${escapeHtml(view.label)}</h3>
        ${room.canEdit ? `<p class="hint">เติมเฉพาะช่องรายมาตรฐานที่ยังว่างและมีผลพัฒนาการครบ</p>
          <button type="button" id="apply-suggestions" class="ghost"></button>`
          : '<p class="readonly">คุณดูได้อย่างเดียว · ครูประจำชั้นเป็นผู้เขียนความเห็น</p>'}
      </div>
      ${curriculum.domains.map(domain => `<section class="card kg-comment-domain" aria-labelledby="domain-${escapeHtml(domain.code)}">
        <h3 id="domain-${escapeHtml(domain.code)}">${escapeHtml(domain.text)}</h3>
        ${domain.standards.map(standard => commentField(view, standard, student)).join("")}</section>`).join("")}
      <section class="card">${commentField(view, null, student)}
        <p id="suggestion-status" class="hint" role="status"></p></section>`;
    paintProgress(view);
    paintBulk(view);
    $("apply-suggestions")?.addEventListener("click", () => void applySuggestions(view));
    for (const field of panel.querySelectorAll("[data-standard]")) bindCommentField(view, field);
    void showSuggestions(view, curriculum);
  }

  function bindCommentField(view, field) {
    const standard = field.dataset.standard === "paragraph" ? null : Number(field.dataset.standard);
    const studentId = field.dataset.student;
    const key = commentKey(studentId, standard);
    const input = field.querySelector("textarea");
    const limit = standard === null ? 1500 : 200;
    const status = field.querySelector(".field-status");
    const retry = field.querySelector(".retry");
    const count = field.querySelector(".count");
    const { edits } = view.data;
    let edit = edits.get(key);
    if (!edit) {
      const saved = view.data.saved.has(key);
      edit = { key, draft:input.value, state:saved ? "ok" : "", message:saved ? "✓ บันทึกแล้ว" : "" };
      edits.set(key, edit);
    }

    function paint() {
      if (!field.isConnected) return;
      if (input.value !== edit.draft) input.value = edit.draft;
      count.textContent = charLength(input.value) + " / " + limit + " ตัวอักษร";
      status.textContent = edit.message;
      status.className = "field-status " + edit.state;
      retry.hidden = edit.state !== "err" || edit.invalid;
      if (edit.invalid) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
    }

    edit.paint = paint;
    paint();
    if (!view.room.canEdit) return;

    function update() {
      edit.draft = input.value;
      edit.invalid = false;
      if (!edit.saving) {
        edit.state = "";
        edit.message = edit.draft !== (view.data.saved.get(key)?.body || "")
          ? "กำลังพิมพ์ · บันทึกเมื่อออกจากช่อง" : "";
      }
      paint();
      trackDraft(view.data, edit);
    }

    function save() {
      const value = input.value.trim();
      if (charLength(value) > limit) {
        edit.queued = undefined;
        edit.state = "err";
        edit.invalid = true;
        edit.message = "ข้อความเกิน " + limit + " ตัวอักษร กรุณาย่อข้อความแล้วออกจากช่องอีกครั้ง";
        paint();
        return;
      }
      input.value = value;
      edit.draft = value;
      edit.queued = value;
      edit.invalid = false;
      paint();
      const filter = { student_id:studentId, year:view.room.year, half:view.half, standard_no:standard };
      void saveComment(view, edit, filter);
    }

    input.addEventListener("input", update);
    input.addEventListener("blur", save);
    retry.addEventListener("click", save);
    field.querySelector(".chips")?.addEventListener("click", event => {
      const chip = event.target.closest("[data-phrase]");
      if (!chip) return;
      input.value = [input.value.trim(), chip.dataset.phrase].filter(Boolean).join(" ");
      update();
      save();
    });
    field.querySelector(".chips")?.addEventListener("pointerdown", event => {
      if (event.target.closest("[data-phrase]") && document.activeElement === input) event.preventDefault();
    });
  }

  async function saveComment(view, edit, filter) {
    if (edit.saving) return;
    const { saved } = view.data;
    const { standard_no, ...scope } = filter;
    const selectStandard = query => standard_no == null ? query.is("standard_no", null) : query.eq("standard_no", standard_no);
    edit.saving = true;
    pending++;
    try {
      while (edit.queued !== undefined) {
        const value = edit.queued;
        edit.queued = undefined;
        const reloaded = edit.needsReload;
        if (reloaded) {
          const [current] = rows(await selectStandard(sb.from("kg_comments").select(commentColumns).match(scope)));
          if (current) saved.set(edit.key, current);
          else saved.delete(edit.key);
          edit.needsReload = false;
          paintProgress(view);
          if (edit.invalid || edit.queued !== undefined) continue;
        }
        const previous = saved.get(edit.key);
        if (value === (previous?.body || "")) {
          if (reloaded && edit.draft.trim() === value) {
            edit.state = "ok";
            edit.message = value ? "✓ บันทึกแล้ว" : "✓ ล้างความเห็นแล้ว";
          }
          continue;
        }
        edit.state = "";
        edit.message = "กำลังบันทึก…";
        edit.paint();
        if (value) {
          const [row] = rows(await sb.from("kg_comments").upsert({ ...filter, body:value }, { onConflict:commentConflict }).select(commentColumns));
          if (!row) throw new Error("comment write unavailable");
          saved.set(edit.key, row);
        } else {
          const query = sb.from("kg_comments").delete().match({ ...scope, id:previous.id });
          const removed = rows(await selectStandard(query).select("id"));
          if (!removed.length) {
            const found = rows(await selectStandard(sb.from("kg_comments").select("id").match(scope)));
            if (found.length) throw new Error("comment delete unavailable");
          }
          saved.delete(edit.key);
        }
        if (!edit.invalid && edit.draft.trim() === value) {
          edit.state = "ok";
          edit.message = value ? "✓ บันทึกแล้ว" : "✓ ล้างความเห็นแล้ว";
        } else if (!edit.invalid) {
          edit.state = edit.message = "";
        }
        paintProgress(view);
      }
    } catch {
      edit.needsReload = true;
      if (!edit.invalid) {
        edit.state = "err";
        edit.message = "บันทึกไม่สำเร็จ · ตรวจการเชื่อมต่อหรือสิทธิ์ แล้วกดลองใหม่";
      }
    } finally {
      edit.saving = false;
      pending--;
      edit.paint();
      trackDraft(view.data, edit);
    }
  }

  async function suggestionStructure(curriculum, half) {
    if (!curriculum.subject || !curriculum.expected.length) return null;
    const subjectId = curriculum.subject.id;
    const units = rows(await fetchAllRows(() => sb.from("units").select("id,seq").eq("subject_id", subjectId).eq("kind", "วิชา")));
    const standardByUnit = new Map(units.map(unit => [unit.id, String(unit.seq)]));
    const indicators = rows(await fetchAllRowsByIds(ids => sb.from("indicators").select("id,unit_id,name").in("unit_id", ids), [...standardByUnit.keys()]));
    const expected = new Set(curriculum.expected.filter(code => !kgIsGrowthState(code)));
    const states = new Map();
    for (const indicator of indicators) {
      const code = kgCodeOf(indicator.name);
      if (!expected.has(code) || code.split(".")[0] !== standardByUnit.get(indicator.unit_id)) continue;
      // รหัสสภาพฯ ต้องชี้ได้ข้อเดียว จึงจะใช้ผลมาทำคำแนะนำได้
      states.set(code, states.has(code) ? null : indicator.id);
    }
    const collections = rows(await fetchAllRowsByIds(ids => sb.from("collections").select("id,indicator_id")
      .eq("half", half).in("indicator_id", ids), [...states.values()].filter(Boolean)));
    const loaded = { subjectId, states, collections };
    return loaded;
  }

  async function loadSuggestions(view, curriculum, studentIds) {
    if (!studentIds.length) return new Map();
    const structure = await suggestionStructure(curriculum, view.half);
    if (!structure) return new Map(studentIds.map(id => [id, new Map()]));
    const { subjectId, states, collections } = structure;
    const byCollection = new Map(collections.map(row => [row.id, row.indicator_id]));
    const stateKey = (studentId, stateId) => studentId + ":" + stateId;
    const scores = new Map();
    const choices = new Map();
    if (byCollection.size) {
      // แบ่งทั้งสองรายการ id โดยจำกัดผลรวมต่อ URL และแบ่งหน้าของผลลัพธ์ด้วยตัวช่วยเดิม
      const chunk = Math.floor(ID_CHUNK / 2);
      const [scoreResults, tieResult] = await Promise.all([
        Promise.all(Array.from({ length:Math.ceil(studentIds.length / chunk) }, (_, index) => {
          const ids = studentIds.slice(index * chunk, (index + 1) * chunk);
          return fetchAllRowsByIds(collectionIds => sb.from("scores").select("id,student_id,collection_id,raw_score")
            .in("student_id", ids).in("collection_id", collectionIds), [...byCollection.keys()], "id", chunk);
        })),
        fetchAllRowsByIds(ids => sb.from("kg_tie_choices").select("id,student_id,scope_key,level")
          .eq("subject_id", subjectId).in("student_id", ids).eq("half", view.half).eq("scope", "สภาพ"), studentIds)
      ]);
      for (const score of scoreResults.flatMap(rows)) {
        const key = stateKey(score.student_id, byCollection.get(score.collection_id));
        if (!scores.has(key)) scores.set(key, []);
        scores.get(key).push(score.raw_score);
      }
      for (const choice of rows(tieResult)) choices.set(stateKey(choice.student_id, choice.scope_key), choice.level);
    }
    const expected = new Map();
    for (const code of curriculum.expected.filter(code => !kgIsGrowthState(code))) {
      const standard = code.split(".")[0];
      if (!expected.has(standard)) expected.set(standard, []);
      expected.get(standard).push(code);
    }
    return new Map(studentIds.map(id => [id, new Map([...expected].map(([standard, codes]) => {
      const results = codes.map(code => {
        const key = stateKey(id, states.get(code));
        return { code, ...kgStateTermResult(scores.get(key), choices.get(key)) };
      });
      const suggestion = kgStandardSuggestion(results);
      const counts = Object.fromEntries(KG_LEVELS.map(({ v }) => [v, results.filter(result => result.level === v).length]));
      return [standard, { ...suggestion, counts }];
    }))]));
  }

  const suggestionReasons = {
    incomplete:"ผลภาคของมาตรฐานนี้ยังไม่ครบ",
    unresolved:"มีข้อเสมอที่ครูยังไม่ได้เลือกผล",
    tied:"ผลของมาตรฐานนี้มีฐานนิยมเสมอกัน"
  };

  function paintFieldSuggestion(view, field, result) {
    const hint = field.querySelector(".suggestion-note");
    if (!result?.text) {
      hint.textContent = "ยังแนะนำไม่ได้ · " + suggestionReasons[result?.reason || "incomplete"];
    } else {
      const chip = [...field.querySelectorAll("[data-phrase]")].find(button => button.dataset.phrase === result.text);
      if (chip) {
        chip.classList.add("suggestion");
        chip.textContent = "แนะนำ: " + result.text;
        if (!chip.parentElement.contains(document.activeElement)) chip.parentElement.prepend(chip);
      }
      const summary = KG_LEVELS.filter(({ v }) => result.counts[v])
        .map(({ v, label }) => label + " " + result.counts[v]).join(" · ");
      hint.textContent = "แนะนำ: " + result.text + " · ผล" + KG_HALF_LABEL[view.half] + " " + summary + " ข้อ";
    }
    hint.hidden = false;
  }

  async function showSuggestions(view, curriculum) {
    const studentId = view.student.id;
    try {
      const result = await loadSuggestions(view, curriculum, [studentId]);
      if (screen !== view) return;
      for (const [standard, suggestion] of result.get(studentId)) {
        const field = $("note-" + studentId + "-" + standard)?.closest(".note-field");
        if (field) paintFieldSuggestion(view, field, suggestion);
      }
    } catch {
      if (screen === view) $("suggestion-status").textContent = "โหลดข้อความแนะนำไม่สำเร็จ · ยังเขียนความเห็นได้ ลองเปิดแท็บนี้อีกครั้ง";
    }
  }

  function leave() {
    if (document.activeElement?.matches(".note-field textarea")) document.activeElement.blur();
    screen = null;
  }

  return { getOwnRooms, loadRoomChoices, open, render, count, leave, hasUnsavedChanges };
}
