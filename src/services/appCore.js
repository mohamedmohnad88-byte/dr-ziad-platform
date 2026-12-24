import { doc, getDoc } from 'firebase/firestore';
import { getFirestoreDb, watchAuth, getFirebaseAuth } from '../core/firebase.js';
import { FirestoreStore, GuestStore } from '../core/firestoreStore.js';
import { PlatformRepository } from '../repositories/platformRepository.js';
import { AttendanceService } from './attendanceService.js';
import { LessonAccessService } from './lessonAccessService.js';
import { PurchaseService } from './purchaseService.js';
import { RechargeService } from './rechargeService.js';
import { WalletService } from './walletService.js';
import { AuthService } from './authService.js';

export class AppCore {
  constructor(dataStore, scope = { type: 'guest' }) {
    this.store = dataStore;
    this.scope = scope;
    this.repository = new PlatformRepository(this.store);

    this.wallet = new WalletService(this.repository);
    this.attendance = new AttendanceService(this.repository);
    this.lessonAccess = new LessonAccessService(this.repository);
    this.recharge = new RechargeService(this.repository, this.wallet);
    this.purchase = new PurchaseService(this.repository, this.wallet);
    this.auth = new AuthService(this.repository);
  }

  get repo() {
    return this.repository;
  }

  get isAdmin() {
    return this.scope.type === 'admin';
  }

  // True while the app is still running on the signed-out in-memory store.
  get isGuest() {
    return this.scope.type === 'guest';
  }

  get isStudent() {
    return this.scope.type === 'student';
  }

  get uid() {
    return this.scope.uid || null;
  }
}

// Firebase fires the auth callback once with null before it restores a saved
// session. Waiting on the first callback alone therefore reported "signed out",
// the app booted as a guest with an in-memory store, and anything an admin
// created in that window was written to memory and silently thrown away.
async function waitForAuthUser() {
  const auth = getFirebaseAuth();
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
    return auth.currentUser;
  }
  return new Promise((resolve) => {
    const unsubscribe = watchAuth((user) => {
      if (!user) return; // keep waiting: the saved session may not be restored yet
      unsubscribe();
      resolve(user);
    });
    setTimeout(() => {
      unsubscribe();
      resolve(auth.currentUser);
    }, 4000);
  });
}

async function resolveScope(user) {
  if (!user) return { type: 'guest' };
  const db = getFirestoreDb();
  const adminDoc = await getDoc(doc(db, 'admins', user.uid));
  return adminDoc.exists()
    ? { type: 'admin', uid: user.uid, email: user.email }
    : { type: 'student', uid: user.uid, email: user.email };
}

let appPromise = null;

/**
 * Boots the app for whoever is signed in. Returns an AppCore whose store already
 * holds the data that account is allowed to read.
 */
export function initApp({ force = false } = {}) {
  if (!appPromise || force) {
    appPromise = (async () => {
      const user = await waitForAuthUser();
      const scope = await resolveScope(user);

      if (scope.type === 'guest') {
        return new AppCore(new GuestStore(), scope);
      }

      const store = await new FirestoreStore({ db: getFirestoreDb(), scope }).start();
      return new AppCore(store, scope);
    })().catch((error) => {
      appPromise = null;
      throw error;
    });
  }
  return appPromise;
}

export function resetApp() {
  appPromise = null;
}
