import { MemoryDataStore } from '../core/dataStore.js';
import { generateId, generateRechargeCode } from '../core/ids.js';
import {
  normalizePhone,
  normalizeStudentCode,
  phonesMatch,
} from '../core/validation.js';
import { StudentCodeRequiredError, StudentCodeTakenError } from '../core/errors.js';

export class PlatformRepository {
  constructor(dataStore = null) {
    this.store = dataStore || new MemoryDataStore();
  }

  getAll(type) {
    return this.store.get()[type] || [];
  }

  getById(type, id) {
    return this.getAll(type).find((item) => String(item.id) === String(id)) || null;
  }

  create(type, payload, { idPrefix, idField } = {}) {
    // The id is decided before the update so the caller gets the record it just
    // created. Returning the store's whole data object here is what made a
    // recharge request look like it had no id.
    const id = idField ? payload[idField] : generateId(idPrefix || type);
    const record = { ...payload, [idField || 'id']: id };
    this.store.update((data) => {
      data[type].push(record);
      if (idField && data.counters[idPrefix || type] !== undefined) {
        data.counters[idPrefix || type] += 1;
      }
    });
    return this.getById(type, id);
  }

  update(type, id, updates) {
    this.store.update((data) => {
      const item = data[type].find((i) => String(i.id) === String(id));
      if (item) {
        Object.assign(item, updates, { id: item.id });
      }
    });
    return this.getById(type, id);
  }

  remove(type, id) {
    this.store.update((data) => {
      data[type] = data[type].filter((i) => String(i.id) !== String(id));
    });
  }

  // ─── Students ─────────────────────────────────────────────

  listStudents() {
    return this.getAll('students');
  }

  getStudent(id) {
    return this.getById('students', id);
  }

  findStudentByCode(code) {
    const normalized = normalizeStudentCode(code);
    if (!normalized) return null;
    return this.listStudents().find((s) => normalizeStudentCode(s.code) === normalized) || null;
  }

  isStudentCodeTaken(code, exceptId = null) {
    const target = normalizeStudentCode(code);
    if (!target) return false;
    return this.listStudents().some(
      (student) =>
        normalizeStudentCode(student.code) === target &&
        (exceptId === null || String(student.id) !== String(exceptId)),
    );
  }

  findStudentsByPhone(phone) {
    return this.listStudents().filter(
      (student) => phonesMatch(student.guardianPhone, phone) || phonesMatch(student.phone, phone),
    );
  }

  // The guardian's number, falling back to the student's own. This is a contact
  // field now: it is never a password and never authenticates anything.
  getStudentLoginPhone(student) {
    if (!student) return '';
    return normalizePhone(student.guardianPhone) || normalizePhone(student.phone) || '';
  }

  createStudent({ id = null, name, code, guardianPhone = '', phone = '', email = '', notes = '', status = 'active', grade = '' } = {}) {
    const normalizedCode = normalizeStudentCode(code);
    if (!normalizedCode) throw new StudentCodeRequiredError();
    if (this.isStudentCodeTaken(normalizedCode)) throw new StudentCodeTakenError();

    const created = {
      // The document id is the student's Firebase Auth uid, so the security rules
      // can match a signed-in student to their own record.
      id: id || generateId('student'),
      code: normalizedCode,
      name: name?.trim() || 'طالب جديد',
      guardianPhone: normalizePhone(guardianPhone),
      phone: normalizePhone(phone),
      // Contact only, and the address Firebase sends a password reset to.
      email: String(email ?? '').trim().toLowerCase(),
      notes: notes || '',
      // الصف: first secondary, second, third. Free text so the admin can write
      // whatever his school calls it, but the roster and the exam sheets group by it.
      grade: String(grade || '').trim(),
      status,
      joined: new Date().toISOString().split('T')[0],
    };
    this.store.update((data) => {
      data.students.push(created);
      data.wallets[created.id] = { balance: 0, updatedAt: created.joined };
    });
    return created;
  }

