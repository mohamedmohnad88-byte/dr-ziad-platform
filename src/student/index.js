import { getApp } from '../services/appCore.js';

const app = getApp();
let currentStudent = null;
let currentSession = null;

// DOM Elements
const loginOverlay = document.getElementById('login-overlay');
const studentApp = document.getElementById('student-app');
const loginForm = document.getElementById('login-form');
const loginError = document.getElementById('login-error');
const userNameEl = document.getElementById('user-name');
const logoutBtn = document.getElementById('logout-btn');
const balanceEl = document.getElementById('balance-amount');
const lessonsGrid = document.getElementById('lessons-list');
const statPurchasedEl = document.getElementById('stat-purchased');
const statAttendanceEl = document.getElementById('stat-attendance');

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

// ─── Auth Logic ───────────────────────────────────────────────────────────

function initAuth() {
  const saved = localStorage.getItem('dr-ziad-session');
  if (saved) {
    try {
      const session = JSON.parse(saved);
      const student = app.auth.verifySession(session);
      if (student) {
        onLoginSuccess(student, session);
        return;
      }
    } catch (e) {
      localStorage.removeItem('dr-ziad-session');
    }
  }
  showLogin();
}

function showLogin() {
  loginOverlay.hidden = false;
  studentApp.hidden = true;
}

function onLoginSuccess(student, session) {
  currentStudent = student;
  currentSession = session;
  localStorage.setItem('dr-ziad-session', JSON.stringify(session));
  
  loginOverlay.hidden = true;
  studentApp.hidden = false;
  
  userNameEl.textContent = student.name;
  refreshDashboard();
}

loginForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const code = document.getElementById('student-code').value;
  const pin = document.getElementById('student-pin').value;
  
  try {
    const session = app.auth.login(code, pin);
    const student = app.repo.getStudent(session.studentId);
    onLoginSuccess(student, session);
  } catch (err) {
    loginError.textContent = err.message;
    loginError.hidden = false;
  }
});

logoutBtn.addEventListener('click', () => {
  localStorage.removeItem('dr-ziad-session');
  currentStudent = null;
  currentSession = null;
  showLogin();
});

// ─── Dashboard Logic ──────────────────────────────────────────────────────

function refreshDashboard() {
  if (!currentStudent) return;
  
  // Wallet
  const balance = app.wallet.getBalance(currentStudent.id);
  balanceEl.textContent = balance.toFixed(2);
  
  // Stats
  const purchases = app.purchase.getStudentPurchases(currentStudent.id);
  statPurchasedEl.textContent = purchases.length;
  
  const attSummary = app.attendance.getAttendanceSummaryForStudent(currentStudent.id);
  statAttendanceEl.textContent = `${attSummary.presentRate}%`;
  
  renderLessons();
}

function renderLessons(filter = 'all') {
  const summary = app.lessonAccess.getAccessSummaryForStudent(currentStudent);
  
  let filtered = summary;
  if (filter === 'purchased') {
    filtered = summary.filter(s => s.status === 'purchased' || s.status === 'available_via_attendance' || s.lesson.price === 0);
  } else if (filter === 'locked') {
    filtered = summary.filter(s => s.status === 'locked');
  }
  
  if (filtered.length === 0) {
    lessonsGrid.innerHTML = '<div class="empty-state">لا توجد محاضرات في هذا القسم حالياً</div>';
    return;
  }
  
  lessonsGrid.innerHTML = filtered.map(({ lesson, status, canAccess }) => `
    <div class="lesson-card glass">
      <div class="lesson-card-visual">
        ${canAccess ? '<div class="play-overlay">▶</div>' : '<div class="lock-overlay">🔒</div>'}
      </div>
      <div class="lesson-card-body">
        <span class="badge ${status}">${getStatusLabel(status)}</span>
        <h4>${lesson.title}</h4>
        <p>${lesson.description.substring(0, 60)}...</p>
        <div class="lesson-card-footer">
          <span class="price">${lesson.price > 0 ? lesson.price + ' ج.م' : 'مجاني'}</span>
          ${canAccess 
            ? `<button class="btn btn-primary btn-sm btn-view" data-id="${lesson.id}">شاهد الآن</button>`
            : `<button class="btn btn-ghost btn-sm btn-buy" data-id="${lesson.id}">شراء</button>`
          }
        </div>
      </div>
    </div>
  `).join('');
}

