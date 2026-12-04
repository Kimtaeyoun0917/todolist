import { getSeoulDateString } from './firebase.js';
import { getAvailablePoints } from './rewards.js';
import { computeMonthlyStats, computeWeeklyStats } from './statistics.js';
import { calculateStats, getRecentCompletions, getTasksForDate } from './tasks.js';

const WEEKDAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatKoreanDate(dateStr = getSeoulDateString()) {
  const [year, month, day] = dateStr.split('-').map(Number);
  const dateObj = new Date(Date.UTC(year, month - 1, day));
  const dayName = WEEKDAY_NAMES[dateObj.getUTCDay()];
  return `${year}년 ${month}월 ${day}일 (${dayName})`;
}

export function formatTimeKST(isoStr) {
  if (!isoStr) return '';
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(new Date(isoStr));
}

function getRepeatLabel(repeatType, weekdays = []) {
  switch (repeatType) {
    case 'daily':
      return '매일';
    case 'weekdays':
      return '평일';
    case 'weekends':
      return '주말';
    case 'custom': {
      if (!weekdays || !weekdays.length) return '요일 반복';
      const labels = weekdays.map((d) => WEEKDAY_NAMES[Number(d)]).filter(Boolean);
      return labels.join('·');
    }
    case 'once':
      return '일회성';
    default:
      return '반복';
  }
}

function getImportanceMeta(importance) {
  if (importance === 'important') return { label: '중요', className: 'badge-important' };
  if (importance === 'special') return { label: '특별', className: 'badge-special' };
  return null;
}

function getRedemptionStatusMeta(status) {
  switch (status) {
    case 'requested':
      return { label: '승인 대기', className: 'badge-important' };
    case 'approved':
      return { label: '승인됨', className: 'badge-accent' };
    case 'fulfilled':
      return { label: '지급 완료', className: 'badge-success' };
    case 'rejected':
      return { label: '거절/취소', className: 'badge-danger' };
    default:
      return { label: status, className: 'badge-neutral' };
  }
}

function renderCheckSvg(size = 20) {
  return `
    <svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <polyline points="20 6 9 17 4 12"></polyline>
    </svg>
  `;
}

function renderStarSvg(size = 14) {
  return `
    <svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
    </svg>
  `;
}

function renderEditSvg() {
  return `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 20h9"></path>
      <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
    </svg>
  `;
}

function renderTrashSvg() {
  return `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <polyline points="3 6 5 6 21 6"></polyline>
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path>
      <path d="M10 11v6"></path>
      <path d="M14 11v6"></path>
    </svg>
  `;
}

function renderGoogleMarkSvg() {
  return `
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
    </svg>
  `;
}

function renderConnectionPill(routerState) {
  const isFirebase = routerState.authMode === 'FIREBASE';
  const sync = routerState.syncStatus || {};
  let cls = '';
  if (!sync.isOnline) cls = 'is-offline';
  else if (isFirebase) cls = 'is-online';
  const label = !sync.isOnline
    ? '오프라인 (캐시 표시)'
    : isFirebase
      ? sync.label || '실시간 연결됨'
      : '로컬 임시 모드';
  return `
    <span class="connection-pill ${cls}">
      <span class="connection-dot"></span>
      ${escapeHtml(label)}
    </span>
  `;
}

function renderDateNavBar(selectedDate) {
  const todayStr = getSeoulDateString();
  const isToday = selectedDate === todayStr;
  return `
    <div class="date-nav-bar">
      <button type="button" class="date-nav-btn" data-action="shift-date" data-delta="-1" aria-label="이전 날짜">이전 날</button>
      <div class="date-nav-center">
        <input type="date" class="date-picker-input" data-action="pick-date" value="${escapeHtml(selectedDate)}" aria-label="날짜 선택" />
        ${!isToday ? `<button type="button" class="date-nav-btn" data-action="go-today">오늘로</button>` : ''}
      </div>
      <button type="button" class="date-nav-btn" data-action="shift-date" data-delta="1" aria-label="다음 날짜">다음 날</button>
    </div>
  `;
}

function renderWeeklyChart(weekly, accentColor = 'var(--parent-accent)') {
  return `
    <div class="weekly-bar-chart">
      ${weekly.days
        .map(
          (d) => `
          <div class="weekly-bar-col" title="${d.date} (${d.completed}/${d.total})">
            <span class="weekly-bar-rate">${d.total > 0 ? `${d.rate}%` : '-'}</span>
            <div class="weekly-bar-track">
              <div class="weekly-bar-fill" style="height: ${d.rate}%; background-color: ${accentColor};"></div>
            </div>
            <span class="weekly-bar-day">${d.dayLabel}</span>
          </div>
        `
        )
        .join('')}
    </div>
  `;
}

export function renderMockBar(routerState) {
  const bar = document.getElementById('mock-role-bar');
  const isMock = routerState.authMode === 'MOCK';
  bar.classList.toggle('hidden', !isMock);
  if (!isMock) return;

  const activeUid =
    routerState.authStatus === 'pending'
      ? 'uid_unregistered'
      : routerState.activeMember?.uid || '';

  document.querySelectorAll('.role-switch-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.uid === activeUid);
  });
}

/**
 * 2. Google 로그인 화면
 */
