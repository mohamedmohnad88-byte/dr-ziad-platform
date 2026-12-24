/**
 * Firestore security checks for the dr-ziad-platform project.
 *
 * Two phases, because the first admin document can only be created in the Firebase
 * console:
 *
 *   node scripts/security-check.mjs provision
 *       Creates one throwaway admin account and two throwaway student accounts and
 *       prints their uids. Add `admins/<adminUid>` in the console, then:
 *
 *   node scripts/security-check.mjs verify
 *       Signs in as each account in turn and attempts the reads and writes the
 *       platform must allow and must refuse, printing one line per attempt.
 *
 * Everything it creates is prefixed with `secTest-` and is deleted at the end of
 * `verify` except the Auth users themselves, which cannot be deleted without the
 * Admin SDK.
 */
import { initializeApp } from 'firebase/app';
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  collection,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
} from 'firebase/firestore';

const config = {
  apiKey: 'AIzaSyAgZlUAZKDLzoBV8kOSqzvrtM8zpdUmseY',
  authDomain: 'dr-ziad-platform.firebaseapp.com',
  projectId: 'dr-ziad-platform',
  storageBucket: 'dr-ziad-platform.firebasestorage.app',
  messagingSenderId: '479461496314',
  appId: '1:479461496314:web:39b1c61c10fd25b2a30043',
};

const DOMAIN = 'students.dr-ziad.local';
const stamp = process.env.SEC_STAMP || 'sec01';
const ACCOUNTS = {
  admin: { email: `sec-admin-${stamp}@${DOMAIN}`, password: 'SecAdmin!2026x' },
  s1: { email: `sec-s1-${stamp}@${DOMAIN}`, password: '01000000001' },
  s2: { email: `sec-s2-${stamp}@${DOMAIN}`, password: '01000000002' },
};

const app = initializeApp(config);
const auth = getAuth(app);
const db = getFirestore(app);

const results = [];

