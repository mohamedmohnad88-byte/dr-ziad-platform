import './style.css';
import { initApp } from '../services/appCore.js';
import {
  signInStudent,
  signOutCurrent,
  fetchRechargeCode,
  redeemRechargeCodeNow,
  describeAuthError,
} from '../core/firebase.js';
import { youtubeEmbedUrl } from '../core/youtube.js';
import { describeWriteError, describeRefusal } from '../core/writeErrors.js';

let app = null;

let currentStudent = null;
let currentSession = null;
let activeFilter = 'all';

// ─── DOM ─────────────────────────────────────────────────────────────────
const siteShell = document.getElementById('site-shell');
const studentShell = document.getElementById('student-shell');
const loginForm = document.getElementById('login-form');
const loginError = document.getElementById('login-error');
const codeInput = document.getElementById('student-code');
const passwordInput = document.getElementById('student-password');
const forgotToggle = document.getElementById('forgot-toggle');
const forgotBack = document.getElementById('forgot-back');
const forgotPanel = document.getElementById('forgot-panel');
const userNameEl = document.getElementById('user-name');
const greetingNameEl = document.getElementById('greeting-name');
const logoutBtn = document.getElementById('logout-btn');
const backToSiteBtn = document.getElementById('back-to-site');
const balanceEl = document.getElementById('balance-amount');
const lessonsGrid = document.getElementById('lessons-list');
const statPurchasedEl = document.getElementById('stat-purchased');
const statAttendanceEl = document.getElementById('stat-attendance');
const announcementsList = document.getElementById('announcements-list');
const rechargeSection = document.getElementById('recharge-section');
const showRechargeBtn = document.getElementById('show-recharge');
const rechargeBtn = document.getElementById('recharge-btn');
const rechargeInput = document.getElementById('recharge-code');
const rechargeMsg = document.getElementById('recharge-message');
const lessonModal = document.getElementById('lesson-modal');
const modalTitle = document.getElementById('modal-title');
const modalDesc = document.getElementById('modal-desc');
const playerContainer = document.getElementById('lesson-player');
const resourcesList = document.getElementById('resources-list');
const closeModalBtn = document.querySelector('.close-modal');
const filterBtns = document.querySelectorAll('.tab-btn');
const toastEl = document.getElementById('portal-toast');

const SESSION_KEY = 'dr-ziad-session';
const PORTAL_FLAG = 'dr-ziad-portal-open';

// ─── Helpers ─────────────────────────────────────────────────────────────
function scrollToTop() {
  if (window.__lenis) {
    window.__lenis.scrollTo(0, { immediate: true });
  }
  window.scrollTo({ top: 0, behavior: 'auto' });
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}

