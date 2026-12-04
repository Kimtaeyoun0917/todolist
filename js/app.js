import {
  loginWithGoogle,
  logoutUser,
  mapAuthErrorToMessage,
  recheckCurrentMember,
  subscribeAuthState,
  switchMockSession
} from './auth.js';
import {
  createFamilySpace,
  generateInviteCode,
  processFamilyJoinRequest,
  submitJoinByInvite,
  toggleMemberAccess
} from './family.js';
import {
  getSeoulDateString,
  initFirebase,
  isFirebaseMode,
  loadMockDb,
  resetMockDb,
  shiftDateString
} from './firebase.js';
import { startRealtimeSync, stopRealtimeSync } from './realtime.js';
import { ensureDailyTasksForDate } from './recurrence.js';
import {
  deleteRewardItem,
  processRewardRedemption,
  requestRewardRedemption,
  saveRewardItem
} from './rewards.js';
import {
  getActiveMember,
  getRouterState,
  setAuthState,
  setChildActiveTab,
  setLastAuthError,
  setOnboardingTab,
  setParentActiveTab,
  setParentFilterChildId,
  setSelectedDate,
  setSyncStatus
} from './router.js';
import {
  adjustPointsManually,
  createTask,
  deleteTaskTemplate,
  removeDailyTask,
  toggleTaskCompletion,
  toggleTemplateActive,
  updateTaskTemplate
} from './tasks.js';
import {
  renderChildView,
  renderLoginView,
  renderMockBar,
  renderParentDashboard,
  renderPendingView,
  showToast
} from './ui.js';

let currentDb = null;
let deferredInstallPrompt = null;
let currentSyncKey = null;
let lastCheckedDateStr = getSeoulDateString();

function showOnlySection(visibleId) {
  const ids = [
    'auth-loading-view',
    'auth-login-view',
    'auth-pending-view',
    'parent-view',
    'child-view'
  ];
  ids.forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', id !== visibleId);
  });
}

function renderApp() {
  const state = getRouterState();
  renderMockBar(state);

  if (state.authStatus === 'loading') {
    showOnlySection('auth-loading-view');
    return;
  }

  if (state.authStatus === 'unauthenticated') {
    showOnlySection('auth-login-view');
    renderLoginView(state);
    return;
  }

  if (state.authStatus === 'pending') {
    showOnlySection('auth-pending-view');
    renderPendingView(state);
    return;
  }

  const activeMember = getActiveMember();
  if (!activeMember || !currentDb) {
    showOnlySection('auth-loading-view');
    return;
  }

  if (activeMember.role === 'parent') {
    showOnlySection('parent-view');
    renderParentDashboard(currentDb, state, activeMember);
  } else {
    showOnlySection('child-view');
    renderChildView(currentDb, state, activeMember);
  }
}

function openTaskModal(templateToEdit = null) {
  const modal = document.getElementById('task-modal');
  const form = document.getElementById('task-form');
  const titleHeading = document.getElementById('task-modal-title');
  const templateIdInput = document.getElementById('input-template-id');
  const targetSelect = document.getElementById('input-target-child');
  const weekdayGroup = document.getElementById('weekday-selector-group');
  const editHint = document.getElementById('task-edit-hint');
  const state = getRouterState();

  form.reset();
  const child1Name = currentDb?.children?.child_1?.name || '첫째';
  const child2Name = currentDb?.children?.child_2?.name || '둘째';
  targetSelect.options[0].textContent = child1Name;
  targetSelect.options[1].textContent = child2Name;
  targetSelect.options[2].textContent = `${child1Name}와 ${child2Name} 모두`;

  if (templateToEdit) {
    titleHeading.textContent = '반복 할 일 수정';
    templateIdInput.value = templateToEdit.id;
    form.title.value = templateToEdit.title || '';
    form.description.value = templateToEdit.description || '';
    targetSelect.value = templateToEdit.childId || 'child_1';
    targetSelect.disabled = true;
    form.repeatType.value = templateToEdit.repeatType || 'daily';
    form.startDate.value = templateToEdit.startDate || getSeoulDateString();
    form.endDate.value = templateToEdit.endDate || '';
    form.importance.value = templateToEdit.importance || 'normal';
    form.points.value = templateToEdit.points ?? 1;
    form.sortOrder.value = templateToEdit.sortOrder ?? 10;

    const savedWeekdays = new Set((templateToEdit.weekdays || []).map(Number));
    form.querySelectorAll('input[name="weekdays"]').forEach((cb) => {
      cb.checked = savedWeekdays.has(Number(cb.value));
    });
    weekdayGroup.classList.toggle('hidden', form.repeatType.value !== 'custom');
    editHint.classList.remove('hidden');
  } else {
    titleHeading.textContent = '새 할 일 추가';
    templateIdInput.value = '';
    targetSelect.disabled = false;
    form.startDate.value = state.selectedDate || getSeoulDateString();
    weekdayGroup.classList.add('hidden');
    editHint.classList.add('hidden');
    if (state.parentFilterChildId === 'child_1' || state.parentFilterChildId === 'child_2') {
      targetSelect.value = state.parentFilterChildId;
    }
  }

  modal.classList.remove('hidden');
  document.getElementById('input-title').focus();
}

