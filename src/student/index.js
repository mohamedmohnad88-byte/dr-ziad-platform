import './style.css';
import { initApp } from '../services/appCore.js';
import {
  signInStudent,
  signOutCurrent,
  lookupStudentByPhone,
  fetchRechargeCode,
  redeemRechargeCodeNow,
  describeAuthError,
} from '../core/firebase.js';
import { youtubeEmbedUrl } from '../core/youtube.js';
import { describeWriteError } from '../core/writeErrors.js';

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
const forgotForm = document.getElementById('forgot-form');
const forgotPhone = document.getElementById('forgot-phone');
const forgotResult = document.getElementById('forgot-result');
const forgotError = document.getElementById('forgot-error');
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
  submitBtn.disabled = true;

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
  }
});

// ─── Forgot password (recover the student code by guardian phone) ────────
function showForgotPanel() {
  loginForm.hidden = true;
  forgotPanel.hidden = false;
  forgotError.hidden = true;
  forgotResult.hidden = true;
  forgotResult.innerHTML = '';
  forgotPhone.value = '';
  requestAnimationFrame(() => forgotPhone.focus());
}

function showLoginPanel() {
  forgotPanel.hidden = true;
  loginForm.hidden = false;
  loginError.hidden = true;
  requestAnimationFrame(() => codeInput.focus());
}

function useRecoveredCode(code) {
  codeInput.value = code;
  passwordInput.value = '';
  showLoginPanel();
  requestAnimationFrame(() => passwordInput.focus());
}

forgotToggle?.addEventListener('click', showForgotPanel);
forgotBack?.addEventListener('click', showLoginPanel);

forgotForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const phone = forgotPhone.value.trim();
  forgotError.hidden = true;
  forgotResult.hidden = true;
  forgotResult.innerHTML = '';

  if (phone.replace(/\D/g, '').length < 8) {
    forgotError.textContent = 'اكتب رقم ولي الأمر كامل.';
    forgotError.hidden = false;
    return;
  }

  const matches = await lookupStudentByPhone(phone);

  if (matches.length === 0) {
    forgotError.textContent = 'مفيش طالب مسجّل بالرقم ده. راجع الرقم أو كلّم إدارة المنصة.';
    forgotError.hidden = false;
    return;
  }

  if (matches.length === 1) {
    const [match] = matches;
    forgotResult.innerHTML = `
      <div class="recover-card">
        <span class="recover-label">كود الطالب</span>
        <strong class="recover-code">${match.code}</strong>
        <p class="recover-name">${match.name}</p>
        <p class="recover-hint">كلمة المرور هي نفس رقم ولي الأمر اللي كتبته.</p>
        <button type="button" class="btn btn-primary btn-full" data-fill-code="${match.code}">دخول بالكود</button>
      </div>`;
    forgotResult.hidden = false;
    return;
  }

  forgotResult.innerHTML = `
    <div class="recover-card">
      <span class="recover-label">الرقم مسجّل لأكثر من طالب</span>
      <p class="recover-hint">اختار اسمك وهنحط كودك في خانة الدخول.</p>
      <ul class="recover-list">
        ${matches
          .map(
            (match) => `<li>
              <span class="recover-name">${match.name}</span>
              <button type="button" class="recover-pick" data-fill-code="${match.code}">${match.code}</button>
            </li>`,
          )
          .join('')}
      </ul>
      <p class="recover-hint">كلمة المرور هي نفس رقم ولي الأمر اللي كتبته.</p>
    </div>`;
  forgotResult.hidden = false;
});

forgotResult?.addEventListener('click', (event) => {
  const pick = event.target.closest('[data-fill-code]');
  if (!pick) return;
  useRecoveredCode(pick.dataset.fillCode);
});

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
      return `
    <article class="lesson-card glass">
      <div class="lesson-card-visual${thumb ? ' has-thumb' : ''}"${thumb ? ` style="background-image:url('${thumb}')"` : ''}>
        ${canAccess ? '<div class="play-overlay">▶</div>' : '<div class="lock-overlay">🔒</div>'}
      </div>
      <div class="lesson-card-body">
        <span class="badge ${status}">${getStatusLabel(status)}</span>
        <h4>${lesson.title}</h4>
        <p>${(lesson.description || '').substring(0, 60)}...</p>
        <div class="lesson-card-footer">
          <span class="price">${lesson.price > 0 ? lesson.price + ' ج.م' : 'مجاني'}</span>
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
        <h5>${a.title}</h5>
        <p>${a.body}</p>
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
  if (buyBtn) buyBtn.disabled = true;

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
    if (buyBtn) buyBtn.disabled = false;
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

  modalTitle.textContent = lesson.title;
  modalDesc.textContent = lesson.description;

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
          const label = `📄 ${resource.title || 'مرفق'}`;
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
    rechargeMsg.textContent = err.message;
    rechargeMsg.className = 'message-text error';
    rechargeMsg.hidden = false;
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