export function renderLoginView(routerState) {
  const container = document.getElementById('auth-login-view');
  const isFirebase = routerState.authMode === 'FIREBASE';

  container.innerHTML = `
    <div class="auth-card">
      <span class="auth-brand-badge">Kids To-Do · 가족 공동 할 일 PWA</span>
      <h1 class="auth-title">Google 계정으로 로그인</h1>
      <p class="auth-subtitle">
        엄마, 아빠, 첫째, 둘째가 각자의 Google 계정으로 로그인합니다. 한 번 로그인하면 브라우저 재실행 및 휴대폰 재부팅 후에도 로그인 상태가 유지됩니다.
      </p>

      <button type="button" class="google-login-btn" data-action="google-login" ${isFirebase ? '' : 'disabled'}>
        ${renderGoogleMarkSvg()}
        <span>${isFirebase ? 'Google 계정으로 계속하기' : 'Google 로그인 (Firebase 설정 필요)'}</span>
      </button>

      ${routerState.lastAuthError ? `<div class="auth-error-box">${escapeHtml(routerState.lastAuthError)}</div>` : ''}

      <div class="auth-info-box">
        <strong>로그인 및 자녀 감독 계정 안내</strong>
        <ul>
          <li>자동 로그인(browserLocalPersistence)이 적용되며 직접 로그아웃할 때만 세션이 종료됩니다.</li>
          <li>만 14세 미만 Family Link 감독 계정은 Chrome/Safari에서 OAuth 로그인 가능 여부를 사전 확인해 주세요.</li>
          <li>카카오톡 인앱 브라우저에서는 Google 로그인이 차단될 수 있으므로 기본 브라우저로 열어 주세요.</li>
        </ul>
      </div>

      ${
        !isFirebase
          ? `
            <div class="auth-mock-section">
              <p class="auth-mock-title">현재 로컬 임시 모드입니다. 아래 계정으로 전체 기능을 즉시 테스트할 수 있습니다.</p>
              <div class="auth-mock-grid">
                <button type="button" class="btn btn-secondary btn-sm" data-action="mock-login" data-uid="uid_mom">엄마 (관리자)</button>
                <button type="button" class="btn btn-secondary btn-sm" data-action="mock-login" data-uid="uid_dad">아빠 (관리자)</button>
                <button type="button" class="btn btn-secondary btn-sm" data-action="mock-login" data-uid="uid_child1">첫째 (자녀)</button>
                <button type="button" class="btn btn-secondary btn-sm" data-action="mock-login" data-uid="uid_child2">둘째 (자녀)</button>
              </div>
            </div>
          `
          : ''
      }
    </div>
  `;
}

/**
 * 3. 가족 공간 생성 / 초대 코드 입력 / 승인 대기 화면
 */
export function renderPendingView(routerState) {
  const container = document.getElementById('auth-pending-view');
  const user = routerState.firebaseUser || {};
  const isInactive = routerState.pendingReason === 'inactive';
  const isWaiting = routerState.pendingReason === 'waiting_approval';
  const activeTab = routerState.onboardingTab || 'join';

  container.innerHTML = `
    <div class="auth-card">
      <span class="auth-brand-badge">가족 공간 연결</span>
      <h1 class="auth-title">${isInactive ? '접근 권한이 제한되었습니다' : isWaiting ? '부모 승인을 기다리는 중입니다' : '가족 공간 시작하기'}</h1>
      <p class="auth-subtitle">${escapeHtml(routerState.pendingMessage || '')}</p>

      <div class="uid-box">
        <div><strong>로그인 계정:</strong> ${escapeHtml(user.email || '정보 없음')}</div>
        <div class="uid-row">
          <span class="uid-code">UID: ${escapeHtml(user.uid || '-')}</span>
          <button type="button" class="btn btn-secondary btn-sm" data-action="copy-uid" data-uid="${escapeHtml(user.uid || '')}">UID 복사</button>
        </div>
      </div>

      ${
        !isInactive && !isWaiting
          ? `
            <div class="onboarding-tabs">
              <button type="button" class="onboarding-tab-btn ${activeTab === 'join' ? 'active' : ''}" data-action="onboarding-tab" data-tab="join">초대 코드로 참여</button>
              <button type="button" class="onboarding-tab-btn ${activeTab === 'create' ? 'active' : ''}" data-action="onboarding-tab" data-tab="create">새 가족 만들기</button>
            </div>

            ${
              activeTab === 'join'
                ? `
                  <form id="join-family-form" class="inline-form">
                    <div class="form-group">
                      <label class="form-label" for="input-invite-code">가족 초대 코드</label>
                      <input type="text" id="input-invite-code" name="inviteCode" class="form-input" placeholder="예: KIDS-DEMO01" required />
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="input-join-name">표시 이름</label>
                      <input type="text" id="input-join-name" name="displayName" class="form-input" value="${escapeHtml(user.displayName || '')}" placeholder="예: 아빠 / 첫째 / 둘째" required />
                    </div>
                    <button type="submit" class="btn btn-primary">초대 코드 제출하고 승인 요청</button>
                  </form>
                `
                : `
                  <form id="create-family-form" class="inline-form">
                    <div class="form-group">
                      <label class="form-label" for="input-fam-name">가족 이름</label>
                      <input type="text" id="input-fam-name" name="familyName" class="form-input" value="우리 가족 할 일" required />
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="input-parent-name">내 이름 (부모 관리자)</label>
                      <input type="text" id="input-parent-name" name="parentName" class="form-input" value="${escapeHtml(user.displayName || '엄마')}" required />
                    </div>
                    <div class="form-row-2">
                      <div class="form-group">
                        <label class="form-label" for="input-child1-name">첫째 이름</label>
                        <input type="text" id="input-child1-name" name="child1Name" class="form-input" value="첫째" required />
                      </div>
                      <div class="form-group">
                        <label class="form-label" for="input-child2-name">둘째 이름</label>
                        <input type="text" id="input-child2-name" name="child2Name" class="form-input" value="둘째" required />
                      </div>
                    </div>
                    <button type="submit" class="btn btn-primary">가족 공간 생성하기</button>
                  </form>
                `
            }
          `
          : ''
      }

      <div class="pending-actions">
        <button type="button" class="btn btn-secondary" data-action="recheck-profile">승인 상태 다시 확인</button>
        <button type="button" class="btn btn-secondary" data-action="logout">로그아웃</button>
      </div>
    </div>
  `;
}

/**
 * 4. 부모 대시보드 렌더링 (6개 관리 탭 전체 지원)
 */