function closeTaskModal() {
  document.getElementById('task-modal').classList.add('hidden');
}

function openRewardModal(rewardToEdit = null) {
  const modal = document.getElementById('reward-modal');
  const form = document.getElementById('reward-form');
  const heading = document.getElementById('reward-modal-title');
  form.reset();

  if (rewardToEdit) {
    heading.textContent = '보상 수정';
    form.rewardId.value = rewardToEdit.id;
    form.title.value = rewardToEdit.title || '';
    form.description.value = rewardToEdit.description || '';
    form.requiredPoints.value = rewardToEdit.requiredPoints || 50;
  } else {
    heading.textContent = '새 보상 등록';
    form.rewardId.value = '';
  }
  modal.classList.remove('hidden');
  document.getElementById('input-reward-title').focus();
}

function closeRewardModal() {
  document.getElementById('reward-modal').classList.add('hidden');
}

async function handleActionClick(event) {
  const actionEl = event.target.closest('[data-action]');
  if (!actionEl) return;

  const action = actionEl.dataset.action;

  // 1. Google 로그인 (모바일 팝업 차단 방지를 위해 동기 호출 유지)
  if (action === 'google-login') {
    setLastAuthError(null);
    actionEl.disabled = true;
    try {
      loginWithGoogle().catch((err) => {
        setLastAuthError(mapAuthErrorToMessage(err));
        renderApp();
        showToast('Google 로그인에 실패했습니다. 오류 안내를 확인해 주세요.');
      });
    } catch (err) {
      setLastAuthError(err.message || '로그인을 시작하지 못했습니다.');
      renderApp();
    }
    return;
  }

  if (action === 'mock-login') {
    switchMockSession(actionEl.dataset.uid);
    return;
  }

  if (action === 'logout') {
    if (!window.confirm('로그아웃하시겠습니까?')) return;
    stopRealtimeSync();
    currentSyncKey = null;
    await logoutUser();
    showToast('정상적으로 로그아웃되었습니다.');
    return;
  }

  if (action === 'recheck-profile') {
    await recheckCurrentMember();
    return;
  }

  if (action === 'onboarding-tab') {
    setOnboardingTab(actionEl.dataset.tab);
    renderApp();
    return;
  }

  if (action === 'copy-uid' || action === 'copy-text') {
    const value = actionEl.dataset.uid || actionEl.dataset.text || '';
    if (!value) return;
    navigator.clipboard
      .writeText(value)
      .then(() => showToast('클립보드에 복사되었습니다.'))
      .catch(() => showToast('복사에 실패했습니다. 직접 선택해 복사해 주세요.'));
    return;
  }

  const state = getRouterState();
  const activeMember = getActiveMember();
  const familyId = state.familyId || currentDb?.family?.id;
  if (!activeMember || !familyId) return;

  try {
    if (action === 'parent-tab') {
      setParentActiveTab(actionEl.dataset.tab);
      renderApp();
      return;
    }

    if (action === 'filter-child') {
      setParentFilterChildId(actionEl.dataset.childId);
      renderApp();
      return;
    }

    if (action === 'child-tab') {
      setChildActiveTab(actionEl.dataset.tab);
      renderApp();
      return;
    }

    if (action === 'shift-date') {
      const delta = Number(actionEl.dataset.delta || 0);
      const nextDate = shiftDateString(state.selectedDate || getSeoulDateString(), delta);
      setSelectedDate(nextDate);
      if (nextDate === getSeoulDateString()) {
        const res = await ensureDailyTasksForDate(familyId, nextDate);
        if (res?.db) currentDb = res.db;
      }
      renderApp();
      return;
    }

    if (action === 'go-today') {
      const today = getSeoulDateString();
      setSelectedDate(today);
      const res = await ensureDailyTasksForDate(familyId, today);
      if (res?.db) currentDb = res.db;
      renderApp();
      return;
    }

    if (action === 'open-add-modal') {
      openTaskModal(null);
      return;
    }

    if (action === 'open-edit-modal') {
      const tpl = (currentDb.taskTemplates || []).find((t) => t.id === actionEl.dataset.templateId);
      if (!tpl) {
        showToast('수정할 템플릿을 찾을 수 없습니다.');
        return;
      }
      openTaskModal(tpl);
      return;
    }

    if (action === 'toggle-task') {
      const taskId = actionEl.dataset.taskId;
      actionEl.disabled = true;
      const result = await toggleTaskCompletion(familyId, taskId, activeMember.uid);
      if (result?.db) currentDb = result.db;
      renderApp();

      if (result.duplicated) {
        showToast('이미 반영된 완료 요청입니다.');
      } else if (result.status === 'completed') {
        showToast(`완료 처리되었습니다. (+${Math.abs(result.pointsDelta || 0)}점)`);
      } else {
        showToast(`미완료로 복구되었습니다. (-${Math.abs(result.pointsDelta || 0)}점)`);
      }
      return;
    }

    if (action === 'delete-task') {
      if (!window.confirm('이 날짜의 할 일 항목을 삭제할까요?')) return;
      const res = await removeDailyTask(familyId, actionEl.dataset.taskId, activeMember.uid);
      if (res?.db) currentDb = res.db;
      renderApp();
      showToast('할 일이 삭제되었습니다.');
      return;
    }

    if (action === 'toggle-template') {
      const nextActive = actionEl.dataset.nextActive === 'true';
      const res = await toggleTemplateActive(familyId, actionEl.dataset.templateId, nextActive, activeMember.uid);
      if (res?.db) currentDb = res.db;
      renderApp();
      showToast(nextActive ? '반복 일정이 다시 활성화되었습니다.' : '반복 일정이 중지되었습니다.');
      return;
    }

    if (action === 'delete-template') {
      if (!window.confirm('반복 일정 템플릿을 삭제할까요? (과거 완료 기록은 보존됩니다)')) return;
      const res = await deleteTaskTemplate(familyId, actionEl.dataset.templateId, activeMember.uid);
      if (res?.db) currentDb = res.db;
      renderApp();
      showToast('반복 일정이 삭제되었습니다.');
      return;
    }

    if (action === 'open-reward-modal') {
      openRewardModal(null);
      return;
    }

    if (action === 'open-edit-reward-modal') {
      const reward = (currentDb.rewards || []).find((r) => r.id === actionEl.dataset.rewardId);
      if (reward) openRewardModal(reward);
      return;
    }

    if (action === 'delete-reward') {
      if (!window.confirm('이 보상을 목록에서 삭제할까요?')) return;
      const res = await deleteRewardItem(familyId, actionEl.dataset.rewardId, activeMember.uid);
      if (res?.db) currentDb = res.db;
      renderApp();
      showToast('보상이 삭제되었습니다.');
      return;
    }

    if (action === 'request-reward') {
      if (!window.confirm('이 보상을 부모님께 신청할까요?')) return;
      const res = await requestRewardRedemption(familyId, actionEl.dataset.rewardId, activeMember.uid);
      if (res?.db) currentDb = res.db;
      renderApp();
      showToast('보상 신청이 완료되었습니다. 부모님 승인을 기다려 주세요.');
      return;
    }

    if (action === 'process-redemption') {
      const decision = actionEl.dataset.decision;
      const msgMap = {
        approve: '보상 신청을 승인하고 포인트를 차감할까요?',
        reject: '보상 신청을 거절할까요? (포인트는 차감되지 않습니다)',
        fulfill: '보상을 실제 지급 완료 처리할까요?',
        refund: '승인을 취소하고 차감된 포인트를 환불할까요?'
      };
      if (!window.confirm(msgMap[decision] || '처리할까요?')) return;
      const res = await processRewardRedemption(familyId, actionEl.dataset.redemptionId, decision, activeMember.uid);
      if (res?.db) currentDb = res.db;
      renderApp();
      showToast('보상 신청 처리가 완료되었습니다.');
      return;
    }

    if (action === 'process-join') {
      const decision = actionEl.dataset.decision;
      const res = await processFamilyJoinRequest(
        familyId,
        {
          targetUid: actionEl.dataset.targetUid,
          decision,
          role: actionEl.dataset.role,
          childId: actionEl.dataset.childId
        },
        activeMember.uid
      );
      if (res?.db) currentDb = res.db;
      renderApp();
      showToast(decision === 'approve' ? '가족 구성원으로 승인되었습니다.' : '가입 요청을 거절했습니다.');
      return;
    }

    if (action === 'toggle-member-access') {
      const nextActive = actionEl.dataset.nextActive === 'true';
      if (!window.confirm(nextActive ? '이 구성원의 접근 권한을 복구할까요?' : '이 구성원의 접근 권한을 해제할까요?')) {
        return;
      }
      const res = await toggleMemberAccess(familyId, actionEl.dataset.targetUid, nextActive, activeMember.uid);
      if (res?.db) currentDb = res.db;
      renderApp();
      showToast(nextActive ? '접근 권한이 복구되었습니다.' : '접근 권한이 해제되었습니다.');
    }
  } catch (err) {
    renderApp();
    showToast(err.message || '요청을 처리하지 못했습니다.');
  }
}

