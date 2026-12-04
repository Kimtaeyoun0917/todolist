/**
 * Kids To-Do - 가족 공간 생성, 초대 코드 발급·검증, 부모 승인 및 권한 해제
 */

import {
  callCloudFunction,
  isFirebaseMode,
  loadMockDb,
  saveMockDb
} from './firebase.js';

export async function createFamilySpace({ familyName, parentName, child1Name, child2Name }, currentUser) {
  if (isFirebaseMode()) {
    return await callCloudFunction('createFamily', {
      familyName,
      parentName,
      child1Name,
      child2Name
    });
  }

  const db = loadMockDb();
  const nowIso = new Date().toISOString();
  db.family.name = String(familyName || '우리 가족 할 일').trim();
  db.children.child_1.name = String(child1Name || '첫째').trim();
  db.children.child_1.avatar = db.children.child_1.name.slice(0, 1) || '첫';
  db.children.child_2.name = String(child2Name || '둘째').trim();
  db.children.child_2.avatar = db.children.child_2.name.slice(0, 1) || '둘';

  const uid = currentUser?.uid || 'uid_mom';
  db.members[uid] = {
    uid,
    name: String(parentName || '부모').trim(),
    email: currentUser?.email || 'parent@example.com',
    role: 'parent',
    childId: null,
    isActive: true,
    createdAt: nowIso
  };
  saveMockDb(db);
  return { familyId: db.family.id, db };
}

export async function generateInviteCode(familyId, { targetRole, childId, maxUses, expiresHours }, actorUid) {
  if (isFirebaseMode()) {
    return await callCloudFunction('createInviteCode', {
      familyId,
      targetRole,
      childId,
      maxUses: Number(maxUses) || 1,
      expiresHours: Number(expiresHours) || 72
    });
  }

  const db = loadMockDb();
  const actor = db.members[actorUid];
  if (!actor || actor.role !== 'parent') {
    throw new Error('부모 관리자만 초대 코드를 발급할 수 있습니다.');
  }

  const randomPart = Math.random().toString(36).slice(2, 8).toUpperCase();
  const code = `KIDS-${randomPart}`;
  const now = Date.now();
  const safeHours = Math.min(168, Math.max(1, Number(expiresHours) || 72));
  const safeMaxUses = Math.min(10, Math.max(1, Number(maxUses) || 1));

  const invite = {
    code,
    familyId: db.family.id,
    familyName: db.family.name,
    targetRole: targetRole === 'parent' ? 'parent' : 'child',
    childId: targetRole === 'child' ? (childId === 'child_2' ? 'child_2' : 'child_1') : null,
    maxUses: safeMaxUses,
    usedCount: 0,
    expiresAt: new Date(now + safeHours * 3600 * 1000).toISOString(),
    isActive: true,
    createdAt: new Date(now).toISOString(),
    createdBy: actorUid
  };

  db.invites.unshift(invite);
  saveMockDb(db);
  return { invite, db };
}

export async function submitJoinByInvite({ inviteCode, displayName }, currentUser) {
  const cleanCode = String(inviteCode || '').trim().toUpperCase();
  if (!cleanCode) {
    throw new Error('초대 코드를 입력해 주세요.');
  }

  if (isFirebaseMode()) {
    return await callCloudFunction('requestJoinByInvite', {
      inviteCode: cleanCode,
      displayName
    });
  }

  const db = loadMockDb();
  const invite = db.invites.find((i) => i.code === cleanCode);
  const nowIso = new Date().toISOString();

  if (!invite || !invite.isActive) {
    throw new Error('유효하지 않거나 비활성화된 초대 코드입니다.');
  }
  if (invite.expiresAt < nowIso) {
    throw new Error('유효기간이 만료된 초대 코드입니다.');
  }
  if (invite.usedCount >= invite.maxUses) {
    throw new Error('사용 가능 횟수를 모두 소진한 초대 코드입니다.');
  }

  invite.usedCount += 1;

  const uid = currentUser?.uid || 'uid_unregistered_demo';
  const existingIdx = db.joinRequests.findIndex((r) => r.uid === uid);
  const reqObj = {
    uid,
    name: String(displayName || currentUser?.displayName || '새 구성원').trim(),
    email: currentUser?.email || 'guest@example.com',
    inviteCode: cleanCode,
    requestedRole: invite.targetRole,
    requestedChildId: invite.childId || null,
    status: 'pending',
    requestedAt: nowIso,
    processedAt: null,
    processedBy: null
  };

  if (existingIdx >= 0) {
    db.joinRequests[existingIdx] = reqObj;
  } else {
    db.joinRequests.unshift(reqObj);
  }

  saveMockDb(db);
  return { status: 'pending', db };
}

export async function processFamilyJoinRequest(familyId, { targetUid, decision, role, childId }, actorUid) {
  if (isFirebaseMode()) {
    return await callCloudFunction('processJoinRequest', {
      familyId,
      targetUid,
      decision,
      role,
      childId
    });
  }

  const db = loadMockDb();
  const actor = db.members[actorUid];
  if (!actor || actor.role !== 'parent') {
    throw new Error('부모 관리자만 가입을 승인하거나 거절할 수 있습니다.');
  }

  const req = db.joinRequests.find((r) => r.uid === targetUid && r.status === 'pending');
  if (!req) {
    throw new Error('대기 중인 가입 요청을 찾을 수 없습니다.');
  }

  const nowIso = new Date().toISOString();
  if (decision === 'reject') {
    req.status = 'rejected';
    req.processedAt = nowIso;
    req.processedBy = actorUid;
  } else {
    const finalRole = role === 'parent' ? 'parent' : 'child';
    const finalChildId = finalRole === 'child' ? (childId === 'child_2' ? 'child_2' : 'child_1') : null;
    req.status = 'approved';
    req.processedAt = nowIso;
    req.processedBy = actorUid;

    db.members[targetUid] = {
      uid: targetUid,
      name: req.name,
      email: req.email,
      role: finalRole,
      childId: finalChildId,
      isActive: true,
      createdAt: nowIso
    };
  }

  saveMockDb(db);
  return { db };
}

export async function toggleMemberAccess(familyId, targetUid, nextActive, actorUid) {
  if (targetUid === actorUid && nextActive === false) {
    throw new Error('본인의 관리자 접근 권한은 직접 해제할 수 없습니다.');
  }

  if (isFirebaseMode()) {
    return await callCloudFunction('setMemberActiveStatus', {
      familyId,
      targetUid,
      isActive: Boolean(nextActive)
    });
  }

  const db = loadMockDb();
  const actor = db.members[actorUid];
  if (!actor || actor.role !== 'parent') {
    throw new Error('부모 관리자만 구성원 접근 권한을 변경할 수 있습니다.');
  }
  const target = db.members[targetUid];
  if (!target) {
    throw new Error('구성원을 찾을 수 없습니다.');
  }
  target.isActive = Boolean(nextActive);
  saveMockDb(db);
  return { db };
}