  updateStudent(id, updates) {
    const student = this.getById('students', id);
    if (!student) return null;

    const safeUpdates = { ...updates };

    if (safeUpdates.code === undefined) {
      safeUpdates.code = student.code;
    } else {
      const normalizedCode = normalizeStudentCode(safeUpdates.code);
      if (!normalizedCode) throw new StudentCodeRequiredError();
      if (this.isStudentCodeTaken(normalizedCode, id)) throw new StudentCodeTakenError();
      safeUpdates.code = normalizedCode;
    }

    if (safeUpdates.guardianPhone !== undefined) safeUpdates.guardianPhone = normalizePhone(safeUpdates.guardianPhone);
    if (safeUpdates.phone !== undefined) safeUpdates.phone = normalizePhone(safeUpdates.phone);
    if (safeUpdates.email !== undefined) safeUpdates.email = String(safeUpdates.email ?? '').trim().toLowerCase();

    const updated = this.update('students', id, safeUpdates);
    return updated;
  }

  deleteStudent(id) {
    const existed = this.getById('students', id);
    this.remove('students', id);
    this.store.update((data) => {
      delete data.wallets[id];
      data.purchases = data.purchases.filter((p) => String(p.studentId) !== String(id));
      data.transactions = data.transactions.filter((t) => String(t.studentId) !== String(id));
      data.attendance = data.attendance.filter((a) => String(a.studentId) !== String(id));
    });
    return existed;
  }

  // ─── Wallets ──────────────────────────────────────────────

  getWallet(studentId) {
    const wallet = this.store.get().wallets[studentId] || { balance: 0 };
    return { studentId, balance: Number(wallet.balance) || 0, updatedAt: wallet.updatedAt };
  }

  setWalletBalance(studentId, balance) {
    this.store.update((data) => {
      // Merge, never replace: the wallet also carries the list of codes it has
      // already redeemed, and losing that list would let a used code be credited
      // a second time.
      data.wallets[studentId] = {
        ...(data.wallets[studentId] || {}),
        balance: Number(balance) || 0,
        updatedAt: new Date().toISOString(),
      };
    });
    return this.getWallet(studentId);
  }

  deleteTransactions(ids = []) {
    const targets = new Set(ids.map((id) => String(id)));
    if (!targets.size) return 0;
    const before = this.listTransactions().length;
    this.store.update((data) => {
      data.transactions = data.transactions.filter((t) => !targets.has(String(t.id)));
    });
    return before - this.listTransactions().length;
  }

  // ─── Lessons ─────────────────────────────────────────────

  listLessons() {
    return this.getAll('lessons');
  }

  getLesson(id) {
    return this.getById('lessons', id);
  }

  // A lesson is two documents. `lessons/{id}` is public metadata every signed-in
  // student may read. `lessonContent/{id}` holds the video id, the mp4 and the
  // attachments, and the security rules only let a student read it once they own
  // the lesson. They are written here together so they cannot drift apart.
  createLesson(payload) {
    const now = new Date().toISOString();
    const media = payload.media || { youtubeId: '', mp4Url: '' };
    const lesson = {
      id: generateId('lesson'),
      title: payload.title || 'درس جديد',
      description: payload.description || '',
      price: Number(payload.price) || 0,
      status: payload.status || 'available',
      thumbnail: payload.thumbnail || '',
      hasVideo: Boolean(media.youtubeId || media.mp4Url),
      publishedAt: now,
      updatedAt: now,
    };
    const content = {
      id: lesson.id,
      lessonId: lesson.id,
      media,
      resources: [],
      updatedAt: now,
    };
    this.store.update((data) => {
      data.lessons.push(lesson);
      data.lessonContent.push(content);
    });
    return lesson;
  }

  getLessonContent(lessonId) {
    const id = String(lessonId);
    return this.getAll('lessonContent').find((item) => String(item.id) === id) || null;
  }

