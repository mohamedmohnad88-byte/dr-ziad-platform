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
import { getFirestore, doc, getDoc, runTransaction, connectFirestoreEmulator } from 'firebase/firestore';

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

// Admin password recovery: Firebase emails a reset link to the admin address.
export function sendAdminPasswordReset(email) {
  return sendPasswordResetEmail(getFirebaseAuth(), String(email).trim());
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

// Keeps a student's password in step with the guardian phone after an admin edit.
// Signs in as the student on a secondary app using the previous phone, then sets
// the new one. Never touches the admin's own session.
export async function syncStudentPassword({ code, previousPassword, nextPassword }) {
  if (!previousPassword || !nextPassword || previousPassword === nextPassword) return false;

  const secondary = initializeApp(firebaseConfig, `student-password-${Date.now()}`);
  try {
    const secondaryAuth = getAuth(secondary);
    const credential = await signInWithEmailAndPassword(secondaryAuth, studentEmail(code), previousPassword);
    await updatePassword(credential.user, nextPassword);
    await signOut(secondaryAuth);
    return true;
  } finally {
    await deleteApp(secondary).catch(() => {});
  }
}

// Signed-out recovery: the phone the student types is already their password, so
// the lookup document holds nothing but the code and the name.
export async function lookupStudentByPhone(phone) {
  const key = String(phone ?? '').replace(/[^\d]/g, '');
  if (key.length < 8) return [];
  try {
    const snap = await getDoc(doc(getFirestoreDb(), 'studentLookup', key));
    if (!snap.exists()) return [];
    return Array.isArray(snap.data().entries) ? snap.data().entries : [];
  } catch (error) {
    console.error('[firebase] phone lookup failed', error);
    return [];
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
// Two steps on purpose: Firestore rules are evaluated against committed state, so
// the code has to be claimed (marked used by this student) before the wallet write
// that depends on it. Claiming is one-way and belongs to one student, and the
// wallet only accepts a code that is not already in its redeemed list, so a code
// cannot be credited twice; a credit that fails after the claim can simply retry.
export async function redeemRechargeCodeNow(code) {
  const id = String(code ?? '').trim().toUpperCase();
  if (!id) throw new Error('اكتب كود الشحن الأول.');

  const auth = getFirebaseAuth();
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('لازم تسجل الدخول الأول.');

  const db = getFirestoreDb();
  const codeRef = doc(db, 'rechargeCodes', id);
  const walletRef = doc(db, 'wallets', uid);

  const claimed = await runTransaction(db, async (tx) => {
    const snap = await tx.get(codeRef);
    if (!snap.exists()) return { state: 'missing' };
    const data = snap.data() || {};
    if (data.used === true || data.status === 'used') {
      // Claimed already: only the student who claimed it may continue, and the
      // wallet's redeemed list makes that continuation idempotent. This is what
      // makes a credit that failed after the claim retryable.
      if (data.usedBy === uid) return { state: 'claimed', amount: Number(data.amount) || 0 };
      return { state: 'used', amount: Number(data.amount) || 0 };
    }
    if (data.expiresAt && new Date(data.expiresAt) < new Date()) return { state: 'expired' };
    tx.update(codeRef, {
      used: true,
      status: 'used',
      usedBy: uid,
      usedAt: new Date().toISOString(),
    });
    return { state: 'claimed', amount: Number(data.amount) || 0 };
  });

  if (claimed.state === 'missing') throw new Error('الكود غير صالح أو غير موجود.');
  if (claimed.state === 'used') throw new Error('الكود ده مستخدم قبل كده.');
  if (claimed.state === 'expired') throw new Error('الكود ده منتهي الصلاحية.');

  const amount = Number(claimed.amount) || 0;

  let credited = false;
  await runTransaction(db, async (tx) => {
    const walletSnap = await tx.get(walletRef);
    const wallet = walletSnap.exists() ? walletSnap.data() || {} : {};
    const balance = Number(wallet.balance) || 0;
    const redeemed = Array.isArray(wallet.redeemedCodes) ? wallet.redeemedCodes : [];
    if (redeemed.includes(id)) return;
    tx.set(
      walletRef,
      {
        balance: balance + amount,
        redeemedCodes: redeemed.concat([id]),
        lastCode: id,
        updatedAt: new Date().toISOString(),
      },
      { merge: true },
    );
    credited = true;
  });

  return { amount, credited };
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