function scrollToPortal() {
  const target = document.getElementById('portal');
  if (!target) return;
  if (window.__lenis) {
    window.__lenis.scrollTo(target, { offset: -80 });
  } else {
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

let toastTimer = null;
function toast(message, tone = 'success') {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.dataset.tone = tone;
  toastEl.hidden = false;
  requestAnimationFrame(() => toastEl.classList.add('is-visible'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('is-visible');
    setTimeout(() => { toastEl.hidden = true; }, 260);
  }, 3200);
}

// Only https links are rendered as links or thumbnails, so an admin-typed value
// can never become a javascript: URL in a student's browser.
// Optional fields reach the page through these: a lesson with no description
// renders nothing rather than the word "undefined".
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

function safeUrl(value) {
  const raw = String(value ?? '').trim();
  return /^https:\/\//i.test(raw) ? raw : '';
}

// ─── Session ─────────────────────────────────────────────────────────────
async function restoreSession() {
  app = await initApp();

  if (app.isStudent) {
    const student = app.repo.getStudent(app.uid);
    if (student) {
      currentStudent = student;
      // A refresh inside the portal keeps the portal open; a fresh visit starts on the landing page.
      if (sessionStorage.getItem(PORTAL_FLAG) === '1') openPortal();
      else showLoginCard();
      return;
    }
  }

  showLoginCard();
}

// ─── View switching ──────────────────────────────────────────────────────
function openPortal() {
  if (!currentStudent) {
    scrollToPortal();
    codeInput?.focus();
    return;
  }
  document.body.classList.add('portal-open');
  siteShell.hidden = true;
  studentShell.hidden = false;
  sessionStorage.setItem(PORTAL_FLAG, '1');
  scrollToTop();
  renderDashboard();
}

function showLoginCard() {
  document.body.classList.remove('portal-open');
  studentShell.hidden = true;
  siteShell.hidden = false;
}

function exitToPortalSection() {
  showLoginCard();
  sessionStorage.removeItem(PORTAL_FLAG);
  requestAnimationFrame(() => scrollToPortal());
}

// ─── Auth ────────────────────────────────────────────────────────────────
function onLoginSuccess(student) {
  currentStudent = student;
  loginError.hidden = true;
  loginForm.reset();
  openPortal();
  toast(`أهلاً ${student.name}`);
}

loginForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const code = codeInput.value.trim();
  const password = passwordInput.value.trim();

  if (!code || !password) {
    loginError.textContent = 'اكتب كود الطالب ورقم ولي الأمر الأول.';
    loginError.hidden = false;
    return;
  }

  const submitBtn = loginForm.querySelector('button[type=submit]');
  const submitLabel = submitBtn.textContent;
  submitBtn.disabled = true;
  submitBtn.classList.add('is-busy');
  submitBtn.textContent = 'جاري الدخول…';

  try {
    await signInStudent(code, password);
    app = await initApp({ force: true });
    const student = app.repo.getStudent(app.uid);

    if (!student) {
      await signOutCurrent();
      throw new Error('الحساب مالوش ملف طالب. كلّم إدارة المنصة.');
    }

    onLoginSuccess(student);
    // Re-render when the data changes, otherwise a lesson the admin adds while
    // this page is open never appears until the student reloads.
    app.store.onChange(() => {
      if (!currentStudent) return;
      renderDashboard();
    });
  } catch (err) {
    loginError.textContent = err?.code ? describeAuthError(err) : err.message;
    loginError.hidden = false;
    passwordInput.value = '';
    passwordInput.focus();
  } finally {
    submitBtn.disabled = false;
    submitBtn.classList.remove('is-busy');
    submitBtn.textContent = submitLabel;
  }
});

// ─── Password help ───────────────────────────────────────────────────────
// There is no phone lookup any more: the platform never hands out an account
// because someone knows a phone number. Recovery goes through the doctor.
function showForgotPanel() {
  loginForm.hidden = true;
  forgotPanel.hidden = false;
  loginError.hidden = true;
  requestAnimationFrame(() => forgotBack?.focus());
}

function showLoginPanel() {
  forgotPanel.hidden = true;
  loginForm.hidden = false;
  loginError.hidden = true;
  requestAnimationFrame(() => codeInput.focus());
}

forgotToggle?.addEventListener('click', showForgotPanel);
forgotBack?.addEventListener('click', showLoginPanel);

logoutBtn?.addEventListener('click', async () => {
  sessionStorage.removeItem(PORTAL_FLAG);
  await signOutCurrent().catch(() => {});
  app = await initApp({ force: true });
  currentStudent = null;
  currentSession = null;
  rechargeSection.hidden = true;
  rechargeMsg.hidden = true;
  rechargeInput.value = '';
  exitToPortalSection();
  toast('تم تسجيل الخروج');
});

backToSiteBtn?.addEventListener('click', () => {
  exitToPortalSection();
});

// ─── Dashboard ───────────────────────────────────────────────────────────
function renderDashboard() {
  if (!currentStudent) return;

  userNameEl.textContent = currentStudent.name;
  if (greetingNameEl) greetingNameEl.textContent = currentStudent.name.split(' ')[0];

  balanceEl.textContent = app.wallet.getBalance(currentStudent.id).toFixed(2);

  const purchases = app.purchase.getStudentPurchases(currentStudent.id);
  statPurchasedEl.textContent = purchases.length;

  const attSummary = app.attendance.getAttendanceSummaryForStudent(currentStudent.id);
  statAttendanceEl.textContent = `${attSummary.presentRate}%`;

  renderLessons(activeFilter);
  renderExams();
  renderAttendanceSheet();
  renderAnnouncements();
}

function getStatusLabel(status) {
  const labels = {
    free: 'مجاني',
    available_via_attendance: 'متاح (حضور)',
    purchased: 'تم الشراء',
    locked: 'مغلق',
    unavailable: 'غير متاح',
  };
  return labels[status] || status;
}

