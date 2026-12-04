/**
 * Kids To-Do - Firebase SDK 초기화, 오프라인 영속 캐시 및 임시 모드(MOCK) 저장소
 * - js/firebase-config.js가 없거나 USE_MOCK === true이면 로컬 임시 모드(MOCK)로 동작
 * - Firebase 설정이 유효하고 USE_MOCK === false이면 Auth + Firestore(오프라인 캐시) + Cloud Functions 연결
 */

const FIREBASE_SDK_VERSION = '13.4.0';

export const APP_CONFIG = {
  USE_MOCK: true,
  AUTH_MODE: 'MOCK',
  STORAGE_KEY: 'kids_todo_mock_db_v2',
  TIMEZONE: 'Asia/Seoul',
  FUNCTIONS_REGION: 'asia-northeast3'
};

const runtimeFirebase = {
  initialized: false,
  mode: 'MOCK',
  app: null,
  auth: null,
  db: null,
  functions: null,
  sdk: null,
  initError: null
};

async function loadLocalFirebaseSettings() {
  try {
    const mod = await import('./firebase-config.js');
    return mod?.USER_FIREBASE_SETTINGS || null;
  } catch (_err) {
    return null;
  }
}

function hasValidFirebaseConfig(cfg) {
  return Boolean(
    cfg &&
      typeof cfg.apiKey === 'string' &&
      cfg.apiKey.trim() !== '' &&
      typeof cfg.authDomain === 'string' &&
      cfg.authDomain.trim() !== '' &&
      typeof cfg.projectId === 'string' &&
      cfg.projectId.trim() !== ''
  );
}

export function getRuntimeFirebase() {
  return runtimeFirebase;
}

export function isFirebaseMode() {
  return runtimeFirebase.mode === 'FIREBASE' && Boolean(runtimeFirebase.auth) && Boolean(runtimeFirebase.db);
}

export async function callCloudFunction(name, payload = {}) {
  if (!isFirebaseMode() || !runtimeFirebase.functions || !runtimeFirebase.sdk) {
    throw new Error('Firebase Cloud Functions가 연결되지 않았습니다.');
  }
  const fn = runtimeFirebase.sdk.httpsCallable(runtimeFirebase.functions, name);
  const res = await fn(payload);
  return res.data;
}

