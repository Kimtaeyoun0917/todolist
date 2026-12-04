/**
 * Kids To-Do - 전역 화면 라우팅 및 탭/날짜 상태 관리
 */

import { getSeoulDateString } from './firebase.js';

const routerState = {
  authMode: 'MOCK',
  authStatus: 'loading', // 'loading' | 'unauthenticated' | 'pending' | 'authenticated'
  firebaseUser: null,
  activeMember: null,
  familyId: null,
  pendingReason: null,
  pendingMessage: null,
  lastAuthError: null,
  onboardingTab: 'join', // 'create' | 'join'

  selectedDate: getSeoulDateString(),

  // 부모 대시보드 탭: 'tasks' | 'templates' | 'points' | 'rewards' | 'stats' | 'family'
  parentActiveTab: 'tasks',
  parentFilterChildId: 'all', // 'all' | 'child_1' | 'child_2'

  // 자녀 화면 탭: 'today' | 'rewards' | 'history'
  childActiveTab: 'today',

  // 실시간 연결 상태
  syncStatus: {
    isOnline: navigator.onLine,
    fromCache: false,
    hasPendingWrites: false,
    label: '로컬 임시 모드'
  }
};

export function getRouterState() {
  return {
    ...routerState,
    syncStatus: { ...routerState.syncStatus }
  };
}

export function setAuthState(authPayload) {
  const prevUid = routerState.activeMember?.uid || null;
  const nextUid = authPayload.member?.uid || null;

  routerState.authMode = authPayload.mode || 'MOCK';
  routerState.authStatus = authPayload.status || 'loading';
  routerState.firebaseUser = authPayload.firebaseUser || null;
  routerState.activeMember = authPayload.member || null;
  routerState.familyId = authPayload.familyId || null;
  routerState.pendingReason = authPayload.pendingReason || null;
  routerState.pendingMessage = authPayload.pendingMessage || null;

  if (authPayload.status === 'authenticated') {
    routerState.lastAuthError = null;
  }

  if (prevUid !== nextUid) {
    routerState.childActiveTab = 'today';
    routerState.parentActiveTab = 'tasks';
    routerState.parentFilterChildId = 'all';
    routerState.selectedDate = getSeoulDateString();
  }
}

export function setSyncStatus(status) {
  routerState.syncStatus = { ...routerState.syncStatus, ...status };
}

export function setLastAuthError(message) {
  routerState.lastAuthError = message || null;
}

export function setOnboardingTab(tab) {
  routerState.onboardingTab = tab;
}

export function setSelectedDate(dateStr) {
  if (dateStr) {
    routerState.selectedDate = dateStr;
  }
}

export function setParentActiveTab(tab) {
  routerState.parentActiveTab = tab;
}

export function setParentFilterChildId(childId) {
  routerState.parentFilterChildId = childId;
}

export function setChildActiveTab(tabName) {
  routerState.childActiveTab = tabName;
}

export function getActiveMember() {
  return routerState.activeMember;
}
