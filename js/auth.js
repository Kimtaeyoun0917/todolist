/**
 * Kids To-Do - Google 로그인, 자동 로그인 및 구성원 프로필 검증
 */

import {
  getRuntimeFirebase,
  isFirebaseMode,
  loadMockDb
} from './firebase.js';

const MOCK_SESSION_KEY = 'kids_todo_mock_session_uid_v2';
const MOCK_LOGGED_OUT_VALUE = '__LOGGED_OUT__';

let authChangeListener = null;

export function mapAuthErrorToMessage(error) {
  const code = error?.code || '';

  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Google 로그인 창이 닫혔습니다. 다시 로그인 버튼을 눌러 주세요.';
    case 'auth/popup-blocked':
      return '브라우저에서 팝업이 차단되었습니다. 팝업 차단을 해제하거나 Chrome/Safari에서 열어 주세요.';
    case 'auth/cancelled-popup-request':
      return '이미 진행 중인 로그인 창이 있습니다. 잠시 후 다시 시도해 주세요.';
    case 'auth/unauthorized-domain':
      return '승인되지 않은 도메인입니다. Firebase Console > Authentication > Settings > 승인된 도메인에 현재 도메인을 추가해 주세요.';
    case 'auth/operation-not-allowed':
      return 'Firebase Console에서 Google 로그인 제공업체가 활성화되지 않았습니다.';
    case 'auth/network-request-failed':
      return '네트워크 연결을 확인한 뒤 다시 시도해 주세요.';
    case 'auth/user-disabled':
      return '비활성화된 Google 계정입니다. 보호자 설정을 확인해 주세요.';
    case 'auth/web-storage-unsupported':
      return '브라우저 저장소가 차단되어 자동 로그인을 유지할 수 없습니다. 시크릿 모드를 해제해 주세요.';
    default: {
      const raw = error?.message || '알 수 없는 인증 오류가 발생했습니다.';
      return `로그인에 실패했습니다 (${code || 'unknown'}). 만 14세 미만 Family Link 감독 계정에서 차단되었다면 Google OAuth 정책 제한 여부를 확인하고 README의 대체 절차를 참고해 주세요. 상세: ${raw}`;
    }
  }
}

export async function resolveFirebaseMember(firebaseUser) {
  const { db, sdk } = getRuntimeFirebase();
  const profileRef = sdk.doc(db, 'userProfiles', firebaseUser.uid);

  try {
    const profileSnap = await sdk.getDoc(profileRef);

    if (!profileSnap.exists()) {
      return {
        status: 'pending',
        firebaseUser,
        member: null,
        familyId: null,
        pendingReason: 'not_registered',
        pendingMessage: '아직 가족 공간에 등록되지 않은 Google 계정입니다. 새 가족 공간을 만들거나 초대 코드를 입력해 참여하세요.'
      };
    }

    const data = profileSnap.data();

    if (data.isActive !== true) {
      return {
        status: 'pending',
        firebaseUser,
        member: null,
        familyId: data.familyId || null,
        pendingReason: 'inactive',
        pendingMessage: '접근 권한이 해제되었거나 부모 승인을 기다리고 있습니다. 부모 관리자에게 문의해 주세요.'
      };
    }

    if (!data.familyId || (data.role !== 'parent' && data.role !== 'child')) {
      return {
        status: 'pending',
        firebaseUser,
        member: null,
        familyId: data.familyId || null,
        pendingReason: 'invalid_role',
        pendingMessage: '가족 정보 또는 사용자 역할(parent/child)이 올바르지 않습니다.'
      };
    }

    const member = {
      uid: firebaseUser.uid,
      name: data.name || firebaseUser.displayName || '가족 구성원',
      email: data.email || firebaseUser.email || '',
      role: data.role,
      childId: data.role === 'child' ? data.childId || 'child_1' : null,
      isActive: true,
      createdAt: data.createdAt || new Date().toISOString()
    };

    return {
      status: 'authenticated',
      firebaseUser,
      member,
      familyId: data.familyId,
      pendingReason: null,
      pendingMessage: null
    };
  } catch (err) {
    const code = err?.code || 'firestore-error';
    return {
      status: 'pending',
      firebaseUser,
      member: null,
      familyId: null,
      pendingReason: 'firestore_error',
      pendingMessage:
        code === 'permission-denied'
          ? 'Google 인증은 성공했으나 Firestore 보안 규칙(userProfiles 읽기 권한)이 아직 배포되지 않았습니다.'
          : `구성원 정보를 불러오지 못했습니다 (${code}).`
    };
  }
}