  saveLessonContent(lessonId, updates = {}) {
    const id = String(lessonId);
    const now = new Date().toISOString();
    this.store.update((data) => {
      const existing = data.lessonContent.find((item) => String(item.id) === id);
      if (existing) {
        Object.assign(existing, updates, { id, lessonId: id, updatedAt: now });
      } else {
        data.lessonContent.push({
          id,
          lessonId: id,
          media: { youtubeId: '', mp4Url: '' },
          resources: [],
          ...updates,
          updatedAt: now,
        });
      }
    });
    return this.getLessonContent(id);
  }

  updateLesson(id, updates) {
    const patch = { ...updates, updatedAt: new Date().toISOString() };
    if (updates.media) {
      const media = updates.media;
      delete patch.media;
      patch.hasVideo = Boolean(media.youtubeId || media.mp4Url);
      this.saveLessonContent(id, { media });
    }
    if (updates.thumbnail !== undefined) patch.thumbnail = updates.thumbnail;
    return this.update('lessons', id, patch);
  }

  deleteLesson(id) {
    const existed = this.getById('lessons', id);
    this.remove('lessons', id);
    this.store.update((data) => {
      data.lessonContent = data.lessonContent.filter((c) => String(c.id) !== String(id));
      data.attendance = data.attendance.filter((a) => String(a.lessonId) !== String(id));
      data.purchases = data.purchases.filter((p) => String(p.lessonId) !== String(id));
      data.resources = data.resources.filter((r) => String(r.lessonId) !== String(id));
    });
    return existed;
  }

  // ─── Attendance ───────────────────────────────────────────

  listAttendance() {
    return this.getAll('attendance');
  }

  getAttendanceForStudent(studentId) {
    return this.getAll('attendance').filter((a) => String(a.studentId) === String(studentId));
  }

  getAttendanceForLesson(lessonId) {
    return this.getAll('attendance').filter((a) => String(a.lessonId) === String(lessonId));
  }

  getAttendanceRecord(studentId, lessonId) {
    return this.getAll('attendance').find(
      (a) => String(a.studentId) === String(studentId) && String(a.lessonId) === String(lessonId)
    );
  }

  upsertAttendance(studentId, lessonId, status) {
    if (!['present', 'absent'].includes(status)) {
      throw new Error('Invalid attendance status');
    }
    const existing = this.getAttendanceRecord(studentId, lessonId);
    const now = new Date().toISOString();
    if (existing) {
      this.store.update((data) => {
        const rec = data.attendance.find(
          (a) => String(a.studentId) === String(studentId) && String(a.lessonId) === String(lessonId)
        );
        if (rec) {
          rec.status = status;
          rec.updatedAt = now;
        }
      });
      return this.getAttendanceRecord(studentId, lessonId);
    }

    const record = {
      // Keyed student+lesson: the security rules use this id to grant a student
      // the lesson they were marked present at.
      id: `${String(studentId)}_${String(lessonId)}`,
      studentId: String(studentId),
      lessonId: String(lessonId),
      status,
      markedAt: now,
      updatedAt: now,
    };
    this.store.update((data) => {
      data.attendance.push(record);
    });
    return record;
  }

  // ─── Recharge codes ───────────────────────────────────────

  listRechargeCodes() {
    return this.getAll('rechargeCodes');
  }

  getRechargeCode(code) {
    const normalized = String(code || '').trim().toUpperCase();
    return this.listRechargeCodes().find((c) => String(c.code).toUpperCase() === normalized) || null;
  }

  // Students never load the whole rechargeCodes collection (the rules only let an
  // admin list it), so a code they type is fetched on demand and merged into the
  // local data before the request is filed.
  ingestRechargeCode(record) {
    if (!record || !record.code) return null;
    const normalized = String(record.code).trim().toUpperCase();
    this.store.update((data) => {
      const existing = data.rechargeCodes.find(
        (c) => String(c.code).toUpperCase() === normalized || String(c.id) === String(record.id),
      );
      if (existing) {
        Object.assign(existing, record, { id: normalized, code: normalized });
        return;
      }
      data.rechargeCodes.push({ ...record, id: normalized, code: normalized });
    }, { persist: false });
    return this.getRechargeCode(normalized);
  }

