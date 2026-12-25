import { initApp } from '../services/appCore.js';
import { parseYouTubeId } from '../core/youtube.js';
import { describeWriteError, describeRefusal } from '../core/writeErrors.js';
import {
  signInAdmin,
  signOutCurrent,
  sendAdminPasswordReset,
  sendStudentPasswordReset,
  createStudentAccount,
  describeAuthError,
} from '../core/firebase.js';
import { generateReadablePassword } from '../core/ids.js';
import { isValidEmail } from '../core/validation.js';

let app = null;
let dashboardStarted = false;

// ─── Global state ─────────────────────────────────────────────────────────
let selectedAttendanceLesson = null;

// ─── Helpers ──────────────────────────────────────────────────────────────

// Anything optional that reaches the page goes through here. A missing
// description, a missing count or a missing nested field used to print
// "undefined" straight into the row.
const text = (value) => (value === null || value === undefined ? '' : String(value));
const num = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message, type = 'success') {
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('fade-out');
    setTimeout(() => toast.remove(), 500);
  }, 3500);
}

function confirmAction(message) {
  return window.confirm(message);
}

// The panel is only usable once the signed-in data is really loaded. Before that
// the app is still on the signed-out in-memory store, where a write looks like it
// worked and is thrown away when the real data arrives.
function panelReady() {
  if (app && !app.isGuest && dashboardStarted) return true;
  showToast('استنى ثانية، الصفحة لسه بتحمّل بياناتك.', 'error');
  return false;
}

function promptInput(message, defaultValue = '', type = 'text') {
  const result = window.prompt(message, defaultValue);
  return result === null ? undefined : result;
}

let lastWriteFailureAt = 0;
function announceWriteFailure(error) {
  const now = Date.now();
  if (now - lastWriteFailureAt < 6000) return;
  lastWriteFailureAt = now;
  showToast(`مش اتحفظ: ${describeWriteError(error)}. جرّب تاني.`, 'error');
}

window.addEventListener('platform-write-error', (event) => announceWriteFailure(event.detail));

// Shows the success message only after the queued write has actually landed.
async function persist(successMessage) {
  const store = app?.store;
  if (store && typeof store.whenIdle === 'function') {
    const error = await store.whenIdle();
    if (error) {
      announceWriteFailure(error);
      return false;
    }
  }
  showToast(successMessage);
  return true;
}

function formatDate(iso) {
  return new Date(iso).toLocaleDateString('ar-EG', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

function formatDateTime(iso) {
  return new Date(iso).toLocaleString('ar-EG', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
}

// ─── Dashboard ────────────────────────────────────────────────────────────

function refreshDashboard() {
  const students = app.repo.listStudents();
  const lessons = app.repo.listLessons();
  const transactions = app.repo.listTransactions();
  const attendance = app.repo.listAttendance();

  document.getElementById('stat-students').textContent = students.length;
  document.getElementById('stat-lessons').textContent = lessons.filter((l) => l.status === 'available').length;
  document.getElementById('stat-transactions').textContent = transactions.length;
  document.getElementById('stat-attendance').textContent = attendance.length;

  const recentTx = transactions
    .slice()
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 5);
  renderList('recent-transactions', recentTx, (t) => {
    const student = app.repo.getStudent(t.studentId);
    const label = t.type === 'recharge' ? 'شحن' : 'شراء';
    return `<div class="activity-item">
      <strong>${label}</strong> ${escapeHtml(student?.name || 'غير معروف')} — ${num(t.amount)} ج.م
    </div>`;
  });

  const announcements = app.repo
    .listAnnouncements()
    .filter((a) => a.published)
    .slice()
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 5);
  renderList('recent-announcements', announcements, (a) => `<div class="activity-item">${a.title}</div>`);
}

function renderList(containerId, items, renderer) {
  const el = document.getElementById(containerId);
  if (!el) return;
  if (!items.length) {
    el.innerHTML = '<div class="activity-item">لا توجد بيانات</div>';
    return;
  }
  el.innerHTML = items.map(renderer).join('');
}

// ─── Students ─────────────────────────────────────────────────────────────

function refreshStudentsTable() {
  const container = document.getElementById('students-table');
  const search = (document.getElementById('student-search')?.value || '').toLowerCase();
  let students = app.repo.listStudents().filter((s) => s.name.toLowerCase().includes(search) || s.code.toLowerCase().includes(search));

  if (!students.length) {
    container.innerHTML = '<div class="empty-message">لا يوجد طلاب مسجلون بعد</div>';
    return;
  }

  container.innerHTML = students
    .map((s) => {
      const wallet = app.wallet.getBalance(s.id);
      const loginPhone = app.repo.getStudentLoginPhone(s);
      return `<div class="student-row">
        <div class="student-name">${escapeHtml(s.name)}</div>
        <div class="student-code">${escapeHtml(s.code)}</div>
        <div class="student-grade">${s.grade ? escapeHtml(s.grade) : '<span class="muted-missing">بدون صف</span>'}</div>
        <div class="student-phone">${loginPhone || '<span class="muted-missing">بدون رقم</span>'}</div>
        <div><span class="status-badge ${s.status}">${s.status === 'active' ? 'نشط' : 'غير نشط'}</span></div>
        <div>${num(wallet).toFixed(2)} ج.م</div>
        <div class="student-actions">
          <button class="action-btn" data-action="edit-student" data-id="${s.id}">تعديل</button>
          <button class="action-btn" data-action="student-credentials" data-id="${s.id}">بيانات الدخول</button>
          <button class="action-btn" data-action="student-attendance" data-id="${s.id}">الحضور</button>
          <button class="action-btn" data-action="toggle-student" data-id="${s.id}">${s.status === 'active' ? 'تعطيل' : 'تفعيل'}</button>
          <button class="action-btn" data-action="zero-balance" data-id="${s.id}">تصفير الرصيد</button>
          <button class="action-btn danger" data-action="delete-student" data-id="${s.id}">حذف</button>
        </div>
      </div>`;
    })
    .join('');
}

// One student, every session, ✓ or ✗ next to it. This is the sheet he asked for:
// a long list rather than a per-lesson grid.
let attendanceStudentId = null;

function openStudentAttendance(student) {
  attendanceStudentId = student.id;
  const el = document.getElementById('student-attendance');
  document.getElementById('student-attendance-title').textContent = `حضور: ${student.name}`;
  const lessons = app.repo.listLessons().slice().sort((a, b) => String(a.date || a.publishedAt || '').localeCompare(String(b.date || b.publishedAt || '')));
  const records = new Map(
    app.repo.getAttendanceForStudent(student.id).map((a) => [String(a.lessonId), a.status]),
  );
  const present = [...records.values()].filter((v) => v === 'present').length;
  const marked = records.size;
  document.getElementById('student-attendance-hint').textContent = marked
    ? `${present} حاضر من ${marked} حصة مرصودة، من إجمالي ${lessons.length} حصة.`
    : 'لسه مفيش حضور مرصود للطالب ده.';
  document.getElementById('student-attendance-table').innerHTML = lessons.length
    ? lessons
        .map((lesson) => {
          const status = records.get(String(lesson.id)) || '';
          return `<div class="attendance-line" data-lesson="${lesson.id}">
            <span class="attendance-lesson">${escapeHtml(lesson.title)}<em>${escapeHtml(lesson.date || lesson.publishedAt?.slice(0, 10) || '')}</em></span>
            <button type="button" class="att-btn ${status === 'present' ? 'is-on' : ''}" data-status="present" aria-label="حاضر">✓</button>
            <button type="button" class="att-btn ${status === 'absent' ? 'is-off' : ''}" data-status="absent" aria-label="غائب">✗</button>
          </div>`;
        })
        .join('')
    : '<div class="empty-message">لا توجد حصص بعد</div>';
  el.hidden = false;
}

async function markAttendanceFromSheet(line, status) {
  if (!attendanceStudentId) return;
  const lessonId = line.dataset.lesson;
  try {
    app.repo.upsertAttendance(attendanceStudentId, lessonId, status);
    line.querySelectorAll('.att-btn').forEach((b) => b.classList.remove('is-on', 'is-off'));
    line.querySelector(`.att-btn[data-status="${status}"]`).classList.add(status === 'present' ? 'is-on' : 'is-off');
    await persist('تم تسجيل الحضور');
    refreshDashboard();
  } catch (error) {
    showToast(describeRefusal(error), 'error');
  }
}

function handleStudentAction(action, id) {
  const student = app.repo.getStudent(id);
  if (!student) return;

  if (action === 'student-attendance') {
    openStudentAttendance(student);
    return;
  }

  if (action === 'delete-student') {
    if (confirmAction(`هل تريد حذف الطالب "${student.name}" نهائياً؟`)) {
      app.repo.deleteStudent(id);
      refreshStudentsTable();
      refreshDashboard();
      persist('تم حذف الطالب بنجاح');
    }
  } else if (action === 'toggle-student') {
    const newStatus = student.status === 'active' ? 'inactive' : 'active';
    app.repo.updateStudent(id, { status: newStatus });
    showToast(`تم ${newStatus === 'active' ? 'تفعيل' : 'تعطيل'} الطالب`);
    refreshStudentsTable();
  } else if (action === 'zero-balance') {
    const current = app.wallet.getBalance(id);
    if (current === 0) {
      showToast('رصيد الطالب صفر بالفعل', 'error');
      return;
    }
    if (
      confirmAction(
        `هل تريد تصفير رصيد "${student.name}"؟ الرصيد الحالي ${current.toFixed(2)} ج.م وهيتم تصفيره لصفر. المعاملات المسجلة مش هتتغير.`,
      )
    ) {
      app.wallet.zeroWallet(id);
      showToast('تم تصفير رصيد الطالب');
      refreshStudentsTable();
      refreshDashboard();
    }
  } else if (action === 'edit-student') {
    editStudent(student);
  } else if (action === 'student-credentials') {
    openCredentialsModal(student);
  } else if (action === 'student-reset') {
    if (!student.email) {
      showToast('ضيف بريد إلكتروني للطالب الأول، علشان نقدر نبعتله رابط إعادة التعيين.', 'error');
      return;
    }
    sendResetForStudent(id);
  }
}

// ─── Student form (add / edit) ────────────────────────────────────────────

let editingStudentId = null;

function studentFormEl(id) {
  return document.getElementById(id);
}

function setStudentFormError(message) {
  const errorEl = studentFormEl('student-form-error');
  errorEl.textContent = message || '';
  errorEl.hidden = !message;
}

function openStudentModal(student = null) {
  editingStudentId = student ? student.id : null;

  studentFormEl('student-modal-title').textContent = student ? 'تعديل بيانات الطالب' : 'إضافة طالب جديد';
  studentFormEl('f-student-name').value = student?.name || '';
  if (studentFormEl('f-student-grade')) studentFormEl('f-student-grade').value = student?.grade || '';
  studentFormEl('f-student-code').value = student?.code || '';
  studentFormEl('f-guardian-phone').value = student?.guardianPhone || '';
  studentFormEl('f-student-phone').value = student?.phone || '';
  studentFormEl('f-student-email').value = student?.email || '';
  studentFormEl('f-student-notes').value = student?.notes || '';
  setStudentFormError('');

  const modal = studentFormEl('student-modal');
  modal.hidden = false;
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => studentFormEl('f-student-name').focus());
}

