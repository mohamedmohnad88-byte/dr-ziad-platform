import {
  StudentNotFoundError,
  LessonNotFoundError,
  DuplicatePurchaseError,
  CodeNotFoundError,
  CodeAlreadyRedeemedError,
  CodeExpiredError,
  InsufficientBalanceError,
  LessonUnavailableError,
} from './errors.js';

// ─── Pure domain logic ─────────────────────────────────────────────────────

export function getAttendanceRecord(records, studentId, lessonId) {
  return (
    records.find(
      (r) => String(r.studentId) === String(studentId) && String(r.lessonId) === String(lessonId)
    ) || null
  );
}

export function hasPresentAttendance(records, studentId, lessonId) {
  const rec = getAttendanceRecord(records, studentId, lessonId);
  return Boolean(rec && rec.status === 'present');
}

export function getAccessStatus({ lesson, student, purchases = [], attendance = [] }) {
  if (!lesson || lesson.status !== 'available') {
    return 'unavailable';
  }

  if (!student) {
    return lesson.price === 0 ? 'free' : 'locked';
  }

  const hasPurchase = purchases.some(
    (p) => String(p.studentId) === String(student.id) && String(p.lessonId) === String(lesson.id)
  );
  const present = hasPresentAttendance(attendance, student.id, lesson.id);

  if (lesson.price === 0) {
    return 'free';
  }

  if (present) {
    return 'available_via_attendance';
  }

  if (hasPurchase) {
    return 'purchased';
  }

  return 'locked';
}

export function evaluatePurchase({
  student,
  lesson,
  purchases = [],
  attendance = [],
  transactions = [],
}) {
  if (!student) {
    throw new StudentNotFoundError();
  }

  if (!lesson) {
    throw new LessonNotFoundError();
  }

  if (lesson.status !== 'available') {
    throw new LessonUnavailableError();
  }

  const studentId = String(student.id);
  const lessonId = String(lesson.id);

  const alreadyPurchased = purchases.some(
    (p) => String(p.studentId) === studentId && String(p.lessonId) === lessonId
  );

  const presentAttendance = hasPresentAttendance(attendance, studentId, lessonId);

  // A free lesson should never produce a wallet charge.
  if (lesson.price === 0) {
    if (alreadyPurchased) {
      throw new DuplicatePurchaseError();
    }
    return {
      ok: true,
      amount: 0,
      reason: 'free_lesson',
    };
  }

  // If the student already owns access by purchase or by attendance, block a new paid purchase.
  if (alreadyPurchased || presentAttendance) {
    throw new DuplicatePurchaseError();
  }

  const wallet = transactions.reduce((acc, t) => {
    if (String(t.studentId) !== studentId) return acc;
    if (t.type === 'recharge') return acc + Number(t.amount);
    if (t.type === 'purchase') return acc - Number(t.amount);
    return acc;
  }, 0);

  const balance = student.wallet?.balance !== undefined ? Number(student.wallet.balance) : null;
  const effectiveBalance = balance !== null && Number.isFinite(balance) ? balance : wallet;

  if (effectiveBalance < lesson.price) {
    throw new InsufficientBalanceError();
  }

  return {
    ok: true,
    amount: lesson.price,
    reason: 'wallet_purchase',
  };
}

export function redeemRechargeCode({ codes = [], transactions = [], student, codeInput, now = new Date() }) {
  if (!student) {
    throw new StudentNotFoundError();
  }

  const code = String(codeInput || '').trim().toUpperCase();
  if (!code) {
    throw new CodeNotFoundError();
  }

  const existing = codes.find((c) => c.code === code);
  if (!existing) {
    throw new CodeNotFoundError();
  }

  if (existing.status === 'used') {
    const usedByStudent = Number(existing.usedBy);
    const isSameStudent = Number(student.id) === usedByStudent;
    const transactionExists = transactions.some(
      (t) => t.type === 'recharge' && t.code === code && Number(t.studentId) === Number(student.id)
    );
    if (isSameStudent && transactionExists) {
      throw new CodeAlreadyRedeemedError('This code has already been redeemed for this student.');
    }
    throw new CodeAlreadyRedeemedError();
  }

  if (existing.status === 'expired' || (existing.expiresAt && new Date(existing.expiresAt) < now)) {
    throw new CodeExpiredError();
  }

  return {
    ok: true,
    code: existing.code,
    amount: Number(existing.amount),
  };
}

export function applyRechargeToWallet(currentBalance, amount) {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new CodeNotFoundError('Invalid recharge amount');
  }
  return currentBalance + amount;
}

export function applyPurchaseToWallet(currentBalance, amount) {
  if (!Number.isFinite(amount) || amount < 0) {
    throw new LessonNotFoundError('Invalid purchase amount');
  }
  const next = currentBalance - amount;
  if (next < 0) {
    throw new InsufficientBalanceError();
  }
  return next;
}

// ─── Helpers ───────────────────────────────────────────────────────────────

export function normalizeMoney(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}
