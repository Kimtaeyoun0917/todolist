const { onCall, HttpsError } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');
const crypto = require('crypto');

const REGION = 'asia-northeast3';

function getDb() {
  return admin.firestore();
}

async function assertActiveMember(uid, familyId) {
  const snap = await getDb().doc(`families/${familyId}/members/${uid}`).get();
  if (!snap.exists || snap.data().isActive !== true) {
    throw new HttpsError('permission-denied', '활성화된 가족 구성원만 접근할 수 있습니다.');
  }
  return snap.data();
}

async function assertParent(uid, familyId) {
  const member = await assertActiveMember(uid, familyId);
  if (member.role !== 'parent') {
    throw new HttpsError('permission-denied', '부모 관리자 권한이 필요합니다.');
  }
  return member;
}

/**
 * 1. 최초 가족 공간 생성 (부모)
 */
const createFamily = onCall({ region: REGION }, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', '로그인이 필요합니다.');
  }

  const uid = request.auth.uid;
  const email = request.auth.token.email || '';
  const { familyName, parentName, child1Name, child2Name } = request.data || {};

  const safeFamilyName = String(familyName || '우리 가족 할 일').trim().slice(0, 40);
  const safeParentName = String(parentName || request.auth.token.name || '부모').trim().slice(0, 20);
  const safeChild1 = String(child1Name || '첫째').trim().slice(0, 20);
  const safeChild2 = String(child2Name || '둘째').trim().slice(0, 20);

  const db = getDb();
  const profileRef = db.doc(`userProfiles/${uid}`);
  const existingProfile = await profileRef.get();
  if (existingProfile.exists && existingProfile.data().isActive === true) {
    throw new HttpsError('already-exists', '이미 가족 공간에 소속된 계정입니다.');
  }

  const familyId = `fam_${crypto.randomBytes(6).toString('hex')}`;
  const nowIso = new Date().toISOString();

  const batch = db.batch();

  batch.set(db.doc(`families/${familyId}`), {
    name: safeFamilyName,
    createdAt: nowIso,
    createdBy: uid
  });

  const memberDoc = {
    uid,
    name: safeParentName,
    email,
    role: 'parent',
    childId: null,
    isActive: true,
    createdAt: nowIso
  };
  batch.set(db.doc(`families/${familyId}/members/${uid}`), memberDoc);
  batch.set(profileRef, { ...memberDoc, familyId });

  batch.set(db.doc(`families/${familyId}/children/child_1`), {
    id: 'child_1',
    name: safeChild1,
    avatar: safeChild1.slice(0, 1) || '첫',
    color: '#2563EB',
    softBg: '#EFF6FF',
    borderColor: '#BFDBFE',
    pointBalance: 0,
    createdAt: nowIso
  });

  batch.set(db.doc(`families/${familyId}/children/child_2`), {
    id: 'child_2',
    name: safeChild2,
    avatar: safeChild2.slice(0, 1) || '둘',
    color: '#0F766E',
    softBg: '#F0FDFA',
    borderColor: '#99F6E4',
    pointBalance: 0,
    createdAt: nowIso
  });

  // 기본 보상 4종 초기 등록
  const defaultRewards = [
    { id: 'rew_1', title: '원하는 간식 선택', description: '마트나 편의점에서 원하는 간식 1개 고르기', requiredPoints: 50 },
    { id: 'rew_2', title: '보드게임 시간', description: '부모님과 원하는 보드게임 1시간 함께하기', requiredPoints: 100 },
    { id: 'rew_3', title: '가족 영화 선택권', description: '주말 가족 영화 시간에 볼 작품 직접 고르기', requiredPoints: 200 },
    { id: 'rew_4', title: '특별한 외출 선택권', description: '가고 싶은 나들이 장소나 외식 메뉴 선택하기', requiredPoints: 300 }
  ];
  for (const r of defaultRewards) {
    batch.set(db.doc(`families/${familyId}/rewards/${r.id}`), {
      title: r.title,
      description: r.description,
      requiredPoints: r.requiredPoints,
      image: './assets/images/reward-default.svg',
      isActive: true,
      createdAt: nowIso
    });
  }

  await batch.commit();
  return { familyId, member: memberDoc };
});

/**
 * 2. 가족 초대 코드 생성 (유효기간 + 사용 횟수 제한)
 */