function closeStudentModal() {
  studentFormEl('student-modal').hidden = true;
  document.body.style.overflow = '';
  editingStudentId = null;
}

async function saveStudentForm(event) {
  event.preventDefault();
  if (!panelReady()) return;

  const name = studentFormEl('f-student-name').value.trim();
  const code = studentFormEl('f-student-code').value.trim();
  const grade = studentFormEl('f-student-grade') ? studentFormEl('f-student-grade').value.trim() : '';
  const guardianPhone = studentFormEl('f-guardian-phone').value.trim();
  const phone = studentFormEl('f-student-phone').value.trim();
  const email = studentFormEl('f-student-email').value.trim();
  const notes = studentFormEl('f-student-notes').value.trim();

  if (!name) return setStudentFormError('اكتب اسم الطالب.');
  if (!code) return setStudentFormError('اكتب كود الطالب.');
  if (app.repo.isStudentCodeTaken(code, editingStudentId)) {
    return setStudentFormError(`الكود "${code}" مستخدم بالفعل لطالب آخر. اختار كود تاني.`);
  }
  if (!guardianPhone && !phone) {
    return setStudentFormError('لازم رقم ولي الأمر أو رقم الطالب، للتواصل.');
  }
  if (email && !isValidEmail(email)) {
    return setStudentFormError('البريد الإلكتروني مش مكتوب صح.');
  }

  const submitBtn = document.querySelector('#student-form button[type=submit]');
  submitBtn.disabled = true;

  try {
    if (editingStudentId) {
      // The phone is contact data. Editing it must never change a password.
      app.repo.updateStudent(editingStudentId, { name, code, grade, guardianPhone, phone, email, notes });
      showToast('تم تحديث بيانات الطالب');
    } else {
      // The one place a student password is decided: a readable one, generated
      // here, handed to the student by the doctor, and never derived from the
      // phone number.
      const password = generateReadablePassword();
      const { uid } = await createStudentAccount({ code, password });
      const student = app.repo.createStudent({ id: uid, name, code, grade, guardianPhone, phone, email, notes });
      sessionPasswords.set(String(student.id), password);
      closeStudentModal();
      refreshStudentsTable();
      refreshDashboard();
      openCredentialsModal(student);
      return;
    }
  } catch (err) {
    submitBtn.disabled = false;
    return setStudentFormError(err?.code ? describeAuthError(err) : err.message || 'تعذر حفظ بيانات الطالب.');
  }

  submitBtn.disabled = false;
  closeStudentModal();
  refreshStudentsTable();
  refreshDashboard();
}

function addStudent() {
  if (!panelReady()) return;
  openStudentModal();
}

// ─── Student credentials (shown once) ────────────────────────────────────
// The generated password exists in this browser's memory for the life of the
// page and nowhere else. This modal is the only place the doctor can read it, so
// it cannot be dismissed by a stray click or the Escape key.
const sessionPasswords = new Map();

function openCredentialsModal(student) {
  const password = sessionPasswords.get(String(student.id));
  document.getElementById('cred-name').textContent = student.name || '';
  document.getElementById('cred-code').textContent = student.code || '—';
  document.getElementById('cred-password').textContent = password || '—';
  document.getElementById('cred-note').textContent = password
    ? 'كلمة المرور دي مش هتظهر تاني بعد ما تقفل الصفحة. انسخها أو اكتبها للطالب دلوقتي.'
    : 'كلمة المرور مش معروضة دلوقتي. لو الطالب نسيها، استخدم زر إرسال رابط إعادة التعيين.';
  const resetBtn = document.getElementById('cred-reset');
  resetBtn.dataset.id = student.id;
  resetBtn.hidden = !student.email;
  resetBtn.textContent = student.email ? `إرسال رابط إعادة التعيين إلى ${student.email}` : 'مفيش بريد مسجّل لإرسال رابط';
  document.getElementById('credentials-modal').hidden = false;
}

function closeCredentialsModal() {
  document.getElementById('credentials-modal').hidden = true;
}

async function sendResetForStudent(studentId) {
  const student = app.repo.getStudent(studentId);
  if (!student) return;
  try {
    await sendStudentPasswordReset(student.email);
    showToast(`تم إرسال رابط إعادة التعيين إلى ${student.email}`);
  } catch (error) {
    showToast(error?.message || 'تعذر إرسال رابط إعادة التعيين.', 'error');
  }
}

// ─── Recharge approvals ───────────────────────────────────────────────────

function refreshPendingRecharges() {
  const container = document.getElementById('pending-recharges-table');
  if (!container) return;

  const pending = app.repo.getPendingRecharges();

  if (!pending.length) {
    container.innerHTML = '<div class="empty-message">لا توجد طلبات شحن</div>';
    return;
  }

  container.innerHTML = pending
    .map((request) => {
      const student = app.repo.getStudent(request.studentId);
      return `<div class="student-row">
        <div>${student?.name || 'طالب محذوف'}</div>
        <div class="student-code">${request.code || '—'}</div>
        <div>${num(request.amount)} ج.م</div>
        <div class="student-actions">
          <button class="action-btn" data-action="approve" data-id="${request.id}">موافقة</button>
          <button class="action-btn danger" data-action="reject" data-id="${request.id}">رفض</button>
        </div>
      </div>`;
    })
    .join('');
}

function handleRechargeDecision(action, requestId) {
  try {
    if (action === 'approve') {
      const result = app.recharge.approveRecharge(requestId, app.scope.email || 'admin');
      showToast(`تم شحن المحفظة. الرصيد الجديد: ${result.balanceAfter} ج.م`);
    } else if (action === 'reject') {
      app.recharge.rejectRecharge(requestId, app.scope.email || 'admin');
      showToast('تم رفض الطلب');
    }
  } catch (error) {
    showToast(describeRefusal(error), 'error');
  }

  refreshPendingRecharges();
  refreshRechargeTable();
  refreshDashboard();
}