export function renderParentDashboard(db, routerState, activeMember) {
  const container = document.getElementById('parent-view');
  const todayStr = getSeoulDateString();
  const selectedDate = routerState.selectedDate || todayStr;

  const allSelectedTasks = getTasksForDate(db, 'all', selectedDate);
  const overallStats = calculateStats(allSelectedTasks);

  const child1 = db.children.child_1;
  const child2 = db.children.child_2;
  const child1Stats = calculateStats(getTasksForDate(db, 'child_1', selectedDate));
  const child2Stats = calculateStats(getTasksForDate(db, 'child_2', selectedDate));

  const pendingRedemptionCount = (db.redemptions || []).filter((r) => r.status === 'requested').length;
  const pendingJoinCount = (db.joinRequests || []).filter((r) => r.status === 'pending').length;

  const renderChildSummaryCard = (child, stats) => {
    const isSelected = routerState.parentFilterChildId === child.id;
    return `
      <button
        type="button"
        class="child-summary-card ${isSelected ? 'is-selected' : ''}"
        data-action="filter-child"
        data-child-id="${child.id}"
        style="--card-accent: ${child.color}; --card-soft-bg: ${child.softBg};"
      >
        <div class="child-summary-top">
          <span class="child-summary-name">
            <span class="child-color-dot"></span>
            ${escapeHtml(child.name)}
          </span>
          <span class="child-summary-rate">${stats.rate}%</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width: ${stats.rate}%; background-color: ${child.color};"></div>
        </div>
        <div class="child-summary-meta">
          <span>완료 ${stats.completed}/${stats.total}</span>
          <span>별 ${child.pointBalance}점</span>
        </div>
      </button>
    `;
  };

  let bodyHtml = '';

  // TAB 1: 날짜별 할 일 목록 & 최근 완료 기록
  if (routerState.parentActiveTab === 'tasks') {
    const visibleTasks = getTasksForDate(db, routerState.parentFilterChildId, selectedDate);
    const recentLogs = getRecentCompletions(db, selectedDate, 8);

    const renderTaskRow = (task) => {
      const child = db.children[task.childId] || child1;
      const isCompleted = task.status === 'completed';
      const imp = getImportanceMeta(task.importanceSnapshot);
      const repeatLabel = getRepeatLabel(task.repeatTypeSnapshot, task.weekdaysSnapshot);

      return `
        <article class="task-item parent-task-item ${isCompleted ? 'is-completed' : ''}">
          <button type="button" class="parent-check-btn" data-action="toggle-task" data-task-id="${escapeHtml(task.id)}" aria-label="${isCompleted ? '완료 취소' : '완료 처리'}">
            ${renderCheckSvg(18)}
          </button>

          <div class="parent-task-body">
            <div class="parent-task-meta">
              <span class="child-tag" style="--tag-accent: ${child.color}; --tag-soft-bg: ${child.softBg};">${escapeHtml(child.name)}</span>
              <span class="badge badge-neutral">${escapeHtml(repeatLabel)}</span>
              ${imp ? `<span class="badge ${imp.className}">${imp.label}</span>` : ''}
              <span class="badge badge-star">${renderStarSvg(12)} ${task.pointsSnapshot}점</span>
            </div>
            <p class="task-title">${escapeHtml(task.titleSnapshot)}</p>
            ${task.descriptionSnapshot ? `<p class="task-desc">${escapeHtml(task.descriptionSnapshot)}</p>` : ''}
          </div>

          <div class="parent-row-actions">
            ${
              task.templateId
                ? `<button type="button" class="parent-edit-btn" data-action="open-edit-modal" data-template-id="${escapeHtml(task.templateId)}" aria-label="템플릿 수정">${renderEditSvg()}</button>`
                : ''
            }
            <button type="button" class="parent-delete-btn" data-action="delete-task" data-task-id="${escapeHtml(task.id)}" aria-label="할 일 삭제">${renderTrashSvg()}</button>
          </div>
        </article>
      `;
    };

    bodyHtml = `
      ${renderDateNavBar(selectedDate)}
      <div class="parent-desktop-grid">
        <div>
          <div class="parent-toolbar">
            <div class="filter-tabs" role="tablist">
              <button type="button" class="filter-tab-btn ${routerState.parentFilterChildId === 'all' ? 'active' : ''}" data-action="filter-child" data-child-id="all">전체</button>
              <button type="button" class="filter-tab-btn ${routerState.parentFilterChildId === 'child_1' ? 'active' : ''}" data-action="filter-child" data-child-id="child_1">${escapeHtml(child1.name)}</button>
              <button type="button" class="filter-tab-btn ${routerState.parentFilterChildId === 'child_2' ? 'active' : ''}" data-action="filter-child" data-child-id="child_2">${escapeHtml(child2.name)}</button>
            </div>
            <span class="parent-count-label">총 ${visibleTasks.length}건</span>
          </div>

          <div class="parent-task-list">
            ${
              visibleTasks.length > 0
                ? visibleTasks.map(renderTaskRow).join('')
                : `<div class="empty-box">${escapeHtml(selectedDate)}에 등록된 할 일이 없습니다.</div>`
            }
          </div>
        </div>

        <aside class="card recent-log-card">
          <h2 class="section-heading">최근 완료 기록 (${escapeHtml(selectedDate)})</h2>
          ${
            recentLogs.length > 0
              ? `
                <ul class="recent-log-list">
                  ${recentLogs
                    .map((task) => {
                      const child = db.children[task.childId] || child1;
                      return `
                        <li class="recent-log-item">
                          <div class="recent-log-left">
                            <span class="child-tag" style="--tag-accent: ${child.color}; --tag-soft-bg: ${child.softBg};">${escapeHtml(child.name)}</span>
                            <span class="recent-log-title">${escapeHtml(task.titleSnapshot)}</span>
                          </div>
                          <span class="recent-log-time">${formatTimeKST(task.completedAt)}</span>
                        </li>
                      `;
                    })
                    .join('')}
                </ul>
              `
              : `<p class="parent-date-text">해당 날짜의 완료 기록이 없습니다.</p>`
          }
        </aside>
      </div>
    `;
  }

  // TAB 2: 반복 일정 템플릿 관리
  if (routerState.parentActiveTab === 'templates') {
    const templates = (db.taskTemplates || []).filter((t) =>
      routerState.parentFilterChildId === 'all' ? true : t.childId === routerState.parentFilterChildId
    );
    bodyHtml = `
      <div class="card admin-panel-card">
        <div class="section-heading">
          <span>반복 일정 원본 템플릿 (${templates.length}개)</span>
          <button type="button" class="btn btn-primary btn-sm" data-action="open-add-modal">+ 새 반복 일정</button>
        </div>
        <p class="form-hint" style="margin-bottom: 12px;">
          한국 시간(Asia/Seoul) 기준으로 매일 날짜가 바뀌면 활성화된 템플릿이 자동으로 생성됩니다. 수정 내용은 미래 일정과 오늘 미완료 항목에만 반영됩니다.
        </p>
        ${
          templates.length > 0
            ? `
              <ul class="admin-item-list">
                ${templates
                  .map((tpl) => {
                    const child = db.children[tpl.childId] || child1;
                    return `
                      <li class="admin-list-row">
                        <div style="min-width:0; flex:1;">
                          <div class="parent-task-meta">
                            <span class="child-tag" style="--tag-accent:${child.color}; --tag-soft-bg:${child.softBg};">${escapeHtml(child.name)}</span>
                            <span class="badge badge-neutral">${escapeHtml(getRepeatLabel(tpl.repeatType, tpl.weekdays))}</span>
                            <span class="badge badge-star">${renderStarSvg(12)} ${tpl.points}점</span>
                            <span class="badge ${tpl.isActive ? 'badge-success' : 'badge-danger'}">${tpl.isActive ? '활성' : '중지'}</span>
                          </div>
                          <strong>${escapeHtml(tpl.title)}</strong>
                          <div class="parent-date-text">시작일 ${escapeHtml(tpl.startDate)}${tpl.endDate ? ` ~ 종료일 ${escapeHtml(tpl.endDate)}` : ''} · 순서 ${tpl.sortOrder}</div>
                        </div>
                        <div class="action-btn-group">
                          <button type="button" class="btn btn-secondary btn-sm" data-action="open-edit-modal" data-template-id="${escapeHtml(tpl.id)}">수정</button>
                          <button type="button" class="btn btn-secondary btn-sm" data-action="toggle-template" data-template-id="${escapeHtml(tpl.id)}" data-next-active="${tpl.isActive ? 'false' : 'true'}">${tpl.isActive ? '중지' : '재개'}</button>
                          <button type="button" class="btn btn-danger btn-sm" data-action="delete-template" data-template-id="${escapeHtml(tpl.id)}">삭제</button>
                        </div>
                      </li>
                    `;
                  })
                  .join('')}
              </ul>
            `
            : `<div class="empty-box">등록된 반복 템플릿이 없습니다.</div>`
        }
      </div>
    `;
  }

  // TAB 3: 포인트 수동 지급/회수 및 원장 내역
  if (routerState.parentActiveTab === 'points') {
    const ledgers = (db.rewardLedger || []).slice(0, 40);
    bodyHtml = `
      <div class="card admin-panel-card">
        <h2 class="section-heading">별 포인트 수동 지급 / 회수</h2>
        <form id="manual-point-form" class="inline-form">
          <div class="form-row-3">
            <div class="form-group">
              <label class="form-label" for="mp-child">자녀</label>
              <select id="mp-child" name="childId" class="form-select">
                <option value="child_1">${escapeHtml(child1.name)} (현재 ${child1.pointBalance}점)</option>
                <option value="child_2">${escapeHtml(child2.name)} (현재 ${child2.pointBalance}점)</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="mp-type">구분</label>
              <select id="mp-type" name="mode" class="form-select">
                <option value="add">지급 (+)</option>
                <option value="deduct">회수 (-)</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="mp-amount">점수</label>
              <input type="number" id="mp-amount" name="amount" class="form-input" min="1" max="1000" value="5" required />
            </div>
          </div>
          <div class="form-group">
            <label class="form-label" for="mp-reason">사유</label>
            <input type="text" id="mp-reason" name="reason" class="form-input" placeholder="예: 동생 양보 보너스 / 약속 미이행 회수" maxlength="80" required />
          </div>
          <button type="submit" class="btn btn-primary">포인트 원장에 반영하기</button>
        </form>
      </div>

      <div class="card admin-panel-card">
        <h2 class="section-heading">전체 포인트 원장 (삭제 불가 · 최근 ${ledgers.length}건)</h2>
        ${
          ledgers.length > 0
            ? `
              <ul class="admin-item-list">
                ${ledgers
                  .map((entry) => {
                    const child = db.children[entry.childId] || child1;
                    const isPlus = entry.amount >= 0;
                    return `
                      <li class="admin-list-row">
                        <div>
                          <div class="parent-task-meta">
                            <span class="child-tag" style="--tag-accent:${child.color}; --tag-soft-bg:${child.softBg};">${escapeHtml(child.name)}</span>
                            <span class="badge badge-neutral">${escapeHtml(entry.type)}</span>
                          </div>
                          <div><strong>${escapeHtml(entry.reason)}</strong></div>
                          <div class="parent-date-text">${formatTimeKST(entry.createdAt)}</div>
                        </div>
                        <span class="ledger-amount ${isPlus ? 'is-plus' : 'is-minus'}">${isPlus ? `+${entry.amount}` : entry.amount}점</span>
                      </li>
                    `;
                  })
                  .join('')}
              </ul>
            `
            : `<div class="empty-box">포인트 원장 기록이 없습니다.</div>`
        }
      </div>
    `;
  }

  // TAB 4: 보상 관리 및 보상 신청 승인/거절/지급완료/환불
  if (routerState.parentActiveTab === 'rewards') {
    const redemptions = db.redemptions || [];
    const rewards = db.rewards || [];
    bodyHtml = `
      <div class="card admin-panel-card">
        <h2 class="section-heading">자녀 보상 신청 내역 (${pendingRedemptionCount}건 대기)</h2>
        ${
          redemptions.length > 0
            ? `
              <ul class="admin-item-list">
                ${redemptions
                  .map((red) => {
                    const child = db.children[red.childId] || child1;
                    const st = getRedemptionStatusMeta(red.status);
                    return `
                      <li class="admin-list-row">
                        <div>
                          <div class="parent-task-meta">
                            <span class="child-tag" style="--tag-accent:${child.color}; --tag-soft-bg:${child.softBg};">${escapeHtml(child.name)}</span>
                            <span class="badge ${st.className}">${st.label}</span>
                            <span class="badge badge-star">${renderStarSvg(12)} ${red.requiredPoints}점</span>
                          </div>
                          <strong>${escapeHtml(red.rewardTitleSnapshot)}</strong>
                          <div class="parent-date-text">신청: ${formatTimeKST(red.requestedAt)}</div>
                        </div>
                        <div class="action-btn-group">
                          ${
                            red.status === 'requested'
                              ? `
                                <button type="button" class="btn btn-success btn-sm" data-action="process-redemption" data-redemption-id="${escapeHtml(red.id)}" data-decision="approve">승인(차감)</button>
                                <button type="button" class="btn btn-danger btn-sm" data-action="process-redemption" data-redemption-id="${escapeHtml(red.id)}" data-decision="reject">거절</button>
                              `
                              : red.status === 'approved'
                                ? `
                                  <button type="button" class="btn btn-primary btn-sm" data-action="process-redemption" data-redemption-id="${escapeHtml(red.id)}" data-decision="fulfill">지급 완료</button>
                                  <button type="button" class="btn btn-danger btn-sm" data-action="process-redemption" data-redemption-id="${escapeHtml(red.id)}" data-decision="refund">취소·환불</button>
                                `
                                : ''
                          }
                        </div>
                      </li>
                    `;
                  })
                  .join('')}
              </ul>
            `
            : `<div class="empty-box">아직 신청된 보상이 없습니다.</div>`
        }
      </div>

      <div class="card admin-panel-card">
        <div class="section-heading">
          <span>등록된 보상 가게 목록 (${rewards.length}개)</span>
          <button type="button" class="btn btn-primary btn-sm" data-action="open-reward-modal">+ 보상 등록</button>
        </div>
        ${
          rewards.length > 0
            ? `
              <ul class="admin-item-list">
                ${rewards
                  .map(
                    (rew) => `
                    <li class="admin-list-row">
                      <div>
                        <span class="badge badge-star">${renderStarSvg(12)} ${rew.requiredPoints}점</span>
                        <div style="margin-top:4px;"><strong>${escapeHtml(rew.title)}</strong></div>
                        <div class="parent-date-text">${escapeHtml(rew.description || '')}</div>
                      </div>
                      <div class="action-btn-group">
                        <button type="button" class="btn btn-secondary btn-sm" data-action="open-edit-reward-modal" data-reward-id="${escapeHtml(rew.id)}">수정</button>
                        <button type="button" class="btn btn-danger btn-sm" data-action="delete-reward" data-reward-id="${escapeHtml(rew.id)}">삭제</button>
                      </div>
                    </li>
                  `
                  )
                  .join('')}
              </ul>
            `
            : `<div class="empty-box">등록된 보상이 없습니다.</div>`
        }
      </div>
    `;
  }

  // TAB 5: 일/주/월간 통계 및 자녀별 비교
  if (routerState.parentActiveTab === 'stats') {
    const weeklyAll = computeWeeklyStats(db, routerState.parentFilterChildId, todayStr);
    const monthlyAll = computeMonthlyStats(db, routerState.parentFilterChildId, todayStr);
    const monthlyC1 = computeMonthlyStats(db, 'child_1', todayStr);
    const monthlyC2 = computeMonthlyStats(db, 'child_2', todayStr);

    bodyHtml = `
      <div class="parent-toolbar">
        <div class="filter-tabs">
          <button type="button" class="filter-tab-btn ${routerState.parentFilterChildId === 'all' ? 'active' : ''}" data-action="filter-child" data-child-id="all">가족 전체</button>
          <button type="button" class="filter-tab-btn ${routerState.parentFilterChildId === 'child_1' ? 'active' : ''}" data-action="filter-child" data-child-id="child_1">${escapeHtml(child1.name)}</button>
          <button type="button" class="filter-tab-btn ${routerState.parentFilterChildId === 'child_2' ? 'active' : ''}" data-action="filter-child" data-child-id="child_2">${escapeHtml(child2.name)}</button>
        </div>
        <span class="parent-count-label">${escapeHtml(monthlyAll.monthLabel)} 기준</span>
      </div>

      <div class="stats-grid">
        <div class="card stat-metric-card">
          <div class="stat-metric-label">주간 평균 달성률</div>
          <div class="stat-metric-value">${weeklyAll.averageRate}%</div>
          <div class="stat-metric-sub">최근 7일 평균</div>
        </div>
        <div class="card stat-metric-card">
          <div class="stat-metric-label">주간 획득 별</div>
          <div class="stat-metric-value">${weeklyAll.weeklyEarnedPoints}점</div>
          <div class="stat-metric-sub">최근 7일 순획득</div>
        </div>
        <div class="card stat-metric-card">
          <div class="stat-metric-label">월간 달성률</div>
          <div class="stat-metric-value">${monthlyAll.monthlyRate}%</div>
          <div class="stat-metric-sub">완료 ${monthlyAll.completedCount}/${monthlyAll.total}건</div>
        </div>
        <div class="card stat-metric-card">
          <div class="stat-metric-label">연속 100% 달성</div>
          <div class="stat-metric-value">${monthlyAll.streakDays}일</div>
          <div class="stat-metric-sub">연속 완료 기록</div>
        </div>
      </div>

      <div class="card admin-panel-card">
        <h2 class="section-heading">최근 7일 요일별 달성률</h2>
        ${renderWeeklyChart(weeklyAll)}
      </div>

      <div class="card admin-panel-card">
        <h2 class="section-heading">자녀별 월간 비교 (${escapeHtml(monthlyAll.monthLabel)})</h2>
        <div class="child-summary-grid" style="margin-bottom:0;">
          <div class="card stat-metric-card" style="border-left: 5px solid ${child1.color};">
            <div class="stat-metric-label">${escapeHtml(child1.name)}</div>
            <div class="stat-metric-value">${monthlyC1.monthlyRate}%</div>
            <div class="stat-metric-sub">완료 ${monthlyC1.completedCount}건 · 연속 ${monthlyC1.streakDays}일 · 보유 ${child1.pointBalance}점</div>
          </div>
          <div class="card stat-metric-card" style="border-left: 5px solid ${child2.color};">
            <div class="stat-metric-label">${escapeHtml(child2.name)}</div>
            <div class="stat-metric-value">${monthlyC2.monthlyRate}%</div>
            <div class="stat-metric-sub">완료 ${monthlyC2.completedCount}건 · 연속 ${monthlyC2.streakDays}일 · 보유 ${child2.pointBalance}점</div>
          </div>
        </div>
      </div>
    `;
  }

  // TAB 6: 가족 초대 코드, 가입 승인, 구성원 권한 해제
  if (routerState.parentActiveTab === 'family') {
    const members = Object.values(db.members || {});
    const pendingRequests = (db.joinRequests || []).filter((r) => r.status === 'pending');
    const invites = (db.invites || []).slice(0, 10);

    bodyHtml = `
      <div class="card admin-panel-card">
        <h2 class="section-heading">가족 초대 코드 발급</h2>
        <form id="create-invite-form" class="inline-form">
          <div class="form-row-3">
            <div class="form-group">
              <label class="form-label" for="inv-role">초대 대상</label>
              <select id="inv-role" name="targetRole" class="form-select">
                <option value="parent">부모 (관리자)</option>
                <option value="child_1">${escapeHtml(child1.name)} (자녀)</option>
                <option value="child_2">${escapeHtml(child2.name)} (자녀)</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="inv-uses">최대 사용</label>
              <input type="number" id="inv-uses" name="maxUses" class="form-input" min="1" max="10" value="1" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="inv-hours">유효시간(시)</label>
              <input type="number" id="inv-hours" name="expiresHours" class="form-input" min="1" max="168" value="72" required />
            </div>
          </div>
          <button type="submit" class="btn btn-primary">초대 코드 생성</button>
        </form>

        ${
          invites.length > 0
            ? `
              <ul class="admin-item-list" style="margin-top:14px;">
                ${invites
                  .map(
                    (inv) => `
                    <li class="admin-list-row">
                      <div>
                        <span class="invite-code-display">${escapeHtml(inv.code)}</span>
                        <div class="parent-date-text" style="margin-top:6px;">
                          사용 ${inv.usedCount}/${inv.maxUses}회 · 만료 ${formatTimeKST(inv.expiresAt)}
                        </div>
                      </div>
                      <button type="button" class="btn btn-secondary btn-sm" data-action="copy-text" data-text="${escapeHtml(inv.code)}">복사</button>
                    </li>
                  `
                  )
                  .join('')}
              </ul>
            `
            : ''
        }
      </div>

      <div class="card admin-panel-card">
        <h2 class="section-heading">가입 승인 대기 (${pendingRequests.length}건)</h2>
        ${
          pendingRequests.length > 0
            ? `
              <ul class="admin-item-list">
                ${pendingRequests
                  .map(
                    (req) => `
                    <li class="admin-list-row">
                      <div>
                        <strong>${escapeHtml(req.name)}</strong> (${escapeHtml(req.email)})
                        <div class="parent-date-text">초대코드: ${escapeHtml(req.inviteCode)} · 요청: ${formatTimeKST(req.requestedAt)}</div>
                      </div>
                      <div class="action-btn-group">
                        <button type="button" class="btn btn-success btn-sm" data-action="process-join" data-target-uid="${escapeHtml(req.uid)}" data-decision="approve" data-role="parent">부모 승인</button>
                        <button type="button" class="btn btn-primary btn-sm" data-action="process-join" data-target-uid="${escapeHtml(req.uid)}" data-decision="approve" data-role="child" data-child-id="child_1">${escapeHtml(child1.name)} 승인</button>
                        <button type="button" class="btn btn-primary btn-sm" data-action="process-join" data-target-uid="${escapeHtml(req.uid)}" data-decision="approve" data-role="child" data-child-id="child_2">${escapeHtml(child2.name)} 승인</button>
                        <button type="button" class="btn btn-danger btn-sm" data-action="process-join" data-target-uid="${escapeHtml(req.uid)}" data-decision="reject">거절</button>
                      </div>
                    </li>
                  `
                  )
                  .join('')}
              </ul>
            `
            : `<p class="parent-date-text">승인 대기 중인 가입 요청이 없습니다.</p>`
        }
      </div>

      <div class="card admin-panel-card">
        <h2 class="section-heading">가족 구성원 및 접근 권한 관리 (${members.length}명)</h2>
        <ul class="admin-item-list">
          ${members
            .map((m) => {
              const isSelf = m.uid === activeMember.uid;
              const roleLabel =
                m.role === 'parent'
                  ? '부모 관리자'
                  : m.childId === 'child_2'
                    ? `${child2.name} (자녀)`
                    : `${child1.name} (자녀)`;
              return `
                <li class="admin-list-row">
                  <div>
                    <div class="parent-task-meta">
                      <strong>${escapeHtml(m.name)}</strong>
                      <span class="badge badge-neutral">${escapeHtml(roleLabel)}</span>
                      <span class="badge ${m.isActive !== false ? 'badge-success' : 'badge-danger'}">${m.isActive !== false ? '접근 허용' : '권한 해제됨'}</span>
                    </div>
                    <div class="parent-date-text">${escapeHtml(m.email || m.uid)}</div>
                  </div>
                  ${
                    !isSelf
                      ? `
                        <button
                          type="button"
                          class="btn ${m.isActive !== false ? 'btn-danger' : 'btn-secondary'} btn-sm"
                          data-action="toggle-member-access"
                          data-target-uid="${escapeHtml(m.uid)}"
                          data-next-active="${m.isActive !== false ? 'false' : 'true'}"
                        >
                          ${m.isActive !== false ? '권한 해제' : '권한 복구'}
                        </button>
                      `
                      : `<span class="badge badge-accent">현재 로그인</span>`
                  }
                </li>
              `;
            })
            .join('')}
        </ul>
      </div>
    `;
  }

  container.innerHTML = `
    <header class="parent-header-card">
      <div class="parent-header-top">
        <div>
          <h1 class="parent-family-name">${escapeHtml(db.family.name)}</h1>
          <p class="parent-date-text">${formatKoreanDate(selectedDate)} · ${escapeHtml(activeMember.name)} 관리자</p>
        </div>
        <div class="header-right-controls">
          ${renderConnectionPill(routerState)}
          <button type="button" class="logout-btn" data-action="logout">로그아웃</button>
        </div>
      </div>

      <div class="family-progress-row">
        <span class="family-progress-label">가족 전체 달성률 (${overallStats.completed}/${overallStats.total})</span>
        <span class="family-progress-value">${overallStats.rate}%</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill" style="width: ${overallStats.rate}%; background-color: var(--parent-accent);"></div>
      </div>
    </header>

    <div class="child-summary-grid">
      ${renderChildSummaryCard(child1, child1Stats)}
      ${renderChildSummaryCard(child2, child2Stats)}
    </div>

    <nav class="parent-menu-bar" aria-label="관리 메뉴">
      <button type="button" class="menu-action-btn is-primary" data-action="open-add-modal">+ 할 일 추가</button>
      <button type="button" class="menu-action-btn ${routerState.parentActiveTab === 'tasks' ? 'active' : ''}" data-action="parent-tab" data-tab="tasks">오늘 할 일</button>
      <button type="button" class="menu-action-btn ${routerState.parentActiveTab === 'templates' ? 'active' : ''}" data-action="parent-tab" data-tab="templates">반복 일정</button>
      <button type="button" class="menu-action-btn ${routerState.parentActiveTab === 'points' ? 'active' : ''}" data-action="parent-tab" data-tab="points">포인트 관리</button>
      <button type="button" class="menu-action-btn ${routerState.parentActiveTab === 'rewards' ? 'active' : ''}" data-action="parent-tab" data-tab="rewards">
        보상 관리 ${pendingRedemptionCount > 0 ? `<span class="menu-badge-count">${pendingRedemptionCount}</span>` : ''}
      </button>
      <button type="button" class="menu-action-btn ${routerState.parentActiveTab === 'stats' ? 'active' : ''}" data-action="parent-tab" data-tab="stats">통계</button>
      <button type="button" class="menu-action-btn ${routerState.parentActiveTab === 'family' ? 'active' : ''}" data-action="parent-tab" data-tab="family">
        가족 관리 ${pendingJoinCount > 0 ? `<span class="menu-badge-count">${pendingJoinCount}</span>` : ''}
      </button>
    </nav>

    <div class="parent-tab-body">
      ${bodyHtml}
    </div>
  `;
}

