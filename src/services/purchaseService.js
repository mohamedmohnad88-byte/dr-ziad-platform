import { evaluatePurchase, normalizeMoney } from '../core/domain.js';
import { generateId } from '../core/ids.js';
import { LessonNotFoundError, StudentNotFoundError } from '../core/errors.js';

export class PurchaseService {
  constructor(repository, walletService) {
    this.repository = repository;
    this.wallet = walletService;
  }

  async purchaseLesson(studentId, lessonId) {
    const student = this.repository.getStudent(studentId);
    const lesson = this.repository.getLesson(lessonId);

    if (!student) throw new StudentNotFoundError();
    if (!lesson) throw new LessonNotFoundError();

    const purchases = this.repository.getPurchasesForStudent(studentId);
    const attendance = this.repository.getAttendanceForStudent(studentId);
    const transactions = this.repository.listTransactions().filter((t) => t.studentId === studentId);

    const studentWallet = this.wallet.getWallet(studentId);
    const studentWithWallet = { ...student, wallet: studentWallet };

    const result = evaluatePurchase({
      student: studentWithWallet,
      lesson,
      purchases,
      attendance,
      transactions,
    });

    if (!result.ok) {
      throw new Error('Purchase evaluation failed unexpectedly');
    }

    const price = normalizeMoney(lesson.price);
    const balanceBefore = this.wallet.getBalance(studentId);
    const balanceAfter = price > 0 ? normalizeMoney(balanceBefore - price) : balanceBefore;

    if (price > 0 && balanceAfter < 0) {
      // evaluatePurchase already refused this; the guard stays so a stale balance
      // on screen can never turn into a negative wallet on the server.
      throw new Error('Insufficient balance in wallet');
    }

    const now = new Date().toISOString();
    const transaction = {
      id: generateId('tx'),
      type: 'purchase',
      amount: price,
      studentId: String(studentId),
      lessonId: String(lessonId),
      code: null,
      balanceAfter,
      reference: null,
      createdAt: now,
      notes: `Purchase of lesson: ${lesson.title}`,
    };

    const purchase = {
      // The document id is the entitlement key the security rules check:
      // purchases/{uid}_{lessonId}.
      id: `${String(studentId)}_${String(lessonId)}`,
      studentId: String(studentId),
      lessonId: String(lessonId),
      price,
      amount: price,
      transactionId: transaction.id,
      createdAt: now,
      status: 'completed',
    };

    // One transaction for the wallet, the transaction row and the purchase row.
    await this.repository.commitPurchaseAtomic({
      studentId,
      balanceAfter,
      transaction,
      purchase,
      at: now,
    });

    return {
      purchase,
      transaction,
      balanceBefore,
      balanceAfter,
    };
  }

  getStudentPurchases(studentId) {
    const purchases = this.repository.getPurchasesForStudent(studentId);
    return purchases.map((p) => {
      const lesson = this.repository.getLesson(p.lessonId);
      return {
        ...p,
        lesson,
      };
    });
  }
}