async function handleDelegatedSubmit(event) {
  const form = event.target;
  const state = getRouterState();
  const activeMember = getActiveMember();
  const familyId = state.familyId || currentDb?.family?.id;

  try {
    if (form.id === 'create-family-form') {
      event.preventDefault();
      const res = await createFamilySpace(
        {
          familyName: form.familyName.value,
          parentName: form.parentName.value,
          child1Name: form.child1Name.value,
          child2Name: form.child2Name.value
        },
        state.firebaseUser
      );
      if (res?.db) currentDb = res.db;
      showToast('새 가족 공간이 생성되었습니다.');
      if (!isFirebaseMode() && state.firebaseUser?.uid) {
        switchMockSession(state.firebaseUser.uid);
      } else {
        await recheckCurrentMember();
      }
      return;
    }

    if (form.id === 'join-family-form') {
      event.preventDefault();
      const res = await submitJoinByInvite(
        {
          inviteCode: form.inviteCode.value,
          displayName: form.displayName.value
        },
        state.firebaseUser
      );
      if (res?.db) currentDb = res.db;
      showToast('초대 코드 검증 완료! 부모님 승인 후 이용할 수 있습니다.');
      await recheckCurrentMember();
      return;
    }

    if (form.id === 'manual-point-form') {
      event.preventDefault();
      const rawAmount = Math.abs(Number(form.amount.value));
      const signedAmount = form.mode.value === 'deduct' ? -rawAmount : rawAmount;
      const res = await adjustPointsManually(
        familyId,
        {
          childId: form.childId.value,
          amount: signedAmount,
          reason: form.reason.value
        },
        activeMember.uid
      );
      if (res?.db) currentDb = res.db;
      renderApp();
      showToast(`별 포인트 ${signedAmount > 0 ? `+${signedAmount}` : signedAmount}점이 원장에 반영되었습니다.`);
      return;
    }

    if (form.id === 'create-invite-form') {
      event.preventDefault();
      const rawTarget = form.targetRole.value;
      const targetRole = rawTarget === 'parent' ? 'parent' : 'child';
      const childId = rawTarget === 'child_2' ? 'child_2' : rawTarget === 'child_1' ? 'child_1' : null;

      const res = await generateInviteCode(
        familyId,
        {
          targetRole,
          childId,
          maxUses: Number(form.maxUses.value),
          expiresHours: Number(form.expiresHours.value)
        },
        activeMember.uid
      );
      if (res?.db) currentDb = res.db;
      renderApp();
      showToast(`초대 코드 ${res.invite?.code || ''}가 생성되었습니다.`);
    }
  } catch (err) {
    showToast(err.message || '처리에 실패했습니다.');
  }
}

