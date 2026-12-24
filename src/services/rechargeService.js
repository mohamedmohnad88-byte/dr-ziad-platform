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

  // Students no longer credit their own wallet: a client that could raise a balance
  // would be a money hole. They file a request and the admin approves it.
  requestRecharge(student, codeInput) {
    const code = this.repository.getRechargeCode(codeInput);

    if (!code) throw new CodeNotFoundError();
    if (code.status === 'used') throw new CodeAlreadyRedeemedError();
    if (code.status === 'expired' || (code.expiresAt && new Date(code.expiresAt) < new Date())) {
      throw new CodeExpiredError();
    }

    const alreadyPending = this.repository
      .getPendingRecharges()
      .some((r) => String(r.studentId) === String(student.id) && r.code === code.code);

    if (alreadyPending) {
      throw new Error('الطلب ده مستني موافقة الإدارة بالفعل.');
    }

    return this.repository.createRechargeRequest({
      studentId: student.id,
      code: code.code,
      amount: code.amount,
    });
  }

  approveRecharge(requestId, decidedBy = 'admin') {
    const request = this.repository.listRecharges().find((r) => String(r.id) === String(requestId));
    if (!request || request.status !== 'pending') {
      throw new Error('الطلب مش موجود أو تمت معالجته.');
    }

    const code = this.repository.getRechargeCode(request.code);
    if (!code) throw new CodeNotFoundError();
    if (code.status === 'used') throw new CodeAlreadyRedeemedError();

    const amount = normalizeMoney(code.amount);
    const balanceBefore = this.wallet.getBalance(request.studentId);
    const balanceAfter = this.wallet.creditWallet(request.studentId, amount);

    this.repository.markRechargeCodeUsed(code.code, request.studentId);

    const transaction = this.repository.createTransaction({
      type: 'recharge',
      amount,
      studentId: request.studentId,
      code: code.code,
      balanceAfter,
      reference: code.code,
      notes: 'Recharge code approved by admin',
    });

    this.repository.updateRechargeRequest(requestId, { status: 'approved', decidedBy });

    return { transaction, balanceBefore, balanceAfter };
  }

  rejectRecharge(requestId, decidedBy = 'admin') {
    const request = this.repository.listRecharges().find((r) => String(r.id) === String(requestId));
    if (!request || request.status !== 'pending') {
      throw new Error('الطلب مش موجود أو تمت معالجته.');
    }
    return this.repository.updateRechargeRequest(requestId, { status: 'rejected', decidedBy });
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