function editStudent(student) {
  openStudentModal(student);
}

// ─── Lessons ──────────────────────────────────────────────────────────────

function refreshLessonsList() {
  const container = document.getElementById('lessons-list');
  const search = (document.getElementById('lesson-search')?.value || '').toLowerCase();
  const lessons = app.repo.listLessons().filter((l) => l.title.toLowerCase().includes(search));

  if (!lessons.length) {
    container.innerHTML = '<div class="empty-message">لا توجد دروس حالياً</div>';
    return;
  }

  container.innerHTML = lessons
    .map((l) => {
      const resources = app.repo.getResourcesForLesson(l.id).length;
      return `<div class="lesson-item glass">
        <div class="lesson-item-info">
          <h4>${escapeHtml(l.title)}</h4>
          ${l.description ? `<p>${escapeHtml(l.description)}</p>` : ''}
          <div class="lesson-meta">
            <span class="price">${num(l.price) > 0 ? num(l.price) + ' ج.م' : 'مجاني'}</span>
            <span>${l.hasVideo ? 'فيديو' : 'بدون فيديو'}</span>
            <span class="status-badge ${l.status === 'available' ? 'available' : 'unavailable'}">${
              l.status === 'available' ? 'متاح' : 'غير متاح'
            }</span>
            <span>المصادر: ${resources}</span>
          </div>
        </div>
        <div class="lesson-actions">
          <button class="action-btn" data-action="edit-lesson" data-id="${l.id}">تعديل</button>
          <button class="action-btn danger" data-action="delete-lesson" data-id="${l.id}">حذف</button>
        </div>
      </div>`;
    })
    .join('');
}

// ─── Lesson editor ───────────────────────────────────────────────────────
// One form instead of a chain of prompt() boxes: the lesson's status is a select
// with two values, so a typo can no longer save a lesson as unpublished, and the
// YouTube link is resolved in place with its own title and thumbnail.
let editingLessonId = null;
let lessonTitleAutoFilled = false;
let editingMediaKnown = true;
let ytLookupToken = 0;
let ytDebounce = 0;

const lessonEl = (id) => document.getElementById(id);

function setLessonError(message) {
  const el = lessonEl('lesson-form-error');
  if (!el) return;
  el.textContent = message || '';
  el.hidden = !message;
}

function renderYouTubePreview(id, titleText = '') {
  const box = lessonEl('yt-preview');
  if (!box) return;
  if (!id) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  lessonEl('yt-thumb').src = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
  lessonEl('yt-title').textContent = titleText || '';
  const state = lessonEl('yt-state');
  state.textContent = titleText ? '' : 'بنجيب عنوان الفيديو…';
  state.className = 'yt-state';
}

// The title comes from YouTube's own oEmbed data through noembed, which is the
// only public endpoint that allows a browser call. If it is unreachable the field
// stays empty and says so; the editor never blocks on the network.
async function fetchYouTubeTitle(id) {
  const token = ++ytLookupToken;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const url = `https://noembed.com/embed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error('lookup failed');
    const data = await res.json();
    if (token !== ytLookupToken) return '';
    return String(data?.title || '');
  } catch {
    return '';
  }
}

async function handleYouTubeInput() {
  const raw = lessonEl('f-lesson-youtube').value.trim();
  if (!raw) {
    renderYouTubePreview('');
    setLessonError('');
    return;
  }
  const id = parseYouTubeId(raw);
  if (!id) {
    renderYouTubePreview('');
    const state = lessonEl('yt-state');
    state.className = 'yt-state is-error';
    setLessonError('اللينك ده مش لينك يوتيوب مفهوم. الصق لينك الفيديو كامل أو امسحه.');
    return;
  }
  setLessonError('');
  renderYouTubePreview(id);
  const title = await fetchYouTubeTitle(id);
  if (title) {
    renderYouTubePreview(id, title);
    const titleInput = lessonEl('f-lesson-title');
    // never overwrite a title the admin typed himself
    if (!titleInput.value.trim() || lessonTitleAutoFilled) {
      titleInput.value = title;
      lessonTitleAutoFilled = true;
    }
  } else {
    const state = lessonEl('yt-state');
    state.textContent = 'معرفناش نجيب العنوان لوحده. اكتبه فوق.';
    state.className = 'yt-state is-error';
  }
}

function openLessonEditor(lesson = null) {
  editingLessonId = lesson?.id || null;
  lessonTitleAutoFilled = false;
  lessonEl('lesson-editor-title').textContent = lesson ? 'تعديل الدرس' : 'إضافة درس جديد';
  lessonEl('f-lesson-title').value = lesson?.title || '';
  lessonEl('f-lesson-description').value = lesson?.description || '';
  lessonEl('f-lesson-price').value = String(lesson?.price ?? 0);
  lessonEl('f-lesson-status').value = lesson?.status === 'unavailable' ? 'unavailable' : 'available';
  // The video lives in lessonContent, not on the lesson, so an edit must load it
  // before the form opens. If it is not loaded yet, the save leaves media alone
  // rather than wiping a video the admin never saw.
  const existingContent = lesson ? app.repo.getLessonContent?.(lesson.id) || null : null;
  const media = existingContent?.media || lesson?.media || null;
  editingMediaKnown = lesson ? Boolean(media) : true;
  const youtubeId = media?.youtubeId || '';
  lessonEl('f-lesson-youtube').value = youtubeId ? `https://www.youtube.com/watch?v=${youtubeId}` : '';
  lessonEl('f-lesson-mp4').value = media?.mp4Url || '';
  setLessonError('');
  renderYouTubePreview(youtubeId, lesson?.thumbnail ? '' : '');
  lessonEl('lesson-editor').hidden = false;
  setTimeout(() => lessonEl('f-lesson-title').focus(), 30);
}

function closeLessonEditor() {
  lessonEl('lesson-editor').hidden = true;
}

async function saveLessonFromEditor() {
  if (!panelReady()) return;
  const title = lessonEl('f-lesson-title').value.trim();
  if (!title) {
    setLessonError('اكتب عنوان الدرس الأول.');
    lessonEl('f-lesson-title').focus();
    return;
  }
  const price = Number(lessonEl('f-lesson-price').value.trim() || 0);
  if (!Number.isFinite(price) || price < 0) {
    setLessonError('السعر لازم يكون رقم صفر أو أكبر.');
    return;
  }
  const youtubeRaw = lessonEl('f-lesson-youtube').value.trim();
  const youtubeId = parseYouTubeId(youtubeRaw);
  if (youtubeRaw && !youtubeId) {
    setLessonError('اللينك ده مش لينك يوتيوب مفهوم. صحّحه أو امسحه.');
    return;
  }
  const mp4Url = lessonEl('f-lesson-mp4').value.trim();
  const payload = {
    title,
    description: lessonEl('f-lesson-description').value.trim(),
    price,
    status: lessonEl('f-lesson-status').value === 'unavailable' ? 'unavailable' : 'available',
  };
  // The thumbnail is not stored on the lesson: its URL contains the video id, and
  // every signed-in student can read the lesson document, so storing it there
  // would hand out the id that the paid content document is hiding.
  if (editingMediaKnown || youtubeId || mp4Url) payload.media = { youtubeId, mp4Url };
  const saveBtn = lessonEl('lesson-save');
  const wasEditing = Boolean(editingLessonId);
  saveBtn.disabled = true;
  try {
    if (wasEditing) app.repo.updateLesson(editingLessonId, payload);
    else app.repo.createLesson(payload);
    refreshLessonsList();
    refreshAttendanceSelect();
    refreshDashboard();
    closeLessonEditor();
    await persist(wasEditing ? 'تم تحديث الدرس' : 'تم إنشاء الدرس بنجاح');
  } catch (error) {
    setLessonError(describeRefusal(error));
  } finally {
    saveBtn.disabled = false;
  }
}

function deleteLesson(id) {
  const lesson = app.repo.getLesson(id);
  if (!lesson) return;
  if (confirmAction(`هل تريد حذف الدرس "${lesson.title}"؟ سيتم حذف الحضور والمشتريات المرتبطة به.`)) {
    app.repo.deleteLesson(id);
    refreshLessonsList();
    refreshAttendanceSelect();
    if (selectedAttendanceLesson === id) {
      selectedAttendanceLesson = null;
      refreshAttendanceTable();
    }
    refreshDashboard();
    persist('تم حذف الدرس');
  }
}

