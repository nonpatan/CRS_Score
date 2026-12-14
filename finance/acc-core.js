import {
  sb, requireAuth, signOut, applyRestrictedMenuAccess, financeMenuKeepHrefs, fetchAllRows
} from "../supabase-client.js?v=20261212-2";
import { esc, preparePurchaseFile, purchaseFilePath, valueOf } from "./purchase-core.js?v=20261214-1";

export { esc, valueOf };
export const ACCOUNT_TYPES = ["สินทรัพย์", "หนี้สิน", "ส่วนของเจ้าของ", "รายได้", "ค่าใช้จ่าย"];
export const KIND_PREFIX = Object.freeze({ รับ:"RV", จ่าย:"PV", โอน:"TV", ทั่วไป:"JV", ยอดยกมา:"OB" });
export const ENTRY_COLUMNS = "id,kind,entry_year,entry_no,entry_date,description,counterparty,created_at,created_by_name,voided_at,voided_by_name,void_reason";
export const ACC_BUCKET = "acc-files";
export const MAX_AMOUNT = "999999999999.99";

export const entryLabel = entry => `${KIND_PREFIX[entry.kind]} ${entry.entry_no}/${entry.entry_year}`;

// ข้อมูลจากฟอร์มและ RPC เป็นบาท ส่วนผลคำนวณทั้งหมดเป็นสตางค์
export function toCents(value) {
  const text = String(value ?? "").trim();
  if (!text) return 0n;
  const match = /^(-?)(\d*)(?:\.(\d{0,2}))?$/.exec(text);
  if (!match || !(match[2] || match[3])) throw new Error("กรอกจำนวนเงินเป็นตัวเลข ทศนิยมไม่เกิน 2 ตำแหน่ง");
  const [, sign, whole, fraction = ""] = match;
  const cents = BigInt(whole || "0") * 100n + BigInt(fraction.padEnd(2, "0"));
  return sign ? -cents : cents;
}