function buildMockAuthResult() {
  const savedUid = localStorage.getItem(MOCK_SESSION_KEY);

  if (savedUid === MOCK_LOGGED_OUT_VALUE) {
    return {
      mode: 'MOCK',
      status: 'unauthenticated',
      firebaseUser: null,
      member: null,
      familyId: null,
      pendingReason: null,
      pendingMessage: null
    };
  }

  if (savedUid === 'uid_unregistered') {
    const db = loadMockDb();
    const pendingReq = db.joinRequests.find((r) => r.uid === 'uid_unregistered_demo' && r.status === 'pending');
    return {
      mode: 'MOCK',
      status: 'pending',
      firebaseUser: {
        uid: 'uid_unregistered_demo',
        email: 'guest@example.com',
        displayName: '새 가족 구성원'
      },
      member: null,
      familyId: null,
      pendingReason: pendingReq ? 'waiting_approval' : 'not_registered',
      pendingMessage: pendingReq
        ? '초대 코드 제출이 완료되었습니다. 엄마 또는 아빠 화면의 [가족 관리]에서 승인해 주세요.'
        : '새 가족 공간을 만들거나 부모가 발급한 초대 코드(예: KIDS-DEMO01)로 가입을 신청할 수 있습니다.'
    };
  }

  const db = loadMockDb();
  const targetUid = savedUid && db.members[savedUid] ? savedUid : 'uid_mom';
  const member = db.members[targetUid];

  if (!member || member.isActive === false) {
    return {
      mode: 'MOCK',
      status: 'pending',
      firebaseUser: {
        uid: member?.uid || targetUid,
        email: member?.email || '',
        displayName: member?.name || '사용자'
      },
      member: null,
      familyId: db.family.id,
      pendingReason: 'inactive',
      pendingMessage: '부모 관리자에 의해 접근 권한이 해제된 계정입니다.'
    };
  }

  localStorage.setItem(MOCK_SESSION_KEY, targetUid);

  return {
    mode: 'MOCK',
    status: 'authenticated',
    firebaseUser: {
      uid: member.uid,
      email: member.email,
      displayName: member.name
    },
    member,
    familyId: db.family.id,
    pendingReason: null,
    pendingMessage: null
  };
}

export function subscribeAuthState(onChange) {
  authChangeListener = onChange;

  if (!isFirebaseMode()) {
    onChange({
      mode: 'MOCK',
      status: 'loading',
      firebaseUser: null,
      member: null,
      familyId: null
    });

    window.setTimeout(() => {
      onChange(buildMockAuthResult());
    }, 150);

    return () => {
      authChangeListener = null;
    };
  }

  const { auth, sdk } = getRuntimeFirebase();

  onChange({
    mode: 'FIREBASE',
    status: 'loading',
    firebaseUser: null,
    member: null,
    familyId: null
  });

  return sdk.onAuthStateChanged(auth, async (user) => {
    if (!user) {
      onChange({
        mode: 'FIREBASE',
        status: 'unauthenticated',
        firebaseUser: null,
        member: null,
        familyId: null,
        pendingReason: null,
        pendingMessage: null
      });
      return;
    }

    onChange({
      mode: 'FIREBASE',
      status: 'loading',
      firebaseUser: user,
      member: null,
      familyId: null
    });

    const resolved = await resolveFirebaseMember(user);
    onChange({
      mode: 'FIREBASE',
      ...resolved
    });
  });
}

export function loginWithGoogle() {
  if (!isFirebaseMode()) {
    throw new Error('현재 로컬 임시 모드입니다. 아래 테스트 계정 버튼으로 로그인해 주세요.');
  }

  const { auth, sdk } = getRuntimeFirebase();
  const provider = new sdk.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return sdk.signInWithPopup(auth, provider);
}

export async function logoutUser() {
  if (!isFirebaseMode()) {
    localStorage.setItem(MOCK_SESSION_KEY, MOCK_LOGGED_OUT_VALUE);
    if (authChangeListener) {
      authChangeListener(buildMockAuthResult());
    }
    return;
  }

  const { auth, sdk } = getRuntimeFirebase();
  await sdk.signOut(auth);
}

export async function recheckCurrentMember() {
  if (!isFirebaseMode()) {
    if (authChangeListener) {
      authChangeListener(buildMockAuthResult());
    }
    return;
  }

  const { auth } = getRuntimeFirebase();
  const currentUser = auth.currentUser;
  if (!currentUser || !authChangeListener) return;

  authChangeListener({
    mode: 'FIREBASE',
    status: 'loading',
    firebaseUser: currentUser,
    member: null,
    familyId: null
  });

  const resolved = await resolveFirebaseMember(currentUser);
  authChangeListener({
    mode: 'FIREBASE',
    ...resolved
  });
}

export function switchMockSession(uid) {
  if (isFirebaseMode()) return;
  localStorage.setItem(MOCK_SESSION_KEY, uid);
  if (authChangeListener) {
    authChangeListener(buildMockAuthResult());
  }
}