export async function initFirebase() {
  if (runtimeFirebase.initialized) {
    return runtimeFirebase;
  }

  const settings = await loadLocalFirebaseSettings();

  if (!settings || settings.USE_MOCK === true || !hasValidFirebaseConfig(settings.firebaseConfig)) {
    runtimeFirebase.initialized = true;
    runtimeFirebase.mode = 'MOCK';
    APP_CONFIG.USE_MOCK = true;
    APP_CONFIG.AUTH_MODE = 'MOCK';
    return runtimeFirebase;
  }

  try {
    const baseUrl = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}`;
    const [appSdk, authSdk, firestoreSdk, functionsSdk] = await Promise.all([
      import(`${baseUrl}/firebase-app.js`),
      import(`${baseUrl}/firebase-auth.js`),
      import(`${baseUrl}/firebase-firestore.js`),
      import(`${baseUrl}/firebase-functions.js`)
    ]);

    const app =
      appSdk.getApps().length > 0
        ? appSdk.getApp()
        : appSdk.initializeApp(settings.firebaseConfig);

    const auth = authSdk.getAuth(app);
    auth.languageCode = 'ko';
    await authSdk.setPersistence(auth, authSdk.browserLocalPersistence);

    // Firestore 오프라인 캐시 활성화 (다중 탭 지원, 미지원 환경은 기본 인스턴스 폴백)
    let db;
    try {
      db = firestoreSdk.initializeFirestore(app, {
        localCache: firestoreSdk.persistentLocalCache({
          tabManager: firestoreSdk.persistentMultipleTabManager()
        })
      });
    } catch (_cacheErr) {
      db = firestoreSdk.getFirestore(app);
    }

    const region = settings.FUNCTIONS_REGION || APP_CONFIG.FUNCTIONS_REGION;
    const functions = functionsSdk.getFunctions(app, region);

    runtimeFirebase.initialized = true;
    runtimeFirebase.mode = 'FIREBASE';
    runtimeFirebase.app = app;
    runtimeFirebase.auth = auth;
    runtimeFirebase.db = db;
    runtimeFirebase.functions = functions;
    runtimeFirebase.sdk = {
      GoogleAuthProvider: authSdk.GoogleAuthProvider,
      signInWithPopup: authSdk.signInWithPopup,
      signOut: authSdk.signOut,
      onAuthStateChanged: authSdk.onAuthStateChanged,
      doc: firestoreSdk.doc,
      collection: firestoreSdk.collection,
      getDoc: firestoreSdk.getDoc,
      getDocs: firestoreSdk.getDocs,
      setDoc: firestoreSdk.setDoc,
      updateDoc: firestoreSdk.updateDoc,
      deleteDoc: firestoreSdk.deleteDoc,
      query: firestoreSdk.query,
      where: firestoreSdk.where,
      orderBy: firestoreSdk.orderBy,
      limit: firestoreSdk.limit,
      onSnapshot: firestoreSdk.onSnapshot,
      httpsCallable: functionsSdk.httpsCallable
    };
    runtimeFirebase.initError = null;
    APP_CONFIG.USE_MOCK = false;
    APP_CONFIG.AUTH_MODE = 'FIREBASE';

    return runtimeFirebase;
  } catch (err) {
    runtimeFirebase.initialized = true;
    runtimeFirebase.mode = 'MOCK';
    runtimeFirebase.initError = err;
    APP_CONFIG.USE_MOCK = true;
    APP_CONFIG.AUTH_MODE = 'MOCK';
    return runtimeFirebase;
  }
}

/**
 * 한국 표준시(Asia/Seoul) 기준 YYYY-MM-DD 반환
 */
export function getSeoulDateString(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_CONFIG.TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

/**
 * YYYY-MM-DD 문자열에서 일수 가감
 */
export function shiftDateString(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/**
 * 임시 모드(MOCK) 초기 데이터 생성 (과거 3일 기록 포함하여 통계/과거 조회 즉시 체험 가능)
 */
export function createInitialMockDb() {
  const today = getSeoulDateString();
  const yesterday = shiftDateString(today, -1);
  const twoDaysAgo = shiftDateString(today, -2);
  const nowIso = new Date().toISOString();
  const familyId = 'fam_demo_001';

  const templates = [
    {
      id: 'tpl_1',
      title: '아침 양치하고 세수하기',
      description: '물기 닦고 수건 제자리에 걸어두기',
      childId: 'child_1',
      repeatType: 'daily',
      weekdays: [],
      startDate: twoDaysAgo,
      endDate: '',
      points: 1,
      importance: 'normal',
      sortOrder: 1,
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso
    },
    {
      id: 'tpl_2',
      title: '수학 숙제 끝내기',
      description: '연산 문제집 2쪽 풀고 오답 확인하기',
      childId: 'child_1',
      repeatType: 'weekdays',
      weekdays: [1, 2, 3, 4, 5],
      startDate: twoDaysAgo,
      endDate: '',
      points: 2,
      importance: 'important',
      sortOrder: 2,
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso
    },
    {
      id: 'tpl_3',
      title: '책 20분 읽기',
      description: '읽고 나서 기억나는 장면 한 줄 말하기',
      childId: 'child_1',
      repeatType: 'daily',
      weekdays: [],
      startDate: twoDaysAgo,
      endDate: '',
      points: 2,
      importance: 'important',
      sortOrder: 3,
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso
    },
    {
      id: 'tpl_4',
      title: '아침 양치하고 세수하기',
      description: '거울 보고 꼼꼼하게 닦기',
      childId: 'child_2',
      repeatType: 'daily',
      weekdays: [],
      startDate: twoDaysAgo,
      endDate: '',
      points: 1,
      importance: 'normal',
      sortOrder: 1,
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso
    },
    {
      id: 'tpl_5',
      title: '받아쓰기 연습하기',
      description: '이번 주 급수표 10문장 따라 쓰기',
      childId: 'child_2',
      repeatType: 'weekdays',
      weekdays: [1, 2, 3, 4, 5],
      startDate: twoDaysAgo,
      endDate: '',
      points: 2,
      importance: 'important',
      sortOrder: 2,
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso
    },
    {
      id: 'tpl_6',
      title: '장난감과 책상 정리하기',
      description: '잠자기 전 바닥에 떨어진 물건 치우기',
      childId: 'child_2',
      repeatType: 'daily',
      weekdays: [],
      startDate: twoDaysAgo,
      endDate: '',
      points: 1,
      importance: 'normal',
      sortOrder: 3,
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso
    }
  ];

  const makeTask = (tpl, dateStr, completed, completedAtOffsetHours = 2) => ({
    id: `${familyId}_${tpl.id}_${dateStr}`,
    templateId: tpl.id,
    childId: tpl.childId,
    date: dateStr,
    titleSnapshot: tpl.title,
    descriptionSnapshot: tpl.description,
    repeatTypeSnapshot: tpl.repeatType,
    weekdaysSnapshot: tpl.weekdays,
    importanceSnapshot: tpl.importance,
    status: completed ? 'completed' : 'pending',
    pointsSnapshot: tpl.points,
    sortOrder: tpl.sortOrder,
    completedAt: completed ? new Date(Date.now() - completedAtOffsetHours * 3600 * 1000).toISOString() : null,
    completedBy: completed ? (tpl.childId === 'child_1' ? 'uid_child1' : 'uid_child2') : null,
    createdAt: nowIso
  });

  const dailyTasks = [
    // 이틀 전 (과거 완료 기록 샘플)
    makeTask(templates[0], twoDaysAgo, true, 50),
    makeTask(templates[2], twoDaysAgo, true, 49),
    makeTask(templates[3], twoDaysAgo, true, 50),
    makeTask(templates[5], twoDaysAgo, false),
    // 어제 (과거 완료 기록 샘플)
    makeTask(templates[0], yesterday, true, 26),
    makeTask(templates[1], yesterday, true, 25),
    makeTask(templates[2], yesterday, true, 24),
    makeTask(templates[3], yesterday, true, 26),
    makeTask(templates[4], yesterday, true, 25),
    makeTask(templates[5], yesterday, true, 24),
    // 오늘
    makeTask(templates[0], today, true, 3),
    makeTask(templates[1], today, false),
    makeTask(templates[2], today, false),
    makeTask(templates[3], today, true, 2),
    makeTask(templates[4], today, false),
    makeTask(templates[5], today, false)
  ];

  return {
    family: {
      id: familyId,
      name: '우리 가족 할 일',
      createdAt: nowIso,
      createdBy: 'uid_mom'
    },
    members: {
      uid_mom: {
        uid: 'uid_mom',
        name: '엄마',
        email: 'mom@example.com',
        role: 'parent',
        childId: null,
        isActive: true,
        createdAt: nowIso
      },
      uid_dad: {
        uid: 'uid_dad',
        name: '아빠',
        email: 'dad@example.com',
        role: 'parent',
        childId: null,
        isActive: true,
        createdAt: nowIso
      },
      uid_child1: {
        uid: 'uid_child1',
        name: '첫째',
        email: 'child1@example.com',
        role: 'child',
        childId: 'child_1',
        isActive: true,
        createdAt: nowIso
      },
      uid_child2: {
        uid: 'uid_child2',
        name: '둘째',
        email: 'child2@example.com',
        role: 'child',
        childId: 'child_2',
        isActive: true,
        createdAt: nowIso
      }
    },
    children: {
      child_1: {
        id: 'child_1',
        name: '첫째',
        avatar: '첫',
        color: '#2563EB',
        softBg: '#EFF6FF',
        borderColor: '#BFDBFE',
        pointBalance: 85,
        createdAt: nowIso
      },
      child_2: {
        id: 'child_2',
        name: '둘째',
        avatar: '둘',
        color: '#0F766E',
        softBg: '#F0FDFA',
        borderColor: '#99F6E4',
        pointBalance: 62,
        createdAt: nowIso
      }
    },
    invites: [
      {
        code: 'KIDS-DEMO01',
        familyId,
        familyName: '우리 가족 할 일',
        targetRole: 'child',
        childId: 'child_1',
        maxUses: 4,
        usedCount: 0,
        expiresAt: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
        isActive: true,
        createdAt: nowIso,
        createdBy: 'uid_mom'
      }
    ],
    joinRequests: [],
    taskTemplates: templates,
    dailyTasks,
    rewardLedger: [
      {
        id: 'led_init_1',
        childId: 'child_1',
        amount: 1,
        type: 'earn',
        reason: '할 일 완료: 아침 양치하고 세수하기',
        taskId: `${familyId}_tpl_1_${today}`,
        rewardId: null,
        createdAt: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
        createdBy: 'uid_child1',
        idempotencyKey: `earn_${familyId}_tpl_1_${today}_init`
      },
      {
        id: 'led_init_2',
        childId: 'child_2',
        amount: 1,
        type: 'earn',
        reason: '할 일 완료: 아침 양치하고 세수하기',
        taskId: `${familyId}_tpl_4_${today}`,
        rewardId: null,
        createdAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
        createdBy: 'uid_child2',
        idempotencyKey: `earn_${familyId}_tpl_4_${today}_init`
      },
      {
        id: 'led_init_3',
        childId: 'child_1',
        amount: 5,
        type: 'manual_add',
        reason: '어제 할 일 100% 달성 보너스',
        taskId: null,
        rewardId: null,
        createdAt: new Date(Date.now() - 23 * 3600 * 1000).toISOString(),
        createdBy: 'uid_mom',
        idempotencyKey: 'manual_init_3'
      }
    ],
    rewards: [
      {
        id: 'rew_1',
        title: '원하는 간식 선택',
        description: '마트나 편의점에서 원하는 간식 1개 고르기',
        requiredPoints: 50,
        image: './assets/images/reward-default.svg',
        isActive: true,
        createdAt: nowIso
      },
      {
        id: 'rew_2',
        title: '보드게임 시간',
        description: '엄마, 아빠와 원하는 보드게임 1시간 함께하기',
        requiredPoints: 100,
        image: './assets/images/reward-default.svg',
        isActive: true,
        createdAt: nowIso
      },
      {
        id: 'rew_3',
        title: '가족 영화 선택권',
        description: '주말 가족 영화 시간에 볼 작품 직접 고르기',
        requiredPoints: 200,
        image: './assets/images/reward-default.svg',
        isActive: true,
        createdAt: nowIso
      },
      {
        id: 'rew_4',
        title: '특별한 외출 선택권',
        description: '가고 싶은 나들이 장소나 외식 메뉴 선택하기',
        requiredPoints: 300,
        image: './assets/images/reward-default.svg',
        isActive: true,
        createdAt: nowIso
      }
    ],
    redemptions: []
  };
}

export function loadMockDb() {
  try {
    const raw = localStorage.getItem(APP_CONFIG.STORAGE_KEY);
    if (!raw) {
      const initial = createInitialMockDb();
      saveMockDb(initial);
      return initial;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.family || !parsed.children) {
      const initial = createInitialMockDb();
      saveMockDb(initial);
      return initial;
    }
    parsed.invites = Array.isArray(parsed.invites) ? parsed.invites : [];
    parsed.joinRequests = Array.isArray(parsed.joinRequests) ? parsed.joinRequests : [];
    parsed.redemptions = Array.isArray(parsed.redemptions) ? parsed.redemptions : [];
    return parsed;
  } catch (_err) {
    const initial = createInitialMockDb();
    saveMockDb(initial);
    return initial;
  }
}

export function saveMockDb(db) {
  localStorage.setItem(APP_CONFIG.STORAGE_KEY, JSON.stringify(db));
}

export function resetMockDb() {
  const initial = createInitialMockDb();
  saveMockDb(initial);
  return initial;
}