/**
 * 5. 자녀 메인 화면 렌더링 (첫째/둘째 동일 구조 + 자녀별 이름·색상 테마)
 */
export function renderChildView(db, routerState, activeMember) {
  const container = document.getElementById('child-view');
  const resolvedChildId = db.children[activeMember.childId] ? activeMember.childId : 'child_1';
  const child = db.children[resolvedChildId];
  const displayName = child.name || activeMember.name;
  const avatarText = displayName.slice(0, 1) || child.avatar;

  const todayStr = getSeoulDateString();
  const selectedDate = routerState.selectedDate || todayStr;
  const dateTasks = getTasksForDate(db, resolvedChildId, selectedDate);
  const stats = calculateStats(dateTasks);

  container.style.setProperty('--child-accent', child.color);
  container.style.setProperty('--child-accent-soft', child.softBg);
  container.style.setProperty('--child-accent-border', child.borderColor);

  const pendingTasks = dateTasks.filter((t) => t.status !== 'completed');
  const completedTasks = dateTasks.filter((t) => t.status === 'completed');

  const renderChildTaskCard = (task) => {
    const isCompleted = task.status === 'completed';
    const imp = getImportanceMeta(task.importanceSnapshot);
    return `
      <button
        type="button"
        class="task-item child-task-item ${isCompleted ? 'is-completed' : ''}"
        data-action="toggle-task"
        data-task-id="${escapeHtml(task.id)}"
        aria-pressed="${isCompleted ? 'true' : 'false'}"
      >
        <span class="child-check-circle">${renderCheckSvg(24)}</span>
        <span class="child-task-content">
          <p class="task-title">${escapeHtml(task.titleSnapshot)}</p>
          ${task.descriptionSnapshot ? `<p class="task-desc">${escapeHtml(task.descriptionSnapshot)}</p>` : ''}
        </span>
        <span class="child-task-right">
          <span class="badge badge-star">${renderStarSvg(13)} ${task.pointsSnapshot}점</span>
          ${!isCompleted && imp ? `<span class="badge ${imp.className}">${imp.label}</span>` : ''}
          ${isCompleted ? `<span class="undo-hint">다시 누르면 취소</span>` : ''}
        </span>
      </button>
    `;
  };

  let tabBodyHtml = '';

  if (routerState.childActiveTab === 'today') {
    tabBodyHtml = `
      ${renderDateNavBar(selectedDate)}
      <div class="child-section-title">
        <span>${selectedDate === todayStr ? '지금 해야 할 일' : `${escapeHtml(selectedDate)} 미완료 항목`}</span>
        <span class="child-section-count">${pendingTasks.length}개 남음</span>
      </div>

      ${
        pendingTasks.length > 0
          ? `<div class="child-task-list">${pendingTasks.map(renderChildTaskCard).join('')}</div>`
          : dateTasks.length > 0
            ? `<div class="all-done-card">이 날의 할 일을 모두 완료했습니다. 정말 잘했어요.</div>`
            : `<div class="empty-box">등록된 할 일이 없습니다.</div>`
      }

      ${
        completedTasks.length > 0
          ? `
            <div class="child-section-title">
              <span>완료한 일</span>
              <span class="child-section-count">${completedTasks.length}개 완료</span>
            </div>
            <div class="child-task-list">${completedTasks.map(renderChildTaskCard).join('')}</div>
          `
          : ''
      }
    `;
  } else if (routerState.childActiveTab === 'rewards') {
    const availablePoints = getAvailablePoints(db, resolvedChildId);
    const activeRewards = (db.rewards || []).filter((r) => r.isActive !== false);
    const myRedemptions = (db.redemptions || []).filter((r) => r.childId === resolvedChildId).slice(0, 15);

    tabBodyHtml = `
      <div class="child-section-title">
        <span>보상 가게</span>
        <span class="child-section-count">신청 가능 ${availablePoints}점 / 보유 ${child.pointBalance}점</span>
      </div>
      <div class="reward-grid">
        ${activeRewards
          .map((reward) => {
            const canApply = availablePoints >= reward.requiredPoints;
            return `
              <div class="card reward-card">
                <div class="reward-info">
                  <h3>${escapeHtml(reward.title)}</h3>
                  <p>${escapeHtml(reward.description || '')}</p>
                  <div style="margin-top: 8px;">
                    <span class="badge badge-star">${renderStarSvg(12)} ${reward.requiredPoints}점</span>
                  </div>
                </div>
                <button
                  type="button"
                  class="reward-action-btn"
                  data-action="request-reward"
                  data-reward-id="${escapeHtml(reward.id)}"
                  ${canApply ? '' : 'disabled'}
                >
                  ${canApply ? '보상 신청' : `${reward.requiredPoints - availablePoints}점 부족`}
                </button>
              </div>
            `;
          })
          .join('')}
      </div>

      <div class="child-section-title">
        <span>내가 신청한 보상</span>
        <span class="child-section-count">${myRedemptions.length}건</span>
      </div>
      ${
        myRedemptions.length > 0
          ? `
            <div class="ledger-list">
              ${myRedemptions
                .map((red) => {
                  const st = getRedemptionStatusMeta(red.status);
                  return `
                    <div class="card ledger-item">
                      <div>
                        <div class="ledger-reason">${escapeHtml(red.rewardTitleSnapshot)}</div>
                        <div class="ledger-time">${formatTimeKST(red.requestedAt)} · ${red.requiredPoints}점</div>
                      </div>
                      <span class="badge ${st.className}">${st.label}</span>
                    </div>
                  `;
                })
                .join('')}
            </div>
          `
          : `<div class="empty-box">아직 신청한 보상이 없습니다.</div>`
      }
    `;
  } else {
    const weekly = computeWeeklyStats(db, resolvedChildId, todayStr);
    const monthly = computeMonthlyStats(db, resolvedChildId, todayStr);
    const childLedgers = (db.rewardLedger || []).filter((item) => item.childId === resolvedChildId).slice(0, 25);

    tabBodyHtml = `
      <div class="stats-grid" style="margin-top:6px;">
        <div class="card stat-metric-card">
          <div class="stat-metric-label">주간 평균 달성률</div>
          <div class="stat-metric-value" style="color:var(--child-accent);">${weekly.averageRate}%</div>
          <div class="stat-metric-sub">최근 7일</div>
        </div>
        <div class="card stat-metric-card">
          <div class="stat-metric-label">연속 100% 달성</div>
          <div class="stat-metric-value">${monthly.streakDays}일</div>
          <div class="stat-metric-sub">이번 달 완료 ${monthly.completedCount}건</div>
        </div>
      </div>

      <div class="card admin-panel-card">
        <h2 class="section-heading">나의 주간 달성률</h2>
        ${renderWeeklyChart(weekly, child.color)}
      </div>

      <div class="child-section-title">
        <span>나의 별 포인트 내역</span>
        <span class="child-section-count">최근 ${childLedgers.length}건</span>
      </div>
      ${
        childLedgers.length > 0
          ? `
            <div class="ledger-list">
              ${childLedgers
                .map((entry) => {
                  const isPlus = entry.amount >= 0;
                  return `
                    <div class="card ledger-item">
                      <div>
                        <div class="ledger-reason">${escapeHtml(entry.reason)}</div>
                        <div class="ledger-time">${formatTimeKST(entry.createdAt)}</div>
                      </div>
                      <span class="ledger-amount ${isPlus ? 'is-plus' : 'is-minus'}">
                        ${isPlus ? `+${entry.amount}` : entry.amount}점
                      </span>
                    </div>
                  `;
                })
                .join('')}
            </div>
          `
          : `<div class="empty-box">아직 포인트 획득 내역이 없습니다.</div>`
      }
    `;
  }

  container.innerHTML = `
    <header class="child-hero-card">
      <div class="child-account-row">
        ${renderConnectionPill(routerState)}
        <button type="button" class="logout-btn" data-action="logout">로그아웃</button>
      </div>

      <div class="child-hero-top">
        <div class="child-profile">
          <div class="child-avatar">${escapeHtml(avatarText)}</div>
          <div>
            <h1 class="child-name-title">${escapeHtml(displayName)}</h1>
            <p class="child-today-date">${formatKoreanDate(selectedDate)}</p>
          </div>
        </div>
        <div class="child-point-pill">
          ${renderStarSvg(18)}
          <span>${child.pointBalance}점</span>
        </div>
      </div>

      <div class="child-progress-box">
        <div class="child-progress-header">
          <span>${selectedDate === todayStr ? '오늘' : selectedDate} 달성률 (${stats.completed}/${stats.total})</span>
          <span class="child-progress-percent">${stats.rate}%</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width: ${stats.rate}%; background-color: var(--child-accent);"></div>
        </div>
      </div>
    </header>

    <div class="child-tab-content">${tabBodyHtml}</div>

    <nav class="child-bottom-nav" aria-label="자녀 하단 메뉴">
      <div class="child-bottom-nav-inner">
        <button type="button" class="bottom-nav-btn ${routerState.childActiveTab === 'today' ? 'active' : ''}" data-action="child-tab" data-tab="today">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 11 12 14 22 4"></polyline><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path></svg>
          <span>오늘 할 일</span>
        </button>
        <button type="button" class="bottom-nav-btn ${routerState.childActiveTab === 'rewards' ? 'active' : ''}" data-action="child-tab" data-tab="rewards">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 12 20 22 4 22 4 12"></polyline><rect x="2" y="7" width="20" height="5"></rect><line x1="12" y1="22" x2="12" y2="7"></line><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"></path><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"></path></svg>
          <span>보상 가게</span>
        </button>
        <button type="button" class="bottom-nav-btn ${routerState.childActiveTab === 'history' ? 'active' : ''}" data-action="child-tab" data-tab="history">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
          <span>나의 기록</span>
        </button>
      </div>
    </nav>
  `;
}

let toastTimer = null;

export function showToast(message) {
  const container = document.getElementById('toast-container');
  container.innerHTML = `<div class="toast-message">${escapeHtml(message)}</div>`;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    container.innerHTML = '';
  }, 2800);
}