// ─── Attendance ───────────────────────────────────────────────────────────

function refreshAttendanceSelect() {
  const select = document.getElementById('attendance-lesson-select');
  if (!select) return;
  const lessons = app.repo.listLessons();
  const currentVal = select.value;
  select.innerHTML = '<option value="">اختر درساً...</option>' + lessons.map((l) => `<option value="${l.id}">${l.title}</option>`).join('');
  if (currentVal && lessons.find((l) => l.id === currentVal)) {
    select.value = currentVal;
  }
}

function refreshAttendanceTable() {
  const container = document.getElementById('attendance-content');
  if (!selectedAttendanceLesson) {
    container.innerHTML = '<div class="empty-message">لم يتم اختيار درس بعد</div>';
    return;
  }

  const rows = app.attendance.getLessonAttendance(selectedAttendanceLesson);
  if (!rows.length) {
    container.innerHTML = '<div class="empty-message">لا يوجد طلاب مسجلون</div>';
    return;
  }

  container.innerHTML = `
    <div class="table-header">
      <div>الطالب</div>
      <div>الحالة</div>
      <div>تاريخ التحديث</div>
      <div>الإجراء</div>
    </div>
    <div class="table-body">
      ${rows
        .map((r) => `
          <div class="student-row">
            <div class="student-name">${r.student.name}</div>
            <div>
              <span class="status-badge ${r.status === 'present' ? 'present' : r.status === 'absent' ? 'absent' : 'unknown'}">
                ${r.status === 'present' ? 'حاضر' : r.status === 'absent' ? 'غائب' : 'غير محدد'}
              </span>
            </div>
            <div class="row-date">${r.updatedAt ? formatDateTime(r.updatedAt) : '—'}</div>
            <div class="student-actions">
              <button class="action-btn" data-action="mark-present" data-id="${r.student.id}">حاضر</button>
              <button class="action-btn" data-action="mark-absent" data-id="${r.student.id}">غائب</button>
            </div>
          </div>
        `)
        .join('')}
    </div>
  `;
}

function handleAttendanceMark(action, studentId) {
  const status = action === 'mark-present' ? 'present' : 'absent';
  app.attendance.markAttendance(studentId, selectedAttendanceLesson, status);
  showToast(status === 'present' ? 'تم تسجيل حضور الطالب' : 'تم تسجيل غياب الطالب');
  refreshAttendanceTable();
  refreshDashboard();
}

// ─── Recharge Codes ───────────────────────────────────────────────────────

function refreshRechargeTable() {
  const container = document.getElementById('recharge-table');
  const codes = app.recharge.listCodes().slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  if (!codes.length) {
    container.innerHTML = '<div class="empty-message">لا توجد أكواد شحن</div>';
    return;
  }

  container.innerHTML = codes
    .map((c) => {
      const student = c.usedBy ? app.repo.getStudent(c.usedBy) : null;
      return `<div class="student-row">
        <div class="student-code">${c.code}</div>
        <div>${num(c.amount)} ج.م</div>
        <div>
          <span class="status-badge ${c.status === 'used' ? 'used' : 'unused'}">${c.status === 'used' ? 'تم الاستخدام' : 'غير مستخدم'}</span>
        </div>
        <div>${student?.name || '—'}</div>
        <div class="row-date">${formatDate(c.createdAt)}</div>
        <div class="student-actions">
          ${c.status === 'used'
            ? '<span class="muted-note">مستخدم — بيتحفظ</span>'
            : `<button class="action-btn danger" data-action="delete-code" data-id="${c.id}">حذف</button>`}
        </div>
      </div>`;
    })
    .join('');
}

function generateRechargeCodes() {
  if (!panelReady()) return;
  const amount = Number(document.getElementById('recharge-amount').value);
  const count = Number(document.getElementById('recharge-count').value);
  if (!amount || amount <= 0) {
    showToast('المبلغ يجب أن يكون أكبر من صفر', 'error');
    return;
  }
  if (!count || count < 1) {
    showToast('عدد الأكواد غير صالح', 'error');
    return;
  }

  try {
    const codes = app.recharge.generateCodes({ amount, count });
    showToast(`تم توليد ${codes.length} كود شحن بنجاح`);
    refreshRechargeTable();
  refreshPendingRecharges();
    refreshDashboard();
  } catch (err) {
    showToast(describeRefusal(err), 'error');
  }
}

function purgeTransactions() {
  if (!panelReady()) return;
  const select = document.getElementById('transaction-purge-type');
  const type = select ? select.value : 'all';
  const label =
    type === 'recharge' ? 'معاملات الشحن' : type === 'purchase' ? 'معاملات الشراء' : 'كل المعاملات';
  const rows = app.repo.listTransactions().filter((t) => type === 'all' || t.type === type);

  if (!rows.length) {
    showToast(`مفيش ${label}`, 'error');
    return;
  }

  if (
    !confirmAction(
      `هتحذف ${rows.length} من ${label} نهائياً. الرصيد مش هيتغير ومفيش رجوع بعد الحذف. متأكد؟`,
    )
  ) {
    return;
  }

  const removed = app.repo.deleteTransactions(rows.map((t) => t.id));
  showToast(`تم حذف ${removed} معاملة`);
  refreshTransactionsTable();
  refreshDashboard();
}

// One row at a time. Deleting a transaction removes the record only: the wallet
// balance is never touched by this, which is his rule.
function deleteTransaction(id) {
  if (!panelReady()) return;
  const row = app.repo.listTransactions().find((t) => String(t.id) === String(id));
  if (!row) return;
  const student = app.repo.getStudent(row.studentId);
  const label = row.type === 'recharge' ? 'شحن' : 'شراء';
  if (!confirmAction(`حذف معاملة ${label} بمبلغ ${row.amount} ج.م${student ? ` للطالب ${student.name}` : ''}؟ الرصيد مش هيتغير.`)) {
    return;
  }
  app.repo.deleteTransactions([id]);
  refreshTransactionsTable();
  refreshDashboard();
  persist('تم حذف المعاملة. الرصيد زي ما هو.');
}

function deleteRechargeCode(id) {
  if (!panelReady()) return;
  const code = app.recharge.listCodes().find((c) => String(c.id) === String(id));
  if (!code) return;
  if (code.status === 'used') {
    showToast('الكود ده مستخدم في شحن رصيد، مش بيتحذف.', 'error');
    return;
  }
  if (!confirmAction(`حذف كود الشحن ${code.code} (${code.amount} ج.م)؟`)) return;
  app.repo.deleteRechargeCode(id);
  refreshRechargeTable();
  refreshDashboard();
  persist('تم حذف كود الشحن');
}

// ─── Transactions ─────────────────────────────────────────────────────────

function refreshTransactionsTable() {
  const container = document.getElementById('transactions-table');
  const search = (document.getElementById('transaction-search')?.value || '').toLowerCase();
  let transactions = app.repo
    .listTransactions()
    .filter((t) => {
      const student = app.repo.getStudent(t.studentId);
      return t.id.toLowerCase().includes(search) || (student && student.name.toLowerCase().includes(search)) || String(t.amount).includes(search);
    })
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  if (!transactions.length) {
    container.innerHTML = '<div class="empty-message">لا توجد معاملات</div>';
    return;
  }

  container.innerHTML = transactions
    .map((t) => {
      const student = app.repo.getStudent(t.studentId);
      return `<div class="student-row">
        <div>${t.type === 'recharge' ? 'شحن' : 'شراء'}</div>
        <div>${num(t.amount)} ج.م</div>
        <div>${student?.name || '—'}</div>
        <div>${t.balanceAfter === null || t.balanceAfter === undefined ? '—' : `${num(t.balanceAfter)} ج.م`}</div>
        <div class="row-date">${formatDateTime(t.createdAt)}</div>
        <div class="student-actions">
          <button class="action-btn danger" data-action="delete-transaction" data-id="${t.id}">حذف</button>
        </div>
      </div>`;
    })
    .join('');
}

// ─── Resources ────────────────────────────────────────────────────────────

function refreshResourcesList() {
  const container = document.getElementById('resources-list');
  const resources = app.repo.listResources();

  if (!resources.length) {
    container.innerHTML = '<div class="empty-message">لا توجد مصادر تعليمية</div>';
    return;
  }

  container.innerHTML = resources
    .map((r) => {
      const lesson = app.repo.getLesson(r.lessonId);
      return `<div class="lesson-item glass">
        <div class="lesson-item-info">
          <h4>${escapeHtml(r.title || 'مصدر')}</h4>
          <p>مرتبط بـ: ${escapeHtml(lesson?.title || 'غير محدد')}</p>
          <div class="lesson-meta">
            <span>${escapeHtml(r.type || 'ملف')}</span>
            <a href="${escapeHtml(r.url || '#')}" target="_blank" rel="noopener" class="resource-link">فتح الرابط</a>
          </div>
        </div>
        <div class="lesson-actions">
          <button class="action-btn danger" data-action="delete-resource" data-id="${r.id}">حذف</button>
        </div>
      </div>`;
    })
    .join('');
}