async function attempt(label, fn, expect) {
  let outcome;
  try {
    await fn();
    outcome = 'allowed';
  } catch (error) {
    const code = String(error?.code || error?.message || '');
    outcome = /permission-denied|insufficient permissions/i.test(code) ? 'denied' : `error: ${code.slice(0, 60)}`;
  }
  const pass = outcome === expect;
  results.push({ label, expected: expect, outcome, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'} | ${label} | expected ${expect} | got ${outcome}`);
  return pass;
}

async function signInAs(account) {
  await signOut(auth).catch(() => {});
  await signInWithEmailAndPassword(auth, account.email, account.password);
}

async function provision() {
  const created = {};

  for (const [key, account] of Object.entries(ACCOUNTS)) {
    try {
      const credential = await createUserWithEmailAndPassword(auth, account.email, account.password);
      created[key] = credential.user.uid;
    } catch (error) {
      if (String(error.code).includes('email-already-in-use')) {
        await signInWithEmailAndPassword(auth, account.email, account.password);
        created[key] = auth.currentUser.uid;
      } else {
        throw error;
      }
    }
  }

  await signOut(auth);
  console.log(JSON.stringify({ ...created, accounts: ACCOUNTS }, null, 2));
}

async function verify() {
  const uids = {
    admin: process.env.SEC_ADMIN_UID,
    s1: process.env.SEC_S1_UID,
    s2: process.env.SEC_S2_UID,
  };

  if (!uids.admin || !uids.s1 || !uids.s2) {
    throw new Error('SEC_ADMIN_UID, SEC_S1_UID and SEC_S2_UID are required');
  }

  // ── Signed out ────────────────────────────────────────────────────────
  await signOut(auth).catch(() => {});
  await attempt('signed out: read students list', () => getDocs(collection(db, 'students')), 'denied');
  await attempt('signed out: read a student doc', () => getDoc(doc(db, 'students', uids.s1)), 'denied');
  await attempt('signed out: read wallets list', () => getDocs(collection(db, 'wallets')), 'denied');
  await attempt('signed out: read lessons', () => getDocs(collection(db, 'lessons')), 'denied');
  await attempt('signed out: read purchases', () => getDocs(collection(db, 'purchases')), 'denied');
  await attempt(
    'signed out: write a student doc',
    () => setDoc(doc(db, 'students', 'secTest-intruder'), { name: 'intruder' }),
    'denied',
  );

  // ── Admin sets the fixtures up ────────────────────────────────────────
  await signInAs(ACCOUNTS.admin);

  await setDoc(doc(db, 'students', uids.s1), {
    name: 'Sec Test One',
    code: 'SEC-1',
    guardianPhone: '01000000001',
    phone: '',
    status: 'active',
  });
  await setDoc(doc(db, 'students', uids.s2), {
    name: 'Sec Test Two',
    code: 'SEC-2',
    guardianPhone: '01000000002',
    phone: '',
    status: 'active',
  });
  await setDoc(doc(db, 'wallets', uids.s1), { balance: 100 });
  await setDoc(doc(db, 'wallets', uids.s2), { balance: 50 });
  await setDoc(doc(db, 'lessons', 'secTest-lesson'), {
    title: 'Sec Test Lesson',
    description: 'fixture',
    price: 25,
    status: 'available',
    media: {},
  });
  await setDoc(doc(db, 'announcements', 'secTest-ann'), {
    title: 'Sec Test Announcement',
    body: 'fixture',
    published: true,
  });
  await setDoc(doc(db, 'rechargeCodes', 'SECTESTCODE01'), { amount: 40, status: 'unused', used: false });

  await attempt('admin: read students list', () => getDocs(collection(db, 'students')), 'allowed');
  await attempt('admin: create a lesson', () => setDoc(doc(db, 'lessons', 'secTest-lesson2'), { title: 'x', price: 1 }), 'allowed');
  await attempt('admin: write attendance', () => setDoc(doc(db, 'attendance', 'secTest-att'), { studentId: uids.s1, lessonId: 'secTest-lesson', status: 'present' }), 'allowed');
  await attempt('admin: read an admin-only collection', () => getDocs(collection(db, 'exams')), 'allowed');
  await attempt('admin: update another student record', () => updateDoc(doc(db, 'students', uids.s2), { notes: 'touched by admin' }), 'allowed');

  // ── Student one ───────────────────────────────────────────────────────
  await signInAs(ACCOUNTS.s1);

  await attempt('student: read own record', () => getDoc(doc(db, 'students', uids.s1)), 'allowed');
  await attempt('student: read the other student record', () => getDoc(doc(db, 'students', uids.s2)), 'denied');
  await attempt('student: list all students', () => getDocs(collection(db, 'students')), 'denied');
  await attempt('student: read own wallet', () => getDoc(doc(db, 'wallets', uids.s1)), 'allowed');
  await attempt('student: read the other wallet', () => getDoc(doc(db, 'wallets', uids.s2)), 'denied');
  await attempt('student: list all wallets', () => getDocs(collection(db, 'wallets')), 'denied');
  await attempt('student: read lessons', () => getDocs(collection(db, 'lessons')), 'allowed');
  await attempt('student: read published announcements', () => getDocs(query(collection(db, 'announcements'), where('published', '==', true))), 'allowed');
  await attempt('student: read admin-only exams', () => getDocs(collection(db, 'exams')), 'denied');

  await attempt(
    'student: raise own wallet balance',
    () => updateDoc(doc(db, 'wallets', uids.s1), { balance: 1000 }),
    'denied',
  );
  await attempt(
    'student: lower own wallet balance',
    () => updateDoc(doc(db, 'wallets', uids.s1), { balance: 75 }),
    'allowed',
  );
  await attempt(
    'student: write the other wallet',
    () => updateDoc(doc(db, 'wallets', uids.s2), { balance: 1 }),
    'denied',
  );
  await attempt(
    'student: mint a recharge code',
    () => setDoc(doc(db, 'rechargeCodes', 'SELFMINT0001'), { amount: 500, used: false }),
    'denied',
  );
  await attempt(
    'student: read an unused recharge code by id',
    () => getDoc(doc(db, 'rechargeCodes', 'SECTESTCODE01')),
    'allowed',
  );
  await attempt('student: list recharge codes', () => getDocs(collection(db, 'rechargeCodes')), 'denied');
  await attempt(
    'student: file a recharge request with a real code',
    () => setDoc(doc(db, 'recharges', 'secTest-req1'), {
      studentId: uids.s1,
      code: 'SECTESTCODE01',
      amount: 40,
      status: 'pending',
    }),
    'allowed',
  );
  await attempt(
    'student: approve their own recharge request',
    () => updateDoc(doc(db, 'recharges', 'secTest-req1'), { status: 'approved' }),
    'denied',
  );
  await attempt(
    'student: write their own student record',
    () => updateDoc(doc(db, 'students', uids.s1), { name: 'renamed' }),
    'denied',
  );
  await attempt(
    'student: write another student record',
    () => updateDoc(doc(db, 'students', uids.s2), { name: 'renamed' }),
    'denied',
  );
  await attempt(
    'student: create their own purchase',
    () => setDoc(doc(db, 'purchases', 'secTest-p1'), {
      studentId: uids.s1,
      lessonId: 'secTest-lesson',
      amount: 25,
    }),
    'allowed',
  );
  await attempt(
    'student: create a purchase for the other student',
    () => setDoc(doc(db, 'purchases', 'secTest-p2'), {
      studentId: uids.s2,
      lessonId: 'secTest-lesson',
      amount: 25,
    }),
    'denied',
  );
  await attempt('student: read the other student purchases', () => getDocs(query(collection(db, 'purchases'), where('studentId', '==', uids.s2))), 'denied');
  await attempt(
    'student: make themselves an admin',
    () => setDoc(doc(db, 'admins', uids.s1), { email: 'x' }),
    'denied',
  );
  await attempt(
    'student: write a lesson',
    () => setDoc(doc(db, 'lessons', 'secTest-lesson3'), { title: 'hack', price: 0 }),
    'denied',
  );
  await attempt(
    'student: write an announcement',
    () => setDoc(doc(db, 'announcements', 'secTest-ann2'), { title: 'hack', published: true }),
    'denied',
  );

  // ── Student two: isolation the other way round ────────────────────────
  await signInAs(ACCOUNTS.s2);
  await attempt('student two: read student one record', () => getDoc(doc(db, 'students', uids.s1)), 'denied');
  await attempt('student two: read student one purchases', () => getDocs(query(collection(db, 'purchases'), where('studentId', '==', uids.s1))), 'denied');
  await attempt('student two: read student one transactions', () => getDocs(query(collection(db, 'transactions'), where('studentId', '==', uids.s1))), 'denied');

  // ── Admin approves and cleans up ──────────────────────────────────────
  await signInAs(ACCOUNTS.admin);
  await attempt('admin: approve a recharge request', () => updateDoc(doc(db, 'recharges', 'secTest-req1'), { status: 'approved' }), 'allowed');

  for (const [name, id] of [
    ['purchases', 'secTest-p1'],
    ['recharges', 'secTest-req1'],
    ['attendance', 'secTest-att'],
    ['lessons', 'secTest-lesson'],
    ['lessons', 'secTest-lesson2'],
    ['announcements', 'secTest-ann'],
    ['rechargeCodes', 'SECTESTCODE01'],
    ['students', uids.s1],
    ['students', uids.s2],
    ['wallets', uids.s1],
    ['wallets', uids.s2],
  ]) {
    await deleteDoc(doc(db, name, id)).catch(() => {});
  }

  await signOut(auth);

  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    console.log('FAILURES:', JSON.stringify(failed, null, 2));
    process.exitCode = 1;
  }
}

const mode = process.argv[2];
if (mode === 'provision') await provision();
else if (mode === 'verify') await verify();
else console.log('usage: node scripts/security-check.mjs provision|verify');
process.exit(process.exitCode || 0);
