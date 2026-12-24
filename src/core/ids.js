let counter = 0;

export function generateId(prefix = 'id') {
  counter += 1;
  const random =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  return `${prefix}_${random}${counter.toString(36)}`;
}

export function generateStudentCode() {
  const num = String(Date.now()).slice(-6);
  return `STD-${num}${Math.floor(Math.random() * 90 + 10)}`;
}

export function generatePin() {
  return String(Math.floor(Math.random() * 900000 + 100000));
}

export function generateRechargeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = '';
  for (let i = 0; i < 12; i += 1) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }
  return result;
}