  createRechargeCodes({ amount, count = 1, expiresAt = null, createdBy = 'admin' }) {
    const codes = [];
    this.store.update((data) => {
      for (let i = 0; i < count; i += 1) {
        const code = generateRechargeCode();
        const record = {
          // The document id IS the code: a signed-in student may read one code by
          // its exact id (see firestore.rules), and the recharge-request rule looks
          // the code up by that same id. A random id here made every code
          // unreachable for the student who was handed it.
          id: code,
          code,
          amount: Number(amount) || 0,
          // The deployed security rules test a boolean `used` field on the code
          // document; keep it in step with `status` so a student's read and the
          // recharge-request rule can both resolve the code.
          used: false,
          status: 'unused',
          usedBy: null,
          usedAt: null,
          expiresAt,
          createdBy,
          createdAt: new Date().toISOString(),
        };
        data.rechargeCodes.push(record);
        codes.push(record);
      }
    });
    return codes;
  }

  // Only an unused code may be removed: a used one is the other half of a wallet
  // credit, and deleting it would break that trail.
  deleteRechargeCode(codeId) {
    const id = String(codeId || '').trim().toUpperCase();
    const existing = this.getRechargeCode(id);
    if (!existing) return null;
    if (existing.status === 'used' || existing.used === true) return null;
    this.store.update((data) => {
      data.rechargeCodes = data.rechargeCodes.filter(
        (code) => String(code.id) !== String(codeId) && String(code.code).toUpperCase() !== id,
      );
    });
    return existing;
  }

  markRechargeCodeUsed(code, studentId) {
    const normalized = String(code || '').trim().toUpperCase();
    const now = new Date().toISOString();
    this.store.update((data) => {
      const rec = data.rechargeCodes.find((c) => String(c.code).toUpperCase() === normalized);
      if (rec && rec.status !== 'used') {
        rec.status = 'used';
        rec.used = true;
        rec.usedBy = String(studentId);
        rec.usedAt = now;
      }
    });
    return this.getRechargeCode(normalized);
  }

  // ─── Transactions ─────────────────────────────────────────

  listTransactions() {
    return this.getAll('transactions');
  }

  createTransaction(payload) {
    const transaction = {
      id: generateId('tx'),
      type: payload.type,
      amount: Number(payload.amount) || 0,
      studentId: payload.studentId ? String(payload.studentId) : null,
      lessonId: payload.lessonId ? String(payload.lessonId) : null,
      code: payload.code || null,
      balanceAfter: payload.balanceAfter ?? null,
      reference: payload.reference || null,
      createdAt: new Date().toISOString(),
      notes: payload.notes || '',
    };
    this.store.update((data) => {
      data.transactions.push(transaction);
    });
    return transaction;
  }

  // ─── Purchases ────────────────────────────────────────────

  listPurchases() {
    return this.getAll('purchases');
  }

  getPurchasesForStudent(studentId) {
    return this.listPurchases().filter((p) => String(p.studentId) === String(studentId));
  }

  createPurchase(payload) {
    const purchase = {
      id: generateId('purchase'),
      studentId: String(payload.studentId),
      lessonId: String(payload.lessonId),
      price: Number(payload.price) || 0,
      // The security rules test `amount` on a purchase; keep both fields in step so
      // the document the client writes is the document the rules expect.
      amount: Number(payload.amount ?? payload.price) || 0,
      transactionId: payload.transactionId || null,
      createdAt: new Date().toISOString(),
      status: 'completed',
    };
    this.store.update((data) => {
      data.purchases.push(purchase);
    });
    return purchase;
  }

  // Prefer the store's transaction when it has one: a real Firestore transaction
  // is the only form that is guaranteed all-or-nothing against the committed state.
  async commitPurchaseAtomic(args) {
    if (typeof this.store.runAtomicPurchase === 'function') {
      return this.store.runAtomicPurchase(args);
    }
    return this.commitPurchase(args);
  }

