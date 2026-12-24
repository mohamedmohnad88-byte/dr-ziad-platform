import { normalizeMoney } from '../core/domain.js';

export class WalletService {
  constructor(repository) {
    this.repository = repository;
  }

  getBalance(studentId) {
    const wallet = this.repository.getWallet(studentId);
    return normalizeMoney(wallet.balance);
  }

  creditWallet(studentId, amount) {
    const balance = this.getBalance(studentId);
    const next = normalizeMoney(balance + amount);
    this.repository.setWalletBalance(studentId, next);
    return next;
  }

  debitWallet(studentId, amount) {
    const balance = this.getBalance(studentId);
    if (balance < amount) {
      return false;
    }
    const next = normalizeMoney(balance - amount);
    this.repository.setWalletBalance(studentId, next);
    return next;
  }

  getWallet(studentId) {
    return this.repository.getWallet(studentId);
  }

  // Zeroing is a balance change only: the redeemed-code ledger on the wallet is
  // kept, otherwise a code already spent could be credited again.
  zeroWallet(studentId) {
    return this.repository.setWalletBalance(studentId, 0);
  }

  getStudentTransactions(studentId) {
    return this.repository
      .listTransactions()
      .filter((t) => String(t.studentId) === String(studentId))
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }
}
