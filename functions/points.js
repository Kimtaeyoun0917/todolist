const { onCall, HttpsError } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');
const { assertParent } = require('./auth');

const REGION = 'asia-northeast3';

/**
 * 부모 수동 포인트 지급 및 회수 (서버 트랜잭션)
 */
const adjustChildPoints = onCall({ region: REGION }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', '로그인이 필요합니다.');
  const { familyId, childId, amount, reason, idempotencyKey } = request.data || {};
  await assertParent(request.auth.uid, familyId);

  const numericAmount = Math.trunc(Number(amount));
  if (!Number.isFinite(numericAmount) || numericAmount === 0) {
    throw new HttpsError('invalid-argument', '0이 아닌 정수 포인트를 입력해 주세요.');
  }
  const safeReason = String(reason || '').trim().slice(0, 80);
  if (!safeReason) {
    throw new HttpsError('invalid-argument', '지급 또는 회수 사유를 입력해 주세요.');
  }

  const db = admin.firestore();
  const childRef = db.doc(`families/${familyId}/children/${childId}`);
  const safeKey = String(idempotencyKey || `manual_${childId}_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '');
  const ledgerRef = db.doc(`families/${familyId}/rewardLedger/${safeKey}`);

  const result = await db.runTransaction(async (tx) => {
    const [childSnap, existingLedger] = await Promise.all([
      tx.get(childRef),
      tx.get(ledgerRef)
    ]);

    if (!childSnap.exists) throw new HttpsError('not-found', '자녀 정보를 찾을 수 없습니다.');
    if (existingLedger.exists) {
      return { duplicated: true, pointBalance: childSnap.data().pointBalance };
    }

    const currentBalance = Number(childSnap.data().pointBalance) || 0;
    const nextBalance = currentBalance + numericAmount;
    if (nextBalance < 0) {
      throw new HttpsError('failed-precondition', '보유 포인트보다 많은 점수를 회수할 수 없습니다.');
    }

    const nowIso = new Date().toISOString();
    tx.update(childRef, { pointBalance: nextBalance });
    tx.set(ledgerRef, {
      childId,
      amount: numericAmount,
      type: numericAmount > 0 ? 'manual_add' : 'manual_deduct',
      reason: safeReason,
      taskId: null,
      rewardId: null,
      createdAt: nowIso,
      createdBy: request.auth.uid,
      idempotencyKey: safeKey
    });

    return { duplicated: false, pointBalance: nextBalance };
  });

  return result;
});

module.exports = { adjustChildPoints };
