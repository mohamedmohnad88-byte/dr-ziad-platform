import { initializeApp, getApps, deleteApp } from 'firebase/app';
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
  onAuthStateChanged,
  updatePassword,
} from 'firebase/auth';
import { getFirestore, doc, getDoc, runTransaction, increment, connectFirestoreEmulator } from 'firebase/firestore';

// Public client configuration for the dr-ziad-platform Firebase project.
export const firebaseConfig = {
  apiKey: 'AIzaSyAgZlUAZKDLzoBV8kOSqzvrtM8zpdUmseY',
  authDomain: 'dr-ziad-platform.firebaseapp.com',
  projectId: 'dr-ziad-platform',
  storageBucket: 'dr-ziad-platform.firebasestorage.app',
  messagingSenderId: '479461496314',
  appId: '1:479461496314:web:39b1c61c10fd25b2a30043',
};

// Students sign in with their admin-issued code, so the code becomes the local part
// of a synthetic address. Nothing is ever emailed to it: it only identifies the
// account, and the password is the guardian's phone number.
export const STUDENT_EMAIL_DOMAIN = 'students.dr-ziad.local';

export function studentEmail(code) {
  const local = String(code ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');
  return local ? `${local}@${STUDENT_EMAIL_DOMAIN}` : '';
}

let primaryApp = null;

export function getFirebaseApp() {
  if (!primaryApp) {
    primaryApp = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
  }
  return primaryApp;
}

export function getFirebaseAuth() {
  return getAuth(getFirebaseApp());
}

// Test hook: the local audit build points Firestore at the emulator so the whole
// admin and student flow can be exercised without touching the live database.
// It is inert on every other origin and needs an explicit query flag.
let emulatorAttached = false;
function attachEmulatorIfRequested(db) {
  if (emulatorAttached || typeof window === 'undefined') return;
  const host = window.location.hostname;
  if (host !== 'localhost' && host !== '127.0.0.1') return;
  const flag = new URLSearchParams(window.location.search).get('firestoreEmulator');
  if (!flag) return;
  const [emulatorHost, emulatorPort] = flag.split(':');
  connectFirestoreEmulator(db, emulatorHost || '127.0.0.1', Number(emulatorPort) || 8080);
  emulatorAttached = true;
  console.info('[firebase] Firestore connected to the local emulator');
}

export function getFirestoreDb() {
  const db = getFirestore(getFirebaseApp());
  attachEmulatorIfRequested(db);
  return db;
}

// ─── Auth helpers ────────────────────────────────────────────────────────

export function signInAdmin(email, password) {
  return signInWithEmailAndPassword(getFirebaseAuth(), String(email).trim(), password);
}

export function signInStudent(code, password) {
  return signInWithEmailAndPassword(getFirebaseAuth(), studentEmail(code), password);
}

// Password recovery: Firebase emails a reset link. Used for the admin and, now
// that students have real addresses on file, for students too.
export function sendAdminPasswordReset(email) {
  return sendPasswordResetEmail(getFirebaseAuth(), String(email).trim());
}

export function sendStudentPasswordReset(email) {
  const address = String(email ?? '').trim();
  if (!address) return Promise.reject(new Error('مفيش بريد إلكتروني مسجّل للطالب ده.'));
  return sendPasswordResetEmail(getFirebaseAuth(), address);
}

export function signOutCurrent() {
  return signOut(getFirebaseAuth());
}

export function watchAuth(callback) {
  return onAuthStateChanged(getFirebaseAuth(), callback);
}

export function currentUid() {
  return getFirebaseAuth().currentUser?.uid || null;
}

// Creates a student's Auth account on a throwaway secondary app so the admin who is
// doing it stays signed in on the primary app.
export async function createStudentAccount({ code, password }) {
  const email = studentEmail(code);
  const secondary = initializeApp(firebaseConfig, `student-provision-${Date.now()}`);
  try {
    const secondaryAuth = getAuth(secondary);
    const credential = await createUserWithEmailAndPassword(secondaryAuth, email, password);
    const uid = credential.user.uid;
    await signOut(secondaryAuth);
    return { uid, email };
  } finally {
    await deleteApp(secondary).catch(() => {});
  }
}

// A student reads exactly one recharge code by its id, because the rules never
// let them list the collection.
export async function fetchRechargeCode(code) {
  const id = String(code ?? '').trim().toUpperCase();
  if (!id) return null;
  try {
    const snap = await getDoc(doc(getFirestoreDb(), 'rechargeCodes', id));
    if (!snap.exists()) return null;
    return { id: snap.id, ...snap.data() };
  } catch (error) {
    console.error('[firebase] recharge code lookup failed', error);
    return null;
  }
}

// Credits a valid, unused code straight into the student's wallet. The amount is
// read from the code document inside the transaction, never from the caller.
//
// One transaction on purpose: the code claim, the wallet credit and the ledger
// row commit together or not at all. The rules read the claim with getAfter, so
// they can see the code as used in the same commit as the credit, and they refuse
// a credit with no row, a row with no credit, and a claim with no credit.
// Retries only what is worth retrying, and only once: a refusal that arrives
// while another write to the same document is in flight, or a connection blip.
// Everything else (a bad code, an expired one, no permission) is reported at once.
const RETRYABLE = ['permission-denied', 'aborted', 'failed-precondition', 'unavailable', 'deadline-exceeded'];
async function withRetry(run, attempts = 2) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      lastError = error;
      const code = String(error?.code || '');
      if (attempt === attempts || !RETRYABLE.some((c) => code.includes(c))) throw error;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  throw lastError;
}

