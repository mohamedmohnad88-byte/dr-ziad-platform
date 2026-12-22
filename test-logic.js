import { createMemoryRepository } from './src/repositories/platformRepository.js';
import { PurchaseService } from './src/services/purchaseService.js';
import { WalletService } from './src/services/walletService.js';
import { AttendanceService } from './src/services/attendanceService.js';
import { RechargeService } from './src/services/rechargeService.js';
import { 
  DuplicatePurchaseError, 
  InsufficientBalanceError, 
  CodeAlreadyRedeemedError,
  CodeNotFoundError
} from './src/core/errors.js';

async function runTests() {
  console.log('🧪 Starting Business Logic Tests...\n');
  const repo = createMemoryRepository();
  const wallet = new WalletService(repo);
  const purchase = new PurchaseService(repo, wallet);
  const attendance = new AttendanceService(repo);
  const recharge = new RechargeService(repo, wallet);

  const results = { passed: 0, failed: 0 };

  const assert = (condition, message) => {
    if (condition) {
      console.log(`✅ PASS: ${message}`);
      results.passed++;
    } else {
      console.error(`❌ FAIL: ${message}`);
      results.failed++;
    }
  };

  try {
    // 1. Setup Student and Lessons
    const student = repo.createStudent({ name: 'Test Student' });
    const freeLesson = repo.createLesson({ title: 'Free Lesson', price: 0 });
    const paidLesson = repo.createLesson({ title: 'Paid Lesson', price: 50 });

    // 2. Test: Free lesson access
    const freePurchase = await purchase.purchaseLesson(student.id, freeLesson.id);
    assert(freePurchase.purchase.price === 0, 'Free lesson purchase should cost 0');
    assert(wallet.getBalance(student.id) === 0, 'Wallet balance should stay 0 after free purchase');

    // 3. Test: Insufficient balance
    try {
      await purchase.purchaseLesson(student.id, paidLesson.id);
      assert(false, 'Paid lesson purchase should fail with insufficient balance');
    } catch (e) {
      assert(e instanceof InsufficientBalanceError, 'Caught InsufficientBalanceError');
    }

    // 4. Test: Recharge Code
    const [code] = recharge.generateCodes({ amount: 100, count: 1 });
    const redemption = recharge.redeemCode(student, code.code);
    assert(redemption.balanceAfter === 100, 'Balance after 100 recharge should be 100');
    assert(wallet.getBalance(student.id) === 100, 'Wallet balance verified');

    // 5. Test: Duplicate Recharge
    try {
      recharge.redeemCode(student, code.code);
      assert(false, 'Duplicate redemption should fail');
    } catch (e) {
      assert(e instanceof CodeAlreadyRedeemedError, 'Caught CodeAlreadyRedeemedError');
    }

    // 6. Test: Paid Purchase
    const paidPurchase = await purchase.purchaseLesson(student.id, paidLesson.id);
    assert(paidPurchase.balanceAfter === 50, 'Balance after 50 purchase should be 50');
    assert(wallet.getBalance(student.id) === 50, 'Wallet balance updated');

    // 7. Test: Duplicate Purchase
    try {
      await purchase.purchaseLesson(student.id, paidLesson.id);
      assert(false, 'Duplicate purchase should fail');
    } catch (e) {
      assert(e instanceof DuplicatePurchaseError, 'Caught DuplicatePurchaseError');
    }

    // 8. Test: Attendance Free Access
    const lessonForAttendance = repo.createLesson({ title: 'Attendance Lesson', price: 100 });
    attendance.markAttendance(student.id, lessonForAttendance.id, 'present');
    
    // Attempting to purchase a lesson where student is present should be blocked (it's already unlocked)
    try {
      await purchase.purchaseLesson(student.id, lessonForAttendance.id);
      assert(false, 'Purchase should be blocked if student attended (already free)');
    } catch (e) {
      assert(e instanceof DuplicatePurchaseError, 'Caught DuplicatePurchaseError for attendance-unlocked lesson');
    }

    // 9. Test: Wallet deduction precision
    const cheapLesson = repo.createLesson({ title: 'Cheap Lesson', price: 10.55 });
    await purchase.purchaseLesson(student.id, cheapLesson.id);
    assert(wallet.getBalance(student.id) === 39.45, 'Wallet balance math is correct (50 - 10.55 = 39.45)');

    console.log(`\n✨ Tests Finished. Passed: ${results.passed}, Failed: ${results.failed}`);
    if (results.failed > 0) process.exit(1);
  } catch (err) {
    console.error('💥 Test Suite Error:', err);
    process.exit(1);
  }
}

runTests();
