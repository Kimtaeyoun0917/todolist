/**
 * Kids To-Do - 할 일 조회, 정렬, CRUD, 완료/취소 및 포인트 수동 관리
 */

import {
  callCloudFunction,
  getRuntimeFirebase,
  getSeoulDateString,
  isFirebaseMode,
  loadMockDb,
  saveMockDb
} from './firebase.js';
import {
  buildDeterministicTaskId,
  shouldTemplateRunOnDate
} from './recurrence.js';

/**
 * 정렬 규칙 (명세서 PART 6.12):
 * 1. 미완료(pending) 우선
 * 2. 미완료는 sortOrder 오름차순
 * 3. 완료(completed)는 completedAt 오름차순
 * 4. 완료 취소 시 원래 sortOrder 위치로 복귀
 */
export function sortDailyTasks(tasks) {
  return [...tasks].sort((a, b) => {
    const aDone = a.status === 'completed' ? 1 : 0;
    const bDone = b.status === 'completed' ? 1 : 0;

    if (aDone !== bDone) {
      return aDone - bDone;
    }

    if (aDone === 0) {
      if ((a.sortOrder ?? 10) !== (b.sortOrder ?? 10)) {
        return (a.sortOrder ?? 10) - (b.sortOrder ?? 10);
      }
      return (a.createdAt || '').localeCompare(b.createdAt || '');
    }

    return (a.completedAt || '').localeCompare(b.completedAt || '');
  });
}

export function getTasksForDate(db, childId = 'all', dateStr = getSeoulDateString()) {
  const filtered = (db.dailyTasks || []).filter((task) => {
    const matchDate = task.date === dateStr;
    const matchChild = childId === 'all' ? true : task.childId === childId;
    return matchDate && matchChild;
  });
  return sortDailyTasks(filtered);
}

export function calculateStats(tasks) {
  const total = tasks.length;
  const completed = tasks.filter((t) => t.status === 'completed').length;
  const rate = total === 0 ? 0 : Math.round((completed / total) * 100);
  return { total, completed, rate };
}

export function getRecentCompletions(db, dateStr = getSeoulDateString(), limitCount = 8) {
  return (db.dailyTasks || [])
    .filter((t) => t.date === dateStr && t.status === 'completed' && t.completedAt)
    .sort((a, b) => b.completedAt.localeCompare(a.completedAt))
    .slice(0, limitCount);
}

/**
 * 할 일 등록 (템플릿 생성 + 오늘 실행 대상이면 오늘 할 일 즉시 생성)
 */
