// =========================================================
// DEMHAFIT STREAK & GYM SCHEDULE HELPERS
// =========================================================

const PLAN_DAYS = {
  Weekly: 7,
  Monthly: 30,
  Yearly: 365
};

function parseDateStrLocal(dateStr) {
  const clean = String(dateStr || "").slice(0, 10);
  const parts = clean.split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    return new Date();
  }
  return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
}

function buildHolidaySet(holidaysArray = []) {
  return new Set(
    (holidaysArray || [])
      .map((h) => String(h.closed_date || "").slice(0, 10))
      .filter(Boolean)
  );
}

function getConfiguredOpenDays(gym) {
  if (gym && Array.isArray(gym.open_days_list) && gym.open_days_list.length > 0) {
    return gym.open_days_list.map(Number);
  }
  const offDay = gym && gym.weekly_off_day !== undefined ? Number(gym.weekly_off_day) : 0;
  return [0, 1, 2, 3, 4, 5, 6].filter((d) => d !== offDay);
}

// Returns { closed: true, reason: "holiday" | "weekly_off", dayName } or { closed: false }
function getClosedDayStatus(dateStr, gym, holidaySet = new Set()) {
  const cleanDate = String(dateStr || "").slice(0, 10);
  const dayIdx = getDayOfWeekFromStr(cleanDate);
  const dayName = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][dayIdx];

  if (holidaySet.has(cleanDate)) {
    return { closed: true, reason: "holiday", dayName, dateStr: cleanDate };
  }

  const openDays = getConfiguredOpenDays(gym);
  if (!openDays.includes(dayIdx)) {
    return { closed: true, reason: "weekly_off", dayName, dateStr: cleanDate };
  }

  return { closed: false, reason: null, dayName, dateStr: cleanDate };
}

function isGymClosedOnDate(dateStr, gym, holidaySet = new Set()) {
  return getClosedDayStatus(dateStr, gym, holidaySet).closed;
}

// Finds the most recent open gym day before `beforeDateStr` (up to 30 days back)
function getPreviousOpenGymDay(beforeDateStr, gym, holidaySet = new Set()) {
  let cursor = addDaysToDateStr(beforeDateStr, -1);
  for (let i = 0; i < 30; i++) {
    if (!isGymClosedOnDate(cursor, gym, holidaySet)) {
      return cursor;
    }
    cursor = addDaysToDateStr(cursor, -1);
  }
  return addDaysToDateStr(beforeDateStr, -1);
}

// Counts open gym days strictly between startDateStr and endDateStr (exclusive of startDateStr, inclusive of endDateStr)
function countOpenGymDaysBetween(startDateStr, endDateStr, gym, holidaySet = new Set()) {
  if (!startDateStr || !endDateStr || endDateStr <= startDateStr) return 0;

  let count = 0;
  let cursor = addDaysToDateStr(startDateStr, 1);

  let safety = 0;
  while (cursor <= endDateStr && safety < 366) {
    if (!isGymClosedOnDate(cursor, gym, holidaySet)) {
      count++;
    }
    cursor = addDaysToDateStr(cursor, 1);
    safety++;
  }

  return count;
}

// Checks whether the member was present on the immediately preceding active/open day
function wasPresentPreviousDay(member, gym, holidaySet = new Set(), refDateStr = null) {
  const todayStr = refDateStr || toLocalDateStr(new Date());
  const lastPresent = member?.last_present_date ? String(member.last_present_date).slice(0, 10) : "";
  if (!lastPresent) return false;

  const yesterdayStr = addDaysToDateStr(todayStr, -1);
  if (lastPresent === yesterdayStr) return true;

  const prevOpenDay = getPreviousOpenGymDay(todayStr, gym, holidaySet);
  return lastPresent === prevOpenDay;
}

// Effective streak displayed on a given day (defaults to today)
function calculateEffectiveStreak(member, isPresentToday, gym, holidaySet = new Set(), refDateStr = null) {
  const todayStr = refDateStr || toLocalDateStr(new Date());
  const storedStreak = Math.max(0, Number(member?.current_streak || 0));
  const lastPresent = member?.last_present_date ? String(member.last_present_date).slice(0, 10) : "";

  if (!lastPresent || storedStreak <= 0) {
    return isPresentToday ? 1 : 0;
  }

  if (lastPresent === todayStr) {
    return storedStreak;
  }

  const wasPresentYesterday = wasPresentPreviousDay(member, gym, holidaySet, todayStr);

  if (isPresentToday) {
    return wasPresentYesterday ? storedStreak + 1 : 1;
  }

  return wasPresentYesterday ? storedStreak : 0;
}

// Computes the streak value when marking a member present on checkInDateStr
function computeNextStreakOnCheckIn(member, gym, holidaySet = new Set(), checkInDateStr = null) {
  const dateStr = checkInDateStr || toLocalDateStr(new Date());
  const storedStreak = Math.max(0, Number(member?.current_streak || 0));
  const lastPresent = member?.last_present_date ? String(member.last_present_date).slice(0, 10) : "";

  if (!lastPresent || storedStreak <= 0) {
    return 1;
  }

  if (lastPresent === dateStr) {
    return Math.max(1, storedStreak);
  }

  const wasPresentYesterday = wasPresentPreviousDay(member, gym, holidaySet, dateStr);
  return wasPresentYesterday ? storedStreak + 1 : 1;
}

function getMissedOpenDaysCount(member, isPresentToday, gym, holidaySet = new Set()) {
  const todayStr = toLocalDateStr(new Date());
  const lastPresent = member?.last_present_date ? String(member.last_present_date).slice(0, 10) : "";

  if (!lastPresent) {
    return isPresentToday ? 0 : 3;
  }

  if (isPresentToday || lastPresent >= todayStr) {
    return 0;
  }

  const openDaysSinceLast = countOpenGymDaysBetween(lastPresent, todayStr, gym, holidaySet);
  const todayClosed = isGymClosedOnDate(todayStr, gym, holidaySet);
  return todayClosed ? openDaysSinceLast : openDaysSinceLast + 1;
}

function getMemberPlanInfo(member) {
  const planType = member?.plan_type || "Monthly";
  const daysLeft = member?.plan_end_date ? diffDaysFromToday(member.plan_end_date) : 0;
  const isActive = daysLeft >= 0;
  const endingTomorrow = daysLeft === 1;
  return { planType, daysLeft, isActive, endingTomorrow };
}

function getPlanBaseFee(planType, gym) {
  if (planType === "Weekly") return Number(gym?.weekly_fee ?? 1000);
  if (planType === "Yearly") return Number(gym?.yearly_fee ?? 30000);
  return Number(gym?.monthly_fee ?? 3000);
}

function calculateRenewalKhata(member, planType, gym, paidNowInput = 0) {
  const planDays = PLAN_DAYS[planType] || 30;
  const planFee = getPlanBaseFee(planType, gym);
  const existingPending = Math.max(0, Number(member?.pending_fee || 0));
  const totalPayable = planFee + existingPending;
  const paidNow = Math.max(0, Number(paidNowInput || 0));
  const remainingPending = Math.max(0, totalPayable - paidNow);

  return {
    planDays,
    planFee,
    existingPending,
    totalPayable,
    paidNow,
    remainingPending
  };
}