function renderLessons(filter = 'all') {
  activeFilter = filter;
  const summary = app.lessonAccess.getAccessSummaryForStudent(currentStudent);

  let filtered = summary;
  if (filter === 'purchased') {
    filtered = summary.filter(
      (s) => s.status === 'purchased' || s.status === 'available_via_attendance' || s.lesson.price === 0,
    );
  } else if (filter === 'locked') {
    filtered = summary.filter((s) => s.status === 'locked');
  }

  if (filtered.length === 0) {
    lessonsGrid.innerHTML = '<div class="empty-state">لا توجد محاضرات في هذا القسم حالياً</div>';
    return;
  }

  lessonsGrid.innerHTML = filtered
    .map(({ lesson, status, canAccess }) => {
      const thumb = safeUrl(lesson.thumbnail);
      const title = escapeHtml(lesson.title);
      const description = String(lesson.description || '').trim();
      const shortDescription =
        description.length > 70 ? `${description.slice(0, 70).trimEnd()}…` : description;
      const initial = escapeHtml((lesson.title || '؟').trim().charAt(0));
      // A free lesson already says مجاني in the footer; a second badge saying the
      // same thing is noise. The badge is for access states only.
      const showBadge = status !== 'free';
      // The play triangle means "there is a video behind this". With no video it
      // means nothing, so it is not drawn.
      const overlay = !canAccess
        ? '<div class="lock-overlay">🔒</div>'
        : lesson.hasVideo
          ? '<div class="play-overlay">▶</div>'
          : '';
      return `
    <article class="lesson-card glass">
      <div class="lesson-card-visual${thumb ? ' has-thumb' : ''}"${thumb ? ` style="background-image:url('${thumb}')"` : ''}>
        ${thumb ? '' : `<span class="lesson-card-initial">${initial}</span>`}
        ${overlay}
      </div>
      <div class="lesson-card-body">
        ${showBadge ? `<span class="badge ${status}">${getStatusLabel(status)}</span>` : ''}
        <h4>${title}</h4>
        ${shortDescription ? `<p>${escapeHtml(shortDescription)}</p>` : ''}
        <div class="lesson-card-footer">
          <span class="price">${num(lesson.price) > 0 ? num(lesson.price) + ' ج.م' : 'مجاني'}</span>
          ${canAccess
            ? `<button class="btn btn-primary btn-sm btn-view" data-id="${lesson.id}" type="button">شاهد الآن</button>`
            : `<button class="btn btn-ghost btn-sm btn-buy" data-id="${lesson.id}" type="button">شراء</button>`}
        </div>
      </div>
    </article>
  `;
    })
    .join('');
}

// The exams a student sees: published ones, each with the mark the admin entered
// for them. A student with no mark yet reads "لم تُرصد" rather than a zero.
function renderExams() {
  const container = document.getElementById('student-exams');
  const summaryEl = document.getElementById('exams-summary');
  if (!container || !app || !currentStudent) return;

  const exams = app.repo
    .listExams()
    .filter((e) => e.published !== false)
    .sort((a, b) => new Date(b.date || b.createdAt) - new Date(a.date || a.createdAt));

  if (!exams.length) {
    container.innerHTML = '<p class="empty-state">لا توجد امتحانات منشورة بعد</p>';
    if (summaryEl) summaryEl.textContent = '';
    return;
  }

  const grades = app.repo.listGradesForStudent(currentStudent.id);
  const byExam = new Map(grades.map((g) => [String(g.examId), g]));
  const scored = exams
    .map((e) => ({ exam: e, grade: byExam.get(String(e.id)) }))
    .filter((row) => row.grade && row.grade.score !== null && row.grade.score !== undefined);

  if (summaryEl) {
    if (!scored.length) {
      summaryEl.textContent = '';
    } else {
      const percent =
        scored.reduce((sum, row) => {
          const max = Number(row.exam.maxScore) || 0;
          return sum + (max > 0 ? (Number(row.grade.score) / max) * 100 : 0);
        }, 0) / scored.length;
      summaryEl.textContent = `متوسطك ${percent.toFixed(0)}% في ${scored.length} امتحان`;
    }
  }

  container.innerHTML = exams
    .map((exam) => {
      const grade = byExam.get(String(exam.id));
      const hasScore = grade && grade.score !== null && grade.score !== undefined;
      const max = Number(exam.maxScore) || 0;
      const percent = hasScore && max > 0 ? Math.min(100, Math.round((Number(grade.score) / max) * 100)) : null;
      const tone = percent === null ? 'pending' : percent >= 75 ? 'good' : percent >= 50 ? 'ok' : 'weak';
      return `
      <article class="exam-card glass">
        <div class="exam-card-head">
          <span class="badge ${exam.type === 'lesson' ? 'free' : 'purchased'}">${exam.type === 'lesson' ? 'امتحان حصة' : 'امتحان شامل'}</span>
          <span class="exam-date">${escapeHtml(exam.date || '')}</span>
        </div>
        <h4>${escapeHtml(exam.title)}</h4>
        <div class="exam-score ${tone}">
          ${
            hasScore
              ? `<strong>${Number(grade.score)}</strong><span>من ${max}</span>`
              : `<strong>—</strong><span>لم تُرصد</span>`
          }
        </div>
        ${
          percent === null
            ? ''
            : `<div class="exam-bar"><span style="width:${percent}%"></span></div><p class="exam-percent">${percent}%</p>`
        }
      </article>`;
    })
    .join('');
}

