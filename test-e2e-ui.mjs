/**
 * End-to-end UI acceptance test for the Dr. Ziad platform.
 * Uses playwright-core against the system Chrome + Vite dev server.
 *
 * Scenario (from acceptance spec):
 *  1. Create two students (A, B)
 *  2. Create two lessons with different prices
 *  3. Mark A present in lesson 1
 *  4. Mark A absent in lesson 2
 *  5. Verify lesson 1 unlocked free for A
 *  6. Verify lesson 2 locked for A
 *  7. Generate a recharge code
 *  8. Redeem as student A
 *  9. Verify wallet balance
 * 10. Purchase lesson 2
 * 11. Verify wallet deduction
 * 12. Verify lesson 2 permanently unlocked
 * 13. Attempt to redeem same code again
 * 14. Attempt to purchase lesson 2 again
 * 15. Correct attendance (absent -> present) for A in lesson 2
 * 16. Verify purchased access still valid
 * 17. Verify student B cannot access student A's data
 * Plus: admin CRUD ops, responsive checks, console/network error capture.
 */
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL || 'http://localhost:5173';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT = 'e2e-evidence';

const results = [];
let currentStep = 0;

function check(name, ok, detail = '') {
  currentStep += 1;
  const status = ok ? 'PASS' : 'FAIL';
  results.push({ name, ok, detail });
  console.log(`[${status}] ${name}${detail ? ' — ' + detail : ''}`);
}

// ─── Dialog (prompt/confirm) queue handling ─────────────────────────────
class DialogQueue {
  constructor(page) {
    this.queue = [];
    this.pending = null;
    page.on('dialog', async (dialog) => {
      const type = dialog.type();
      let value = this.queue.shift();
      // Wait for a queued answer if none is ready yet (up to 5s)
      let waited = 0;
      while (value === undefined && waited < 5000) {
        await new Promise((r) => setTimeout(r, 50));
        waited += 50;
        value = this.queue.shift();
      }
      if (type === 'confirm') {
        if (value === 'reject') await dialog.reject();
        else await dialog.accept();
        return;
      }
      if (type === 'prompt') {
        await dialog.accept(value ?? '');
        return;
      }
      await dialog.dismiss();
    });
  }

  enqueue(...answers) {
    this.queue.push(...answers);
  }

  get size() {
    return this.queue.length;
  }
}

async function readData(page) {
  return page.evaluate(() => {
    const raw = localStorage.getItem('dr-ziad-demo-data-v1');
    return raw ? JSON.parse(raw) : null;
  });
}

async function clearStorage(page) {
  await page.evaluate(() => {
    localStorage.clear();
  });
}