function addResource() {
  const title = promptInput('عنوان المصدر');
  if (!title) return;
  const url = promptInput('رابط المصدر (PDF, MP4, etc.)');
  if (!url) return;
  const type = window.prompt('النوع (pdf, file, image)', 'pdf') || 'file';
  const lessons = app.repo.listLessons();
  let lessonId = '';
  if (lessons.length) {
    lessonId = window.prompt('اختر درساً من الأرقام التالية: ' + lessons.map((l) => `${l.id} - ${l.title}`).join('\n'));
    lessonId = lessons.find((l) => String(l.id) === lessonId)?.id || '';
  }

  app.repo.createResource({ title, url, type, lessonId });
  showToast('تم إضافة المصدر');
  refreshResourcesList();
}

// ─── Announcements ────────────────────────────────────────────────────────

function refreshAnnouncementsList() {
  const container = document.getElementById('announcements-list');
  const announcements = app.repo.listAnnouncements().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  if (!announcements.length) {
    container.innerHTML = '<div class="empty-message">لا توجد إعلانات</div>';
    return;
  }

  container.innerHTML = announcements
    .map((a) => `<div class="lesson-item glass">
      <div class="lesson-item-info">
        <h4>${escapeHtml(a.title)} ${a.published ? '' : '<span class="status-badge unpublished">(غير منشور)</span>'}</h4>
        ${a.body ? `<p>${escapeHtml(a.body)}</p>` : ''}
        <div class="lesson-meta">
          <span>الجمهور: ${a.audience === 'all' ? 'كل الطلاب' : 'مجموعة محددة'}</span>
          <span>${formatDate(a.createdAt)}</span>
        </div>
      </div>
      <div class="lesson-actions">
        <button class="action-btn" data-action="toggle-announcement" data-id="${a.id}">${a.published ? 'إلغاء نشر' : 'نشر'}</button>
        <button class="action-btn danger" data-action="delete-announcement" data-id="${a.id}">حذف</button>
      </div>
    </div>`)
    .join('');
}

function addAnnouncement() {
  const title = promptInput('عنوان الإعلان');
  if (!title) return;
  const body = promptInput('نص الإعلان');
  if (!body) return;
  const published = window.confirm('هل تريد نشر الإعلان فوراً؟');
  app.repo.createAnnouncement({ title, body, published });
  showToast('تم إنشاء الإعلان');
  refreshAnnouncementsList();
  refreshDashboard();
}

function toggleAnnouncement(id) {
  const a = app.repo.getAnnouncement(id);
  if (!a) return;
  app.repo.updateAnnouncement(id, { published: !a.published });
  refreshAnnouncementsList();
}

function deleteAnnouncement(id) {
  if (confirmAction('هل تريد حذف هذا الإعلان؟')) {
    app.repo.deleteAnnouncement(id);
    refreshAnnouncementsList();
  }
}

// ─── Exams ────────────────────────────────────────────────────────────────

function examTypeLabel(type) {
  return type === 'lesson' ? 'امتحان حصة' : 'امتحان شامل';
}

function refreshExamsList() {
  const container = document.getElementById('exams-list');
  const exams = app.repo.listExams().sort((a, b) => new Date(b.date || b.createdAt) - new Date(a.date || a.createdAt));

  if (!exams.length) {
    container.innerHTML = '<div class="empty-message">لا توجد امتحانات بعد</div>';
    return;
  }

  const grades = app.repo.listGrades();
  container.innerHTML = exams
    .map((e) => {
      const lesson = e.lessonId ? app.repo.getLesson(e.lessonId) : null;
      const marked = grades.filter((g) => String(g.examId) === String(e.id) && g.score !== null && g.score !== undefined).length;
      return `<div class="lesson-item glass">
        <div class="lesson-item-info">
          <h4>${escapeHtml(e.title)} <span class="badge ${e.type === 'lesson' ? 'free' : 'purchased'}">${examTypeLabel(e.type)}</span></h4>
          <p>${lesson ? escapeHtml(lesson.title) : 'امتحان عام'}${e.date ? ` — ${escapeHtml(e.date)}` : ''}</p>
          <div class="lesson-meta">
            <span>من ${Number(e.maxScore) || 0}</span>
            <span>${marked} درجة مرصودة</span>
            <span>${e.published ? 'منشور' : 'مسودة'}</span>
          </div>
        </div>
        <div class="lesson-actions">
          <button class="action-btn" data-action="exam-grades" data-id="${e.id}">الدرجات</button>
          <button class="action-btn" data-action="edit-exam" data-id="${e.id}">تعديل</button>
          <button class="action-btn danger" data-action="delete-exam" data-id="${e.id}">حذف</button>
        </div>
      </div>`;
    })
    .join('');
}

function deleteExam(id) {
  const exam = app.repo.getExam(id);
  if (!exam) return;
  if (confirmAction(`هل تريد حذف "${exam.title}" وكل درجاته؟`)) {
    app.repo.deleteExam(id);
    refreshExamsList();
    renderAnalytics();
    persist('تم حذف الامتحان');
  }
}

// ─── Exam editor ─────────────────────────────────────────────────────────
let editingExamId = null;
const examEl = (id) => document.getElementById(id);

function setExamError(message) {
  const el = examEl('exam-form-error');
  if (!el) return;
  el.textContent = message || '';
  el.hidden = !message;
}

function refreshExamLessonOptions(selectedId = '') {
  const select = examEl('f-exam-lesson');
  if (!select) return;
  const lessons = app.repo.listLessons();
  select.innerHTML =
    '<option value="">بدون حصة محددة</option>' +
    lessons.map((l) => `<option value="${l.id}"${l.id === selectedId ? ' selected' : ''}>${escapeHtml(l.title)}</option>`).join('');
}

function openExamEditor(exam = null) {
  editingExamId = exam?.id || null;
  examEl('exam-editor-title').textContent = exam ? 'تعديل الامتحان' : 'امتحان جديد';
  examEl('f-exam-title').value = exam?.title || '';
  examEl('f-exam-type').value = exam?.type === 'lesson' ? 'lesson' : 'comprehensive';
  examEl('f-exam-max').value = String(exam?.maxScore ?? 20);
  examEl('f-exam-date').value = exam?.date || new Date().toISOString().split('T')[0];
  // A new exam starts as a draft. An exam that shows a mark to students before
  // he meant it is worse than one he forgets to publish, and the list flags
  // drafts plainly so forgetting is visible rather than silent.
  examEl('f-exam-published').checked = exam ? exam.published === true : false;
  refreshExamLessonOptions(exam?.lessonId || '');
  examEl('exam-lesson-field').hidden = examEl('f-exam-type').value !== 'lesson';
  setExamError('');
  examEl('exam-editor').hidden = false;
  setTimeout(() => examEl('f-exam-title').focus(), 30);
}

function closeExamEditor() {
  examEl('exam-editor').hidden = true;
}

async function saveExamFromEditor() {
  if (!panelReady()) return;
  const title = examEl('f-exam-title').value.trim();
  if (!title) {
    setExamError('اكتب عنوان الامتحان.');
    return;
  }
  const maxScore = Number(examEl('f-exam-max').value.trim() || 0);
  if (!Number.isFinite(maxScore) || maxScore <= 0) {
    setExamError('الدرجة النهائية لازم تكون رقم أكبر من صفر.');
    return;
  }
  const type = examEl('f-exam-type').value === 'lesson' ? 'lesson' : 'comprehensive';
  const payload = {
    title,
    type,
    lessonId: type === 'lesson' ? examEl('f-exam-lesson').value : '',
    date: examEl('f-exam-date').value || new Date().toISOString().split('T')[0],
    maxScore,
    published: examEl('f-exam-published').checked,
  };
  const saveBtn = examEl('exam-save');
  const wasEditing = Boolean(editingExamId);
  saveBtn.disabled = true;
  try {
    if (wasEditing) app.repo.updateExam(editingExamId, payload);
    else app.repo.createExam(payload);
    refreshExamsList();
    renderAnalytics();
    closeExamEditor();
    await persist(wasEditing ? 'تم تحديث الامتحان' : 'تم إنشاء الامتحان');
  } catch (error) {
    setExamError(describeRefusal(error));
  } finally {
    saveBtn.disabled = false;
  }
}

