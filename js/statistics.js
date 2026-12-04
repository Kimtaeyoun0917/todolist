/**
 * Kids To-Do - 일일, 주간, 월간 통계 및 연속 달성 일수 계산 (Asia/Seoul 기준)
 */

import { getSeoulDateString, shiftDateString } from './firebase.js';
import { getWeekdayFromDateString } from './recurrence.js';

const WEEKDAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'];

function filterTasksByChild(tasks, childId) {
  if (!childId || childId === 'all') return tasks;
  return tasks.filter((t) => t.childId === childId);
}

/**
 * 최근 7일 주간 통계 (요일별 달성률, 주간 평균, 주간 누적 획득 포인트)
 */
export function computeWeeklyStats(db, childId = 'all', baseDateStr = getSeoulDateString()) {
  const allTasks = filterTasksByChild(db.dailyTasks || [], childId);
  const days = [];

  for (let i = 6; i >= 0; i -= 1) {
    const dateStr = shiftDateString(baseDateStr, -i);
    const dayTasks = allTasks.filter((t) => t.date === dateStr);
    const total = dayTasks.length;
    const completed = dayTasks.filter((t) => t.status === 'completed').length;
    const rate = total === 0 ? 0 : Math.round((completed / total) * 100);
    const dayLabel = WEEKDAY_LABELS[getWeekdayFromDateString(dateStr)];

    days.push({
      date: dateStr,
      dayLabel,
      total,
      completed,
      rate
    });
  }

  const activeDays = days.filter((d) => d.total > 0);
  const averageRate =
    activeDays.length === 0
      ? 0
      : Math.round(activeDays.reduce((sum, d) => sum + d.rate, 0) / activeDays.length);

  const startDateStr = days[0].date;
  const weeklyEarnedPoints = (db.rewardLedger || [])
    .filter((entry) => {
      if (childId !== 'all' && entry.childId !== childId) return false;
      if (entry.type !== 'earn' && entry.type !== 'revoke') return false;
      const entryDate = getSeoulDateString(new Date(entry.createdAt));
      return entryDate >= startDateStr && entryDate <= baseDateStr;
    })
    .reduce((sum, entry) => sum + (Number(entry.amount) || 0), 0);

  return {
    days,
    averageRate,
    weeklyEarnedPoints: Math.max(0, weeklyEarnedPoints)
  };
}

/**
 * 연속 달성 일수 (할 일이 있는 날 중 100% 완료한 연속 일수, 오늘 진행 중이면 어제부터 역산)
 */
export function computeStreakDays(db, childId, baseDateStr = getSeoulDateString()) {
  const childTasks = filterTasksByChild(db.dailyTasks || [], childId);
  let streak = 0;

  for (let offset = 0; offset < 60; offset += 1) {
    const dateStr = shiftDateString(baseDateStr, -offset);
    const dayTasks = childTasks.filter((t) => t.date === dateStr);

    if (dayTasks.length === 0) {
      if (offset === 0) continue;
      break;
    }

    const allDone = dayTasks.every((t) => t.status === 'completed');
    if (allDone) {
      streak += 1;
    } else {
      // 오늘은 아직 하루가 끝나지 않았으므로 어제까지 연속 기록 확인 허용
      if (offset === 0) continue;
      break;
    }
  }

  return streak;
}

/**
 * 이번 달 월간 통계 및 자녀별 비교
 */
export function computeMonthlyStats(db, childId = 'all', baseDateStr = getSeoulDateString()) {
  const monthPrefix = baseDateStr.slice(0, 7); // YYYY-MM
  const monthTasks = filterTasksByChild(db.dailyTasks || [], childId).filter((t) =>
    (t.date || '').startsWith(monthPrefix)
  );

  const total = monthTasks.length;
  const completedCount = monthTasks.filter((t) => t.status === 'completed').length;
  const monthlyRate = total === 0 ? 0 : Math.round((completedCount / total) * 100);
  const streakDays = computeStreakDays(db, childId, baseDateStr);

  return {
    monthLabel: `${monthPrefix.slice(0, 4)}년 ${Number(monthPrefix.slice(5, 7))}월`,
    total,
    completedCount,
    monthlyRate,
    streakDays
  };
}
