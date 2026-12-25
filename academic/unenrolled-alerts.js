const SUBJECT_COLUMNS = "id,owner_id,year,term,grade_level,level,subject_type,curriculum_id,code,name";

export function isUnenrolledAlertSubject(subject, year, term, isKindergartenSubject) {
  return Boolean(year) && String(subject.year) === String(year) &&
    subject.subject_type !== "บูรณาการ" && !isKindergartenSubject(subject) &&
    (!subject.term || String(subject.term) === String(term));
}

export async function loadMyUnenrolledGroups({ userId, subjectId, year, term, today, deps }) {
  if (!year || !(subjectId || userId)) return [];
  const { sb, fetchAllRows, fetchAllRowsByIds, getStudentPlacements, findUnenrolledStudents,
    enrollmentSiblingKey, isKindergartenSubject } = deps;
  const isEligible = subject => isUnenrolledAlertSubject(subject, year, term, isKindergartenSubject);
  const readRows = ({ data, error }) => {
    if (error) throw error;
    return data || [];
  };
  const [subjectResult, placementResult] = await Promise.all([
    fetchAllRows(() => sb.from("subjects").select(SUBJECT_COLUMNS).eq("year", year)
      .eq(subjectId ? "id" : "owner_id", subjectId || userId)),
    getStudentPlacements(year)
  ]);
  const subjects = readRows(subjectResult).filter(isEligible);
  const placements = readRows(placementResult);
  if (!subjects.length) return [];

  const loadEnrollments = async ids => readRows(await fetchAllRowsByIds(
    chunk => sb.from("enrollments").select("id,subject_id,student_id").in("subject_id", chunk), ids
  ));
  const targetIds = new Set(subjects.map(subject => subject.id));
  const enrollments = await loadEnrollments([...targetIds]);
  const candidates = findUnenrolledStudents({ subjects, enrollments, placements, date: today });
  if (!candidates.length) return [];

  // วิชารหัสเดียวกันอาจเป็นของครูคนอื่น จึงอ่านเพิ่มเฉพาะชั้นที่ยังมีคนเข้าเกณฑ์
  const grades = [...new Set(candidates.map(group => group.subject.grade_level))];
  const keys = new Set(candidates.map(group => enrollmentSiblingKey(group.subject)));
  const siblingResult = await fetchAllRows(() => sb.from("subjects").select(SUBJECT_COLUMNS)
    .eq("year", year).in("grade_level", grades));
  const siblings = readRows(siblingResult).filter(subject =>
    !targetIds.has(subject.id) && isEligible(subject) && keys.has(enrollmentSiblingKey(subject)));
  if (!siblings.length) return candidates;

  const siblingEnrollments = await loadEnrollments(siblings.map(subject => subject.id));
  return findUnenrolledStudents({
    subjects: [...subjects, ...siblings],
    enrollments: [...enrollments, ...siblingEnrollments],
    placements, date: today
  }).filter(group => targetIds.has(group.subject.id));
}

export function unenrolledAlertRows(groups, { attendanceRoomLabel, GRADE_ORDER }) {
  const compare = (a, b) => String(a ?? "").localeCompare(String(b ?? ""), "th", { numeric: true });
  const gradeRank = grade => {
    const rank = GRADE_ORDER.indexOf(grade);
    return rank < 0 ? GRADE_ORDER.length : rank;
  };
  const sorted = [...groups].sort((a, b) =>
    gradeRank(a.grade_level) - gradeRank(b.grade_level) || compare(a.grade_level, b.grade_level) ||
    compare(a.classroom, b.classroom) || compare(a.subject.code, b.subject.code) ||
    compare(a.subject.name, b.subject.name) || compare(a.subject.id, b.subject.id));
  return sorted.slice(0, 4).map(({ subject, grade_level, classroom, students }, index) => {
    const room = attendanceRoomLabel(grade_level, classroom);
    const label = [subject.code, subject.name].filter(Boolean).join(" ") + " · " + room;
    const params = new URLSearchParams({ subject: subject.id, tab: "enroll", room: classroom });
    return {
      kind: "ค้าง",
      text: index === 3 && sorted.length > 4
        ? `ยังมีอีก ${sorted.length - 3} รายการที่นักเรียนลงไม่ครบ เริ่มที่ ${label}`
        : `นักเรียน ${students.length} คนยังไม่ได้ลงวิชา ${label}`,
      href: "academic/manage.html?" + params,
      linkLabel: subject.code ? "ไปเพิ่มใน " + subject.code : "ไปเพิ่มนักเรียน"
    };
  });
}
