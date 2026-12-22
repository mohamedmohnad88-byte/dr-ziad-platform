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
