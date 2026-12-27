const EYE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';

export function passwordToggle(label, id) {
  return `<button type="button" class="password-toggle" data-password-toggle aria-controls="${id}" aria-label="แสดง${label}" aria-pressed="false">${EYE}</button>`;
}

export function togglePassword(button) {
  const input = document.getElementById(button.getAttribute("aria-controls"));
  const visible = input.type === "password";
  input.type = visible ? "text" : "password";
  button.setAttribute("aria-pressed", String(visible));
}

export function setFieldError(input, error, message) {
  error.textContent = message;
  if (message) {
    input.setAttribute("aria-invalid", "true");
    input.focus();
  } else {
    input.removeAttribute("aria-invalid");
  }
}

export const PASSWORD_TOO_LONG = "รหัสผ่านยาวเกินไป กรุณาใช้รหัสที่สั้นลง";

export function passwordError(password) {
  if (Array.from(password).length < 8) return "กรอกรหัสผ่านอย่างน้อย 8 ตัวอักษร";
  if (new TextEncoder().encode(password).length > 72) return PASSWORD_TOO_LONG;
  return "";
}

export function randomStaffPassword(random = globalThis.crypto) {
  const bytes = new Uint8Array(1);
  const draw = alphabet => {
    const limit = 256 - 256 % alphabet.length;
    let part = "";
    while (part.length < 4) {
      random.getRandomValues(bytes);
      if (bytes[0] < limit) part += alphabet[bytes[0] % alphabet.length];
    }
    return part;
  };
  const letters = "abcdefghjkmnpqrstuvwxyz";
  return `${draw(letters)}-${draw("23456789")}-${draw(letters)}`;
}

export async function invokeStaffAccount(sb, body) {
  try {
    const { data, error } = await sb.functions.invoke("staff-account", { body });
    if (!error && data?.ok === true) return data;
    if (error?.name === "FunctionsHttpError" && error.context) {
      const failure = await error.context.json().catch(() => null);
      return { code: failure?.code, account: failure?.account ?? null };
    }
  } catch {
    // ไม่ได้รับคำตอบที่ยืนยันผลได้
  }
  return { responseMissing: true };
}

export async function changeOwnPassword(sb, user, currentPassword, password) {
  const signedIn = await sb.auth.signInWithPassword({ email: user.email, password: currentPassword });
  if (signedIn.error) return { error: signedIn.error, stage: "signin" };
  if (signedIn.data?.user?.id !== user.id) return { error: { code: "session_mismatch" }, stage: "signin" };
  const updated = await sb.auth.updateUser({ password, current_password: currentPassword });
  return { error: updated.error, stage: "update" };
}