// Every session, with ✓ or ✗ next to it, the way he asked for it: a long list a
// student can read in one look rather than a percentage with no detail.
function renderAttendanceSheet() {
  const container = document.getElementById('student-attendance');
  const summaryEl = document.getElementById('attendance-summary');
  if (!container || !app || !currentStudent) return;

  const lessons = app.repo
    .listLessons()
    .slice()
    .sort((a, b) => String(b.date || b.publishedAt || '').localeCompare(String(a.date || a.publishedAt || '')));
  const records = new Map(
    app.repo.getAttendanceForStudent(currentStudent.id).map((a) => [String(a.lessonId), a.status]),
  );

  if (!lessons.length) {
    container.innerHTML = '<p class="empty-state">لا توجد حصص مسجلة بعد</p>';
    if (summaryEl) summaryEl.textContent = '';
    return;
  }

  const present = lessons.filter((l) => records.get(String(l.id)) === 'present').length;
  const absent = lessons.filter((l) => records.get(String(l.id)) === 'absent').length;
  if (summaryEl) {
    summaryEl.textContent = absent + present
      ? `حضرت ${present} وغبت ${absent} من ${lessons.length} حصة`
      : 'لسه مفيش حضور مرصود';
  }

  container.innerHTML = lessons
    .map((lesson) => {
      const status = records.get(String(lesson.id)) || '';
      const mark = status === 'present' ? '<span class="att-mark ok">✓</span>' : status === 'absent' ? '<span class="att-mark no">✗</span>' : '<span class="att-mark none">—</span>';
      return `<div class="attendance-row">
        <span class="attendance-title">${escapeHtml(lesson.title)}</span>
        <span class="attendance-date">${escapeHtml(lesson.date || (lesson.publishedAt || '').slice(0, 10))}</span>
        ${mark}
      </div>`;
    })
    .join('');
}

function renderAnnouncements() {
  if (!announcementsList) return;
  const items = app.repo
    .listAnnouncements()
    .filter((a) => a.published)
    .filter((a) => a.audience !== 'students' || (a.studentIds || []).includes(currentStudent.id))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 4);

  if (items.length === 0) {
    announcementsList.innerHTML = '<p class="empty-state">لا توجد إعلانات حالياً</p>';
    return;
  }

  announcementsList.innerHTML = items
    .map((a) => `
      <div class="announcement-item">
        <h5>${escapeHtml(a.title)}</h5>
        ${a.body ? `<p>${escapeHtml(a.body)}</p>` : ''}
      </div>
    `)
    .join('');
}

// ─── Lessons interactions ────────────────────────────────────────────────
lessonsGrid?.addEventListener('click', async (event) => {
  const viewBtn = event.target.closest('.btn-view');
  const buyBtn = event.target.closest('.btn-buy');

  if (viewBtn) {
    await openLesson(viewBtn.dataset.id);
  } else if (buyBtn) {
    await handlePurchase(buyBtn.dataset.id);
  }
});

