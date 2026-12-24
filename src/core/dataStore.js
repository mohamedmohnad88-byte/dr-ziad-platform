const DATA_KEY = 'dr-ziad-demo-data-v1';

function createDefaultData() {
  return {
    students: [],
    lessons: [],
    lessonContent: [],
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

export class MemoryDataStore {
  constructor(initialData = null) {
    this.data = initialData ? structuredClone(initialData) : createDefaultData();
  }

  get() {
    return this.data;
  }

  set(data) {
    this.data = data;
    return this.data;
  }

  update(mutator) {
    const next = structuredClone(this.data);
    mutator(next);
    this.data = next;
    return this.data;
  }

  reset() {
    this.data = createDefaultData();
    return this.data;
  }

  clone() {
    return structuredClone(this.data);
  }
}

export class LocalStorageDataStore extends MemoryDataStore {
  constructor() {
    super();
    this.storage = window.localStorage;
    this.loadFromStorage();
  }

  loadFromStorage() {
    try {
      const raw = this.storage.getItem(DATA_KEY);
      if (raw) {
        this.data = JSON.parse(raw);
      } else {
        this.persist();
      }
    } catch {
      this.data = createDefaultData();
      this.persist();
    }
  }

  persist() {
    try {
      this.storage.setItem(DATA_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore storage failures in demo mode
    }
  }

  set(data) {
    this.data = data;
    this.persist();
    return this.data;
  }

  update(mutator) {
    const next = structuredClone(this.data);
    mutator(next);
    this.data = next;
    this.persist();
    return this.data;
  }

  reset() {
    this.data = createDefaultData();
    this.persist();
    return this.data;
  }
}

export function createBrowserDataStore() {
  if (typeof window !== 'undefined' && window.localStorage) {
    return new LocalStorageDataStore();
  }
  return new MemoryDataStore();
}
