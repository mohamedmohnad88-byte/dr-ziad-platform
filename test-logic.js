// Domain tests for the money path: purchases, recharges and attendance-based
// access, run against the in-memory repository. No network, no Firebase.
//
//   node test-logic.js
import { createMemoryRepository } from './src/repositories/platformRepository.js';
import { generateReadablePassword } from './src/core/ids.js';
import { PurchaseService } from './src/services/purchaseService.js';
import { WalletService } from './src/services/walletService.js';
import { AttendanceService } from './src/services/attendanceService.js';
import { RechargeService } from './src/services/rechargeService.js';
import {
  DuplicatePurchaseError,
  InsufficientBalanceError,
  CodeAlreadyRedeemedError,
  CodeNotFoundError,
} from './src/core/errors.js';

async function runTests() {
  console.log('Business logic tests\n');
  const repo = createMemoryRepository();
  const wallet = new WalletService(repo);
  const purchase = new PurchaseService(repo, wallet);
  const attendance = new AttendanceService(repo);
  const recharge = new RechargeService(repo, wallet);

  const results = { passed: 0, failed: 0 };
  const assert = (condition, message) => {
    if (condition) {
      console.log(`PASS  ${message}`);
      results.passed += 1;
    } else {
      console.error(`FAIL  ${message}`);
      results.failed += 1;
    }
  };
  const expectError = async (fn, type, message) => {
    try {
      await fn();
      assert(false, message + ' (nothing was thrown)');
    } catch (error) {
      assert(error instanceof type, message + ` (${error?.code || error?.message})`);
    }
  };

  try {
    const student = repo.createStudent({ name: 'طالب اختبار', code: 'TEST-0001', guardianPhone: '01000000000' });
    const freeLesson = repo.createLesson({ title: 'Free Lesson', price: 0 });
    const paidLesson = repo.createLesson({ title: 'Paid Lesson', price: 50 });

    // Free lesson: no wallet movement, a purchase row for the record.
    const freePurchase = await purchase.purchaseLesson(student.id, freeLesson.id);
    assert(freePurchase.purchase.price === 0, 'free lesson purchase costs 0');
    assert(wallet.getBalance(student.id) === 0, 'wallet stays 0 after a free purchase');

    // A paid lesson with an empty wallet is refused before anything is written.
    await expectError(
      () => purchase.purchaseLesson(student.id, paidLesson.id),
      InsufficientBalanceError,
      'paid purchase with an empty wallet is refused',
    );
    assert(repo.listPurchases().length === 1, 'a refused purchase writes no purchase row');
    assert(repo.listTransactions().length === 1, 'a refused purchase writes no transaction row');

    // A recharge code: student files the request, the admin approves it.
    const [code] = recharge.generateCodes({ amount: 100, count: 1 });
    const request = recharge.requestRecharge(student, code.code);
    assert(request && request.id, 'a recharge request comes back with its own id');
    const approved = recharge.approveRecharge(request.id, 'test-admin');
    assert(approved.balanceAfter === 100, 'approved recharge credits 100');
    assert(wallet.getBalance(student.id) === 100, 'wallet holds 100 after the approval');
    assert(repo.getRechargeCode(code.code).status === 'used', 'the code is marked used');
    await expectError(
      () => recharge.requestRecharge(student, code.code),
      CodeAlreadyRedeemedError,
      'a used code cannot be requested again',
    );
    await expectError(
      () => recharge.approveRecharge(request.id, 'test-admin'),
      Error,
      'the same request cannot be approved twice',
    );
    assert(wallet.getBalance(student.id) === 100, 'the refused second approval credits nothing');

    // Paid purchase, duplicate purchase, attendance access, exact money math.
    const paidPurchase = await purchase.purchaseLesson(student.id, paidLesson.id);
    assert(paidPurchase.balanceAfter === 50, 'balance after a 50 purchase is 50');
    assert(wallet.getBalance(student.id) === 50, 'wallet holds 50');
    await expectError(
      () => purchase.purchaseLesson(student.id, paidLesson.id),
      DuplicatePurchaseError,
      'buying the same lesson twice is refused',
    );

    const attended = repo.createLesson({ title: 'Attendance Lesson', price: 100 });
    attendance.markAttendance(student.id, attended.id, 'present');
    await expectError(
      () => purchase.purchaseLesson(student.id, attended.id),
      DuplicatePurchaseError,
      'a lesson already unlocked by attendance cannot be bought',
    );

    const cheapLesson = repo.createLesson({ title: 'Cheap Lesson', price: 10.55 });
    await purchase.purchaseLesson(student.id, cheapLesson.id);
    assert(
      Math.abs(wallet.getBalance(student.id) - 39.45) < 0.001,
      'money math stays exact (50 - 10.55 = 39.45)',
    );

    // The phone number is contact data now: the password is generated, readable
    // and never derived from it.
    const password = generateReadablePassword();
    assert(/^([bdfgklmnrstz][aeiou]-){3}[0-9]{3}$/.test(password), `generated password is three syllables and three digits (${password})`);
    assert(!/^[0-9]+$/.test(password), 'the generated password is never a phone number');
    const withPhone = repo.createStudent({ name: 'طالب تليفون', code: 'TEST-0002', guardianPhone: '01000000000' });
    assert(withPhone.guardianPhone === '01000000000', 'the guardian phone is stored as contact data');
    assert(withPhone.password === undefined, 'no password is stored on the student record');

    await expectError(
      async () => {
        const unknown = recharge.getCode('NOSUCHCODE00');
        if (!unknown) throw new CodeNotFoundError();
      },
      CodeNotFoundError,
      'an unknown code is not found',
    );
  } catch (error) {
    console.error('Test suite stopped:', error);
    results.failed += 1;
  }

  console.log(`\nPassed: ${results.passed}, Failed: ${results.failed}`);
  if (results.failed > 0) process.exit(1);
}

runTests();
