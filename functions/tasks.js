const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const admin = require('firebase-admin');
const { assertActiveMember } = require('./auth');

const REGION = 'asia-northeast3';

function getSeoulDateString(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

function getWeekdayFromDateString(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function shouldTemplateRunOnDate(tpl, dateStr) {
  if (!tpl.isActive) return false;
  if (tpl.startDate && dateStr < tpl.startDate) return false;
  if (tpl.endDate && dateStr > tpl.endDate) return false;

  const weekday = getWeekdayFromDateString(dateStr);
  switch (tpl.repeatType) {
    case 'daily':
      return true;
    case 'weekdays':
      return weekday >= 1 && weekday <= 5;
    case 'weekends':
      return weekday === 0 || weekday === 6;
    case 'custom':
      return Array.isArray(tpl.weekdays) && tpl.weekdays.map(Number).includes(weekday);
    case 'once':
      return tpl.startDate === dateStr;
    default:
      return false;
  }
}

async function generateDailyTasksForFamily(db, familyId, dateStr) {
  const tplSnap = await db
    .collection(`families/${familyId}/taskTemplates`)
    .where('isActive', '==', true)
    .get();

  let createdCount = 0;
  const nowIso = new Date().toISOString();

  for (const docSnap of tplSnap.docs) {
    const tpl = docSnap.data();
    if (!shouldTemplateRunOnDate(tpl, dateStr)) continue;

    // 중복 생성 방지 고유 ID: 가족ID_템플릿ID_날짜
    const taskId = `${familyId}_${docSnap.id}_${dateStr}`;
    const taskRef = db.doc(`families/${familyId}/dailyTasks/${taskId}`);

    try {
      await taskRef.create({
        templateId: docSnap.id,
        childId: tpl.childId,
        date: dateStr,
        titleSnapshot: tpl.title,
        descriptionSnapshot: tpl.description || '',
        repeatTypeSnapshot: tpl.repeatType || 'daily',
        weekdaysSnapshot: Array.isArray(tpl.weekdays) ? tpl.weekdays : [],
        importanceSnapshot: tpl.importance || 'normal',
        status: 'pending',
        pointsSnapshot: Number(tpl.points) || 1,
        sortOrder: Number(tpl.sortOrder) || 10,
        completedAt: null,
        completedBy: null,
        createdAt: nowIso
      });
      createdCount += 1;
    } catch (err) {
      // ALREADY_EXISTS (code 6)는 이미 생성된 정상 상태이므로 무시
      if (err.code !== 6) throw err;
    }
  }
  return createdCount;
}

/**
 * 1. 매일 한국시간 00:05 자동 실행 스케줄러 (전체 가족의 오늘 할 일 생성)
 */
const generateDailyTasksScheduled = onSchedule(
  { schedule: '5 0 * * *', timeZone: 'Asia/Seoul', region: REGION },
  async () => {
    const db = admin.firestore();
    const todayStr = getSeoulDateString();
    const familiesSnap = await db.collection('families').get();

    for (const famDoc of familiesSnap.docs) {
      await generateDailyTasksForFamily(db, famDoc.id, todayStr);
    }
  }
);

/**
 * 2. 앱 진입 시 오늘 반복 일정 누락 방지용 온디맨드 생성 (멱등성 보장)
 */
const ensureDailyTasks = onCall({ region: REGION }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', '로그인이 필요합니다.');
  const { familyId, dateStr } = request.data || {};
  await assertActiveMember(request.auth.uid, familyId);

  const targetDate = dateStr || getSeoulDateString();
  const createdCount = await generateDailyTasksForFamily(admin.firestore(), familyId, targetDate);
  return { date: targetDate, createdCount };
});

/**
 * 3. 할 일 완료 및 완료 취소 서버 트랜잭션 (중복 포인트 지급/회수 방지 + 역거래 원장 기록)
 */
const toggleTaskCompletion = onCall({ region: REGION }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', '로그인이 필요합니다.');
  const uid = request.auth.uid;
  const { familyId, taskId, idempotencyKey } = request.data || {};
  if (!familyId || !taskId) {
    throw new HttpsError('invalid-argument', 'familyId와 taskId가 필요합니다.');
  }

  const member = await assertActiveMember(uid, familyId);
  const db = admin.firestore();
  const taskRef = db.doc(`families/${familyId}/dailyTasks/${taskId}`);
  const safeKey = String(idempotencyKey || `${taskId}_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '');
  const ledgerRef = db.doc(`families/${familyId}/rewardLedger/${safeKey}`);

  const result = await db.runTransaction(async (tx) => {
    const [taskSnap, existingLedgerSnap] = await Promise.all([
      tx.get(taskRef),
      tx.get(ledgerRef)
    ]);

    if (!taskSnap.exists) {
      throw new HttpsError('not-found', '할 일을 찾을 수 없습니다.');
    }

    const task = taskSnap.data();

    // 오프라인 재전송 등으로 동일 idempotencyKey가 재호출된 경우 중복 처리 차단
    if (existingLedgerSnap.exists) {
      return {
        duplicated: true,
        status: task.status,
        pointsDelta: 0
      };
    }

    if (member.role === 'child' && member.childId !== task.childId) {
      throw new HttpsError('permission-denied', '본인의 할 일만 완료하거나 취소할 수 있습니다.');
    }

    const childRef = db.doc(`families/${familyId}/children/${task.childId}`);
    const childSnap = await tx.get(childRef);
    if (!childSnap.exists) {
      throw new HttpsError('not-found', '자녀 정보를 찾을 수 없습니다.');
    }

    const currentBalance = Number(childSnap.data().pointBalance) || 0;
    const points = Math.max(0, Number(task.pointsSnapshot) || 0);
    const nowIso = new Date().toISOString();

    if (task.status !== 'completed') {
      const nextBalance = currentBalance + points;
      tx.update(taskRef, {
        status: 'completed',
        completedAt: nowIso,
        completedBy: uid
      });
      tx.update(childRef, { pointBalance: nextBalance });

      if (points > 0) {
        tx.set(ledgerRef, {
          childId: task.childId,
          amount: points,
          type: 'earn',
          reason: `할 일 완료: ${task.titleSnapshot}`,
          taskId,
          rewardId: null,
          createdAt: nowIso,
          createdBy: uid,
          idempotencyKey: safeKey
        });
      }
      return { duplicated: false, status: 'completed', pointsDelta: points, pointBalance: nextBalance };
    } else {
      const nextBalance = Math.max(0, currentBalance - points);
      tx.update(taskRef, {
        status: 'pending',
        completedAt: null,
        completedBy: null
      });
      tx.update(childRef, { pointBalance: nextBalance });

      // 기존 원장 삭제 금지: 역거래(revoke) 기록 추가
      if (points > 0) {
        tx.set(ledgerRef, {
          childId: task.childId,
          amount: -points,
          type: 'revoke',
          reason: `완료 취소(회수): ${task.titleSnapshot}`,
          taskId,
          rewardId: null,
          createdAt: nowIso,
          createdBy: uid,
          idempotencyKey: safeKey
        });
      }
      return { duplicated: false, status: 'pending', pointsDelta: -points, pointBalance: nextBalance };
    }
  });

  return result;
});

module.exports = {
  generateDailyTasksScheduled,
  ensureDailyTasks,
  toggleTaskCompletion
};