// ─── Grades for one exam ─────────────────────────────────────────────────
let gradingExamId = null;

function openExamGrades(exam) {
  gradingExamId = exam.id;
  examEl('exam-grades-title').textContent = `درجات: ${exam.title}`;
  examEl('exam-grades-hint').textContent =
    `الدرجة النهائية ${Number(exam.maxScore) || 0}. اكتب درجة كل طالب، ولو الطالب لسه مامتحنش سيبها فاضية.`;
  const students = app.repo.listStudents().slice().sort((a, b) => String(a.grade || '').localeCompare(String(b.grade || '')) || a.name.localeCompare(b.name));
  const grades = app.repo.listGradesForExam(exam.id);
  const byStudent = new Map(grades.map((g) => [String(g.studentId), g]));

  examEl('exam-grades-table').innerHTML = students.length
    ? students
        .map((st) => {
          const g = byStudent.get(String(st.id));
          const value = g && g.score !== null && g.score !== undefined ? g.score : '';
          return `<label class="grade-row">
            <span class="grade-name">${escapeHtml(st.name)}<em>${escapeHtml(st.code)}</em></span>
            <span class="grade-class">${st.grade ? escapeHtml(st.grade) : '—'}</span>
            <input type="number" class="grade-input" min="0" max="${Number(exam.maxScore) || ''}" step="0.5" inputmode="decimal"
                   data-student="${st.id}" value="${value}" placeholder="—">
          </label>`;
        })
        .join('')
    : '<div class="empty-message">لا يوجد طلاب بعد</div>';
  examEl('exam-grades').hidden = false;
}

async function saveGrade(input) {
  const exam = app.repo.getExam(gradingExamId);
  if (!exam) return;
  const raw = input.value.trim();
  const score = raw === '' ? null : Number(raw);
  if (score !== null) {
    if (!Number.isFinite(score) || score < 0) {
      showToast('الدرجة لازم تكون رقم صفر أو أكبر', 'error');
      return;
    }
    if (Number(exam.maxScore) && score > Number(exam.maxScore)) {
      showToast(`الدرجة أكبر من النهائي (${exam.maxScore})`, 'error');
      return;
    }
  }
  input.classList.add('is-busy');
  try {
    app.repo.setGrade({ examId: exam.id, studentId: input.dataset.student, score });
    await persist(score === null ? 'تم مسح الدرجة' : 'تم حفظ الدرجة');
    refreshExamsList();
    renderAnalytics();
  } catch (error) {
    showToast(describeRefusal(error), 'error');
  } finally {
    input.classList.remove('is-busy');
  }
}


// ─── Grade analytics ─────────────────────────────────────────────────────
// Everything here is computed from the exams and grades that already exist: no
// new fields, no migration. The rules of the house are that a number is only
// called an average when it is over three students, a trend only exists when
// there are two exams to compare, and an empty screen says what it needs.

// Arabic agreement: 1, 2, 3-10 and 11+ each take a different form, and a wrong
// one reads as machine-written to anyone who speaks the language.
function arabicCount(n, forms) {
  const count = Math.abs(Math.round(Number(n) || 0));
  if (count === 1) return forms.one;
  if (count === 2) return forms.two;
  if (count >= 3 && count <= 10) return `${count} ${forms.few}`;
  return `${count} ${forms.many}`;
}

const pointsLabel = (n) => arabicCount(n, { one: 'نقطة واحدة', two: 'نقطتان', few: 'نقاط', many: 'نقطة' });
const examsLabel = (n) => arabicCount(n, { one: 'امتحان واحد', two: 'امتحانان', few: 'امتحانات', many: 'امتحان' });
const studentsLabel = (n) => arabicCount(n, { one: 'طالب واحد', two: 'طالبان', few: 'طلاب', many: 'طالب' });

function percentOf(grade, exam) {
  const max = Number(exam?.maxScore) || 0;
  if (!max || grade?.score === null || grade?.score === undefined) return null;
  return (Number(grade.score) / max) * 100;
}

function averageOf(values) {
  const clean = values.filter((v) => Number.isFinite(v));
  if (!clean.length) return null;
  return clean.reduce((a, b) => a + b, 0) / clean.length;
}

// "متوسط" is a claim. Under three students it is a number, and it is labelled as
// what it is instead.
function averageLabel(count) {
  if (count === 1) return 'درجة طالب واحد';
  if (count === 2) return 'متوسط طالبين';
  return 'المتوسط';
}

function distributionSvg(values) {
  const buckets = [0, 0, 0, 0];
  values.forEach((v) => {
    if (!Number.isFinite(v)) return;
    const i = Math.min(3, Math.max(0, Math.floor(v / 25)));
    buckets[i] += 1;
  });
  const max = Math.max(...buckets, 1);
  const w = 8;
  const gap = 6;
  const height = 34;
  const bars = buckets
    .map((count, i) => {
      const h = Math.max(2, Math.round((count / max) * height));
      const x = i * (w + gap);
      const y = height - h;
      const tone = ['#ff8a8a', '#ffd479', '#8c78ff', '#7ee2b8'][i];
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${tone}" opacity="${count ? 0.95 : 0.25}"></rect>`;
    })
    .join('');
  return `<svg class="dist-svg" width="${4 * w + 3 * gap}" height="${height}" viewBox="0 0 ${4 * w + 3 * gap} ${height}" role="img" aria-label="توزيع الدرجات">
    ${bars}
  </svg>`;
}