export async function redeemRechargeCodeNow(code) {
  const id = String(code ?? '').trim().toUpperCase();
  if (!id) throw new Error('اكتب كود الشحن الأول.');

  const auth = getFirebaseAuth();
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('لازم تسجل الدخول الأول.');

  const db = getFirestoreDb();
  const codeRef = doc(db, 'rechargeCodes', id);
  const walletRef = doc(db, 'wallets', uid);
  const ledgerRef = doc(db, 'transactions', `recharge_${id}_${uid}`);

  // One transaction: the code is claimed, the wallet is credited and the ledger
  // row is written together, or none of it happens. A credit with no ledger row
  // is what made the wallet impossible to explain; a claim with no credit burned
  // the student's code.
  // A redemption can be refused because another write to the same wallet was
  // landing at the same instant, which is what a double tap looks like. The
  // transaction is all-or-nothing, so trying once more cannot double-credit: a
  // code that did land reads as already used on the second attempt.
  const outcome = await withRetry(() => runTransaction(db, async (tx) => {
    const codeSnap = await tx.get(codeRef);
    if (!codeSnap.exists()) return { state: 'missing', amount: 0 };
    const codeData = codeSnap.data() || {};

    const walletSnap = await tx.get(walletRef);
    const wallet = walletSnap.exists() ? walletSnap.data() || {} : {};
    const redeemed = Array.isArray(wallet.redeemedCodes) ? wallet.redeemedCodes : [];
    const amount = Number(codeData.amount) || 0;
    const balance = Number(wallet.balance) || 0;

    if (redeemed.includes(id)) return { state: 'already', amount, balance };
    if (codeData.used === true || codeData.status === 'used') {
      return codeData.usedBy === uid
        ? { state: 'already', amount, balance }
        : { state: 'used', amount, balance };
    }
    if (codeData.expiresAt && new Date(codeData.expiresAt) < new Date()) {
      return { state: 'expired', amount, balance };
    }

    const nextBalance = balance + amount;
    const now = new Date().toISOString();
    tx.update(codeRef, { used: true, status: 'used', usedBy: uid, usedAt: now });
    tx.set(
      walletRef,
      {
        // increment, not a value computed from the read: even if the document
        // changed between the read and the commit, two credits add up instead of
        // one overwriting the other. The transaction re-reads on conflict, so
        // nextBalance in the ledger row stays right.
        balance: increment(amount),
        redeemedCodes: redeemed.concat([id]),
        lastCode: id,
        updatedAt: now,
      },
      { merge: true },
    );
    tx.set(ledgerRef, {
      type: 'recharge',
      amount,
      studentId: uid,
      code: id,
      balanceAfter: nextBalance,
      createdAt: now,
      notes: 'شحن بكود',
    });
    return { state: 'credited', amount, balance: nextBalance };
  }));

  if (outcome.state === 'missing') throw new Error('الكود غير صالح أو غير موجود.');
  if (outcome.state === 'used') throw new Error('الكود ده مستخدم قبل كده.');
  if (outcome.state === 'expired') throw new Error('الكود ده منتهي الصلاحية.');

  return {
    amount: outcome.amount,
    credited: outcome.state === 'credited',
    balance: outcome.balance,
  };
}

export function describeAuthError(error) {
  const code = error?.code || '';
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) {
    return 'بيانات الدخول غير صحيحة';
  }
  if (code.includes('too-many-requests')) {
    return 'محاولات دخول كثيرة. جرّب تاني بعد شوية.';
  }
  if (code.includes('email-already-in-use')) {
    return 'كود الطالب مستخدم بالفعل لطالب آخر';
  }
  if (code.includes('weak-password')) {
    return 'كلمة المرور قصيرة. لازم 6 أرقام على الأقل.';
  }
  if (code.includes('network')) {
    return 'مشكلة في الاتصال. راجع الإنترنت وجرّب تاني.';
  }
  return error?.message || 'تعذر إتمام العملية. جرّب تاني.';
}