function getStatusLabel(status) {
  const labels = {
    free: 'مجاني',
    available_via_attendance: 'متاح (حضور)',
    purchased: 'تم الشراء',
    locked: 'مغلق',
    unavailable: 'غير متاح'
  };
  return labels[status] || status;
}

// ─── Event Handlers ───────────────────────────────────────────────────────

lessonsGrid.addEventListener('click', async (e) => {
  const viewBtn = e.target.closest('.btn-view');
  const buyBtn = e.target.closest('.btn-buy');
  
  if (viewBtn) {
    const id = viewBtn.dataset.id;
    openLesson(id);
  } else if (buyBtn) {
    const id = buyBtn.dataset.id;
    await handlePurchase(id);
  }
});

async function handlePurchase(lessonId) {
  const lesson = app.repo.getLesson(lessonId);
  if (!confirm(`هل تريد شراء محاضرة "${lesson.title}" مقابل ${lesson.price} ج.م؟`)) return;
  
  try {
    await app.purchase.purchaseLesson(currentStudent.id, lessonId);
    alert('تم الشراء بنجاح!');
    refreshDashboard();
  } catch (err) {
    alert(err.message);
  }
}

function openLesson(lessonId) {
  const lesson = app.repo.getLesson(lessonId);
  const canAccess = app.lessonAccess.canAccess(currentStudent, lesson);
  
  if (!canAccess) {
    alert('ليس لديك صلاحية لمشاهدة هذا الدرس');
    return;
  }
  
  modalTitle.textContent = lesson.title;
  modalDesc.textContent = lesson.description;
  
  // Player
  if (lesson.media?.youtubeId) {
    playerContainer.innerHTML = `<iframe width="100%" height="100%" src="https://www.youtube.com/embed/${lesson.media.youtubeId}" frameborder="0" allowfullscreen></iframe>`;
  } else {
    playerContainer.innerHTML = `<div class="no-video">فيديو المحاضرة غير متاح حالياً</div>`;
  }
  
  // Resources
  const resources = app.repo.getResourcesForLesson(lessonId);
  if (resources.length === 0) {
    resourcesList.innerHTML = '<li>لا توجد مرفقات</li>';
  } else {
    resourcesList.innerHTML = resources.map(r => `
      <li>
        <a href="${r.url}" target="_blank">📄 ${r.title}</a>
      </li>
    `).join('');
  }
  
  lessonModal.hidden = false;
  document.body.style.overflow = 'hidden';
}

closeModalBtn.addEventListener('click', () => {
  lessonModal.hidden = true;
  playerContainer.innerHTML = '';
  document.body.style.overflow = '';
});

showRechargeBtn.addEventListener('click', () => {
  rechargeSection.hidden = !rechargeSection.hidden;
});

rechargeBtn.addEventListener('click', () => {
  const code = rechargeInput.value.trim();
  if (!code) return;
  
  try {
    const result = app.recharge.redeemCode(currentStudent, code);
    rechargeMsg.textContent = `تم الشحن بنجاح! رصيدك الجديد: ${result.balanceAfter} ج.م`;
    rechargeMsg.className = 'message-text success';
    rechargeMsg.hidden = false;
    rechargeInput.value = '';
    refreshDashboard();
  } catch (err) {
    rechargeMsg.textContent = err.message;
    rechargeMsg.className = 'message-text error';
    rechargeMsg.hidden = false;
  }
});

filterBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    filterBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    renderLessons(btn.dataset.filter);
  });
});

// Initialize
document.addEventListener('DOMContentLoaded', initAuth);
