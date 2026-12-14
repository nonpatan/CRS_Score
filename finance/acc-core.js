import {
  sb, requireAuth, signOut, applyRestrictedMenuAccess, financeVisibleHrefs, financePageAccess,
  getFinanceRoles, financeAdminRoleHint, applyFinanceReadOnly, fetchAllRows, addDaysStr
} from "../supabase-client.js?v=20261214-13";
import { esc, preparePurchaseFile, purchaseFilePath, valueOf } from "./purchase-core.js?v=20261214-7";

export { esc, valueOf };
export const ACCOUNT_TYPES = ["สินทรัพย์", "หนี้สิน", "ส่วนของเจ้าของ", "รายได้", "ค่าใช้จ่าย"];
export const KIND_PREFIX = Object.freeze({ รับ:"RV", จ่าย:"PV", โอน:"TV", ทั่วไป:"JV", ยอดยกมา:"OB" });
export const ENTRY_COLUMNS = "id,kind,entry_year,entry_no,entry_date,description,counterparty,created_at,created_by,created_by_name,voided_at,voided_by_name,void_reason,ref_type,ref_id";
export const ACC_BUCKET = "acc-files";
export const MAX_AMOUNT = "999999999999.99";
export const PURCHASE_ADVANCE_CODE = "2104";
export const SAVINGS_CLEARING_CODE = "1105";
export const SCHOLARSHIP_CLEARING_CODE = "1106";
export const CASH_CODE = "1101";
export const CLEARING_BOXES = Object.freeze({
  [SAVINGS_CLEARING_CODE]: "กล่องออม",
  [SCHOLARSHIP_CLEARING_CODE]: "กล่องทุน"
});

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
function decimal(cents) {
  const absolute = cents < 0n ? -cents : cents;
  return `${cents < 0n ? "-" : ""}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`;
}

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

export function purchaseLines(moneyCode, rows) {
  // ทั้งสองแบบลงหมวดด้านเดบิต ต่างกันที่ชนิดใบและบัญชีเครดิต
  return { kind:moneyCode === PURCHASE_ADVANCE_CODE ? "ทั่วไป" : "จ่าย", lines:payLines(moneyCode, rows) };
}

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

function statementBalances(accounts, totals) {
  const rows = new Map(totals.map(row => [row.account_code, row]));
  return new Map(accounts.map(account => {
    const row = rows.get(account.code);
    const amount = balanceOf(account, row?.debit, row?.credit);
    return [account.code, account.contra ? -amount : amount];
  }));
}

const sumBranches = branches => branches.reduce((sum, account) => sum + account.subtotal, 0n);

function statementTree(accounts, balances) {
  function build(account) {
    const children = account.children.map(build);
    const childrenTotal = sumBranches(children);
    const own = balances.get(account.code) ?? 0n;
    return {
      ...account, children, amount:account.is_group ? childrenTotal : own,
      subtotal:account.is_group ? childrenTotal : own + childrenTotal
    };
  }
  return accountTree(accounts).map(build);
}

export function incomeStatement(accounts, totals) {
  const revenueAccounts = accounts.filter(account => account.type === "รายได้");
  const expenseAccounts = accounts.filter(account => account.type === "ค่าใช้จ่าย");
  const balances = statementBalances([...revenueAccounts, ...expenseAccounts], totals);
  const revenue = statementTree(revenueAccounts, balances), expense = statementTree(expenseAccounts, balances);
  const totalRevenue = sumBranches(revenue), totalExpense = sumBranches(expense);
  return { revenue, expense, totalRevenue, totalExpense, surplus:totalRevenue - totalExpense };
}

export function monthlyIncome(accounts, monthlyRows, months) {
  const byMonth = new Map(months.map(month => [month, []]));
  for (const row of monthlyRows) byMonth.get(row.month)?.push(row);
  const statements = months.map(month => incomeStatement(accounts, byMonth.get(month)));
  const sum = values => values.reduce((total, value) => total + value, 0n);
  // ผังเดียวกันทุกเดือน จึงรวมตามตำแหน่งได้แม้เดือนนั้นไม่มียอด
  const merge = lists => (lists[0] || []).map((account, index) => {
    const branches = lists.map(list => list[index]);
    const values = branches.map(branch => branch.amount);
    return { ...account, values, amount:sum(values), subtotal:sum(branches.map(branch => branch.subtotal)),
      children:merge(branches.map(branch => branch.children)) };
  });
  return {
    revenue:merge(statements.map(item => item.revenue)), expense:merge(statements.map(item => item.expense)),
    months:months.map((month, index) => {
      const { totalRevenue, totalExpense, surplus } = statements[index];
      return { month, totalRevenue, totalExpense, surplus };
    }),
    totalRevenue:sum(statements.map(item => item.totalRevenue)),
    totalExpense:sum(statements.map(item => item.totalExpense)), surplus:sum(statements.map(item => item.surplus))
  };
}