function bindEvents() {
  document.getElementById('mock-role-buttons').addEventListener('click', (event) => {
    const btn = event.target.closest('.role-switch-btn');
    if (!btn) return;
    switchMockSession(btn.dataset.uid);
  });

  document.getElementById('btn-reset-mock').addEventListener('click', () => {
    if (!window.confirm('임시 데이터를 초기 샘플 상태로 되돌릴까요?')) return;
    currentDb = resetMockDb();
    renderApp();
    showToast('임시 데이터가 초기화되었습니다.');
  });

  const appRoot = document.getElementById('app-root');
  appRoot.addEventListener('click', handleActionClick);
  appRoot.addEventListener('submit', handleDelegatedSubmit);
  appRoot.addEventListener('change', (event) => {
    const picker = event.target.closest('[data-action="pick-date"]');
    if (!picker || !picker.value) return;
    setSelectedDate(picker.value);
    renderApp();
  });

  // 할 일 추가/수정 모달
  document.getElementById('btn-close-modal').addEventListener('click', closeTaskModal);
  document.getElementById('btn-cancel-modal').addEventListener('click', closeTaskModal);
  document.getElementById('task-modal').addEventListener('click', (e) => {
    if (e.target.id === 'task-modal') closeTaskModal();
  });

  document.getElementById('input-repeat-type').addEventListener('change', (e) => {
    document.getElementById('weekday-selector-group').classList.toggle('hidden', e.target.value !== 'custom');
  });

  document.getElementById('input-importance').addEventListener('change', (e) => {
    const pts = document.getElementById('input-points');
    if (e.target.value === 'normal') pts.value = '1';
    if (e.target.value === 'important') pts.value = '2';
    if (e.target.value === 'special') pts.value = '3';
  });

  document.getElementById('task-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const state = getRouterState();
    const activeMember = getActiveMember();
    const familyId = state.familyId || currentDb?.family?.id;
    if (!activeMember || !familyId) return;

    const repeatType = form.repeatType.value;
    const weekdays = Array.from(form.querySelectorAll('input[name="weekdays"]:checked')).map((el) =>
      Number(el.value)
    );
    if (repeatType === 'custom' && weekdays.length === 0) {
      showToast('반복할 요일을 하나 이상 선택해 주세요.');
      return;
    }

    const payload = {
      title: form.title.value,
      description: form.description.value,
      targetChild: form.targetChild.value,
      repeatType,
      weekdays,
      startDate: form.startDate.value,
      endDate: form.endDate.value,
      importance: form.importance.value,
      points: Number(form.points.value),
      sortOrder: Number(form.sortOrder.value)
    };

    try {
      const editTemplateId = form.templateId.value;
      if (editTemplateId) {
        const res = await updateTaskTemplate(familyId, editTemplateId, payload, activeMember.uid);
        if (res?.db) currentDb = res.db;
        closeTaskModal();
        renderApp();
        showToast('반복 일정이 수정되었습니다 (과거 완료 기록은 보존됩니다).');
      } else {
        const res = await createTask(familyId, payload, activeMember.uid);
        if (res?.db) currentDb = res.db;
        closeTaskModal();
        renderApp();
        showToast(
          res.createdDailyCount > 0
            ? `할 일 ${res.createdDailyCount}건이 등록되었습니다.`
            : '템플릿이 저장되었습니다 (지정된 요일/시작일에 자동 생성됩니다).'
        );
      }
    } catch (err) {
      showToast(err.message || '할 일을 저장하지 못했습니다.');
    }
  });

  // 보상 모달
  document.getElementById('btn-close-reward-modal').addEventListener('click', closeRewardModal);
  document.getElementById('btn-cancel-reward-modal').addEventListener('click', closeRewardModal);
  document.getElementById('reward-modal').addEventListener('click', (e) => {
    if (e.target.id === 'reward-modal') closeRewardModal();
  });

  document.getElementById('reward-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const state = getRouterState();
    const activeMember = getActiveMember();
    const familyId = state.familyId || currentDb?.family?.id;
    if (!activeMember || !familyId) return;

    try {
      const res = await saveRewardItem(
        familyId,
        {
          rewardId: form.rewardId.value || null,
          title: form.title.value,
          description: form.description.value,
          requiredPoints: Number(form.requiredPoints.value)
        },
        activeMember.uid
      );
      if (res?.db) currentDb = res.db;
      closeRewardModal();
      renderApp();
      showToast('보상이 저장되었습니다.');
    } catch (err) {
      showToast(err.message || '보상을 저장하지 못했습니다.');
    }
  });

  // PWA 설치 배너 제어
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    document.getElementById('pwa-install-banner').classList.remove('hidden');
  });

  document.getElementById('btn-pwa-install').addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    document.getElementById('pwa-install-banner').classList.add('hidden');
  });

  document.getElementById('btn-pwa-dismiss').addEventListener('click', () => {
    document.getElementById('pwa-install-banner').classList.add('hidden');
  });

  // 날짜 변경 자동 감지 (자정 경과 또는 앱 포그라운드 복귀 시 한국시간 기준 오늘 할 일 생성)
  const checkDateRollover = async () => {
    const nowDate = getSeoulDateString();
    if (nowDate === lastCheckedDateStr) return;
    lastCheckedDateStr = nowDate;
    setSelectedDate(nowDate);

    const state = getRouterState();
    const familyId = state.familyId || currentDb?.family?.id;
    if (state.authStatus === 'authenticated' && familyId) {
      const res = await ensureDailyTasksForDate(familyId, nowDate);
      if (res?.db) currentDb = res.db;
      renderApp();
    }
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkDateRollover();
    }
  });
  window.setInterval(checkDateRollover, 60 * 1000);
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./service-worker.js')
      .then((reg) => {
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              showToast('새 버전이 준비되었습니다. 새로고침하면 최신 기능이 반영됩니다.');
            }
          });
        });
      })
      .catch(() => {
        // file:// 등 미지원 환경 무시
      });
  });
}

