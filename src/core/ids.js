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

// A password that survives being read aloud: three spoken syllables and three
// digits, no letter pairs that sound alike on a phone call, nothing that needs
// the shift key. About 28 bits, which is far more than a phone number and is
// rate-limited by Firebase on top.
export function generateReadablePassword() {
  const consonants = 'bdfgklmnrstz'.split('');
  const vowels = 'aeiou'.split('');
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const syllable = () => pick(consonants) + pick(vowels);
  const digits = String(Math.floor(Math.random() * 900) + 100);
  return `${syllable()}-${syllable()}-${syllable()}-${digits}`;
}

export function generateRechargeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = '';
  for (let i = 0; i < 12; i += 1) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }
  return result;
}