  // A purchase is one write: the wallet debit, the purchase and its transaction
  // are applied in a single store update, which the Firestore store turns into a
  // single batch. Either all three land or none of them do, so a student can never
  // be charged for a lesson they did not get.
  commitPurchase({ studentId, balanceAfter, transaction, purchase, at }) {
    const id = String(studentId);
    const stamp = at || new Date().toISOString();
    this.store.update((data) => {
      data.wallets[id] = {
        ...(data.wallets[id] || {}),
        balance: Number(balanceAfter) || 0,
        updatedAt: stamp,
      };
      if (transaction) data.transactions.push(transaction);
      if (purchase) data.purchases.push(purchase);
    });
    return { purchase, transaction };
  }

  // ─── Resources ────────────────────────────────────────────

  // Attachments are part of the paid content: they live in lessonContent so the
  // rules can withhold them until the lesson is owned.
  listResources() {
    return this.getAll('lessonContent').flatMap((content) =>
      (Array.isArray(content.resources) ? content.resources : []).map((resource) => ({
        ...resource,
        lessonId: String(content.id),
      })),
    );
  }

  getResourcesForLesson(lessonId) {
    const content = this.getLessonContent(lessonId);
    return Array.isArray(content?.resources) ? content.resources : [];
  }

  createResource(payload) {
    const lessonId = String(payload.lessonId || '');
    if (!lessonId) return null;
    const content = this.getLessonContent(lessonId);
    const resource = {
      id: generateId('resource'),
      title: payload.title || 'مادة تعليمية',
      url: payload.url || '',
      type: payload.type || 'file',
      size: payload.size || '',
      uploadedAt: new Date().toISOString(),
    };
    this.saveLessonContent(lessonId, {
      resources: [...(content?.resources || []), resource],
    });
    return resource;
  }

  updateResource(id, updates) {
    const target = this.listResources().find((item) => String(item.id) === String(id));
    if (!target) return null;
    const content = this.getLessonContent(target.lessonId);
    const resources = (content?.resources || []).map((item) =>
      String(item.id) === String(id) ? { ...item, ...updates } : item,
    );
    this.saveLessonContent(target.lessonId, { resources });
    return resources.find((item) => String(item.id) === String(id)) || null;
  }

  deleteResource(id) {
    const target = this.listResources().find((item) => String(item.id) === String(id));
    if (!target) return null;
    const content = this.getLessonContent(target.lessonId);
    this.saveLessonContent(target.lessonId, {
      resources: (content?.resources || []).filter((item) => String(item.id) !== String(id)),
    });
    return target;
  }

  // ─── Recharge requests ────────────────────────────────────

  createRechargeRequest({ studentId, code, amount }) {
    return this.create('recharges', {
      studentId,
      code: String(code).trim().toUpperCase(),
      amount: Number(amount) || 0,
      status: 'pending',
      createdAt: new Date().toISOString(),
      decidedAt: null,
      decidedBy: null,
    });
  }

  listRecharges() {
    return this.getAll('recharges');
  }

  getRechargesForStudent(studentId) {
    return this.listRecharges().filter((r) => String(r.studentId) === String(studentId));
  }

  getPendingRecharges() {
    return this.listRecharges().filter((r) => r.status === 'pending');
  }

  updateRechargeRequest(id, updates) {
    return this.update('recharges', id, { ...updates, decidedAt: new Date().toISOString() });
  }

  // ─── Announcements ────────────────────────────────────────

  listAnnouncements() {
    return this.getAll('announcements');
  }

  getAnnouncement(id) {
    return this.getById('announcements', id);
  }

