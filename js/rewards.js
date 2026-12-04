/**
 * Kids To-Do - 보상 등록/수정/삭제, 보상 신청, 승인/거절/지급완료/환불
 */

import {
  callCloudFunction,
  getRuntimeFirebase,
  isFirebaseMode,
  loadMockDb,
  saveMockDb
} from './firebase.js';

export function getAvailablePoints(db, childId) {
  const child = db.children?.[childId];
  if (!child) return 0;
  const reserved = (db.redemptions || [])
    .filter((r) => r.childId === childId && r.status === 'requested')
    .reduce((sum, r) => sum + (Number(r.requiredPoints) || 0), 0);
  return Math.max(0, (Number(child.pointBalance) || 0) - reserved);
}

export async function saveRewardItem(familyId, payload, actorUid) {
  const title = String(payload.title || '').trim();
  const requiredPoints = Math.trunc(Number(payload.requiredPoints));
  if (!title) throw new Error('보상 이름을 입력해 주세요.');
  if (!Number.isFinite(requiredPoints) || requiredPoints < 1) {
    throw new Error('필요 포인트는 1점 이상이어야 합니다.');
  }

  const nowIso = new Date().toISOString();
  const rewardId = payload.rewardId || `rew_${Date.now()}`;

  if (isFirebaseMode()) {
    const { db, sdk } = getRuntimeFirebase();
    const ref = sdk.doc(db, `families/${familyId}/rewards/${rewardId}`);
    if (payload.rewardId) {
      await sdk.updateDoc(ref, {
        title,
        description: String(payload.description || '').trim(),
        requiredPoints
      });
    } else {
      await sdk.setDoc(ref, {
        title,
        description: String(payload.description || '').trim(),
        requiredPoints,
        image: './assets/images/reward-default.svg',
        isActive: true,
        createdAt: nowIso
      });
    }
    return { rewardId };
  }

  const db = loadMockDb();
  const actor = db.members[actorUid];
  if (!actor || actor.role !== 'parent') throw new Error('부모 관리자만 보상을 관리할 수 있습니다.');

  if (payload.rewardId) {
    const item = db.rewards.find((r) => r.id === payload.rewardId);
    if (!item) throw new Error('수정할 보상을 찾을 수 없습니다.');
    item.title = title;
    item.description = String(payload.description || '').trim();
    item.requiredPoints = requiredPoints;
  } else {
    db.rewards.push({
      id: rewardId,
      title,
      description: String(payload.description || '').trim(),
      requiredPoints,
      image: './assets/images/reward-default.svg',
      isActive: true,
      createdAt: nowIso
    });
  }

  saveMockDb(db);
  return { db, rewardId };
}

export async function deleteRewardItem(familyId, rewardId, actorUid) {
  if (isFirebaseMode()) {
    const { db, sdk } = getRuntimeFirebase();
    await sdk.deleteDoc(sdk.doc(db, `families/${familyId}/rewards/${rewardId}`));
    return { ok: true };
  }

  const db = loadMockDb();
  const actor = db.members[actorUid];
  if (!actor || actor.role !== 'parent') throw new Error('부모 관리자만 보상을 삭제할 수 있습니다.');
  db.rewards = db.rewards.filter((r) => r.id !== rewardId);
  saveMockDb(db);
  return { db };
}

/**
 * 자녀 보상 신청 (거절 시 포인트 차감 없음; 가용 포인트로 중복 신청 방지)
 */
export async function requestRewardRedemption(familyId, rewardId, actorUid) {
  if (isFirebaseMode()) {
    return await callCloudFunction('requestRedemption', { familyId, rewardId });
  }

  const db = loadMockDb();
  const actor = db.members[actorUid];
  if (!actor || actor.role !== 'child' || !actor.childId) {
    throw new Error('자녀 계정만 보상을 신청할 수 있습니다.');
  }

  const reward = db.rewards.find((r) => r.id === rewardId && r.isActive !== false);
  if (!reward) throw new Error('신청할 수 없는 보상입니다.');

  const available = getAvailablePoints(db, actor.childId);
  if (available < reward.requiredPoints) {
    throw new Error('가용 별 포인트가 부족합니다 (승인 대기 중인 신청 포함).');
  }

  const redemption = {
    id: `red_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    childId: actor.childId,
    rewardId: reward.id,
    rewardTitleSnapshot: reward.title,
    requiredPoints: reward.requiredPoints,
    status: 'requested',
    requestedAt: new Date().toISOString(),
    processedAt: null,
    processedBy: null
  };

  db.redemptions.unshift(redemption);
  saveMockDb(db);
  return { db, redemption };
}

/**
 * 부모 보상 처리: approve / reject / fulfill / refund
 */
export async function processRewardRedemption(familyId, redemptionId, action, actorUid) {
  if (isFirebaseMode()) {
    return await callCloudFunction('processRedemption', {
      familyId,
      redemptionId,
      action
    });
  }

  const db = loadMockDb();
  const actor = db.members[actorUid];
  if (!actor || actor.role !== 'parent') {
    throw new Error('부모 관리자만 보상 신청을 처리할 수 있습니다.');
  }

  const red = db.redemptions.find((r) => r.id === redemptionId);
  if (!red) throw new Error('보상 신청 내역을 찾을 수 없습니다.');

  const child = db.children[red.childId];
  const nowIso = new Date().toISOString();

  if (action === 'approve') {
    if (red.status !== 'requested') throw new Error('신청 상태만 승인할 수 있습니다.');
    if (child.pointBalance < red.requiredPoints) {
      throw new Error('자녀의 보유 포인트가 부족하여 승인할 수 없습니다.');
    }
    child.pointBalance -= red.requiredPoints;
    red.status = 'approved';
    red.processedAt = nowIso;
    red.processedBy = actorUid;
    db.rewardLedger.unshift({
      id: `redeem_${red.id}`,
      childId: red.childId,
      amount: -red.requiredPoints,
      type: 'redeem',
      reason: `보상 승인: ${red.rewardTitleSnapshot}`,
      taskId: null,
      rewardId: red.rewardId,
      createdAt: nowIso,
      createdBy: actorUid,
      idempotencyKey: `redeem_${red.id}`
    });
  } else if (action === 'reject') {
    if (red.status !== 'requested') throw new Error('신청 상태만 거절할 수 있습니다.');
    red.status = 'rejected';
    red.processedAt = nowIso;
    red.processedBy = actorUid;
  } else if (action === 'fulfill') {
    if (red.status !== 'approved') throw new Error('승인된 보상만 지급 완료 처리할 수 있습니다.');
    red.status = 'fulfilled';
    red.processedAt = nowIso;
    red.processedBy = actorUid;
  } else if (action === 'refund') {
    if (red.status !== 'approved') throw new Error('승인 상태의 보상만 취소 및 환불할 수 있습니다.');
    child.pointBalance += red.requiredPoints;
    red.status = 'rejected';
    red.processedAt = nowIso;
    red.processedBy = actorUid;
    db.rewardLedger.unshift({
      id: `refund_${red.id}`,
      childId: red.childId,
      amount: red.requiredPoints,
      type: 'redeem_refund',
      reason: `보상 취소 환불: ${red.rewardTitleSnapshot}`,
      taskId: null,
      rewardId: red.rewardId,
      createdAt: nowIso,
      createdBy: actorUid,
      idempotencyKey: `refund_${red.id}`
    });
  }

  saveMockDb(db);
  return { db };
}