async function handleAuthenticatedSession(authPayload) {
  const familyId = authPayload.familyId;
  const member = authPayload.member;
  const syncKey = `${authPayload.mode}_${familyId}_${member.uid}`;

  if (currentSyncKey === syncKey) {
    renderApp();
    return;
  }
  currentSyncKey = syncKey;

  if (authPayload.mode === 'MOCK') {
    const res = await ensureDailyTasksForDate(familyId, getSeoulDateString());
    currentDb = res?.db || loadMockDb();
    setSyncStatus({
      isOnline: navigator.onLine,
      fromCache: false,
      hasPendingWrites: false,
      label: '로컬 임시 모드'
    });
    renderApp();
    return;
  }

  // Firebase 모드: 실시간 onSnapshot 구독 + 오늘 반복 할 일 누락 생성(멱등)
  startRealtimeSync(
    familyId,
    member,
    (liveDb) => {
      currentDb = liveDb;
      renderApp();
    },
    (status) => {
      setSyncStatus(status);
      renderApp();
    }
  );

  await ensureDailyTasksForDate(familyId, getSeoulDateString());
}

async function bootstrap() {
  currentDb = loadMockDb();
  bindEvents();
  registerServiceWorker();

  const runtime = await initFirebase();
  if (runtime.initError) {
    setLastAuthError(`Firebase 초기화에 실패하여 임시 모드로 전환되었습니다: ${runtime.initError.message}`);
  }

  subscribeAuthState((authPayload) => {
    setAuthState(authPayload);

    if (authPayload.status === 'authenticated' && authPayload.member) {
      handleAuthenticatedSession(authPayload);
    } else {
      stopRealtimeSync();
      currentSyncKey = null;
      renderApp();
    }
  });
}

document.addEventListener('DOMContentLoaded', bootstrap);