const maxCents = toCents(MAX_AMOUNT);
const decimal = cents => `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;

export function formatCents(cents) {
  const absolute = cents < 0n ? -cents : cents;
  return `${cents < 0n ? "-" : ""}${(absolute / 100n).toLocaleString("th-TH")}.${String(absolute % 100n).padStart(2, "0")}`;
}

export function inputCents(value) {
  const cents = toCents(value);
  if (cents < 0n || cents > maxCents) throw new Error("จำนวนเงินต่อบรรทัดต้องอยู่ระหว่าง 0 ถึง 999,999,999,999.99 บาท");
  return cents;
}

export function normalSide(account) {
  const debit = account.type === "สินทรัพย์" || account.type === "ค่าใช้จ่าย";
  return debit !== Boolean(account.contra) ? "debit" : "credit";
}

export function balanceOf(account, debit, credit) {
  const diff = toCents(debit) - toCents(credit);
  return normalSide(account) === "debit" ? diff : -diff;
}

export function amountLine(account_code, debit, credit, note = null) {
  if (debit < 0n || credit < 0n || (debit === 0n) === (credit === 0n)) {
    throw new Error("แต่ละบรรทัดต้องมีจำนวนเงินมากกว่า 0 เพียงช่องเดียว");
  }
  if (debit > maxCents || credit > maxCents) throw new Error("จำนวนเงินต่อบรรทัดเกิน 999,999,999,999.99 บาท");
  // แต่ละบรรทัดอยู่ในช่วง numeric(14,2) ของฐาน แปลงเป็นตัวเลขเมื่อสร้าง payload เท่านั้น
  return { account_code, debit:Number(decimal(debit)), credit:Number(decimal(credit)), note:note?.trim() || null };
}

export function lineTotals(lines) {
  return lines.reduce((sum, line) => ({
    debit:sum.debit + toCents(line.debit), credit:sum.credit + toCents(line.credit)
  }), { debit:0n, credit:0n });
}

export function difference(lines) {
  const { debit, credit } = lineTotals(lines);
  return debit - credit;
}

export function isBalanced(lines) {
  const { debit, credit } = lineTotals(lines);
  return lines.length >= 2 && debit > 0n && debit === credit;
}

function cashLines(moneyCode, rows, receive) {
  let total = 0n;
  const categories = rows.map(({ account_code, amount, note }) => {
    const cents = inputCents(amount);
    total += cents;
    return amountLine(account_code, receive ? 0n : cents, receive ? cents : 0n, note);
  });
  return [amountLine(moneyCode, receive ? total : 0n, receive ? 0n : total), ...categories];
}

export const receiveLines = (moneyCode, rows) => cashLines(moneyCode, rows, true);
export const payLines = (moneyCode, rows) => cashLines(moneyCode, rows, false);

export function transferLines(fromCode, toCode, amount) {
  if (fromCode === toCode) throw new Error("เลือกบัญชีต้นทางและปลายทางคนละบัญชี");
  const cents = inputCents(amount);
  return [amountLine(toCode, cents, 0n), amountLine(fromCode, 0n, cents)];
}

export function openingLines(rows) {
  const lines = [];
  for (const { account, amount } of rows) {
    const cents = inputCents(amount);
    if (!cents || account.code === "3101") continue;
    const debit = normalSide(account) === "debit";
    lines.push(amountLine(account.code, debit ? cents : 0n, debit ? 0n : cents));
  }
  const capital = difference(lines);
  if (capital > 0n) lines.push(amountLine("3101", 0n, capital));
  if (capital < 0n) lines.push(amountLine("3101", -capital, 0n));
  return lines;
}

export function accountTree(accounts) {
  const sorted = [...accounts].sort((left, right) => left.code.localeCompare(right.code));
  const children = new Map(), roots = [], visited = new Set();
  const codes = new Set(sorted.map(account => account.code));
  for (const account of sorted) {
    if (codes.has(account.parent_code)) {
      if (!children.has(account.parent_code)) children.set(account.parent_code, []);
      children.get(account.parent_code).push(account);
    } else {
      roots.push(account);
    }
  }
  const addBranch = (account, branches) => {
    if (visited.has(account.code)) return;
    visited.add(account.code);
    const branch = { ...account, children:[] };
    branches.push(branch);
    for (const child of children.get(account.code) || []) addBranch(child, branch.children);
  };
  const tree = [];
  for (const account of [...roots, ...sorted]) addBranch(account, tree);
  return tree;
}

// หัวกลุ่มเรียงลูกตามผัง แม้เลือกให้แสดงเพียงบางบัญชี
export function accountOptions(accounts, include) {
  const options = (tree, names = []) => tree.map(account => {
    const label = `${account.code} ${account.name}`;
    const own = include(account)
      ? `<option value="${esc(account.code)}">${esc([...names, label].join(" › "))}</option>` : "";
    return own + options(account.children, [...names, account.name]);
  }).join("");
  return options(accountTree(accounts));
}

export const accFilePath = (entryId, file) => purchaseFilePath(entryId, file);
export const isDuplicateEntry = error => error?.code === "55000" && /ใบสำคัญนี้บันทึกไปแล้ว/.test(error.message);
export const accError = (error, fallback) => /[ก-๙]/.test(error?.message || "") ? error.message : fallback;

let accessRequest;
export function getAccAccess() {
  accessRequest ??= Promise.all([
    sb.rpc("acc_can_write").then(valueOf), sb.rpc("acc_can_read").then(valueOf)
  ]).then(([write, read]) => ({ write:write === true, read:read === true || write === true }))
    .catch(error => { accessRequest = undefined; throw error; });
  return accessRequest;
}

export async function startAccPage(mode, initialize) {
  const session = await requireAuth();
  if (!session) return;
  const gate = document.getElementById("gate");
  const gateMessage = gate.querySelector("[role=status]");
  const retry = gate.querySelector("button");
  document.getElementById("btn-signout")?.addEventListener("click", event => {
    event.preventDefault();
    signOut();
  });
  async function load() {
    retry.hidden = true;
    gateMessage.textContent = "กำลังโหลดข้อมูลบัญชี…";
    try {
      const access = await getAccAccess();
      const keep = await financeMenuKeepHrefs(access.write, session.user.id);
      applyRestrictedMenuAccess(access.write, keep);
      if (!access[mode]) {
        gateMessage.textContent = mode === "write"
          ? "หน้านี้สำหรับฝ่ายการเงิน" : "หน้านี้สำหรับฝ่ายการเงินและผู้จัดการ";
        return;
      }
      await initialize(access, session);
      gate.hidden = true;
    } catch (error) {
      gateMessage.textContent = accError(error, "โหลดข้อมูลบัญชีไม่สำเร็จ");
      retry.hidden = false;
    }
  }
  retry.addEventListener("click", load);
  await load();
}

export const loadAccounts = async () => valueOf(await fetchAllRows(() => sb.from("acc_accounts").select("*"), "code"));
export const loadAccSettings = async () => valueOf(await sb.from("acc_settings").select("books_start,locked_until").single());

// ขอผลรวมแบบข้อความเพื่อรักษาสตางค์แม้ยอดสะสมเกินช่วงจำนวนเต็มที่ JS แทนได้ตรง
export const loadAccTotals = async (from = null, to = null) => valueOf(await fetchAllRows(
  () => sb.rpc("acc_account_totals", { p_from:from, p_to:to }).select("account_code,debit::text,credit::text"),
  "account_code"
));

export function accToast(message, ok = true) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.className = ok ? "toast ok" : "toast err";
  toast.hidden = false;
  clearTimeout(accToast.timer);
  accToast.timer = setTimeout(() => { toast.hidden = true; }, 5000);
}

// เก็บพาธชุดเดิมไว้เมื่อยังไม่ทราบผล RPC แล้วส่ง payload เดิมซ้ำเพื่อให้ฐานตัดสินจาก id เดิม
export async function postVoucher(attempt, onProgress = () => {}) {
  const { payload, files } = attempt;
  const bucket = sb.storage.from(ACC_BUCKET);
  attempt.paths ??= [];
  let rpcStarted = false, response;
  try {
    if (attempt.cleanupPending) {
      valueOf(await bucket.remove(attempt.paths));
      attempt.cleanupPending = false;
      attempt.paths = [];
      attempt.uploaded = false;
    }
    if (!attempt.uploaded) {
      for (const [index, file] of files.entries()) {
        onProgress(`กำลังอัปโหลดไฟล์ ${index + 1} จาก ${files.length}…`);
        const prepared = await preparePurchaseFile(file);
        const path = accFilePath(payload.p_id, file);
        attempt.paths.push(path);
        valueOf(await bucket.upload(path, prepared, { contentType:file.type }));
      }
      attempt.uploaded = true;
    }
    onProgress("กำลังบันทึกใบสำคัญ…");
    rpcStarted = true;
    response = await sb.rpc("acc_post", { ...payload, p_files:attempt.paths });
    attempt.uncertain = false;
    if (isDuplicateEntry(response.error)) return { duplicate:true };
    const data = valueOf(response);
    return { entry:{ ...data[0], kind:payload.p_kind } };
  } catch (error) {
    if (rpcStarted) {
      // PostgREST อาจตอบ HTTP 500 แม้ฐานปฏิเสธแน่นอน ให้ดูรหัสจากผล RPC
      const code = response?.error?.code;
      attempt.uncertain = !code || code === "23505";
      if (attempt.uncertain) throw error;
    }
    if (attempt.paths.length) {
      try {
        valueOf(await bucket.remove(attempt.paths));
      } catch {
        // จำพาธสำหรับเก็บกวาดอีกครั้ง ถ้าคำขอลบเองสะดุด
        attempt.cleanupPending = true;
        throw error;
      }
    }
    attempt.paths = [];
    attempt.uploaded = false;
    throw error;
  }
}
