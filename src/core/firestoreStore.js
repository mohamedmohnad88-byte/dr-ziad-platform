import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  deleteDoc,
  where,
  writeBatch,
} from 'firebase/firestore';

// Collections whose documents are stored one-per-document in Firestore.
const DOC_COLLECTIONS = [
  'students',
  'lessons',
  'attendance',
  'purchases',
  'transactions',
  'resources',
  'announcements',
  'exams',
  'recharges',
];

// Collections that only an admin loads.
const ADMIN_ONLY_COLLECTIONS = ['exams'];

function emptyData() {
  return {
    students: [],
    lessons: [],
    attendance: [],
    wallets: {},
    rechargeCodes: [],
    transactions: [],
    purchases: [],
    resources: [],
    announcements: [],
    exams: [],
    recharges: [],
    settings: {
      platform: {
        name: 'منصة د. زياد محمود',
        teacher: { name: 'د. زياد محمود', title: 'محاضر الأحياء' },
        contact: { email: '', phone: '', location: '' },
      },
      language: 'ar',
    },
    counters: {
      student: 1,
      lesson: 1,
      attendance: 1,
      rechargeCode: 1,
      transaction: 1,
      purchase: 1,
      resource: 1,
      announcement: 1,
      exam: 1,
    },
  };
}

// Phone → [{ studentId, name, code }]. This is the only thing a signed-out
// visitor may read: holding the guardian phone is the password, so the phone
// itself authorizes the lookup and nothing else is exposed.
export function buildPhoneLookup(students = []) {
  const map = new Map();
  const add = (phone, entry) => {
    const key = String(phone ?? '').replace(/[^\d]/g, '');
    if (!key) return;
    const entries = map.get(key) || [];
    if (!entries.some((item) => item.studentId === entry.studentId)) entries.push(entry);
    map.set(key, entries);
  };

  students.forEach((student) => {
    if (student.status && student.status !== 'active') return;
    const entry = { studentId: student.id, name: student.name || '', code: student.code || '' };
    add(student.guardianPhone, entry);
    add(student.phone, entry);
  });

  return map;
}

function byId(list) {
  const map = new Map();
  list.forEach((item) => map.set(String(item.id), JSON.stringify(item)));
  return map;
}

/**
 * Firestore-backed data store.
 *
 * The rest of the app (repositories, services, views) keeps reading a plain
 * object synchronously, exactly as it did with the localStorage store. This class
 * keeps that object in step with Firestore through snapshot listeners, and pushes
 * only the documents a mutation actually changed.
 */
export class FirestoreStore {
  constructor({ db, scope }) {
    this.db = db;
    this.scope = scope; // { type: 'admin' | 'student', uid }
    this.data = emptyData();
    this.unsubscribers = [];
    this.pendingWrites = new Set();
    this.lastWriteError = null;
    this.listeners = new Set();
    this.firstSnapshot = new Map();
  }

  // ─── Lifecycle ────────────────────────────────────────────────────────

  async start() {
    // Make sure Firestore has the ID token before the first listener attaches,
    // otherwise the first snapshot can come back as a permission error and the
    // listener dies with it.
    try {
      const { getAuth } = await import('firebase/auth');
      await getAuth().currentUser?.getIdToken();
    } catch {
      // No token yet: the listeners below will report it.
    }

    if (this.scope.type === 'admin') {
      this.subscribeCollection('students');
      DOC_COLLECTIONS.filter((name) => !ADMIN_ONLY_COLLECTIONS.includes(name)).forEach((name) =>
        this.subscribeCollection(name),
      );
      ADMIN_ONLY_COLLECTIONS.forEach((name) => this.subscribeCollection(name));
      this.subscribeCollection('rechargeCodes');
      this.subscribeWallets();
      this.subscribeMeta();
    } else {
      const uid = this.scope.uid;
      this.subscribeDocument('students', uid);
      this.subscribeWallets(uid);
      ['purchases', 'attendance', 'transactions', 'recharges'].forEach((name) =>
        this.subscribeCollection(name, where('studentId', '==', uid)),
      );
      this.subscribeCollection('lessons');
      this.subscribeCollection('resources');
      this.subscribeCollection('announcements', where('published', '==', true));
    }

    await this.waitForFirstSnapshots();
    return this;
  }

