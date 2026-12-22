import { createBrowserDataStore } from '../core/dataStore.js';
import { PlatformRepository } from '../repositories/platformRepository.js';
import { AttendanceService } from './attendanceService.js';
import { LessonAccessService } from './lessonAccessService.js';
import { PurchaseService } from './purchaseService.js';
import { RechargeService } from './rechargeService.js';
import { WalletService } from './walletService.js';
import { AuthService } from './authService.js';

export class AppCore {
  constructor(dataStore = null) {
    this.store = dataStore || createBrowserDataStore();
    this.repository = new PlatformRepository(this.store);

    this.wallet = new WalletService(this.repository);
    this.attendance = new AttendanceService(this.repository);
    this.lessonAccess = new LessonAccessService(this.repository);
    this.recharge = new RechargeService(this.repository, this.wallet);
    this.purchase = new PurchaseService(this.repository, this.wallet);
    this.auth = new AuthService(this.repository);
  }

  // Helper for direct repository access if needed
  get repo() {
    return this.repository;
  }
}

let appInstance = null;

export function getApp() {
  if (!appInstance) {
    appInstance = new AppCore();
  }
  return appInstance;
}

export function resetApp() {
  const app = getApp();
  app.store.reset();
  return app;
}
