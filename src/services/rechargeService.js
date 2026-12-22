import {
  CodeAlreadyRedeemedError,
  CodeExpiredError,
  CodeNotFoundError,
  InsufficientBalanceError,
} from '../core/errors.js';
import { normalizeMoney } from '../core/domain.js';

export class RechargeService {
  constructor(repository, walletService) {
    this.repository = repository;
    this.wallet = walletService;
  }

  generateCodes({ amount, count = 1, expiresAt = null }) {
    const safeAmount = Number(amount);
    if (!Number.isFinite(safeAmount) || safeAmount <= 0) {
      throw new CodeNotFoundError('المبلغ يجب أن يكون رقمياً أكبر من صفر');
    }

    const codes = this.repository.createRechargeCodes({
      amount: normalizeMoney(safeAmount),
      count: Math.max(1, Number(count) || 1),
      expiresAt,
    });

    return codes;
  }

  listCodes() {
    return this.repository.listRechargeCodes();
  }

  getCode(code) {
    return this.repository.getRechargeCode(code);
  }

  redeemCode(student, codeInput) {
    const code = this.repository.getRechargeCode(codeInput);
    if (!code) {
      throw new CodeNotFoundError();
    }

    if (code.status === 'used') {
      const alreadyByThisStudent =
        String(code.usedBy) === String(student.id) &&
        this.repository
          .listTransactions()
          .some((t) => t.type === 'recharge' && t.code === code.code && String(t.studentId) === String(student.id));
      if (alreadyByThisStudent) {
        throw new CodeAlreadyRedeemedError('This code has already been redeemed for this student.');
      }
      throw new CodeAlreadyRedeemedError();
    }

    if (code.status === 'expired' || (code.expiresAt && new Date(code.expiresAt) < new Date())) {
      throw new CodeExpiredError();
    }

    const amount = normalizeMoney(code.amount);
    const balanceBefore = this.wallet.getBalance(student.id);
    const balanceAfter = this.wallet.creditWallet(student.id, amount);

    this.repository.markRechargeCodeUsed(code.code, student.id);

    const transaction = this.repository.createTransaction({
      type: 'recharge',
      amount,
      studentId: student.id,
      code: code.code,
      balanceAfter,
      reference: code.code,
      notes: 'Recharge code redemption',
    });

    return {
      transaction,
      code: { ...code, status: 'used' },
      balanceBefore,
      balanceAfter,
    };
  }

  getRedemptionHistory(codeInput = null) {
    let codes = this.repository.listRechargeCodes();
    if (codeInput) {
      codes = codes.filter((c) => c.code === String(codeInput).trim().toUpperCase());
    }
    const redeemed = codes.filter((c) => c.status === 'used');
    return redeemed.map((c) => {
      const student = this.repository.getStudent(c.usedBy);
      return {
        ...c,
        studentName: student?.name || 'طالب محذوف',
      };
    });
  }
}
