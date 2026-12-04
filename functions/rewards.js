const { onCall, HttpsError } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');
const { assertActiveMember, assertParent } = require('./auth');

const REGION = 'asia-northeast3';

/**
 * 1. 자녀 보상 신청
 * - 거절 시 포인트가 차감되지 않도록 신청 시점에는 차감하지 않고,
 *   진행 중인(requested) 신청 금액 합계를 제외한 가용 포인트로 중복 신청만 방지합니다.
 */
const requestRedemption = onCall({ region: REGION }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', '로그인이 필요합니다.');
  const uid = request.auth.uid;
  const { familyId, rewardId } = request.data || {};
  const member = await assertActiveMember(uid, familyId);

  if (member.role !== 'child' || !member.childId) {
    throw new HttpsError('permission-denied', '자녀 계정만 보상을 신청할 수 있습니다.');
  }

  const db = admin.firestore();
  const childId = member.childId;
  const childRef = db.doc(`families/${familyId}/children/${childId}`);
  const rewardRef = db.doc(`families/${familyId}/rewards/${rewardId}`);
  const pendingQuery = db
    .collection(`families/${familyId}/redemptions`)
    .where('childId', '==', childId)
    .where('status', '==', 'requested');

  const redemptionRef = db.collection(`families/${familyId}/redemptions`).doc();
  const nowIso = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const [childSnap, rewardSnap, pendingSnap] = await Promise.all([
      tx.get(childRef),
      tx.get(rewardRef),
      tx.get(pendingQuery)
    ]);

    if (!childSnap.exists) throw new HttpsError('not-found', '자녀 정보를 찾을 수 없습니다.');
    if (!rewardSnap.exists || rewardSnap.data().isActive !== true) {
      throw new HttpsError('not-found', '신청 가능한 보상이 아닙니다.');
    }

    const reward = rewardSnap.data();
    const required = Number(reward.requiredPoints) || 0;
    const balance = Number(childSnap.data().pointBalance) || 0;
    const reserved = pendingSnap.docs.reduce((sum, d) => sum + (Number(d.data().requiredPoints) || 0), 0);

    if (balance - reserved < required) {
      throw new HttpsError('failed-precondition', '가용 별 포인트가 부족합니다 (승인 대기 중인 신청 포함).');
    }

    tx.set(redemptionRef, {
      childId,
      rewardId,
      rewardTitleSnapshot: reward.title,
      requiredPoints: required,
      status: 'requested',
      requestedAt: nowIso,
      processedAt: null,
      processedBy: null
    });
  });

  return { redemptionId: redemptionRef.id };
});

/**
 * 2. 부모 보상 신청 처리 (approve / reject / fulfill / refund)
 * - approve: 포인트 차감 + 원장(redeem) 기록 (트랜잭션)
 * - reject: 포인트 차감 없음, 상태만 rejected
 * - fulfill: 승인(approved) 상태에서 지급 완료(fulfilled) 전환
 * - refund: 승인(approved) 취소 시 포인트 환불 + 원장(redeem_refund) 기록 (트랜잭션)
 */
const processRedemption = onCall({ region: REGION }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', '로그인이 필요합니다.');
  const { familyId, redemptionId, action } = request.data || {};
  await assertParent(request.auth.uid, familyId);

  const db = admin.firestore();
  const redRef = db.doc(`families/${familyId}/redemptions/${redemptionId}`);
  const nowIso = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const redSnap = await tx.get(redRef);
    if (!redSnap.exists) throw new HttpsError('not-found', '보상 신청 내역을 찾을 수 없습니다.');

    const red = redSnap.data();
    const childRef = db.doc(`families/${familyId}/children/${red.childId}`);

    if (action === 'approve') {
      if (red.status !== 'requested') {
        throw new HttpsError('failed-precondition', '신청 상태인 항목만 승인할 수 있습니다.');
      }
      const childSnap = await tx.get(childRef);
      const balance = Number(childSnap.data().pointBalance) || 0;
      const cost = Number(red.requiredPoints) || 0;
      if (balance < cost) {
        throw new HttpsError('failed-precondition', '자녀의 현재 포인트가 부족하여 승인할 수 없습니다.');
      }

      tx.update(childRef, { pointBalance: balance - cost });
      tx.update(redRef, {
        status: 'approved',
        processedAt: nowIso,
        processedBy: request.auth.uid
      });

      const key = `redeem_${redemptionId}`;
      tx.set(db.doc(`families/${familyId}/rewardLedger/${key}`), {
        childId: red.childId,
        amount: -cost,
        type: 'redeem',
        reason: `보상 승인: ${red.rewardTitleSnapshot || '보상'}`,
        taskId: null,
        rewardId: red.rewardId,
        createdAt: nowIso,
        createdBy: request.auth.uid,
        idempotencyKey: key
      });
      return;
    }

    if (action === 'reject') {
      if (red.status !== 'requested') {
        throw new HttpsError('failed-precondition', '신청 상태인 항목만 거절할 수 있습니다.');
      }
      tx.update(redRef, {
        status: 'rejected',
        processedAt: nowIso,
        processedBy: request.auth.uid
      });
      return;
    }

    if (action === 'fulfill') {
      if (red.status !== 'approved') {
        throw new HttpsError('failed-precondition', '승인된 보상만 지급 완료 처리할 수 있습니다.');
      }
      tx.update(redRef, {
        status: 'fulfilled',
        processedAt: nowIso,
        processedBy: request.auth.uid
      });
      return;
    }

    if (action === 'refund') {
      if (red.status !== 'approved') {
        throw new HttpsError('failed-precondition', '승인 상태의 보상만 취소 및 환불할 수 있습니다.');
      }
      const childSnap = await tx.get(childRef);
      const balance = Number(childSnap.data().pointBalance) || 0;
      const cost = Number(red.requiredPoints) || 0;

      tx.update(childRef, { pointBalance: balance + cost });
      tx.update(redRef, {
        status: 'rejected',
        processedAt: nowIso,
        processedBy: request.auth.uid
      });

      const key = `refund_${redemptionId}`;
      tx.set(db.doc(`families/${familyId}/rewardLedger/${key}`), {
        childId: red.childId,
        amount: cost,
        type: 'redeem_refund',
        reason: `보상 취소 환불: ${red.rewardTitleSnapshot || '보상'}`,
        taskId: null,
        rewardId: red.rewardId,
        createdAt: nowIso,
        createdBy: request.auth.uid,
        idempotencyKey: key
      });
      return;
    }

    throw new HttpsError('invalid-argument', '지원하지 않는 보상 처리 동작입니다.');
  });

  return { ok: true };
});

module.exports = {
  requestRedemption,
  processRedemption
};