// A refused write must never read as success. The purchase is one batch, so when
// it is refused nothing was charged; reload the signed-in data so the balance on
// screen is the balance in the database.
async function resyncStudentData() {
  try {
    app = await initApp({ force: true });
    app.store.onChange?.(() => {
      if (currentStudent) renderDashboard();
    });
    if (currentStudent) currentStudent = app.repo.getStudent(currentStudent.id) || currentStudent;
    if (currentStudent) renderDashboard();
  } catch (error) {
    console.error('[portal] resync failed', error);
  }
}

async function handlePurchase(lessonId) {
  const lesson = app.repo.getLesson(lessonId);
  if (!lesson) return;
  if (!window.confirm(`هل تريد شراء محاضرة "${lesson.title}" مقابل ${lesson.price} ج.م؟`)) return;

  const buyBtn = lessonsGrid?.querySelector(`.btn-buy[data-id="${lessonId}"]`);
  if (buyBtn?.disabled) return;
  const buyLabel = buyBtn ? buyBtn.textContent : '';
  if (buyBtn) {
    buyBtn.disabled = true;
    buyBtn.classList.add('is-busy');
    buyBtn.textContent = 'جاري الشراء…';
  }

  try {
    await app.purchase.purchaseLesson(currentStudent.id, lessonId);
    const writeError = typeof app.store.whenIdle === 'function' ? await app.store.whenIdle() : null;
    if (writeError) throw writeError;
    toast('تم الشراء بنجاح');
    renderDashboard();
  } catch (err) {
    await resyncStudentData();
    toast(describeWriteError(err), 'error');
  } finally {
    if (buyBtn) {
      buyBtn.disabled = false;
      buyBtn.classList.remove('is-busy');
      buyBtn.textContent = buyLabel;
    }
  }
}

function setPlayerNote(text) {
  const details = document.querySelector('.lesson-details');
  const existing = document.getElementById('player-note');
  if (existing) existing.remove();
  if (!text || !details) return;
  const note = document.createElement('p');
  note.id = 'player-note';
  note.className = 'player-note';
  note.textContent = text;
  details.prepend(note);
}

// The video id and the attachments are not in the public lesson document. They
// are fetched here, and the database refuses the read unless this student owns
// the lesson or was marked present at it.
async function openLesson(lessonId) {
  const lesson = app.repo.getLesson(lessonId);
  if (!lesson) return;
  if (!app.lessonAccess.canAccess(currentStudent, lesson)) {
    toast('ليس لديك صلاحية لمشاهدة هذه المحاضرة', 'error');
    return;
  }

  let content = null;
  try {
    content = await app.store.fetchDocument?.('lessonContent', lessonId);
  } catch (error) {
    console.error('[portal] lesson content refused', error);
  }
  if (!content) content = app.repo.getLessonContent(lessonId);

  const media = content?.media || {};
  const embed = media.youtubeId ? youtubeEmbedUrl(media.youtubeId) : '';
  const mp4 = safeUrl(media.mp4Url);

  modalTitle.textContent = text(lesson.title);
  modalDesc.textContent = text(lesson.description);

  if (embed) {
    playerContainer.innerHTML = `
      <div class="player-frame">
        <iframe src="${embed}" title="${lesson.title}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>
        <button class="player-fullscreen" type="button">ملء الشاشة ⛶</button>
      </div>`;
    setPlayerNote('لو الفيديو مش بيفتح، يبقى متسجل Private على يوتيوب. الفيديوهات لازم تكون Unlisted أو Public علشان تشتغل هنا.');
    const frame = playerContainer.querySelector('.player-frame');
    playerContainer.querySelector('.player-fullscreen')?.addEventListener('click', () => {
      if (document.fullscreenElement) {
        document.exitFullscreen?.();
      } else if (frame?.requestFullscreen) {
        frame.requestFullscreen().catch(() => {});
      } else {
        playerContainer.querySelector('iframe')?.requestFullscreen?.();
      }
    });
  } else if (mp4) {
    playerContainer.innerHTML = `<div class="player-frame"><video src="${mp4}" controls playsinline preload="metadata"></video></div>`;
    setPlayerNote('');
  } else {
    playerContainer.innerHTML = '<div class="no-video">فيديو المحاضرة غير متاح حالياً</div>';
    setPlayerNote('');
  }

  const resources = Array.isArray(content?.resources) ? content.resources : [];
  resourcesList.innerHTML = resources.length === 0
    ? '<li>لا توجد مرفقات</li>'
    : resources
        .map((resource) => {
          const href = safeUrl(resource.url);
          const label = `📄 ${escapeHtml(resource.title || 'مرفق')}`;
          return href
            ? `<li><a href="${href}" target="_blank" rel="noopener">${label}</a></li>`
            : `<li>${label}</li>`;
        })
        .join('');

  lessonModal.hidden = false;
  document.body.style.overflow = 'hidden';
}