export async function createTask(familyId, payload, actorUid) {
  const title = String(payload.title || '').trim();
  if (!title) throw new Error('할 일 제목을 입력해 주세요.');

  const today = getSeoulDateString();
  const nowIso = new Date().toISOString();
  const targetChildIds =
    payload.targetChild === 'both' ? ['child_1', 'child_2'] : [payload.targetChild];

  if (isFirebaseMode()) {
    const { db, sdk } = getRuntimeFirebase();
    let createdDailyCount = 0;

    for (let idx = 0; idx < targetChildIds.length; idx += 1) {
      const childId = targetChildIds[idx];
      const templateId = `tpl_${Date.now()}_${idx}_${childId}`;
      const templateData = {
        title,
        description: String(payload.description || '').trim(),
        childId,
        repeatType: payload.repeatType || 'daily',
        weekdays: Array.isArray(payload.weekdays) ? payload.weekdays.map(Number) : [],
        startDate: payload.startDate || today,
        endDate: payload.endDate || '',
        points: Math.max(0, Number(payload.points) || 0),
        importance: payload.importance || 'normal',
        sortOrder: Number(payload.sortOrder) || 10,
        isActive: true,
        createdAt: nowIso,
        updatedAt: nowIso
      };

      await sdk.setDoc(sdk.doc(db, `families/${familyId}/taskTemplates/${templateId}`), templateData);

      if (shouldTemplateRunOnDate(templateData, today)) {
        const taskId = buildDeterministicTaskId(familyId, templateId, today);
        await sdk.setDoc(sdk.doc(db, `families/${familyId}/dailyTasks/${taskId}`), {
          templateId,
          childId,
          date: today,
          titleSnapshot: templateData.title,
          descriptionSnapshot: templateData.description,
          repeatTypeSnapshot: templateData.repeatType,
          weekdaysSnapshot: templateData.weekdays,
          importanceSnapshot: templateData.importance,
          status: 'pending',
          pointsSnapshot: templateData.points,
          sortOrder: templateData.sortOrder,
          completedAt: null,
          completedBy: null,
          createdAt: nowIso
        });
        createdDailyCount += 1;
      }
    }

    return { createdDailyCount };
  }

  const db = loadMockDb();
  const actor = db.members[actorUid];
  if (!actor || actor.role !== 'parent') {
    throw new Error('부모 관리자만 할 일을 추가할 수 있습니다.');
  }

  let createdDailyCount = 0;

  targetChildIds.forEach((childId, idx) => {
    const templateId = `tpl_${Date.now()}_${idx}_${childId}`;
    const template = {
      id: templateId,
      title,
      description: String(payload.description || '').trim(),
      childId,
      repeatType: payload.repeatType || 'daily',
      weekdays: Array.isArray(payload.weekdays) ? payload.weekdays.map(Number) : [],
      startDate: payload.startDate || today,
      endDate: payload.endDate || '',
      points: Math.max(0, Number(payload.points) || 0),
      importance: payload.importance || 'normal',
      sortOrder: Number(payload.sortOrder) || 10,
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    db.taskTemplates.push(template);

    if (shouldTemplateRunOnDate(template, today)) {
      const taskId = buildDeterministicTaskId(db.family.id, templateId, today);
      if (!db.dailyTasks.some((t) => t.id === taskId)) {
        db.dailyTasks.push({
          id: taskId,
          templateId,
          childId,
          date: today,
          titleSnapshot: template.title,
          descriptionSnapshot: template.description,
          repeatTypeSnapshot: template.repeatType,
          weekdaysSnapshot: template.weekdays,
          importanceSnapshot: template.importance,
          status: 'pending',
          pointsSnapshot: template.points,
          sortOrder: template.sortOrder,
          completedAt: null,
          completedBy: null,
          createdAt: nowIso
        });
        createdDailyCount += 1;
      }
    }
  });

  saveMockDb(db);
  return { db, createdDailyCount };
}

/**
 * 할 일 템플릿 수정 (미래 일정 및 오늘 미완료 항목에 반영, 과거 완료 기록은 보존)
 */
export async function updateTaskTemplate(familyId, templateId, payload, actorUid) {
  const title = String(payload.title || '').trim();
  if (!title) throw new Error('할 일 제목을 입력해 주세요.');

  const today = getSeoulDateString();
  const nowIso = new Date().toISOString();

  const updatedFields = {
    title,
    description: String(payload.description || '').trim(),
    repeatType: payload.repeatType || 'daily',
    weekdays: Array.isArray(payload.weekdays) ? payload.weekdays.map(Number) : [],
    startDate: payload.startDate || today,
    endDate: payload.endDate || '',
    points: Math.max(0, Number(payload.points) || 0),
    importance: payload.importance || 'normal',
    sortOrder: Number(payload.sortOrder) || 10,
    updatedAt: nowIso
  };

  if (isFirebaseMode()) {
    const { db, sdk } = getRuntimeFirebase();
    await sdk.updateDoc(sdk.doc(db, `families/${familyId}/taskTemplates/${templateId}`), updatedFields);

    // 오늘 미완료 상태인 항목만 스냅샷 갱신 (과거 완료 기록 보존)
    const todayTaskId = buildDeterministicTaskId(familyId, templateId, today);
    const todayRef = sdk.doc(db, `families/${familyId}/dailyTasks/${todayTaskId}`);
    const todaySnap = await sdk.getDoc(todayRef);
    if (todaySnap.exists() && todaySnap.data().status === 'pending') {
      await sdk.updateDoc(todayRef, {
        titleSnapshot: updatedFields.title,
        descriptionSnapshot: updatedFields.description,
        repeatTypeSnapshot: updatedFields.repeatType,
        weekdaysSnapshot: updatedFields.weekdays,
        importanceSnapshot: updatedFields.importance,
        pointsSnapshot: updatedFields.points,
        sortOrder: updatedFields.sortOrder
      });
    }
    return { ok: true };
  }

  const db = loadMockDb();
  const actor = db.members[actorUid];
  if (!actor || actor.role !== 'parent') {
    throw new Error('부모 관리자만 할 일을 수정할 수 있습니다.');
  }

  const tpl = db.taskTemplates.find((t) => t.id === templateId);
  if (!tpl) throw new Error('수정할 템플릿을 찾을 수 없습니다.');

  Object.assign(tpl, updatedFields);

  // 오늘 및 미래의 미완료 항목만 반영 (과거 완료 기록은 보존)
  db.dailyTasks.forEach((task) => {
    if (task.templateId === templateId && task.date >= today && task.status === 'pending') {
      task.titleSnapshot = updatedFields.title;
      task.descriptionSnapshot = updatedFields.description;
      task.repeatTypeSnapshot = updatedFields.repeatType;
      task.weekdaysSnapshot = updatedFields.weekdays;
      task.importanceSnapshot = updatedFields.importance;
      task.pointsSnapshot = updatedFields.points;
      task.sortOrder = updatedFields.sortOrder;
    }
  });

  saveMockDb(db);
  return { db };
}

/**
 * 반복 템플릿 활성/비활성 전환
 */
export async function toggleTemplateActive(familyId, templateId, nextActive, actorUid) {
  const nowIso = new Date().toISOString();

  if (isFirebaseMode()) {
    const { db, sdk } = getRuntimeFirebase();
    await sdk.updateDoc(sdk.doc(db, `families/${familyId}/taskTemplates/${templateId}`), {
      isActive: Boolean(nextActive),
      updatedAt: nowIso
    });
    return { ok: true };
  }

  const db = loadMockDb();
  const actor = db.members[actorUid];
  if (!actor || actor.role !== 'parent') throw new Error('부모 관리자만 변경할 수 있습니다.');
  const tpl = db.taskTemplates.find((t) => t.id === templateId);
  if (!tpl) throw new Error('템플릿을 찾을 수 없습니다.');
  tpl.isActive = Boolean(nextActive);
  tpl.updatedAt = nowIso;
  saveMockDb(db);
  return { db };
}

/**
 * 반복 템플릿 삭제 (과거 완료 기록은 dailyTasks에 그대로 보존)
 */
export async function deleteTaskTemplate(familyId, templateId, actorUid) {
  if (isFirebaseMode()) {
    const { db, sdk } = getRuntimeFirebase();
    await sdk.deleteDoc(sdk.doc(db, `families/${familyId}/taskTemplates/${templateId}`));
    return { ok: true };
  }

  const db = loadMockDb();
  const actor = db.members[actorUid];
  if (!actor || actor.role !== 'parent') throw new Error('부모 관리자만 삭제할 수 있습니다.');
  db.taskTemplates = db.taskTemplates.filter((t) => t.id !== templateId);
  saveMockDb(db);
  return { db };
}

/**
 * 날짜별 할 일 삭제 (부모 전용)
 */
export async function removeDailyTask(familyId, taskId, actorUid) {
  if (isFirebaseMode()) {
    const { db, sdk } = getRuntimeFirebase();
    await sdk.deleteDoc(sdk.doc(db, `families/${familyId}/dailyTasks/${taskId}`));
    return { ok: true };
  }

  const db = loadMockDb();
  const actor = db.members[actorUid];
  if (!actor || actor.role !== 'parent') {
    throw new Error('부모 관리자만 할 일을 삭제할 수 있습니다.');
  }
  db.dailyTasks = db.dailyTasks.filter((t) => t.id !== taskId);
  saveMockDb(db);
  return { db };
}

/**
 * 할 일 완료 / 완료 취소 (Firebase 모드에서는 Cloud Functions 트랜잭션 호출)
 */
export async function toggleTaskCompletion(familyId, taskId, actorUid) {
  const idempotencyKey = `mut_${taskId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  if (isFirebaseMode()) {
    return await callCloudFunction('toggleTaskCompletion', {
      familyId,
      taskId,
      idempotencyKey
    });
  }

  const db = loadMockDb();
  const actor = db.members[actorUid];
  const task = db.dailyTasks.find((t) => t.id === taskId);

  if (!actor) throw new Error('사용자 정보를 찾을 수 없습니다.');
  if (!task) throw new Error('해당 할 일을 찾을 수 없습니다.');
  if (actor.role === 'child' && actor.childId !== task.childId) {
    throw new Error('본인의 할 일만 체크할 수 있습니다.');
  }

  const child = db.children[task.childId];
  const nowIso = new Date().toISOString();
  const pts = Math.max(0, Number(task.pointsSnapshot) || 0);

  if (task.status !== 'completed') {
    task.status = 'completed';
    task.completedAt = nowIso;
    task.completedBy = actorUid;

    if (child && pts > 0) {
      child.pointBalance += pts;
      db.rewardLedger.unshift({
        id: idempotencyKey,
        childId: child.id,
        amount: pts,
        type: 'earn',
        reason: `할 일 완료: ${task.titleSnapshot}`,
        taskId: task.id,
        rewardId: null,
        createdAt: nowIso,
        createdBy: actorUid,
        idempotencyKey
      });
    }
    saveMockDb(db);
    return { db, status: 'completed', pointsDelta: pts };
  } else {
    task.status = 'pending';
    task.completedAt = null;
    task.completedBy = null;

    if (child && pts > 0) {
      child.pointBalance = Math.max(0, child.pointBalance - pts);
      db.rewardLedger.unshift({
        id: idempotencyKey,
        childId: child.id,
        amount: -pts,
        type: 'revoke',
        reason: `완료 취소(회수): ${task.titleSnapshot}`,
        taskId: task.id,
        rewardId: null,
        createdAt: nowIso,
        createdBy: actorUid,
        idempotencyKey
      });
    }
    saveMockDb(db);
    return { db, status: 'pending', pointsDelta: -pts };
  }
}

/**
 * 부모 수동 포인트 지급 및 회수
 */
export async function adjustPointsManually(familyId, { childId, amount, reason }, actorUid) {
  const num = Math.trunc(Number(amount));
  if (!Number.isFinite(num) || num === 0) {
    throw new Error('0이 아닌 정수 포인트를 입력해 주세요.');
  }
  const safeReason = String(reason || '').trim();
  if (!safeReason) {
    throw new Error('지급 또는 회수 사유를 입력해 주세요.');
  }

  const idempotencyKey = `manual_${childId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  if (isFirebaseMode()) {
    return await callCloudFunction('adjustChildPoints', {
      familyId,
      childId,
      amount: num,
      reason: safeReason,
      idempotencyKey
    });
  }

  const db = loadMockDb();
  const actor = db.members[actorUid];
  if (!actor || actor.role !== 'parent') {
    throw new Error('부모 관리자만 포인트를 수동 조정할 수 있습니다.');
  }
  const child = db.children[childId];
  if (!child) throw new Error('자녀 정보를 찾을 수 없습니다.');

  const nextBalance = child.pointBalance + num;
  if (nextBalance < 0) {
    throw new Error('보유 포인트보다 많은 점수를 회수할 수 없습니다.');
  }

  child.pointBalance = nextBalance;
  db.rewardLedger.unshift({
    id: idempotencyKey,
    childId,
    amount: num,
    type: num > 0 ? 'manual_add' : 'manual_deduct',
    reason: safeReason,
    taskId: null,
    rewardId: null,
    createdAt: new Date().toISOString(),
    createdBy: actorUid,
    idempotencyKey
  });

  saveMockDb(db);
  return { db, pointBalance: nextBalance };
}