export function balanceSheet(accounts, totalsToDate, totalsBeforeYear) {
  const balanceTypes = ACCOUNT_TYPES.slice(0, 3);
  const sheetAccounts = accounts.filter(account => balanceTypes.includes(account.type));
  const byCode = new Map(sheetAccounts.map(account => [account.code, account]));
  const balances = statementBalances(sheetAccounts, totalsToDate);
  const before = incomeStatement(accounts, totalsBeforeYear).surplus;
  const current = incomeStatement(accounts, totalsToDate).surplus - before;
  const retained = byCode.get("3102") || {
    code:"3102", name:"รายได้สูงกว่าค่าใช้จ่ายสะสม", type:"ส่วนของเจ้าของ",
    parent_code:byCode.get("3100")?.is_group ? "3100" : null
  };
  if (!byCode.has(retained.code)) sheetAccounts.push(retained);
  balances.set(retained.code, (balances.get(retained.code) ?? 0n) + before);
  const resultCode = "3102-current";
  sheetAccounts.push({
    code:resultCode, type:"ส่วนของเจ้าของ", parent_code:retained.parent_code, synthetic:true,
    name:current < 0n ? "รายได้ต่ำกว่าค่าใช้จ่ายปีนี้" : "รายได้สูงกว่าค่าใช้จ่ายปีนี้"
  });
  balances.set(resultCode, current);
  const paired = sheetAccounts.map(account => {
    if (!account.contra || !account.code.endsWith("1")) return account;
    const base = byCode.get(account.code.slice(0, -1) + "0");
    return base && !base.is_group && base.type === account.type ? { ...account, parent_code:base.code } : account;
  });
  const [assets, liabilities, equity] = balanceTypes.map(type => statementTree(paired.filter(account => account.type === type), balances));
  const totalAssets = sumBranches(assets), totalLiabilities = sumBranches(liabilities), totalEquity = sumBranches(equity);
  const totalLiabEquity = totalLiabilities + totalEquity;
  return { assets, liabilities, equity, totalAssets, totalLiabilities, totalEquity, totalLiabEquity,
    balanced:totalAssets === totalLiabEquity };
}

export function trialBalance(accounts, totals) {
  const byCode = new Map(totals.map(row => [row.account_code, row]));
  const rows = [];
  for (const account of [...accounts].sort((left, right) => left.code.localeCompare(right.code))) {
    if (account.is_group) continue;
    const row = byCode.get(account.code);
    const net = toCents(row?.debit) - toCents(row?.credit);
    if (net) rows.push({ ...account, debit:net > 0n ? net : 0n, credit:net < 0n ? -net : 0n });
  }
  const totalDebit = rows.reduce((sum, row) => sum + row.debit, 0n);
  const totalCredit = rows.reduce((sum, row) => sum + row.credit, 0n);
  return { rows, totalDebit, totalCredit };
}

export function toCsv(rows) {
  const escapeCell = cell => {
    const text = typeof cell === "bigint" ? decimal(cell) : String(cell ?? "");
    return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
  };
  return "\uFEFF" + rows.map(row => row.map(escapeCell).join(",")).join("\r\n");
}

