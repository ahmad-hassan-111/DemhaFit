// =========================================================
// DEMHAFIT STREAK, ATTENDANCE, PLAN & KHATA ENGINE
// =========================================================

const PLAN_DAYS = {
  Weekly: 7,
  Monthly: 30,
  Yearly: 365
};

// Returns a Set of 'YYYY-MM-DD' strings when the gym is closed
function buildHolidaySet(holidays = []) {
  const set = new Set();
  for (const h of holidays) {
    if (h && h.closed_date) {
      set.add(String(h.closed_date).slice(0, 10));
    }
  }
  return set;
}

// True if gym is closed on dateStr due to weekly off-day OR holiday table entry
function isGymClosedOnDate(dateStr, gym, holidaySet) {
  if (!dateStr) return false;
  if (holidaySet && holidaySet.has(dateStr)) return true;

  const offDay = gym && gym.weekly_off_day !== undefined && gym.weekly_off_day !== null
    ? Number(gym.weekly_off_day)
    : 0; // Default Sunday (0)

  if (offDay >= 0 && offDay <= 6) {
    return getDayOfWeekFromStr(dateStr) === offDay;
  }
  return false;
}

// Finds the most recent date before `fromDateStr` where the gym was actually open
function getPreviousOpenGymDate(fromDateStr, gym, holidaySet, maxLookbackDays = 60) {
  let cursor = addDaysToDateStr(fromDateStr, -1);
  for (let i = 0; i < maxLookbackDays; i++) {
    if (!isGymClosedOnDate(cursor, gym, holidaySet)) {
      return cursor;
    }
    cursor = addDaysToDateStr(cursor, -1);
  }
  return null;
}

// Computes a member's effective live streak as of today
// - If member is present today: streak is at least 1, continuing from previous open day
// - If not present today: if last present date is still the latest open day (or today is closed), streak holds;
//   if they missed an open day, streak resets to 0
function calculateEffectiveStreak(member, presentToday, gym, holidaySet) {
  const todayStr = toLocalDateStr(new Date());
  const storedStreak = Math.max(0, Number(member.current_streak || 0));
  const lastPresent = member.last_present_date ? String(member.last_present_date).slice(0, 10) : null;

  if (!lastPresent) {
    return presentToday ? Math.max(1, storedStreak) : 0;
  }

  if (presentToday) {
    return Math.max(1, storedStreak);
  }

  // If today is a closed day and they were active up to the previous open day, keep streak
  const latestOpenDay = isGymClosedOnDate(todayStr, gym, holidaySet)
    ? getPreviousOpenGymDate(todayStr, gym, holidaySet)
    : todayStr;

  if (!latestOpenDay) return storedStreak;

  // Did they attend on latestOpenDay?
  if (lastPresent === latestOpenDay) {
    return Math.max(1, storedStreak);
  }

  // Did they attend on the open day right before latestOpenDay? (still within current open day)
  const prevOpenBeforeLatest = getPreviousOpenGymDate(latestOpenDay, gym, holidaySet);
  if (prevOpenBeforeLatest && lastPresent === prevOpenBeforeLatest && !isGymClosedOnDate(todayStr, gym, holidaySet)) {
    return Math.max(1, storedStreak);
  }

  // Missed open day(s) -> streak broken
  return 0;
}

// Calculates next streak value when owner clicks "Present" today
function computeNextStreakOnCheckIn(member, gym, holidaySet) {
  const todayStr = toLocalDateStr(new Date());
  const lastPresent = member.last_present_date ? String(member.last_present_date).slice(0, 10) : null;

  if (lastPresent === todayStr) {
    return Math.max(1, Number(member.current_streak || 1));
  }

  const prevOpenDay = getPreviousOpenGymDate(todayStr, gym, holidaySet);
  const currentLive = calculateEffectiveStreak(member, false, gym, holidaySet);

  if (prevOpenDay && lastPresent === prevOpenDay) {
    return Math.max(1, currentLive + 1);
  }

  // If no prior attendance or streak was broken on an open day, start fresh at 1
  return 1;
}

// Counts how many open gym days a member has missed leading up to today
function getMissedOpenDaysCount(member, presentToday, gym, holidaySet) {
  if (presentToday) return 0;

  const todayStr = toLocalDateStr(new Date());
  const lastPresent = member.last_present_date ? String(member.last_present_date).slice(0, 10) : null;

  if (!lastPresent) {
    // If never checked in, count open days since member creation
    const createdStr = member.created_at ? toLocalDateStr(new Date(member.created_at)) : todayStr;
    let missed = 0;
    let cursor = createdStr;
    let guard = 0;
    while (cursor <= todayStr && guard < 90) {
      if (!isGymClosedOnDate(cursor, gym, holidaySet)) missed++;
      cursor = addDaysToDateStr(cursor, 1);
      guard++;
    }
    return missed;
  }

  let missed = 0;
  let cursor = addDaysToDateStr(lastPresent, 1);
  let guard = 0;
  while (cursor <= todayStr && guard < 90) {
    if (!isGymClosedOnDate(cursor, gym, holidaySet)) {
      missed++;
    }
    cursor = addDaysToDateStr(cursor, 1);
    guard++;
  }
  return missed;
}

// Plan status & remaining days helper
function getMemberPlanInfo(member) {
  const daysLeft = diffDaysFromToday(member.plan_end_date);
  const isActive = daysLeft > 0;
  return {
    planType: member.plan_type || "Monthly",
    daysLeft,
    isActive,
    endingTomorrow: daysLeft === 1
  };
}

// Gets base plan fee from gym settings
function getPlanBaseFee(planType, gym) {
  if (!gym) return 3000;
  if (planType === "Weekly") return Number(gym.weekly_fee || 1000);
  if (planType === "Yearly") return Number(gym.yearly_fee || 30000);
  return Number(gym.monthly_fee || 3000);
}

// Calculates carry-over khata when upgrading/renewing a plan:
// Existing pending_fee + selected plan price = totalPayable
function calculateRenewalKhata(member, selectedPlanType, gym, amountPaidInput) {
  const planFee = getPlanBaseFee(selectedPlanType, gym);
  const existingPending = Math.max(0, Number(member.pending_fee || 0));
  const totalPayable = existingPending + planFee;
  const paidNow = Math.max(0, Number(amountPaidInput || 0));
  const remainingPending = Math.max(0, totalPayable - paidNow);

  return {
    planFee,
    existingPending,
    totalPayable,
    paidNow,
    remainingPending,
    planDays: PLAN_DAYS[selectedPlanType] || 30
  };
}