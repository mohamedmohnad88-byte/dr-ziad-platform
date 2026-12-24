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
import { getFirestore, doc, getDoc } from 'firebase/firestore';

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

export function getFirestoreDb() {
  return getFirestore(getFirebaseApp());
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