// เดือนปฏิทินที่ทับช่วงบัญชี โดยเก็บวันสิ้นเดือนจริงไว้ใช้เลือกปิดงวด
export function calendarMonths(from, to) {
  const ranges = [];
  for (let month = from.slice(0, 7) + "-01"; month <= to;) {
    const next = new Date(month + "T00:00:00Z");
    next.setUTCMonth(next.getUTCMonth() + 1);
    const nextMonth = next.toISOString().slice(0, 10);
    const end = addDaysStr(nextMonth, -1);
    ranges.push({ month, end, from:month < from ? from : month, to:end > to ? to : end });
    month = nextMonth;
  }
  return ranges;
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
export const isPurchasePosted = error => error?.code === "55000" && error.message === "ใบขอซื้อนี้ลงบัญชีแล้ว";
export const isImportGone = error => error?.code === "55000" && (error.message || "").startsWith("ไม่มียอดรอลงบัญชี");
export const isImportChanged = error => error?.code === "22023" && (error.message || "").startsWith("ยอดในระบบรับเงินเปลี่ยนไป");
export const accError = (error, fallback) => /[ก-๙]/.test(error?.message || "") ? error.message : fallback;

export const canReceiveFeeTransfer = account => account.active && account.is_money && !account.is_group
  && account.code !== CASH_CODE && !Object.hasOwn(CLEARING_BOXES, account.code);

export const feeTransferAccount = (settings, accounts) => accounts.find(account =>
  account.code === settings.fee_transfer_account && canReceiveFeeTransfer(account));

const importDebitLabels = new Map([
  ["เงินสด", "เข้าเงินสด"],
  ["หักออมทรัพย์", `เข้าบัญชีพักรอย้ายจาก${CLEARING_BOXES[SAVINGS_CLEARING_CODE]}`],
  ["หักทุน", `เข้าบัญชีพักรอย้ายจาก${CLEARING_BOXES[SCHOLARSHIP_CLEARING_CODE]}`]
]);
const unsupportedImportMethod = "ช่องทางนี้ยังไม่รองรับ";

export function importMethodBlock(row, settings, accounts) {
  if (row.method === "โอน") return feeTransferAccount(settings, accounts) ? "" : "ตั้งบัญชีรับโอนก่อนลงบัญชี";
  return importDebitLabels.has(row.method) ? "" : unsupportedImportMethod;
}

export function importDebitLabel(row, settings, accounts) {
  if (row.method !== "โอน") return importDebitLabels.get(row.method) ?? unsupportedImportMethod;
  const bank = feeTransferAccount(settings, accounts);
  return bank ? `เข้า ${bank.code} ${bank.name}` : "ยังไม่ได้ตั้งบัญชีรับโอน";
}

export const importEntryDate = (groupDate, lockedUntil) =>
  lockedUntil && groupDate <= lockedUntil ? addDaysStr(lockedUntil, 1) : groupDate;

export function canVoidAccEntry(roles, entry, userId, lockedUntil) {
  if (roles.failed || !entry || entry.voided_at) return false;
  return roles.head || (roles.acc && entry.created_by === userId && (!lockedUntil || entry.entry_date > lockedUntil));
}

export async function startAccPage(page, initialize) {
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
      const roles = await getFinanceRoles();
      const access = financePageAccess(roles, page);
      applyRestrictedMenuAccess(false, await financeVisibleHrefs(roles, session.user.id));
      if (!access.view) {
        gateMessage.textContent = "หน้านี้เปิดให้เฉพาะผู้มีบทบาทการเงินที่เกี่ยวข้อง";
        gateMessage.insertAdjacentHTML("beforeend", await financeAdminRoleHint(session.user.id));
        return;
      }
      if (access.readOnly) applyFinanceReadOnly();
      await initialize(access, session, roles);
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
export const loadAccSettings = async () => valueOf(await sb.from("acc_settings").select("books_start,locked_until,fee_transfer_account").single());

// ขอผลรวมแบบข้อความเพื่อรักษาสตางค์แม้ยอดสะสมเกินช่วงจำนวนเต็มที่ JS แทนได้ตรง
export const loadAccTotals = async (from = null, to = null) => valueOf(await fetchAllRows(
  () => sb.rpc("acc_account_totals", { p_from:from, p_to:to }).select("account_code,debit::text,credit::text"),
  "account_code"
));

export const loadMonthlyAccTotals = async (from, to) => valueOf(await fetchAllRows(
  () => sb.rpc("acc_monthly_totals", { p_from:from, p_to:to }).select("account_code,month,debit::text,credit::text"),
  ["account_code","month"]
));

export function accToast(message, ok = true) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.className = ok ? "toast ok" : "toast err";
  toast.hidden = false;
  clearTimeout(accToast.timer);
  accToast.timer = setTimeout(() => { toast.hidden = true; }, 5000);
}

async function postAccEntry(attempt, rpc, payload, kind) {
  let response;
  try {
    response = await sb.rpc(rpc, payload);
    attempt.uncertain = false;
    if (isDuplicateEntry(response.error)) return { duplicate:true };
    const data = valueOf(response);
    return { entry:{ ...data[0], kind } };
  } catch (error) {
    // PostgREST อาจตอบ HTTP 500 แม้ฐานปฏิเสธแน่นอน ให้ดูรหัสจากผล RPC
    const code = response?.error?.code;
    attempt.uncertain = !code || code === "23505";
    throw error;
  }
}

export function postImport(attempt, onProgress = () => {}) {
  onProgress("กำลังลงบัญชีจากระบบรับเงิน…");
  return postAccEntry(attempt, "acc_post_import", attempt.payload, "รับ");
}

export async function postImportBatch(attempts, { shouldStop = () => false, onResult = () => {} } = {}) {
  const summary = { posted:0, skipped:0, failed:0 };
  for (const attempt of attempts) {
    if (shouldStop()) break;
    let outcome;
    try {
      outcome = { status:"posted", result:await postImport(attempt) };
    } catch (error) {
      outcome = { status:isImportGone(error) ? "skipped" : "failed", error };
    }
    summary[outcome.status]++;
    onResult(attempt, outcome, summary);
  }
  return summary;
}

// เก็บพาธชุดเดิมไว้เมื่อยังไม่ทราบผล RPC แล้วส่ง payload เดิมซ้ำเพื่อให้ฐานตัดสินจาก id เดิม
export async function postVoucher(attempt, onProgress = () => {}, rpc = "acc_post") {
  const { payload, files } = attempt;
  const bucket = sb.storage.from(ACC_BUCKET);
  attempt.paths ??= [];
  let rpcStarted = false;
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
    return await postAccEntry(attempt, rpc, { ...payload, p_files:attempt.paths }, payload.p_kind);
  } catch (error) {
    if (rpcStarted && attempt.uncertain) throw error;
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
