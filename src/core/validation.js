export function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

export function normalizeText(value) {
  return String(value ?? '').trim();
}

export function isValidAmount(value) {
  return isFiniteNumber(value) && value >= 0;
}

export function isValidPhone(value) {
  return normalizeText(value).length >= 7;
}

export function isValidEmail(value) {
  const v = normalizeText(value);
  return v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

export function normalizePhone(value) {
  const digits = String(value ?? '').replace(/[^\d]/g, '');
  if (!digits) return '';
  return digits.startsWith('00') ? digits.slice(2) : digits;
}

// Matches 01012345678, +201012345678 and 201012345678 to the same number.
export function phonesMatch(a, b) {
  const x = normalizePhone(a);
  const y = normalizePhone(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const tail = (v) => (v.length > 9 ? v.slice(-9) : v);
  return x.length >= 9 && y.length >= 9 && tail(x) === tail(y);
}

export function normalizeStudentCode(value) {
  return String(value ?? '').trim().toUpperCase().replace(/\s+/g, '');
}