const main = async () => {
  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu'],
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });

  // Track console errors + failed requests globally per page
  const consoleErrors = [];
  const failedRequests = [];
  const attachMonitors = (page, label) => {
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push({ page: label, text: msg.text().slice(0, 300) });
      }
    });
    page.on('pageerror', (err) => {
      consoleErrors.push({ page: label, text: `PAGEERROR: ${String(err).slice(0, 300)}` });
    });
    page.on('requestfailed', (req) => {
      failedRequests.push({ page: label, url: req.url().slice(0, 120), reason: req.failure()?.errorText });
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        failedRequests.push({ page: label, url: res.url().slice(0, 120), status: res.status() });
      }
    });
  };

  const page = await context.newPage();
  attachMonitors(page, 'admin');
  const dialogs = new DialogQueue(page);

  // ── Admin: create students ─────────────────────────────────────────
  await page.goto(BASE + '/admin.html', { waitUntil: 'networkidle' });
  await clearStorage(page);
  await page.reload({ waitUntil: 'networkidle' });

  dialogs.enqueue('Ahmed (A)', '01000000001');
  await page.click('#add-student-btn');
  await page.waitForTimeout(200);
  dialogs.enqueue('Sara (B)', '01000000002');
  await page.click('#add-student-btn');
  await page.waitForTimeout(200);

  let data = await readData(page);
  const students = data.students;
  check('Admin: create two students', students.length === 2, `count=${students.length}`);
  const studentA = students.find((s) => s.name.startsWith('Ahmed'));
  const studentB = students.find((s) => s.name.startsWith('Sara'));
  check('Admin: students have codes + pins', Boolean(studentA?.code && studentA?.pin && studentB?.code && studentB?.pin));

  // ── Admin: create two lessons with different prices ────────────────
  dialogs.enqueue('Lesson 1 - Cells', 'Cell biology basics', '50', '', '');
  await page.click('#add-lesson-btn');
  await page.waitForTimeout(200);
  dialogs.enqueue('Lesson 2 - Genetics', 'Genetics intro', '100', '', '');
  await page.click('#add-lesson-btn');
  await page.waitForTimeout(200);

  data = await readData(page);
  const lesson1 = data.lessons.find((l) => l.title.includes('Cells'));
  const lesson2 = data.lessons.find((l) => l.title.includes('Genetics'));
  check(
    'Admin: create two lessons (50 & 100)',
    Boolean(lesson1 && lesson2 && lesson1.price === 50 && lesson2.price === 100),
    `l1=${lesson1?.price} l2=${lesson2?.price}`
  );

  // ── Admin: attendance — A present in L1, absent in L2 ──────────────
  await page.selectOption('#attendance-lesson-select', lesson1.id);
  await page.waitForTimeout(150);
  {
    const row = page.locator('.student-row', { has: page.locator(`[data-action="mark-present"][data-id="${studentA.id}"]`) });
    await row.locator('[data-action="mark-present"]').click();
    await page.waitForTimeout(150);
  }
  await page.selectOption('#attendance-lesson-select', lesson2.id);
  await page.waitForTimeout(150);
  {
    const row = page.locator('.student-row', { has: page.locator(`[data-action="mark-absent"][data-id="${studentA.id}"]`) });
    await row.locator('[data-action="mark-absent"]').click();
    await page.waitForTimeout(150);
  }

  data = await readData(page);
  const attA = data.attendance.filter((a) => a.studentId === studentA.id);
  check(
    'Admin: mark A present in L1, absent in L2',
    attA.find((a) => a.lessonId === lesson1.id)?.status === 'present' &&
      attA.find((a) => a.lessonId === lesson2.id)?.status === 'absent',
    `records=${attA.length}`
  );

  // ── Admin: generate a recharge code (200 EGP) ───────────────────────
  await page.fill('#recharge-amount', '200');
  await page.fill('#recharge-count', '1');
  await page.click('#generate-recharge-btn');
  await page.waitForTimeout(200);

  data = await readData(page);
  const code = data.rechargeCodes[0];
  check('Recharge: code generated (200 EGP, unused)', Boolean(code && code.amount === 200 && code.status === 'unused'), code?.code);

  // ── Student A: login ────────────────────────────────────────────────
  await page.goto(BASE + '/student.html', { waitUntil: 'networkidle' });
  dialogs.enqueue('accept');
  if (await page.locator('#login-overlay:not([hidden])').count()) {
    await page.fill('#student-code', studentA.code);
    await page.fill('#student-pin', studentA.pin);
    await page.click('#login-form button[type="submit"]');
    await page.waitForTimeout(300);
  }
  check('Student A: login with admin-assigned code+PIN', await page.locator('#student-app:not([hidden])').count() === 1);

  // ── Student A: verify lesson access states ─────────────────────────
  const cardTexts = async () => (await page.locator('#lessons-list .lesson-card').allInnerText()).join('|');
  const all1 = await cardTexts();
  check(
    'A: Lesson 1 unlocked free (via attendance)',
    all1.includes('متاح (حضور)') && all1.includes('شاهد الآن'),
    'lesson grid shows attendance-unlocked badge'
  );

  // Filter: purchased view should include L1 (attendance) — and L2 locked
  const l2Locked = (await cardTexts()).includes('مغلق');
  check('A: Lesson 2 locked', l2Locked);

  // Verify via locked filter
  await page.click('.tab-btn[data-filter="locked"]');
  await page.waitForTimeout(150);
  const lockedCards = await page.locator('#lessons-list .lesson-card').allInnerText();
  check(
    'A: locked filter shows only L2',
    lockedCards.length === 1 && lockedCards[0].includes('Genetics'),
    `cards=${lockedCards.length}`
  );
  await page.click('.tab-btn[data-filter="all"]');

  // ── Student A: wallet = 0, redeem code → 200 ──────────────────────
  check('A: initial wallet balance 0', (await page.locator('#balance-amount').innerText()) === '0.00');

  await page.click('#show-recharge');
  await page.fill('#recharge-code', code.code);
  await page.click('#recharge-btn');
  await page.waitForTimeout(200);
  check('A: redeem code → balance 200.00', (await page.locator('#balance-amount').innerText()) === '200.00');

  // ── Student A: purchase lesson 2 (100 EGP) ────────────────────────
  dialogs.enqueue('accept');
  {
    await page.click('.tab-btn[data-filter="locked"]');
    await page.waitForTimeout(100);
    await page.click('#lessons-list .btn-buy');
    await page.waitForTimeout(300);
  }
  check('A: balance after purchase = 100.00', (await page.locator('#balance-amount').innerText()) === '100.00');

  data = await readData(page);
  const purchaseA = data.purchases.find((p) => p.studentId === studentA.id && p.lessonId === lesson2.id);
  check('A: purchase recorded permanently', Boolean(purchaseA), `tx=${data.transactions.length}`);

  await page.click('.tab-btn[data-filter="all"]');
  await page.waitForTimeout(150);
  const afterPurchase = await cardTexts();
  check('A: lesson 2 now unlocked (purchased)', afterPurchase.includes('تم الشراء') && !afterPurchase.includes('مغلق'));

  // ── A: attempt to redeem same code again ──────────────────────────
  await page.fill('#recharge-code', code.code);
  await page.click('#recharge-btn');
  await page.waitForTimeout(200);
  const rechargeMsg = await page.locator('#recharge-message').innerText();
  check('A: duplicate redemption blocked', rechargeMsg.length > 0 && !rechargeMsg.includes('تم الشحن بنجاح'), rechargeMsg.slice(0, 60));
  check('A: balance unchanged after blocked redeem', (await page.locator('#balance-amount').innerText()) === '100.00');

  // ── A: attempt to purchase lesson 2 again ─────────────────────────
  dialogs.enqueue('accept');
  {
    // Find a card for Genetics and look for a buy button; if it shows "شاهد الآن" there is no buy button → blocked by UI
    const geneticsCard = page.locator('#lessons-list .lesson-card', { hasText: 'Genetics' }).first();
    const buyBtnCount = await geneticsCard.locator('.btn-buy').count();
    check('A: duplicate purchase blocked (no buy button / error)', buyBtnCount === 0, `buyBtns=${buyBtnCount}`);
  }

  // ── Admin: correct attendance A: L2 absent → present ──────────────
  await page.goto(BASE + '/admin.html', { waitUntil: 'networkidle' });
  await page.selectOption('#attendance-lesson-select', lesson2.id);
  await page.waitForTimeout(150);
  {
    const row = page.locator('.student-row', { has: page.locator(`[data-action="mark-present"][data-id="${studentA.id}"]`) });
    await row.locator('[data-action="mark-present"]').click();
    await page.waitForTimeout(150);
  }
  data = await readData(page);
  const attL2 = data.attendance.find((a) => a.studentId === studentA.id && a.lessonId === lesson2.id);
  check('Admin: attendance correction (L2 now present)', attL2.status === 'present');

  // ── Student A again: purchased access remains valid ───────────────
  await page.goto(BASE + '/student.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(300);
  if (await page.locator('#student-app:not([hidden])').count() === 0) {
    // session may have persisted — if not, log in again
    await page.fill('#student-code', studentA.code);
    await page.fill('#student-pin', studentA.pin);
    await page.click('#login-form button[type="submit"]');
    await page.waitForTimeout(300);
  }
  const geneticsCardNow = page.locator('#lessons-list .lesson-card', { hasText: 'Genetics' }).first();
  const hasView = (await geneticsCardNow.locator('.btn-view').count()) === 1;
  check('A: after correction, L2 still accessible', hasView);
  await page.screenshot({ path: `${OUT}/a-after-correction.png`, fullPage: false });

  // Open lesson modal (video/resources)
  await geneticsCardNow.locator('.btn-view').click();
  await page.waitForTimeout(400);
  check('A: lesson modal opens', await page.locator('#lesson-modal:not([hidden])').count() === 1);
  await page.screenshot({ path: `${OUT}/a-lesson-modal.png` });
  await page.click('.close-modal');
  await page.waitForTimeout(200);

  // ── Student B isolation ────────────────────────────────────────────
  await page.evaluate(() => localStorage.removeItem('dr-ziad-session'));
  await page.reload({ waitUntil: 'networkidle' });
  await page.fill('#student-code', studentB.code);
  await page.fill('#student-pin', studentB.pin);
  await page.click('#login-form button[type="submit"]');
  await page.waitForTimeout(300);

  const bBalance = (await page.locator('#balance-amount').innerText());
  check('B: isolated wallet (0.00, not A\'s 100)', bBalance === '0.00', `B balance=${bBalance}`);

  const bCards = await cardTexts();
  check('B: L2 still locked for B (no A purchase leak)', bCards.includes('مغلق') && !bCards.includes('تم الشراء'), `cards=${(await page.locator('#lessons-list .lesson-card').count())}`);

  // B attempts to redeem A's used code → blocked
  await page.click('#show-recharge');
  await page.fill('#recharge-code', code.code);
  await page.click('#recharge-btn');
  await page.waitForTimeout(200);
  const bMsg = await page.locator('#recharge-message').innerText();
  check('B: cannot redeem A\'s used code', bMsg.length > 0 && !bMsg.includes('تم الشحن بنجاح'), bMsg.slice(0, 60));

  // B cannot open A's lesson via direct action: try buying L2 with balance 0
  dialogs.enqueue('accept');
  {
    const bGenetics = page.locator('#lessons-list .lesson-card', { hasText: 'Genetics' }).first();
    const bBuy = bGenetics.locator('.btn-buy');
    if (await bBuy.count()) {
      await bBuy.click();
      await page.waitForTimeout(300);
    }
    check('B: purchase with 0 balance blocked (balance still 0.00)', (await page.locator('#balance-amount').innerText()) === '0.00');
  }
  await page.screenshot({ path: `${OUT}/b-isolated-view.png` });

  // ── Admin CRUD operations ─────────────────────────────────────────
  await page.goto(BASE + '/admin.html', { waitUntil: 'networkidle' });
  dialogs.enqueue('accept');

  // Edit student A name
  dialogs.enqueue('Ahmed Updated', '01000000001', '');
  {
    const editBtn = page.locator(`[data-action="edit-student"][data-id="${studentA.id}"]`);
    await editBtn.click();
    await page.waitForTimeout(200);
  }
  data = await readData(page);
  check('Admin: edit student persists', data.students.find((s) => s.id === studentA.id)?.name === 'Ahmed Updated');

  // Create + delete announcement
  dialogs.enqueue('Exam notice', 'Final exam next week', 'accept');
  await page.click('#add-announcement-btn');
  await page.waitForTimeout(200);
  data = await readData(page);
  const ann = data.announcements[0];
  check('Admin: create announcement', Boolean(ann && ann.title === 'Exam notice'));
  dialogs.enqueue('accept');
  await page.click(`[data-action="delete-announcement"][data-id="${ann.id}"]`);
  await page.waitForTimeout(200);
  data = await readData(page);
  check('Admin: delete announcement', data.announcements.length === 0);

  // Toggle student B inactive (login must then fail)
  dialogs.enqueue('accept');
  {
    await page.locator(`[data-action="toggle-student"][data-id="${studentB.id}"]`).click();
    await page.waitForTimeout(150);
  }
  data = await readData(page);
  check('Admin: toggle student B inactive', data.students.find((s) => s.id === studentB.id)?.status === 'inactive');

  await page.goto(BASE + '/student.html', { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.removeItem('dr-ziad-session'));
  await page.reload({ waitUntil: 'networkidle' });
  await page.fill('#student-code', studentB.code);
  await page.fill('#student-pin', studentB.pin);
  await page.click('#login-form button[type="submit"]');
  await page.waitForTimeout(300);
  check(
    'Inactive student B cannot log in',
    await page.locator('#login-overlay:not([hidden])').count() === 1 && (await page.locator('#login-error').innerText()).length > 0,
    'login error shown'
  );

  // Delete a lesson (with confirm)
  await page.goto(BASE + '/admin.html', { waitUntil: 'networkidle' });
  dialogs.enqueue('accept');
  await page.click(`[data-action="delete-lesson"][data-id="${lesson1.id}"]`);
  await page.waitForTimeout(200);
  data = await readData(page);
  check('Admin: delete lesson cascades cleanup', !data.lessons.find((l) => l.id === lesson1.id));
  data = await readData(page);
  check(
    'Admin: lesson deletion removed its attendance/purchases',
    !data.attendance.find((a) => a.lessonId === lesson1.id) && !data.purchases.find((p) => p.lessonId === lesson1.id)
  );

  // ── Responsive / overflow checks ──────────────────────────────────
  const widths = [320, 375, 390, 768, 1024, 1440];
  for (const w of widths) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.goto(BASE + '/admin.html', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    const adminOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    const adminBad = adminOverflow ? `admin overflow at ${w}px (scrollW=${await page.evaluate(() => document.documentElement.scrollWidth)})` : '';

    await page.goto(BASE + '/student.html', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    const studentOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    const studentBad = studentOverflow ? `student overflow at ${w}px` : '';

    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    const homeOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    const homeBad = homeOverflow ? `home overflow at ${w}px` : '';

    check(`No horizontal overflow @ ${w}px`, !adminOverflow && !studentOverflow && !homeOverflow, [adminBad, studentBad, homeBad].filter(Boolean).join(', '));
    if (w === 390) {
      await page.screenshot({ path: `${OUT}/mobile-390-admin.png` });
      await page.goto(BASE + '/student.html', { waitUntil: 'networkidle' });
      await page.waitForTimeout(250);
      await page.screenshot({ path: `${OUT}/mobile-390-student.png` });
    }
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/home-desktop.png` });
  await page.goto(BASE + '/admin.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/admin-desktop.png` });

  // ── Console / network error audit ─────────────────────────────────
  const realConsoleErrors = consoleErrors.filter((e) => !e.text.includes('favicon') && !e.text.includes('404'));
  check('No console errors on any page', realConsoleErrors.length === 0, realConsoleErrors.slice(0, 3).map((e) => e.text.slice(0, 80)).join(' | '));
  const realFailed = failedRequests.filter((f) => !f.url.includes('fonts.googleapis') && !f.url.includes('fonts.gstatic'));
  check('No failed network requests (non-font)', realFailed.length === 0, realFailed.slice(0, 3).map((f) => `${f.url} ${f.status || f.reason}`).join(' | '));

  await browser.close();

  const passed = results.filter((r) => r.ok).length;
  console.log(`\n=== E2E RESULTS: ${passed}/${results.length} passed ===`);
  for (const r of results.filter((x) => !x.ok)) {
    console.log(`FAILED: ${r.name} — ${r.detail}`);
  }
  process.exitCode = results.every((r) => r.ok) ? 0 : 1;
};

main().catch((err) => {
  console.error('E2E RUNNER ERROR:', err);
  process.exitCode = 1;
});
