/**
 * Firestore rules check.
 *
 * Runs firestore.rules in the local Firestore emulator and asserts the access
 * decisions the platform depends on: a student cannot read another student's
 * record, cannot read paid content they have not bought, and cannot mint a
 * purchase at a price they choose; the admin can do all of it.
 *
 *   curl -sSLo /tmp/fse.jar https://storage.googleapis.com/firebase-preview-drop/emulator/cloud-firestore-emulator-v1.19.8.jar
 *   FIRESTORE_EMULATOR_JAR=/tmp/fse.jar node scripts/rules-check.mjs
 *
 * No credentials, no network beyond the emulator: it is safe to run in CI, which
 * is what keeps the rules in this repo from drifting away from the deployed ones.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT = 'demo-dr-ziad';
const STUDENT = 'student-uid-1';
const OTHER = 'student-uid-2';
const ADMIN = 'admin-uid-1';
const JAR = process.env.FIRESTORE_EMULATOR_JAR || '/tmp/fse.jar';
const PORT = Number(process.env.RULES_CHECK_PORT || 8099);
const RULES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules');
const ROOT = `http://127.0.0.1:${PORT}/v1/projects/${PROJECT}/databases/(default)/documents`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function token(uid) {
  const now = Math.floor(Date.now() / 1000);
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
    iss: `https://securetoken.google.com/${PROJECT}`,
    aud: PROJECT,
    sub: uid,
    user_id: uid,
    iat: now,
    exp: now + 3600,
    auth_time: now,
    firebase: { identities: {}, sign_in_provider: 'password' },
  })}.`;
}
const docName = (p) => `projects/${PROJECT}/databases/(default)/documents/${p}`;
const S = (v) => ({ stringValue: v });
const N = (v) => ({ doubleValue: v });
const B = (v) => ({ booleanValue: v });

async function request(who, p, { method = 'GET', body, mask } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (who) headers.Authorization = `Bearer ${who === 'owner' ? 'owner' : token(who)}`;
  const url = mask ? `${ROOT}/${p}?updateMask.fieldPaths=${mask}` : `${ROOT}/${p}`;
  const res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  await res.text();
  return res.status;
}
async function commit(who, writes) {
  const headers = { 'Content-Type': 'application/json' };
  if (who) headers.Authorization = `Bearer ${who === 'owner' ? 'owner' : token(who)}`;
  const res = await fetch(`${ROOT}:commit`, { method: 'POST', headers, body: JSON.stringify({ writes }) });
  await res.text();
  return res.status;
}
async function field(who, p, name) {
  const headers = { 'Content-Type': 'application/json' };
  if (who) headers.Authorization = `Bearer ${who === 'owner' ? 'owner' : token(who)}`;
  const res = await fetch(`${ROOT}/${p}`, { method: 'GET', headers });
  const j = await res.json();
  const v = j.fields?.[name];
  return v?.doubleValue ?? v?.integerValue ?? null;
}
const update = (p, fields, mask) => ({ update: { name: docName(p), fields }, ...(mask ? { updateMask: { fieldPaths: mask } } : {}) });

const results = [];
const check = (name, actual, expected) => {
  const ok = actual === expected;
  results.push({ ok, name, actual, expected });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} (got ${actual}, expected ${expected})`);
};

const emulator = spawn('java', ['-jar', JAR, '--host', '127.0.0.1', '--port', String(PORT), '--rules', RULES], { stdio: 'ignore' });
try {
  for (let i = 0; i < 80; i += 1) {
    try {
      if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) break;
    } catch {}
    await sleep(500);
  }

  // seed as the owner (rules bypassed)
  await request('owner', `admins/${ADMIN}`, { method: 'PATCH', body: { fields: { role: S('admin') } } });
  await request('owner', `students/${STUDENT}`, { method: 'PATCH', body: { fields: { name: S('طالب'), code: S('S1'), status: S('active') } } });
  await request('owner', `students/${OTHER}`, { method: 'PATCH', body: { fields: { name: S('طالب تاني'), code: S('S2'), status: S('active') } } });
  await request('owner', `wallets/${STUDENT}`, { method: 'PATCH', body: { fields: { balance: N(50) } } });
  await request('owner', `lessons/lesson_a`, { method: 'PATCH', body: { fields: { title: S('درس'), price: N(25), status: S('available') } } });
  await request('owner', `lessons/lesson_b`, { method: 'PATCH', body: { fields: { title: S('درس تاني'), price: N(40), status: S('available') } } });
  await request('owner', `lessonContent/lesson_a`, { method: 'PATCH', body: { fields: { lessonId: S('lesson_a') } } });
  await request('owner', `lessonContent/lesson_b`, { method: 'PATCH', body: { fields: { lessonId: S('lesson_b') } } });
  await request('owner', `rechargeCodes/CODE00000001`, { method: 'PATCH', body: { fields: { code: S('CODE00000001'), amount: N(100), used: B(false), status: S('unused') } } });

  // ─── reads ────────────────────────────────────────────────────────────
  check('anonymous cannot list students', await request(null, 'students'), 403);
  check('a student reads their own record', await request(STUDENT, `students/${STUDENT}`), 200);
  check('a student cannot read another student', await request(STUDENT, `students/${OTHER}`), 403);
  check('a student cannot list students', await request(STUDENT, 'students'), 403);
  check('a student can read lesson metadata', await request(STUDENT, 'lessons/lesson_a'), 200);
  check('paid content is refused before purchase', await request(STUDENT, 'lessonContent/lesson_a'), 403);
  check('a student cannot list paid content', await request(STUDENT, 'lessonContent'), 403);
  check('a student cannot list recharge codes', await request(STUDENT, 'rechargeCodes'), 403);
  check('the admin reads paid content', await request(ADMIN, 'lessonContent/lesson_a'), 200);
  check('the admin lists students', await request(ADMIN, 'students'), 200);

  // ─── writes ───────────────────────────────────────────────────────────
  check('a student cannot write a lesson', await request(STUDENT, 'lessons/lesson_x', { method: 'PATCH', body: { fields: { title: S('x') } } }), 403);
  check('a student cannot make themselves an admin', await request(STUDENT, `admins/${STUDENT}`, { method: 'PATCH', body: { fields: { role: S('admin') } } }), 403);
  check('a student cannot raise their own balance', await commit(STUDENT, [update(`wallets/${STUDENT}`, { balance: N(999) }, ['balance'])]), 403);
  check('a student cannot buy at a price of their choosing', await commit(STUDENT, [
    update(`purchases/${STUDENT}_lesson_b`, { studentId: S(STUDENT), lessonId: S('lesson_b'), amount: N(1) }),
  ]), 403);
  check('a student cannot buy without paying', await commit(STUDENT, [
    update(`purchases/${STUDENT}_lesson_b`, { studentId: S(STUDENT), lessonId: S('lesson_b'), amount: N(40) }),
  ]), 403);
  check('a student cannot buy for another student', await commit(STUDENT, [
    update(`purchases/${OTHER}_lesson_a`, { studentId: S(OTHER), lessonId: S('lesson_a'), amount: N(25) }),
    update(`wallets/${STUDENT}`, { balance: N(25) }, ['balance']),
  ]), 403);
  check('a student buys at the lesson price and pays for it', await commit(STUDENT, [
    update(`wallets/${STUDENT}`, { balance: N(25) }, ['balance']),
    update(`transactions/${STUDENT}_lesson_a`, { studentId: S(STUDENT), lessonId: S('lesson_a'), type: S('purchase'), amount: N(25), balanceAfter: N(25) }),
    update(`purchases/${STUDENT}_lesson_a`, { studentId: S(STUDENT), lessonId: S('lesson_a'), price: N(25), amount: N(25), status: S('completed') }),
  ]), 200);
  check('paid content opens once it is bought', await request(STUDENT, 'lessonContent/lesson_a'), 200);
  check('another lesson stays closed', await request(STUDENT, 'lessonContent/lesson_b'), 403);
  check('a purchase row cannot be written without the purchase', await commit(STUDENT, [
    update(`transactions/${STUDENT}_stray`, { studentId: S(STUDENT), lessonId: S('lesson_b'), type: S('purchase'), amount: N(40), balanceAfter: N(25) }),
  ]), 403);
  check('the admin can write a ledger row directly', await commit(ADMIN, [
    update('transactions/admin_row', { studentId: S(OTHER), type: S('recharge'), amount: N(10) }),
  ]), 200);

  // ─── instant recharge: a code is the only way a student may add value ──
  // This is the flow the student portal runs: claim the code, then credit the
  // wallet with exactly the code's own amount, once.
  await request('owner', 'rechargeCodes/CODE00000002', { method: 'PATCH', body: { fields: { code: S('CODE00000002'), amount: N(30), used: B(false), status: S('unused') } } });
  await request('owner', 'rechargeCodes/CODE00000003', { method: 'PATCH', body: { fields: { code: S('CODE00000003'), amount: N(70), used: B(true), status: S('used'), usedBy: S(OTHER) } } });
  // a partial update, exactly what tx.update() sends from the client
  const claim = (codeId) => commit(STUDENT, [update(`rechargeCodes/${codeId}`,
    { used: B(true), status: S('used'), usedBy: S(STUDENT), usedAt: S('2026-12-24T00:00:00.000Z') },
    ['used', 'status', 'usedBy', 'usedAt'])]);
  // claim + credit + the ledger row the client writes, as one commit
  // the whole client shape: claim, credit and the ledger row, one commit
  const redeem = (balance, code, redeemed, rowAmount) => commit(STUDENT, [
    update(`rechargeCodes/${code}`,
      { used: B(true), status: S('used'), usedBy: S(STUDENT), usedAt: S('2026-12-24T00:00:00.000Z') },
      ['used', 'status', 'usedBy', 'usedAt']),
    update(`wallets/${STUDENT}`,
      { balance: N(balance), lastCode: S(code), redeemedCodes: { arrayValue: { values: redeemed.map((c) => S(c)) } } },
      ['balance', 'lastCode', 'redeemedCodes']),
    update(`transactions/recharge_${code}_${STUDENT}`,
      { type: S('recharge'), amount: N(rowAmount), studentId: S(STUDENT), code: S(code), balanceAfter: N(balance) }),
  ]);
  const credit = (balance, lastCode, redeemed, rowAmount = balance) => commit(STUDENT, [
    update(`wallets/${STUDENT}`,
      { balance: N(balance), lastCode: S(lastCode), redeemedCodes: { arrayValue: { values: redeemed.map((c) => S(c)) } } },
      ['balance', 'lastCode', 'redeemedCodes']),
    update(`transactions/recharge_${lastCode}_${STUDENT}`,
      { type: S('recharge'), amount: N(rowAmount), studentId: S(STUDENT), code: S(lastCode), balanceAfter: N(balance) }),
  ]);

  check('a student cannot credit a wallet before claiming a code', await credit(999, 'CODE00000002', ['CODE00000002'], 30), 403);
  check('a code cannot be claimed with nothing to show for it', await claim('CODE00000002'), 403);
  check('a student redeems a code: claim, credit and row in one commit', await redeem(55, 'CODE00000002', ['CODE00000002'], 30), 200);
  check('the same code cannot be credited twice', await redeem(85, 'CODE00000002', ['CODE00000002', 'CODE00000002'], 30), 403);
  check('a student cannot credit an amount of their choosing', await redeem(999, 'CODE00000002', ['CODE00000002'], 999), 403);
  check('a student cannot credit a code someone else claimed', await redeem(125, 'CODE00000003', ['CODE00000002', 'CODE00000003'], 70), 403);
  check('a student cannot claim a code already used by someone else', await claim('CODE00000003'), 403);

  // ─── recharge as one commit: claim, credit and ledger row together ────
  await request('owner', 'rechargeCodes/CODE00000004', { method: 'PATCH', body: { fields: { code: S('CODE00000004'), amount: N(20), used: B(false), status: S('unused') } } });
  check('a recharge row without the credit is refused', await commit(STUDENT, [
    update(`transactions/recharge_CODE00000004_${STUDENT}`, { type: S('recharge'), amount: N(20), studentId: S(STUDENT), code: S('CODE00000004'), balanceAfter: N(75) }),
    update(`rechargeCodes/CODE00000004`, { used: B(true), status: S('used'), usedBy: S(STUDENT), usedAt: S('2026-12-24T00:00:00.000Z') }, ['used', 'status', 'usedBy', 'usedAt']),
  ]), 403);
  check('a recharge row with a wrong amount is refused', await commit(STUDENT, [
    update(`wallets/${STUDENT}`, { balance: N(999), lastCode: S('CODE00000004'), redeemedCodes: { arrayValue: { values: [S('CODE00000002'), S('CODE00000004')] } } }, ['balance', 'lastCode', 'redeemedCodes']),
    update(`transactions/recharge_CODE00000004_${STUDENT}`, { type: S('recharge'), amount: N(999), studentId: S(STUDENT), code: S('CODE00000004'), balanceAfter: N(999) }),
    update(`rechargeCodes/CODE00000004`, { used: B(true), status: S('used'), usedBy: S(STUDENT), usedAt: S('2026-12-24T00:00:00.000Z') }, ['used', 'status', 'usedBy', 'usedAt']),
  ]), 403);
  check('claim, credit and ledger row land together', await commit(STUDENT, [
    update(`rechargeCodes/CODE00000004`, { used: B(true), status: S('used'), usedBy: S(STUDENT), usedAt: S('2026-12-24T00:00:00.000Z') }, ['used', 'status', 'usedBy', 'usedAt']),
    update(`wallets/${STUDENT}`, { balance: N(75), lastCode: S('CODE00000004'), redeemedCodes: { arrayValue: { values: [S('CODE00000002'), S('CODE00000004')] } } }, ['balance', 'lastCode', 'redeemedCodes']),
    update(`transactions/recharge_CODE00000004_${STUDENT}`, { type: S('recharge'), amount: N(20), studentId: S(STUDENT), code: S('CODE00000004'), balanceAfter: N(75) }),
  ]), 200);
  check('the ledger row is there after the credit', await request(STUDENT, `transactions/recharge_CODE00000004_${STUDENT}`), 200);

  // ─── the other direction, and a second redemption on top of the first ──
  await request('owner', 'rechargeCodes/CODE00000005', { method: 'PATCH', body: { fields: { code: S('CODE00000005'), amount: N(20), used: B(false), status: S('unused') } } });
  check('a credit with no ledger row is refused', await commit(STUDENT, [
    update(`rechargeCodes/CODE00000005`, { used: B(true), status: S('used'), usedBy: S(STUDENT), usedAt: S('2026-12-24T00:00:00.000Z') }, ['used', 'status', 'usedBy', 'usedAt']),
    update(`wallets/${STUDENT}`, { balance: N(95), lastCode: S('CODE00000005'), redeemedCodes: { arrayValue: { values: [S('CODE00000002'), S('CODE00000004'), S('CODE00000005')] } } }, ['balance', 'lastCode', 'redeemedCodes']),
  ]), 403);
  check('a ledger row that misstates the balance is refused', await commit(STUDENT, [
    update(`rechargeCodes/CODE00000005`, { used: B(true), status: S('used'), usedBy: S(STUDENT), usedAt: S('2026-12-24T00:00:00.000Z') }, ['used', 'status', 'usedBy', 'usedAt']),
    update(`wallets/${STUDENT}`, { balance: N(95), lastCode: S('CODE00000005'), redeemedCodes: { arrayValue: { values: [S('CODE00000002'), S('CODE00000004'), S('CODE00000005')] } } }, ['balance', 'lastCode', 'redeemedCodes']),
    update(`transactions/recharge_CODE00000005_${STUDENT}`, { type: S('recharge'), amount: N(20), studentId: S(STUDENT), code: S('CODE00000005'), balanceAfter: N(999) }),
  ]), 403);
  check('a second redemption adds a second row', await commit(STUDENT, [
    update(`rechargeCodes/CODE00000005`, { used: B(true), status: S('used'), usedBy: S(STUDENT), usedAt: S('2026-12-24T00:00:00.000Z') }, ['used', 'status', 'usedBy', 'usedAt']),
    update(`wallets/${STUDENT}`, { balance: N(95), lastCode: S('CODE00000005'), redeemedCodes: { arrayValue: { values: [S('CODE00000002'), S('CODE00000004'), S('CODE00000005')] } } }, ['balance', 'lastCode', 'redeemedCodes']),
    update(`transactions/recharge_CODE00000005_${STUDENT}`, { type: S('recharge'), amount: N(20), studentId: S(STUDENT), code: S('CODE00000005'), balanceAfter: N(95) }),
  ]), 200);
  check('the wallet holds the sum of both codes', Number(await field(STUDENT, `wallets/${STUDENT}`, 'balance')), 95);
  check('a student still cannot list the whole ledger', await request(STUDENT, 'transactions'), 403);

  // ─── exams and grades ─────────────────────────────────────────────────
  await request('owner', 'exams/exam_pub', { method: 'PATCH', body: { fields: { title: S('امتحان'), type: S('comprehensive'), maxScore: N(20), published: B(true) } } });
  await request('owner', 'exams/exam_draft', { method: 'PATCH', body: { fields: { title: S('مسودة'), type: S('comprehensive'), maxScore: N(20), published: B(false) } } });
  await request('owner', `grades/exam_pub_${STUDENT}`, { method: 'PATCH', body: { fields: { examId: S('exam_pub'), studentId: S(STUDENT), score: N(17) } } });
  await request('owner', `grades/exam_pub_${OTHER}`, { method: 'PATCH', body: { fields: { examId: S('exam_pub'), studentId: S(OTHER), score: N(9) } } });
  check('a student reads a published exam', await request(STUDENT, 'exams/exam_pub'), 200);
  check('a student cannot read an unpublished exam', await request(STUDENT, 'exams/exam_draft'), 403);
  check('a student reads their own grade', await request(STUDENT, `grades/exam_pub_${STUDENT}`), 200);
  check('a student cannot read another student\'s grade', await request(STUDENT, `grades/exam_pub_${OTHER}`), 403);
  check('a student cannot write a grade for themselves', await request(STUDENT, `grades/exam_pub_${STUDENT}`, { method: 'PATCH', body: { fields: { score: N(20) } } }), 403);
  check('a student cannot create an exam', await request(STUDENT, 'exams/exam_x', { method: 'PATCH', body: { fields: { title: S('x'), published: B(true) } } }), 403);
  check('the admin writes a grade', await request(ADMIN, `grades/exam_pub_${OTHER}`, { method: 'PATCH', body: { fields: { examId: S('exam_pub'), studentId: S(OTHER), score: N(11) } } }), 200);

  check('the admin writes a lesson', await request(ADMIN, 'lessons/lesson_admin', { method: 'PATCH', body: { fields: { title: S('x'), price: N(0) } } }), 200);
  check('the admin credits a wallet', await request(ADMIN, `wallets/${OTHER}`, { method: 'PATCH', body: { fields: { balance: N(500) } } }), 200);
} finally {
  emulator.kill('SIGKILL');
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} rules checks passed`);
if (failed.length) process.exit(1);
