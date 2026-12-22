import { evaluatePurchase, normalizeMoney } from '../core/domain.js';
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
    let balanceAfter = balanceBefore;

    if (price > 0) {
      const debitResult = this.wallet.debitWallet(studentId, price);
      if (debitResult === false) {
        // This shouldn't happen if evaluatePurchase passed, but we double-check.
        throw new Error('Insufficient balance in wallet');
      }
      balanceAfter = debitResult;
    }

    const transaction = this.repository.createTransaction({
      type: 'purchase',
      amount: price,
      studentId: studentId,
      lessonId: lessonId,
      balanceAfter,
      notes: `Purchase of lesson: ${lesson.title}`,
    });

    const purchase = this.repository.createPurchase({
      studentId,
      lessonId,
      price,
      transactionId: transaction.id,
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