function renderAnalytics() {
  const container = document.getElementById('analytics-body');
  if (!container) return;

  const exams = app.repo.listExams();
  const grades = app.repo.listGrades().filter((g) => g.score !== null && g.score !== undefined);
  const students = app.repo.listStudents();

  if (!grades.length) {
    container.innerHTML = `
      <div class="analytics-empty glass">
        <h3>مفيش بيانات كفاية لسه</h3>
        <p>الشاشة دي بتحسب من الدرجات اللي بترصدها. رصّد درجات امتحان واحد على الأقل، وامتحانين لو عايز تشوف الطالب بيطلع ولا بينزل.</p>
        <p class="analytics-hint">بتظهر هنا: متوسط كل امتحان، وتفاوت الدرجات، وكام طالب تحت النصف، وأضعف حصة، واتجاه كل طالب.</p>
      </div>`;
    return;
  }

  const byExam = new Map();
  grades.forEach((g) => {
    const key = String(g.examId);
    if (!byExam.has(key)) byExam.set(key, []);
    byExam.get(key).push(g);
  });

  const examRows = exams
    .map((exam) => {
      const rows = byExam.get(String(exam.id)) || [];
      const percents = rows.map((g) => percentOf(g, exam)).filter((v) => v !== null);
      return { exam, rows, percents };
    })
    .filter((r) => r.percents.length)
    .sort((a, b) => new Date(b.exam.date || b.exam.createdAt) - new Date(a.exam.date || a.exam.createdAt));

  const totalGraded = examRows.reduce((sum, r) => sum + r.percents.length, 0);
  const overall = averageOf(examRows.flatMap((r) => r.percents));

  const examCards = examRows
    .map(({ exam, percents }) => {
      const avg = averageOf(percents);
      const min = Math.min(...percents);
      const max = Math.max(...percents);
      const under = percents.filter((p) => p < 50).length;
      const lesson = exam.lessonId ? app.repo.getLesson(exam.lessonId) : null;
      return `
      <article class="analytics-card glass">
        <div class="analytics-card-head">
          <div>
            <h4>${escapeHtml(exam.title)}</h4>
            <p class="analytics-meta">
              <span class="meta-part">${exam.type === 'lesson' ? 'امتحان حصة' : 'امتحان شامل'}</span>
              ${lesson ? `<span class="meta-part">${escapeHtml(lesson.title)}</span>` : ''}
              ${exam.date ? `<span class="meta-date">${escapeHtml(exam.date)}</span>` : ''}
            </p>
          </div>
          <figure class="dist-figure">
            ${distributionSvg(percents)}
            <figcaption>توزيع الدرجات</figcaption>
          </figure>
        </div>
        <div class="analytics-figures">
          <div><span>${averageLabel(percents.length)}</span><strong>${Math.round(avg)}%</strong></div>
          <div><span>الطلاب</span><strong>${percents.length}</strong></div>
          <div><span>أقل درجة</span><strong>${Math.round(min)}%</strong></div>
          <div><span>أعلى درجة</span><strong>${Math.round(max)}%</strong></div>
          <div class="${under ? 'is-warn' : ''}"><span>تحت 50%</span><strong>${under}</strong></div>
        </div>
      </article>`;
    })
    .join('');

  // Which lesson the class struggles in: only lesson exams, and only lessons with
  // enough marks to say anything.
  const lessonGroups = new Map();
  examRows
    .filter(({ exam }) => exam.type === 'lesson' && exam.lessonId)
    .forEach(({ exam, percents }) => {
      const key = String(exam.lessonId);
      if (!lessonGroups.has(key)) lessonGroups.set(key, []);
      lessonGroups.get(key).push(...percents);
    });
  const lessonRows = [...lessonGroups.entries()]
    .map(([lessonId, percents]) => ({
      lesson: app.repo.getLesson(lessonId),
      percents,
      avg: averageOf(percents),
    }))
    .filter((r) => r.lesson)
    .sort((a, b) => a.avg - b.avg);

  const lessonBlock = lessonRows.length
    ? `<div class="analytics-block glass">
        <h3>أضعف الحصص</h3>
        <p class="analytics-hint">مرتبة من الأضعف. الحصة اللي فوق هي اللي محتاجة إعادة شرح.</p>
        ${lessonRows
          .map(
            (r, i) => `<div class="lesson-bar-row">
              <span class="lesson-bar-name">${escapeHtml(r.lesson.title)}</span>
              <div class="lesson-bar"><span style="width:${Math.max(2, Math.round(r.avg))}%"></span></div>
              <span class="lesson-bar-value">${Math.round(r.avg)}%</span>
              <span class="lesson-bar-count">${studentsLabel(r.percents.length)}</span>
            </div>`,
          )
          .join('')}
      </div>`
    : '';

  // Per student: average across the exams they sat, and a direction only when
  // there are two marks to compare.
  const studentRows = students
    .map((st) => {
      const mine = examRows
        .map(({ exam, rows }) => {
          const g = rows.find((r) => String(r.studentId) === String(st.id));
          if (!g) return null;
          const p = percentOf(g, exam);
          return p === null ? null : { p, date: new Date(exam.date || exam.createdAt).getTime(), title: exam.title };
        })
        .filter(Boolean)
        .sort((a, b) => a.date - b.date);
      if (!mine.length) return null;
      const avg = averageOf(mine.map((m) => m.p));
      const first = mine[0].p;
      const last = mine[mine.length - 1].p;
      const delta = mine.length >= 2 ? last - first : null;
      return { student: st, avg, count: mine.length, delta };
    })
    .filter(Boolean)
    .sort((a, b) => b.avg - a.avg);

  const studentBlock = studentRows.length
    ? `<div class="analytics-block glass">
        <h3>الطلاب</h3>
        <p class="analytics-hint">${studentRows.length >= 3 ? 'مرتبين من الأعلى.' : 'أقل من ثلاثة طلاب رصدتلهم درجات، فمفيش مقارنة بينهم.'}</p>
        <div class="student-grade-table">
          ${studentRows
            .map((r) => {
              const trend =
                r.delta === null
                  ? '<span class="trend none">امتحان واحد</span>'
                  : r.delta > 3
                    ? `<span class="trend up">▲ ${pointsLabel(r.delta)}</span>`
                    : r.delta < -3
                      ? `<span class="trend down">▼ ${pointsLabel(Math.abs(r.delta))}</span>`
                      : '<span class="trend flat">ثابت</span>';
              return `<div class="student-grade-row">
                <span class="sg-name">${escapeHtml(r.student.name)}<em>${escapeHtml(r.student.code || '')}</em></span>
                <span class="sg-avg">${Math.round(r.avg)}%</span>
                <span class="sg-count">${examsLabel(r.count)}</span>
                ${trend}
              </div>`;
            })
            .join('')}
        </div>
      </div>`
    : '';

  container.innerHTML = `
    <div class="analytics-summary glass">
      <div><span>امتحانات فيها درجات</span><strong>${examRows.length}</strong></div>
      <div><span>درجات مرصودة</span><strong>${totalGraded}</strong></div>
      <div><span>${totalGraded >= 3 ? 'المتوسط العام' : 'المتوسط العام (عينة صغيرة)'}</span><strong>${overall === null ? '—' : Math.round(overall) + '%'}</strong></div>
    </div>
    ${examRows.length ? `<div class="analytics-grid">${examCards}</div>` : ''}
    ${lessonBlock}
    ${studentBlock}
  `;
}

// ─── Settings ─────────────────────────────────────────────────────────────

function loadSettings() {
  const settings = app.repo.getSettings();
  document.getElementById('setting-teacher-name').value = settings.platform?.teacher?.name || '';
  document.getElementById('setting-teacher-title').value = settings.platform?.teacher?.title || '';
  document.getElementById('setting-email').value = settings.platform?.contact?.email || '';
  document.getElementById('setting-phone').value = settings.platform?.contact?.phone || '';
}

function saveSettings() {
  const settings = app.repo.getSettings();
  app.repo.saveSettings({
    ...settings,
    platform: {
      ...settings.platform,
      teacher: {
        name: document.getElementById('setting-teacher-name').value,
        title: document.getElementById('setting-teacher-title').value,
      },
      contact: {
        email: document.getElementById('setting-email').value,
        phone: document.getElementById('setting-phone').value,
      },
    },
  });
  showToast('تم حفظ الإعدادات');
}

// ─── Event Binding ────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
  boot().catch((error) => {
    console.error('[admin] boot failed', error);
    showAdminLogin('تعذر تحميل لوحة التحكم. راجع الاتصال وجرّب تاني.');
  });
});

async function boot() {
  app = await initApp();
  if (!app.isAdmin) {
    showAdminLogin();
    return;
  }
  hideAdminLogin();
  startDashboard();
}