  createAnnouncement(payload) {
    const announcement = {
      id: generateId('announcement'),
      title: payload.title || '',
      body: payload.body || '',
      audience: payload.audience || 'all',
      studentIds: payload.studentIds || [],
      published: Boolean(payload.published),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.store.update((data) => {
      data.announcements.push(announcement);
    });
    return announcement;
  }

  updateAnnouncement(id, updates) {
    const updated = this.update('announcements', id, { ...updates, updatedAt: new Date().toISOString() });
    return updated;
  }

  deleteAnnouncement(id) {
    const existed = this.getById('announcements', id);
    this.remove('announcements', id);
    return existed;
  }

  // ─── Exams ────────────────────────────────────────────────

  listExams() {
    return this.getAll('exams');
  }

  getExam(id) {
    return this.getById('exams', id);
  }

  // An exam is a thing a grade is attached to: a quiz on one lesson (حصة) or a
  // comprehensive exam (شامل). Questions are gone from this model on purpose; the
  // admin writes the mark he gave in class, and the student sees it.
  createExam(payload) {
    const exam = {
      id: generateId('exam'),
      title: payload.title || 'امتحان جديد',
      type: payload.type === 'lesson' ? 'lesson' : 'comprehensive',
      lessonId: payload.lessonId || '',
      date: payload.date || new Date().toISOString().split('T')[0],
      maxScore: Number(payload.maxScore) || 0,
      published: payload.published !== false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.store.update((data) => {
      data.exams.push(exam);
    });
    return exam;
  }

  updateExam(id, updates) {
    const updated = this.update('exams', id, { ...updates, updatedAt: new Date().toISOString() });
    return updated;
  }

  deleteExam(id) {
    const existed = this.getById('exams', id);
    this.remove('exams', id);
    this.getAll('grades')
      .filter((g) => String(g.examId) === String(id))
      .forEach((g) => this.remove('grades', g.id));
    return existed;
  }

  // ─── Grades ───────────────────────────────────────────────
  // Keyed <examId>_<studentId>, so a student added after the exam exists simply
  // has no row yet and reads as "لم يُرصد" instead of disappearing.
  gradeId(examId, studentId) {
    return `${examId}_${studentId}`;
  }

  listGrades() {
    return this.getAll('grades');
  }

  listGradesForStudent(studentId) {
    return this.getAll('grades').filter((g) => String(g.studentId) === String(studentId));
  }

  listGradesForExam(examId) {
    return this.getAll('grades').filter((g) => String(g.examId) === String(examId));
  }

  getGrade(examId, studentId) {
    return this.getById('grades', this.gradeId(examId, studentId));
  }

  setGrade({ examId, studentId, score, gradedAt = null }) {
    const id = this.gradeId(examId, studentId);
    const value = score === '' || score === null || score === undefined ? null : Number(score);
    if (value !== null && (!Number.isFinite(value) || value < 0)) {
      throw new Error('الدرجة لازم تكون رقم صفر أو أكبر');
    }
    const record = {
      id,
      examId,
      studentId,
      score: value,
      gradedAt: gradedAt || new Date().toISOString(),
    };
    const existing = this.getById('grades', id);
    if (existing) return this.update('grades', id, record);
    // idField, so the document id is the pair key rather than a random one: the
    // same exam and student can only ever have one row.
    return this.create('grades', record, { idField: 'id' });
  }

  submitExam({ examId, studentId, answers = [] }) {
    const exam = this.getExam(examId);
    if (!exam) return null;

    let score = 0;
    const total = exam.questions.length || 0;
    exam.questions.forEach((q, idx) => {
      const answer = answers[idx];
      if (Number(answer) === Number(q.correctIndex)) {
        score += 1;
      }
    });

    const submission = {
      id: generateId('submission'),
      studentId: String(studentId),
      answers,
      score,
      total,
      percent: total ? Math.round((score / total) * 100) : 0,
      submittedAt: new Date().toISOString(),
    };

    this.store.update((data) => {
      const rec = data.exams.find((e) => String(e.id) === String(examId));
      if (rec) {
        rec.submissions.push(submission);
      }
    });

    return { exam, submission };
  }

  // ─── Settings ─────────────────────────────────────────────

  getSettings() {
    return this.store.get().settings;
  }

  saveSettings(settings) {
    this.store.update((data) => {
      data.settings = { ...data.settings, ...settings };
    });
    return this.getSettings();
  }
}

export function createMemoryRepository() {
  return new PlatformRepository(new MemoryDataStore());
}