const createInviteCode = onCall({ region: REGION }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', '로그인이 필요합니다.');
  const { familyId, targetRole = 'child', childId = null, maxUses = 1, expiresHours = 72 } = request.data || {};
  await assertParent(request.auth.uid, familyId);

  const db = getDb();
  const famSnap = await db.doc(`families/${familyId}`).get();
  if (!famSnap.exists) throw new HttpsError('not-found', '가족 공간을 찾을 수 없습니다.');

  const code = `KIDS-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const now = Date.now();
  const safeHours = Math.min(168, Math.max(1, Number(expiresHours) || 72));
  const safeMaxUses = Math.min(10, Math.max(1, Number(maxUses) || 1));

  const inviteDoc = {
    code,
    familyId,
    familyName: famSnap.data().name || '우리 가족',
    targetRole: targetRole === 'parent' ? 'parent' : 'child',
    childId: targetRole === 'child' ? (childId === 'child_2' ? 'child_2' : 'child_1') : null,
    maxUses: safeMaxUses,
    usedCount: 0,
    expiresAt: new Date(now + safeHours * 3600 * 1000).toISOString(),
    isActive: true,
    createdAt: new Date(now).toISOString(),
    createdBy: request.auth.uid
  };

  const batch = db.batch();
  batch.set(db.doc(`families/${familyId}/invites/${code}`), inviteDoc);
  batch.set(db.doc(`inviteLookup/${code}`), { familyId, code, expiresAt: inviteDoc.expiresAt, isActive: true });
  await batch.commit();

  return { invite: inviteDoc };
});

/**
 * 3. 초대 코드 검증 및 가입 승인 요청 제출
 */
const requestJoinByInvite = onCall({ region: REGION }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', '로그인이 필요합니다.');
  const uid = request.auth.uid;
  const email = request.auth.token.email || '';
  const { inviteCode, displayName } = request.data || {};
  const cleanCode = String(inviteCode || '').trim().toUpperCase();
  if (!cleanCode) throw new HttpsError('invalid-argument', '초대 코드를 입력해 주세요.');

  const db = getDb();
  const lookupSnap = await db.doc(`inviteLookup/${cleanCode}`).get();
  if (!lookupSnap.exists) {
    throw new HttpsError('not-found', '유효하지 않은 초대 코드입니다.');
  }

  const { familyId } = lookupSnap.data();
  const inviteRef = db.doc(`families/${familyId}/invites/${cleanCode}`);
  const joinReqRef = db.doc(`families/${familyId}/joinRequests/${uid}`);
  const nowIso = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const inviteSnap = await tx.get(inviteRef);
    if (!inviteSnap.exists) throw new HttpsError('not-found', '초대 코드를 찾을 수 없습니다.');

    const invite = inviteSnap.data();
    if (!invite.isActive) throw new HttpsError('failed-precondition', '비활성화된 초대 코드입니다.');
    if (invite.expiresAt < nowIso) throw new HttpsError('failed-precondition', '만료된 초대 코드입니다.');
    if (invite.usedCount >= invite.maxUses) throw new HttpsError('failed-precondition', '사용 횟수가 모두 소진된 초대 코드입니다.');

    tx.update(inviteRef, { usedCount: admin.firestore.FieldValue.increment(1) });
    tx.set(joinReqRef, {
      uid,
      name: String(displayName || request.auth.token.name || '가족 구성원').trim().slice(0, 20),
      email,
      inviteCode: cleanCode,
      requestedRole: invite.targetRole,
      requestedChildId: invite.childId || null,
      status: 'pending',
      requestedAt: nowIso,
      processedAt: null,
      processedBy: null
    });
  });

  return { status: 'pending', familyId };
});

/**
 * 4. 부모의 가입 승인 또는 거절
 */
const processJoinRequest = onCall({ region: REGION }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', '로그인이 필요합니다.');
  const { familyId, targetUid, decision, role, childId } = request.data || {};
  await assertParent(request.auth.uid, familyId);

  const db = getDb();
  const joinRef = db.doc(`families/${familyId}/joinRequests/${targetUid}`);
  const nowIso = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const joinSnap = await tx.get(joinRef);
    if (!joinSnap.exists) throw new HttpsError('not-found', '가입 요청을 찾을 수 없습니다.');
    const reqData = joinSnap.data();
    if (reqData.status !== 'pending') {
      throw new HttpsError('failed-precondition', '이미 처리된 가입 요청입니다.');
    }

    if (decision === 'reject') {
      tx.update(joinRef, { status: 'rejected', processedAt: nowIso, processedBy: request.auth.uid });
      return;
    }

    const finalRole = role === 'parent' ? 'parent' : 'child';
    const finalChildId = finalRole === 'child' ? (childId === 'child_2' ? 'child_2' : 'child_1') : null;

    const memberDoc = {
      uid: targetUid,
      name: reqData.name,
      email: reqData.email,
      role: finalRole,
      childId: finalChildId,
      isActive: true,
      createdAt: nowIso
    };

    tx.set(db.doc(`families/${familyId}/members/${targetUid}`), memberDoc);
    tx.set(db.doc(`userProfiles/${targetUid}`), { ...memberDoc, familyId });
    tx.update(joinRef, { status: 'approved', processedAt: nowIso, processedBy: request.auth.uid });
  });

  return { ok: true };
});

/**
 * 5. 가족 구성원 접근 권한 해제 / 재활성화 (부모 전용)
 */
const setMemberActiveStatus = onCall({ region: REGION }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', '로그인이 필요합니다.');
  const { familyId, targetUid, isActive } = request.data || {};
  await assertParent(request.auth.uid, familyId);

  if (targetUid === request.auth.uid && isActive === false) {
    throw new HttpsError('failed-precondition', '본인의 관리자 권한은 직접 해제할 수 없습니다.');
  }

  const db = getDb();
  const batch = db.batch();
  batch.update(db.doc(`families/${familyId}/members/${targetUid}`), { isActive: Boolean(isActive) });
  batch.update(db.doc(`userProfiles/${targetUid}`), { isActive: Boolean(isActive) });
  await batch.commit();

  return { ok: true };
});

module.exports = {
  assertActiveMember,
  assertParent,
  createFamily,
  createInviteCode,
  requestJoinByInvite,
  processJoinRequest,
  setMemberActiveStatus
};