function startDashboard() {
  if (dashboardStarted) return;
  dashboardStarted = true;
  // Real signed-in data is loaded now, so the panel is safe to use.
  document.body.classList.add('admin-ready');

  refreshDashboard();
  refreshStudentsTable();
  refreshLessonsList();
  refreshAttendanceSelect();
  refreshAttendanceTable();
  refreshRechargeTable();
  // Without this the pending list keeps its empty placeholder until the admin
  // happens to generate a code, so a request a student filed never shows up.
  refreshPendingRecharges();
  refreshTransactionsTable();
  refreshResourcesList();
  refreshAnnouncementsList();
  refreshExamsList();
  loadSettings();

  // Dashboard
  document.getElementById('add-student-btn').addEventListener('click', addStudent);
  document.getElementById('student-search').addEventListener('input', refreshStudentsTable);
  document.getElementById('student-form').addEventListener('submit', saveStudentForm);
  document.getElementById('student-modal').addEventListener('click', (e) => {
    if (e.target.id === 'student-modal' || e.target.closest('[data-close-modal]')) closeStudentModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !document.getElementById('student-modal').hidden) closeStudentModal();
    if (e.key === 'Escape' && !document.getElementById('lesson-editor').hidden) closeLessonEditor();
  });
  document.getElementById('cred-close').addEventListener('click', () => {
    if (confirmAction('قفلت بيانات الدخول؟ كلمة المرور مش هتظهر تاني في الصفحة دي.')) closeCredentialsModal();
  });
  document.getElementById('cred-copy').addEventListener('click', async () => {
    const text = `كود الدخول: ${document.getElementById('cred-code').textContent}\nكلمة المرور: ${document.getElementById('cred-password').textContent}`;
    try {
      await navigator.clipboard.writeText(text);
      showToast('تم نسخ بيانات الدخول');
    } catch {
      showToast('النسخ مش شغال في المتصفح ده. اكتبهم من النافذة.', 'error');
    }
  });
  document.getElementById('cred-reset').addEventListener('click', (e) => {
    sendResetForStudent(e.currentTarget.dataset.id);
  });
  document.getElementById('students-table').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    handleStudentAction(btn.dataset.action, btn.dataset.id);
  });

  // Lessons
  document.getElementById('add-lesson-btn').addEventListener('click', () => openLessonEditor());
  document.getElementById('lesson-form').addEventListener('submit', (event) => {
    event.preventDefault();
    saveLessonFromEditor();
  });
  document.getElementById('lesson-editor').addEventListener('click', (event) => {
    if (event.target.id === 'lesson-editor' || event.target.closest('[data-close-modal]')) closeLessonEditor();
  });
  document.getElementById('f-lesson-youtube').addEventListener('input', () => {
    clearTimeout(ytDebounce);
    ytDebounce = setTimeout(handleYouTubeInput, 400);
  });
  document.getElementById('f-lesson-youtube').addEventListener('paste', () => {
    clearTimeout(ytDebounce);
    setTimeout(handleYouTubeInput, 60);
  });
  document.getElementById('lesson-search').addEventListener('input', refreshLessonsList);
  document.getElementById('lessons-list').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.action === 'edit-lesson') openLessonEditor(app.repo.getLesson(btn.dataset.id));
    if (btn.dataset.action === 'delete-lesson') deleteLesson(btn.dataset.id);
  });

  // Attendance
  document.getElementById('attendance-lesson-select').addEventListener('change', (e) => {
    selectedAttendanceLesson = e.target.value || null;
    refreshAttendanceTable();
  });
  document.getElementById('attendance-content').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn || !selectedAttendanceLesson) return;
    handleAttendanceMark(btn.dataset.action, btn.dataset.id);
  });

  // Recharge
  document.getElementById('generate-recharge-btn').addEventListener('click', generateRechargeCodes);
  document.getElementById('transaction-purge-btn').addEventListener('click', purgeTransactions);
  document.getElementById('pending-recharges-table').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    handleRechargeDecision(btn.dataset.action, btn.dataset.id);
  });

  // Transactions
  document.getElementById('transaction-search').addEventListener('input', refreshTransactionsTable);
  document.getElementById('transactions-table').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action="delete-transaction"]');
    if (btn) deleteTransaction(btn.dataset.id);
  });
  document.getElementById('recharge-table').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action="delete-code"]');
    if (btn) deleteRechargeCode(btn.dataset.id);
  });

  // Resources
  document.getElementById('add-resource-btn').addEventListener('click', addResource);
  document.getElementById('resources-list').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.action === 'delete-resource' && confirmAction('حذف هذا المصدر؟')) {
      app.repo.deleteResource(btn.dataset.id);
      refreshResourcesList();
    }
  });

  // Announcements
  document.getElementById('add-announcement-btn').addEventListener('click', addAnnouncement);
  document.getElementById('announcements-list').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.action === 'toggle-announcement') toggleAnnouncement(btn.dataset.id);
    if (btn.dataset.action === 'delete-announcement') deleteAnnouncement(btn.dataset.id);
  });

  // Exams
  document.getElementById('add-exam-btn').addEventListener('click', () => openExamEditor());
  document.getElementById('exam-form').addEventListener('submit', (event) => {
    event.preventDefault();
    saveExamFromEditor();
  });
  document.getElementById('f-exam-type').addEventListener('change', (event) => {
    document.getElementById('exam-lesson-field').hidden = event.target.value !== 'lesson';
  });
  document.getElementById('exam-editor').addEventListener('click', (event) => {
    if (event.target.id === 'exam-editor' || event.target.closest('[data-close-modal]')) closeExamEditor();
  });
  document.getElementById('student-attendance').addEventListener('click', (event) => {
    if (event.target.id === 'student-attendance' || event.target.closest('[data-close-modal]')) {
      document.getElementById('student-attendance').hidden = true;
      return;
    }
    const btn = event.target.closest('.att-btn');
    if (btn) markAttendanceFromSheet(btn.closest('.attendance-line'), btn.dataset.status);
  });
  document.getElementById('exam-grades').addEventListener('click', (event) => {
    if (event.target.id === 'exam-grades' || event.target.closest('[data-close-modal]')) document.getElementById('exam-grades').hidden = true;
  });
  document.getElementById('exam-grades-table').addEventListener('change', (event) => {
    const input = event.target.closest('.grade-input');
    if (input) saveGrade(input);
  });
  document.getElementById('exams-list').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.action === 'delete-exam') deleteExam(btn.dataset.id);
    if (btn.dataset.action === 'edit-exam') openExamEditor(app.repo.getExam(btn.dataset.id));
    if (btn.dataset.action === 'exam-grades') openExamGrades(app.repo.getExam(btn.dataset.id));
  });

  // Analytics re-renders when he opens the section, so it is never stale.
  document.querySelector('.admin-nav a[href="#analytics"]')?.addEventListener('click', () => {
    renderAnalytics();
  });

  // Settings
  document.getElementById('save-settings-btn').addEventListener('click', saveSettings);

}

// ─── Admin sign-in ────────────────────────────────────────────────────────

function showAdminLogin(message = '') {
  const gate = document.getElementById('admin-login');
  if (!gate) return;
  gate.hidden = false;
  document.body.classList.add('admin-ready');
  document.getElementById('admin-app').hidden = true;
  document.querySelector('.admin-nav')?.setAttribute('hidden', '');
  const errorEl = document.getElementById('admin-login-error');
  errorEl.textContent = message;
  errorEl.hidden = !message;
}

function hideAdminLogin() {
  const gate = document.getElementById('admin-login');
  if (gate) gate.hidden = true;
  document.getElementById('admin-app').hidden = false;
  document.querySelector('.admin-nav')?.removeAttribute('hidden');
  renderAnalytics();
}

function wireAdminLogin() {
  const form = document.getElementById('admin-login-form');
  if (!form) return;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = document.getElementById('admin-email').value.trim();
    const password = document.getElementById('admin-password').value;
    const errorEl = document.getElementById('admin-login-error');
    const submitBtn = form.querySelector('button[type=submit]');

    errorEl.hidden = true;
    submitBtn.disabled = true;

    try {
      await signInAdmin(email, password);
      app = await initApp({ force: true });
      if (!app.isAdmin) {
        await signOutCurrent();
        throw new Error('الحساب ده مش حساب إدارة.');
      }
      document.getElementById('admin-password').value = '';
      hideAdminLogin();
      startDashboard();
    } catch (error) {
      errorEl.textContent = error?.code ? describeAuthError(error) : error.message;
      errorEl.hidden = false;
    } finally {
      submitBtn.disabled = false;
    }
  });

  // Forgot password: Firebase emails a reset link to the admin address.
  const forgotForm = document.getElementById('admin-forgot-form');
  const loginCard = document.getElementById('admin-login-form');

  document.getElementById('admin-forgot-toggle')?.addEventListener('click', () => {
    const typed = document.getElementById('admin-email').value.trim();
    if (typed) document.getElementById('admin-forgot-email').value = typed;
    loginCard.hidden = true;
    forgotForm.hidden = false;
    document.getElementById('admin-forgot-message').hidden = true;
    document.getElementById('admin-forgot-error').hidden = true;
    document.getElementById('admin-forgot-email').focus();
  });

  document.getElementById('admin-forgot-back')?.addEventListener('click', () => {
    forgotForm.hidden = true;
    loginCard.hidden = false;
    document.getElementById('admin-email').focus();
  });

  forgotForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = document.getElementById('admin-forgot-email').value.trim();
    const messageEl = document.getElementById('admin-forgot-message');
    const errorEl = document.getElementById('admin-forgot-error');
    const submitBtn = forgotForm.querySelector('button[type=submit]');

    messageEl.hidden = true;
    errorEl.hidden = true;

    if (!email) {
      errorEl.textContent = 'اكتب بريد الإدارة.';
      errorEl.hidden = false;
      return;
    }

    submitBtn.disabled = true;
    try {
      await sendAdminPasswordReset(email);
      messageEl.textContent = 'لو البريد ده مسجّل عندنا، هيوصلك رابط إعادة التعيين في دقايق. راجع صندوق الوارد والسبام.';
      messageEl.hidden = false;
    } catch (error) {
      errorEl.textContent = describeAuthError(error);
      errorEl.hidden = false;
    } finally {
      submitBtn.disabled = false;
    }
  });

  document.getElementById('admin-logout-btn')?.addEventListener('click', async () => {
    await signOutCurrent().catch(() => {});
    app = await initApp({ force: true });
    dashboardStarted = false;
    document.body.classList.remove('admin-ready');
    showAdminLogin();
  });
}

// A click that lands while the panel is still loading must say so instead of
// vanishing: the panel's own buttons are only wired once the data is in, so
// this capture-phase listener answers the click until then.
function wireLoadingNotice() {
  const panel = document.getElementById('admin-app');
  if (!panel) return;
  panel.addEventListener(
    'click',
    (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      if (app && !app.isGuest && dashboardStarted) return;
      event.preventDefault();
      event.stopPropagation();
      showToast('الصفحة لسه بتحمّل بياناتك. استنى ثانية وجرّب تاني.', 'error');
    },
    true,
  );
}

document.addEventListener('DOMContentLoaded', wireAdminLogin);
document.addEventListener('DOMContentLoaded', wireLoadingNotice);
