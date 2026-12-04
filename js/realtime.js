/**
 * Kids To-Do - Firestore onSnapshot 실시간 동기화 및 온라인/오프라인 상태 감시
 */

import {
  getRuntimeFirebase,
  getSeoulDateString,
  isFirebaseMode,
  shiftDateString
} from './firebase.js';

let activeUnsubscribers = [];

export function stopRealtimeSync() {
  activeUnsubscribers.forEach((unsub) => {
    try {
      if (typeof unsub === 'function') unsub();
    } catch (_err) {
      // noop
    }
  });
  activeUnsubscribers = [];
}

/**
 * 가족 데이터 실시간 구독 시작 (부모/자녀 권한에 맞춘 안전한 쿼리 분리)
 */
export function startRealtimeSync(familyId, activeMember, onDataUpdate, onStatusChange) {
  stopRealtimeSync();

  if (!isFirebaseMode() || !familyId || !activeMember) {
    if (onStatusChange) {
      onStatusChange({
        isOnline: navigator.onLine,
        fromCache: false,
        hasPendingWrites: false,
        label: navigator.onLine ? '로컬 임시 모드' : '오프라인 (임시 모드)'
      });
    }
    return () => {};
  }

  const { db, sdk } = getRuntimeFirebase();
  const isParent = activeMember.role === 'parent';
  const childId = activeMember.childId;
  const minDate = shiftDateString(getSeoulDateString(), -45);

  const liveState = {
    family: { id: familyId, name: '우리 가족 할 일' },
    members: {},
    children: {
      child_1: { id: 'child_1', name: '첫째', avatar: '첫', color: '#2563EB', softBg: '#EFF6FF', borderColor: '#BFDBFE', pointBalance: 0 },
      child_2: { id: 'child_2', name: '둘째', avatar: '둘', color: '#0F766E', softBg: '#F0FDFA', borderColor: '#99F6E4', pointBalance: 0 }
    },
    invites: [],
    joinRequests: [],
    taskTemplates: [],
    dailyTasks: [],
    rewardLedger: [],
    rewards: [],
    redemptions: []
  };

  let lastFromCache = false;
  let lastPendingWrites = false;

  const emitStatus = () => {
    if (!onStatusChange) return;
    const online = navigator.onLine;
    let label = '실시간 연결됨';
    if (!online) {
      label = '오프라인 (캐시 표시)';
    } else if (lastPendingWrites) {
      label = '동기화 중...';
    } else if (lastFromCache) {
      label = '캐시 불러옴';
    }
    onStatusChange({
      isOnline: online,
      fromCache: lastFromCache,
      hasPendingWrites: lastPendingWrites,
      label
    });
  };

  const emitData = (snapMetadata) => {
    if (snapMetadata) {
      lastFromCache = Boolean(snapMetadata.fromCache);
      lastPendingWrites = Boolean(snapMetadata.hasPendingWrites);
      emitStatus();
    }
    onDataUpdate({
      ...liveState,
      members: { ...liveState.members },
      children: { ...liveState.children }
    });
  };

  const sub = (refOrQuery, handler) => {
    const unsub = sdk.onSnapshot(
      refOrQuery,
      { includeMetadataChanges: true },
      (snap) => {
        handler(snap);
        emitData(snap.metadata);
      },
      (err) => {
        console.warn('[Kids To-Do Realtime]', err?.code, err?.message);
      }
    );
    activeUnsubscribers.push(unsub);
  };

  // 1. 가족 기본 정보
  sub(sdk.doc(db, `families/${familyId}`), (snap) => {
    if (snap.exists()) {
      liveState.family = { id: snap.id, ...snap.data() };
    }
  });

  // 2. 구성원 (부모: 전체 / 자녀: 본인만)
  if (isParent) {
    sub(sdk.collection(db, `families/${familyId}/members`), (snap) => {
      const map = {};
      snap.docs.forEach((d) => {
        map[d.id] = { uid: d.id, ...d.data() };
      });
      liveState.members = map;
    });
  } else {
    sub(sdk.doc(db, `families/${familyId}/members/${activeMember.uid}`), (snap) => {
      if (snap.exists()) {
        liveState.members = { [snap.id]: { uid: snap.id, ...snap.data() } };
      }
    });
  }

  // 3. 자녀 정보
  if (isParent) {
    sub(sdk.collection(db, `families/${familyId}/children`), (snap) => {
      snap.docs.forEach((d) => {
        liveState.children[d.id] = { id: d.id, ...d.data() };
      });
    });
  } else if (childId) {
    sub(sdk.doc(db, `families/${familyId}/children/${childId}`), (snap) => {
      if (snap.exists()) {
        liveState.children[snap.id] = { id: snap.id, ...snap.data() };
      }
    });
  }

  // 4. 반복 템플릿
  const tplQuery = isParent
    ? sdk.collection(db, `families/${familyId}/taskTemplates`)
    : sdk.query(sdk.collection(db, `families/${familyId}/taskTemplates`), sdk.where('childId', '==', childId));
  sub(tplQuery, (snap) => {
    liveState.taskTemplates = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  });

  // 5. 날짜별 할 일 (최근 45일)
  const taskQuery = isParent
    ? sdk.query(sdk.collection(db, `families/${familyId}/dailyTasks`), sdk.where('date', '>=', minDate))
    : sdk.query(
        sdk.collection(db, `families/${familyId}/dailyTasks`),
        sdk.where('childId', '==', childId),
        sdk.where('date', '>=', minDate)
      );
  sub(taskQuery, (snap) => {
    liveState.dailyTasks = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  });

  // 6. 포인트 원장 (최신 150건)
  const ledgerQuery = isParent
    ? sdk.query(
        sdk.collection(db, `families/${familyId}/rewardLedger`),
        sdk.orderBy('createdAt', 'desc'),
        sdk.limit(150)
      )
    : sdk.query(
        sdk.collection(db, `families/${familyId}/rewardLedger`),
        sdk.where('childId', '==', childId),
        sdk.orderBy('createdAt', 'desc'),
        sdk.limit(100)
      );
  sub(ledgerQuery, (snap) => {
    liveState.rewardLedger = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  });

  // 7. 보상 목록
  sub(sdk.collection(db, `families/${familyId}/rewards`), (snap) => {
    liveState.rewards = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  });

  // 8. 보상 신청 내역
  const redQuery = isParent
    ? sdk.query(
        sdk.collection(db, `families/${familyId}/redemptions`),
        sdk.orderBy('requestedAt', 'desc'),
        sdk.limit(100)
      )
    : sdk.query(
        sdk.collection(db, `families/${familyId}/redemptions`),
        sdk.where('childId', '==', childId),
        sdk.orderBy('requestedAt', 'desc'),
        sdk.limit(60)
      );
  sub(redQuery, (snap) => {
    liveState.redemptions = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  });

  // 9. 부모 전용: 초대 코드 및 가입 요청
  if (isParent) {
    sub(sdk.collection(db, `families/${familyId}/invites`), (snap) => {
      liveState.invites = snap.docs
        .map((d) => ({ code: d.id, ...d.data() }))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    });

    sub(sdk.collection(db, `families/${familyId}/joinRequests`), (snap) => {
      liveState.joinRequests = snap.docs
        .map((d) => ({ uid: d.id, ...d.data() }))
        .sort((a, b) => (b.requestedAt || '').localeCompare(a.requestedAt || ''));
    });
  }

  const onNetworkChange = () => emitStatus();
  window.addEventListener('online', onNetworkChange);
  window.addEventListener('offline', onNetworkChange);
  activeUnsubscribers.push(() => {
    window.removeEventListener('online', onNetworkChange);
    window.removeEventListener('offline', onNetworkChange);
  });

  emitStatus();
  return stopRealtimeSync;
}