closeModalBtn?.addEventListener('click', () => {
  lessonModal.hidden = true;
  playerContainer.innerHTML = '';
  document.body.style.overflow = '';
});

lessonModal?.addEventListener('click', (event) => {
  if (event.target === lessonModal) {
    lessonModal.hidden = true;
    playerContainer.innerHTML = '';
    document.body.style.overflow = '';
  }
});

// ─── Wallet ──────────────────────────────────────────────────────────────
showRechargeBtn?.addEventListener('click', () => {
  rechargeSection.hidden = !rechargeSection.hidden;
  if (!rechargeSection.hidden) {
    rechargeInput.focus();
    renderPendingRecharges();
  }
});

function renderPendingRecharges() {
  const container = document.getElementById('recharge-pending');
  if (!container || !currentStudent) return;

  const pending = app.repo
    .getRechargesForStudent(currentStudent.id)
    .filter((request) => request.status === 'pending');

  container.innerHTML = pending.length
    ? pending
        .map(
          (request) =>
            `<div class="pending-recharge">طلب شحن ${request.amount} ج.م — بانتظار موافقة الإدارة</div>`,
        )
        .join('')
    : '';
}

rechargeBtn?.addEventListener('click', async () => {
  const code = rechargeInput.value.trim();
  if (!code) {
    rechargeMsg.textContent = 'اكتب كود الشحن الأول.';
    rechargeMsg.className = 'message-text error';
    rechargeMsg.hidden = false;
    return;
  }

  const rechargeLabel = rechargeBtn.textContent;
  rechargeBtn.disabled = true;
  rechargeBtn.classList.add('is-busy');
  rechargeBtn.textContent = 'جاري الشحن…';

  try {
    // The student's client never loads the codes collection, so the code they
    // typed is read by id first, then credited straight away.
    if (!app.repo.getRechargeCode(code)) {
      const remote = await fetchRechargeCode(code);
      if (remote) app.repo.ingestRechargeCode(remote);
    }
    const result = await redeemRechargeCodeNow(code);
    rechargeMsg.textContent = result.credited
      ? `تم شحن رصيدك بـ ${result.amount} ج.م.`
      : 'الكود ده اتشحن قبل كده على حسابك، ومفيش رصيد اتضاف تاني.';
    rechargeMsg.className = result.credited ? 'message-text success' : 'message-text error';
    rechargeMsg.hidden = false;
    rechargeInput.value = '';
    renderPendingRecharges();
    renderDashboard();
  } catch (err) {
    rechargeMsg.textContent = describeRefusal(err);
    rechargeMsg.className = 'message-text error';
    rechargeMsg.hidden = false;
  } finally {
    rechargeBtn.disabled = false;
    rechargeBtn.classList.remove('is-busy');
    rechargeBtn.textContent = rechargeLabel;
  }
});

// Any other refused write on this page (a recharge, a code claim) says so.
window.addEventListener('platform-write-error', (event) => {
  toast(`مش اتحفظ: ${describeWriteError(event.detail)}. جرّب تاني.`, 'error');
});

rechargeInput?.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    rechargeBtn.click();
  }
});

// ─── Filters ─────────────────────────────────────────────────────────────
filterBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    filterBtns.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    renderLessons(btn.dataset.filter);
  });
});

// ─── Portal entry points ─────────────────────────────────────────────────
document.querySelectorAll('[data-portal-entry]').forEach((el) => {
  el.addEventListener('click', (event) => {
    if (!currentStudent) return; // no session yet: let the anchor scroll to the login card
    event.preventDefault();
    openPortal();
  });
});

// ─── Boot ────────────────────────────────────────────────────────────────
restoreSession().catch((error) => {
  console.error('[portal] boot failed', error);
  showLoginCard();
});
