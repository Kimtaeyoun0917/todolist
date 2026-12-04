/**
 * Kids To-Do - 반복 일정 판정 및 날짜별 할 일 자동 생성 (Asia/Seoul 기준)
 * 중복 생성 방지 고유 ID: {familyId}_{templateId}_{YYYY-MM-DD}
 */

import {
  callCloudFunction,
  getSeoulDateString,
  isFirebaseMode,
  loadMockDb,
  saveMockDb
} from './firebase.js';

export function getWeekdayFromDateString(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=일, 1=월, ..., 6=토
}

export function shouldTemplateRunOnDate(template, dateStr) {
  if (!template || template.isActive === false) return false;
  if (template.startDate && dateStr < template.startDate) return false;
  if (template.endDate && dateStr > template.endDate) return false;

  const weekday = getWeekdayFromDateString(dateStr);

  switch (template.repeatType) {
    case 'daily':
      return true;
    case 'weekdays':
      return weekday >= 1 && weekday <= 5;
    case 'weekends':
      return weekday === 0 || weekday === 6;
    case 'custom':
      return Array.isArray(template.weekdays) && template.weekdays.map(Number).includes(weekday);
    case 'once':
      return template.startDate === dateStr;
    default:
      return false;
  }
}

export function buildDeterministicTaskId(familyId, templateId, dateStr) {
  return `${familyId}_${templateId}_${dateStr}`;
}

/**
 * 지정 날짜(기본: 한국시간 오늘)의 반복 할 일을 누락 없이 1회만 생성
 * - 두 부모가 동시에 접속해도 고유 ID로 중복 생성 방지
 */
export async function ensureDailyTasksForDate(familyId, dateStr = getSeoulDateString()) {
  if (isFirebaseMode()) {
    try {
      return await callCloudFunction('ensureDailyTasks', { familyId, dateStr });
    } catch (_err) {
      // 오프라인 상태 등에서는 캐시된 목록 표시 유지
      return { date: dateStr, createdCount: 0, skipped: true };
    }
  }

  const db = loadMockDb();
  const existingIds = new Set(db.dailyTasks.map((t) => t.id));
  const nowIso = new Date().toISOString();
  let createdCount = 0;

  db.taskTemplates.forEach((tpl) => {
    if (!shouldTemplateRunOnDate(tpl, dateStr)) return;

    const taskId = buildDeterministicTaskId(db.family.id, tpl.id, dateStr);
    if (existingIds.has(taskId)) return;

    db.dailyTasks.push({
      id: taskId,
      templateId: tpl.id,
      childId: tpl.childId,
      date: dateStr,
      titleSnapshot: tpl.title,
      descriptionSnapshot: tpl.description || '',
      repeatTypeSnapshot: tpl.repeatType || 'daily',
      weekdaysSnapshot: Array.isArray(tpl.weekdays) ? [...tpl.weekdays] : [],
      importanceSnapshot: tpl.importance || 'normal',
      status: 'pending',
      pointsSnapshot: Number(tpl.points) || 1,
      sortOrder: Number(tpl.sortOrder) || 10,
      completedAt: null,
      completedBy: null,
      createdAt: nowIso
    });
    existingIds.add(taskId);
    createdCount += 1;
  });

  if (createdCount > 0) {
    saveMockDb(db);
  }

  return { date: dateStr, createdCount, db };
}