  stop() {
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
    this.unsubscribers = [];
  }

  waitForFirstSnapshots(timeoutMs = 12000) {
    const keys = Array.from(this.firstSnapshot.keys());
    if (keys.length === 0) return Promise.resolve();

    return new Promise((resolve) => {
      const timer = setTimeout(resolve, timeoutMs);
      Promise.all(keys.map((key) => this.firstSnapshot.get(key))).then(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  // ─── Subscriptions ────────────────────────────────────────────────────

  trackFirstSnapshot(key) {
    let resolveFirst;
    const promise = new Promise((resolve) => {
      resolveFirst = resolve;
    });
    this.firstSnapshot.set(key, promise);
    return () => resolveFirst();
  }

  subscribeCollection(name, filter = null) {
    const done = this.trackFirstSnapshot(`col:${name}:${filter ? 'filtered' : 'all'}`);
    const ref = filter ? query(collection(this.db, name), filter) : collection(this.db, name);

    const unsubscribe = onSnapshot(
      ref,
      (snapshot) => {
        this.data[name] = snapshot.docs.map((snap) => ({ id: snap.id, ...snap.data() }));
        done();
        this.notify();
      },
      (error) => {
        console.error(`[firestore] ${name} subscription failed`, error);
        done();
        this.notify();
        this.retryOnce(name, filter);
      },
    );
    this.unsubscribers.push(unsubscribe);
  }

  retryOnce(name, filter = null) {
    const key = `retry:${name}`;
    if (this.retried && this.retried.has(key)) return;
    this.retried = this.retried || new Set();
    this.retried.add(key);
    setTimeout(() => this.subscribeCollection(name, filter), 1200);
  }

  subscribeDocument(name, id) {
    const done = this.trackFirstSnapshot(`doc:${name}:${id}`);
    const unsubscribe = onSnapshot(
      doc(this.db, name, id),
      (snap) => {
        const existing = this.data[name].filter((item) => String(item.id) !== String(id));
        this.data[name] = snap.exists() ? [...existing, { id: snap.id, ...snap.data() }] : existing;
        done();
        this.notify();
      },
      (error) => {
        console.error(`[firestore] ${name}/${id} subscription failed`, error);
        done();
        this.notify();
      },
    );
    this.unsubscribers.push(unsubscribe);
  }

  subscribeWallets(onlyStudentId = null) {
    const done = this.trackFirstSnapshot(`wallets:${onlyStudentId || 'all'}`);
    const ref = onlyStudentId
      ? doc(this.db, 'wallets', onlyStudentId)
      : collection(this.db, 'wallets');

    const unsubscribe = onSnapshot(
      ref,
      (snapshot) => {
        if (onlyStudentId) {
          if (snapshot.exists()) this.data.wallets[onlyStudentId] = snapshot.data();
          else delete this.data.wallets[onlyStudentId];
        } else {
          const wallets = {};
          snapshot.docs.forEach((snap) => {
            wallets[snap.id] = snap.data();
          });
          this.data.wallets = wallets;
        }
        done();
        this.notify();
      },
      (error) => {
        console.error('[firestore] wallets subscription failed', error);
        done();
        this.notify();
      },
    );
    this.unsubscribers.push(unsubscribe);
  }

  subscribeMeta() {
    const done = this.trackFirstSnapshot('meta');
    const unsubscribe = onSnapshot(
      doc(this.db, 'meta', 'settings'),
      (snap) => {
        if (snap.exists()) this.data.settings = snap.data();
        done();
        this.notify();
      },
      (error) => {
        console.error('[firestore] settings subscription failed', error);
        done();
        this.notify();
      },
    );
    this.unsubscribers.push(unsubscribe);
  }

  // ─── Change notification (for views that want to re-render) ───────────

  onChange(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    this.listeners.forEach((listener) => {
      try {
        listener();
      } catch (error) {
        console.error('[firestore] listener failed', error);
      }
    });
  }

  // ─── Store API used by the repository ─────────────────────────────────

  get() {
    return this.data;
  }

  set(data) {
    const next = structuredClone(data);
    this.data = next;
    this.pushDiff(emptyData(), next);
    return this.data;
  }

  update(mutator, options = {}) {
    const before = structuredClone(this.data);
    const next = structuredClone(this.data);
    mutator(next);
    this.data = next;
    // A read-only cache insert (a code fetched by id) must not be written back:
    // the student has no write access to that collection.
    if (options.persist !== false) this.pushDiff(before, next);
    return this.data;
  }

  reset() {
    // A full reset is an admin action and would need every document deleted; the
    // platform starts empty instead, so this stays a no-op.
    return this.data;
  }

  // ─── Persistence ──────────────────────────────────────────────────────

  pushDiff(before, after) {
    if (this.scope.type === 'guest') return;

    const writes = [];

    DOC_COLLECTIONS.forEach((name) => {
      const prev = byId(before[name] || []);
      const next = byId(after[name] || []);

      next.forEach((json, id) => {
        if (prev.get(id) !== json) {
          writes.push(() => setDoc(doc(this.db, name, id), JSON.parse(json)));
        }
      });
      prev.forEach((_json, id) => {
        if (!next.has(id)) writes.push(() => deleteDoc(doc(this.db, name, id)));
      });
    });

    // Recharge codes are keyed by the code itself.
    const prevCodes = byId(before.rechargeCodes || []);
    const nextCodes = byId(after.rechargeCodes || []);
    nextCodes.forEach((json, id) => {
      if (prevCodes.get(id) !== json) {
        writes.push(() => setDoc(doc(this.db, 'rechargeCodes', id), JSON.parse(json)));
      }
    });
    prevCodes.forEach((_json, id) => {
      if (!nextCodes.has(id)) writes.push(() => deleteDoc(doc(this.db, 'rechargeCodes', id)));
    });

    // Wallets are stored one document per student.
    const walletKeys = new Set([
      ...Object.keys(before.wallets || {}),
      ...Object.keys(after.wallets || {}),
    ]);
    walletKeys.forEach((studentId) => {
      const prev = JSON.stringify((before.wallets || {})[studentId] ?? null);
      const next = JSON.stringify((after.wallets || {})[studentId] ?? null);
      if (prev === next) return;
      if (next === 'null') {
        writes.push(() => deleteDoc(doc(this.db, 'wallets', studentId)));
      } else {
        writes.push(() => setDoc(doc(this.db, 'wallets', studentId), JSON.parse(next)));
      }
    });

    // Keep the signed-out phone lookup in step with the students it indexes.
    const prevLookup = buildPhoneLookup(before.students || []);
    const nextLookup = buildPhoneLookup(after.students || []);
    nextLookup.forEach((entries, phone) => {
      if (JSON.stringify(prevLookup.get(phone) || null) !== JSON.stringify(entries)) {
        writes.push(() => setDoc(doc(this.db, 'studentLookup', phone), { entries }));
      }
    });
    prevLookup.forEach((_entries, phone) => {
      if (!nextLookup.has(phone)) writes.push(() => deleteDoc(doc(this.db, 'studentLookup', phone)));
    });

    if (JSON.stringify(before.settings) !== JSON.stringify(after.settings)) {
      writes.push(() => setDoc(doc(this.db, 'meta', 'settings'), after.settings));
    }

    if (writes.length === 0) return;

    const runBatches = async () => {
      // Batches cap at 500 operations; small writes here, but stay safe.
      for (let i = 0; i < writes.length; i += 400) {
        const batch = writeBatch(this.db);
        writes.slice(i, i + 400).forEach((write) => write(batch));
        await batch.commit();
      }
    };

    this.lastWriteError = null;
    const job = (async () => {
      try {
        await runBatches();
      } catch (error) {
        // One retry before giving up: a token refresh or a dropped socket often
        // clears on the second try, and every write here is idempotent.
        await new Promise((resolve) => setTimeout(resolve, 700));
        await runBatches();
      }
    })()
      .catch((error) => {
        this.lastWriteError = error;
        console.error('[firestore] write failed', error);
        window.dispatchEvent(new CustomEvent('platform-write-error', { detail: error }));
      })
      .finally(() => {
        this.pendingWrites.delete(job);
      });

    this.pendingWrites.add(job);
  }

  /**
   * Waits for every queued write to finish, then returns the last failure (or
   * null). Callers use it to say "saved" only when it really was saved.
   */
  async whenIdle() {
    while (this.pendingWrites.size > 0) {
      await Promise.allSettled([...this.pendingWrites]);
    }
    return this.lastWriteError;
  }

  // ─── Atomic money path ────────────────────────────────────────────────
  //
  // A purchase must never half-happen. A batched write is one commit, but a
  // transaction is the only form Firestore guarantees as a single all-or-nothing
  // unit against the committed state, so the wallet debit, the transaction row and
  // the purchase row go in here together. Nothing is mirrored into memory until
  // the transaction has committed, so a refusal leaves both the database and the
  // screen untouched.
  async runAtomicPurchase({ studentId, balanceAfter, transaction, purchase }) {
    if (!transaction || !purchase) throw new Error('purchase records missing');
    const id = String(studentId);
    const walletRef = doc(this.db, 'wallets', id);
    const transactionRef = doc(this.db, 'transactions', transaction.id);
    const purchaseRef = doc(this.db, 'purchases', purchase.id);
    const stamp = new Date().toISOString();
    const nextBalance = Number(balanceAfter) || 0;

    await runTransaction(this.db, async (tx) => {
      const snap = await tx.get(walletRef);
      const wallet = snap.exists() ? snap.data() || {} : {};
      const current = Number(wallet.balance) || 0;
      if (nextBalance > current) throw new Error('insufficient-balance');
      tx.set(walletRef, { ...wallet, balance: nextBalance, updatedAt: stamp });
      tx.set(transactionRef, transaction);
      tx.set(purchaseRef, purchase);
    });

    this.data.wallets[id] = {
      ...(this.data.wallets[id] || {}),
      balance: nextBalance,
      updatedAt: stamp,
    };
    const hasTx = this.data.transactions.some((row) => String(row.id) === String(transaction.id));
    if (!hasTx) this.data.transactions = [...this.data.transactions, transaction];
    const hasPurchase = this.data.purchases.some((row) => String(row.id) === String(purchase.id));
    if (!hasPurchase) this.data.purchases = [...this.data.purchases, purchase];
    this.notify();
    return { purchase, transaction };
  }

  // ─── On-demand document reads (things a student may not subscribe to) ──

  async fetchDocument(name, id) {
    const snap = await getDoc(doc(this.db, name, id));
    return snap.exists() ? { id: snap.id, ...snap.data() } : null;
  }
}

export class GuestStore {
  constructor() {
    this.data = emptyData();
  }
  get() {
    return this.data;
  }
  set(data) {
    this.data = structuredClone(data);
    return this.data;
  }
  update(mutator) {
    const next = structuredClone(this.data);
    mutator(next);
    this.data = next;
    return this.data;
  }
  reset() {
    return this.data;
  }
  onChange() {
    return () => {};
  }
  async fetchDocument() {
    return null;
  }
}
