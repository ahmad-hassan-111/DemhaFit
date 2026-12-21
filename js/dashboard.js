// =========================================================
// DEMHAFIT DASHBOARD CONTROLLER
// =========================================================

let currentUser = null;
let currentGym = null;
let membersData = [];
let todayAttendanceSet = new Set();
let holidaysData = [];
let holidaySet = new Set();

let activeSection = "members";
let searchQuery = "";
let selectedDetailMemberId = null;
let selectedUpgradePlan = "Monthly";
let isLoadingSectionData = false;

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

document.addEventListener("DOMContentLoaded", async () => {
  bindDashboardEvents();
  await initDashboard();
});

function setButtonLoading(btnOrId, loading, loadingLabel = "Loading...") {
  const btn = typeof btnOrId === "string" ? document.getElementById(btnOrId) : btnOrId;
  if (!btn) return;

  if (loading) {
    if (!btn.dataset.originalHtml) {
      btn.dataset.originalHtml = btn.innerHTML;
    }
    btn.disabled = true;
    btn.classList.add("is-loading");
    btn.innerHTML = `<span class="spinner" aria-hidden="true"></span><span>${escapeHtml(loadingLabel)}</span>`;
  } else {
    btn.disabled = false;
    btn.classList.remove("is-loading");
    if (btn.dataset.originalHtml) {
      btn.innerHTML = btn.dataset.originalHtml;
      delete btn.dataset.originalHtml;
    }
  }
}

function renderSectionLoadingState(containerId, message = "Loading...") {
  const el = document.getElementById(containerId);
  if (!el) return;
  el.innerHTML = `
    <div class="section-loader">
      <span class="spinner" aria-hidden="true"></span>
      <span>${escapeHtml(message)}</span>
    </div>
  `;
}

async function enforceGymActiveStatus() {
  if (!supabaseClient || !currentGym) return false;

  const { data, error } = await supabaseClient.rpc("get_my_gym_access_status");
  if (!error && Array.isArray(data) && data.length > 0 && data[0].is_active === false) {
    const modal = document.getElementById("gymInactiveLockModal");
    const msgEl = document.getElementById("gymLockMessage");
    if (msgEl && data[0].billing_note) {
      msgEl.textContent = `Your gym account is inactive: ${data[0].billing_note}`;
    }
    if (modal) {
      modal.classList.add("active");
      document.body.style.overflow = "hidden";
    }
    return true;
  }
  return false;
}

async function initDashboard() {
  if (!supabaseClient) {
    showToast("Supabase is not configured in js/config.js.", true);
    return;
  }

  renderSectionLoadingState("membersGrid", "Loading members...");

  const { data: sessionData, error: sessionErr } = await supabaseClient.auth.getSession();
  if (sessionErr || !sessionData.session) {
    window.location.href = "login.html";
    return;
  }
  currentUser = sessionData.session.user;

  const { data: gym, error: gymErr } = await supabaseClient
    .from("gyms")
    .select("*")
    .eq("owner_id", currentUser.id)
    .maybeSingle();

  if (gymErr) {
    showToast("Error loading gym workspace.", true);
    return;
  }

  if (!gym) {
    window.location.href = "login.html?setup=1";
    return;
  }

  currentGym = gym;
  renderGymHeaderInfo();

  const isLocked = await enforceGymActiveStatus();
  if (isLocked) return;

  populateSettingsForm();
  await refreshAllDashboardData();
}

function renderGymHeaderInfo() {
  document.getElementById("sidebarGymName").textContent = currentGym.gym_name || "My Gym";
  const metaParts = [];
  if (currentGym.location) metaParts.push(currentGym.location);
  if (currentGym.timing) metaParts.push(currentGym.timing);
  document.getElementById("sidebarGymMeta").textContent = metaParts.join(" • ");

  const todayStr = toLocalDateStr(new Date());
  const closedToday = isGymClosedOnDate(todayStr, currentGym, holidaySet);
  document.getElementById("topbarDateStatus").textContent =
    `Date: ${todayStr} • ${closedToday ? "Gym Closed Today (Streaks Protected)" : "Gym Open"}`;

  const quickBtn = document.getElementById("quickCloseTodayBtn");
  if (!quickBtn.classList.contains("is-loading")) {
    quickBtn.textContent = closedToday ? "Today Marked Closed ✓" : "Gym Closed Today";
  }
}

// Deletes ONLY attendance rows older than 30 days for this gym.
// Never modifies members, streaks, plans, fees, or closed dates.
async function pruneOldAttendanceRecords(todayStr) {
  const cutoffDateStr = addDaysToDateStr(todayStr, -30);
  await supabaseClient
    .from("attendance")
    .delete()
    .eq("gym_id", currentGym.id)
    .lt("checkin_date", cutoffDateStr);
}

async function refreshAllDashboardData() {
  isLoadingSectionData = true;
  renderCurrentSection();

  const todayStr = toLocalDateStr(new Date());

  await pruneOldAttendanceRecords(todayStr);

  const [membersRes, attRes, holRes] = await Promise.all([
    supabaseClient
      .from("members")
      .select("*")
      .eq("gym_id", currentGym.id)
      .order("roll_number", { ascending: true }),
    supabaseClient
      .from("attendance")
      .select("member_id")
      .eq("gym_id", currentGym.id)
      .eq("checkin_date", todayStr),
    supabaseClient
      .from("gym_holidays")
      .select("*")
      .eq("gym_id", currentGym.id)
      .order("closed_date", { ascending: false })
  ]);

  if (membersRes.error) {
    isLoadingSectionData = false;
    renderCurrentSection();
    showToast("Failed to load members.", true);
    return;
  }

  membersData = membersRes.data || [];
  todayAttendanceSet = new Set((attRes.data || []).map((r) => r.member_id));
  holidaysData = holRes.data || [];
  holidaySet = buildHolidaySet(holidaysData);

  await syncBrokenStreaksIfNeeded();

  isLoadingSectionData = false;
  renderGymHeaderInfo();
  updateSidebarBadges();
  renderCurrentSection();
}

async function syncBrokenStreaksIfNeeded() {
  const todayStr = toLocalDateStr(new Date());
  if (isGymClosedOnDate(todayStr, currentGym, holidaySet)) return;

  for (const m of membersData) {
    const isPresentToday = todayAttendanceSet.has(m.id);
    const liveStreak = calculateEffectiveStreak(m, isPresentToday, currentGym, holidaySet);
    if (Number(m.current_streak || 0) !== liveStreak) {
      m.current_streak = liveStreak;
      await supabaseClient
        .from("members")
        .update({ current_streak: liveStreak })
        .eq("id", m.id);
    }
  }
}

function updateSidebarBadges() {
  document.getElementById("countMembers").textContent = String(membersData.length);
  document.getElementById("countStreaks").textContent = String(membersData.length);

  const absent3 = getAbsentThreePlusDaysMembers();
  const endingTomorrow = getEndingTomorrowMembers();

  document.getElementById("countAbsent3").textContent = String(absent3.length);
  document.getElementById("countEndingTomorrow").textContent = String(endingTomorrow.length);
}

function renderCurrentSection() {
  const titles = {
    members: "Members",
    streaks: "Streak Leaderboard",
    absent3: "Not Come For 3+ Days",
    endingTomorrow: "Membership Ending Tomorrow",
    settings: "Settings"
  };

  document.getElementById("topbarSectionTitle").textContent = titles[activeSection] || "Members";

  document.querySelectorAll(".section-view").forEach((sec) => {
    sec.classList.toggle("active", sec.id === `section-${activeSection}`);
  });

  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.section === activeSection);
  });

  if (activeSection === "members") renderMembersSection();
  if (activeSection === "streaks") renderStreakLeaderboard();
  if (activeSection === "absent3") renderAbsentThreeDaysSection();
  if (activeSection === "endingTomorrow") renderEndingTomorrowSection();
  if (activeSection === "settings") renderClosedDatesList();
}

// =========================================================
// 1. MEMBERS SECTION (SEARCH BY ROLL NUMBER OR NAME ONLY)
// =========================================================
function renderMembersSection() {
  const grid = document.getElementById("membersGrid");
  if (isLoadingSectionData) {
    renderSectionLoadingState("membersGrid", "Loading members...");
    return;
  }

  const q = searchQuery.trim().toLowerCase();

  const filtered = membersData.filter((m) => {
    if (!q) return true;
    const rollMatch = String(m.roll_number) === q || String(m.roll_number).toLowerCase().includes(q);
    const nameMatch = String(m.full_name || "").toLowerCase().includes(q);
    return rollMatch || nameMatch;
  });

  document.getElementById("membersSummaryPill").textContent =
    `${filtered.length} of ${membersData.length} Members`;

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div class="panel-card" style="grid-column:1/-1;">
        <h3>No matching members found</h3>
        <p style="margin:0;">${q ? "Try searching another roll number or member name." : "Click '+ Add Member' to add your first member."}</p>
      </div>
    `;
    return;
  }

  const currency = currentGym.currency || "PKR";

  grid.innerHTML = filtered
    .map((m) => {
      const planInfo = getMemberPlanInfo(m);
      const isPresentToday = todayAttendanceSet.has(m.id);
      const streakVal = calculateEffectiveStreak(m, isPresentToday, currentGym, holidaySet);
      const daysLabel = planInfo.daysLeft > 0 ? `${planInfo.daysLeft}d left` : "0d left";
      const statusDotClass = planInfo.isActive ? "dot-active" : "dot-inactive";
      const statusText = planInfo.isActive ? "Active" : "Inactive";

      return `
        <div class="member-box">
          <div>
            <div class="member-box-top">
              <div>
                <span class="roll-tag">Roll #${escapeHtml(m.roll_number)}</span>
                <h3 class="member-name">${escapeHtml(m.full_name)}</h3>
                <div class="member-sub">
                  Age: ${m.age ? escapeHtml(m.age) : "—"} • WhatsApp: ${escapeHtml(m.whatsapp || "—")}
                </div>
              </div>
              <button
                type="button"
                class="btn btn-outline btn-sm"
                onclick="openMemberDetails('${m.id}')"
              >
                All Details
              </button>
            </div>

            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px;">
              <span class="badge ${planInfo.isActive ? "badge-success" : "badge-danger"}">
                <span class="status-dot ${statusDotClass}"></span>
                ${statusText}
              </span>
              <span class="badge">${escapeHtml(planInfo.planType)}</span>
              ${Number(m.pending_fee || 0) > 0
                ? `<span class="badge badge-danger">Due: ${formatMoney(m.pending_fee, currency)}</span>`
                : `<span class="badge badge-success">Fee Clear</span>`}
            </div>
          </div>

          <div class="member-stats-grid">
            <div>
              <div class="mini-stat-label">Remaining</div>
              <div class="mini-stat-val">${daysLabel}</div>
            </div>
            <div>
              <div class="mini-stat-label">Streak</div>
              <div class="mini-stat-val">${streakVal}d</div>
            </div>
            <div>
              <div class="mini-stat-label">Today</div>
              <div class="mini-stat-val">${isPresentToday ? "Present ✓" : "Pending"}</div>
            </div>
          </div>

          <div class="member-box-bottom">
            <span style="font-size:12px;color:var(--text-muted);">
              ${isPresentToday ? "Marked present for today" : "Resets daily"}
            </span>
            <button
              type="button"
              class="btn btn-sm ${isPresentToday ? "btn-forest" : "btn-primary"}"
              onclick="togglePresentToday('${m.id}', this)"
            >
              ${isPresentToday ? "Present ✓" : "Present"}
            </button>
          </div>
        </div>
      `;
    })
    .join("");
}

async function togglePresentToday(memberId, btnEl) {
  const member = membersData.find((m) => m.id === memberId);
  if (!member) return;

  setButtonLoading(btnEl, true, "Saving...");

  const todayStr = toLocalDateStr(new Date());
  const alreadyPresent = todayAttendanceSet.has(memberId);

  if (!alreadyPresent) {
    const nextStreak = computeNextStreakOnCheckIn(member, currentGym, holidaySet);

    const { error: attErr } = await supabaseClient
      .from("attendance")
      .insert([{
        gym_id: currentGym.id,
        member_id: member.id,
        checkin_date: todayStr
      }]);

    if (attErr) {
      setButtonLoading(btnEl, false);
      showToast("Could not mark present.", true);
      return;
    }

    const { error: updErr } = await supabaseClient
      .from("members")
      .update({
        current_streak: nextStreak,
        last_present_date: todayStr
      })
      .eq("id", member.id);

    if (updErr) {
      setButtonLoading(btnEl, false);
      showToast("Attendance saved, streak update failed.", true);
      return;
    }

    showToast(`Roll #${member.roll_number} ${member.full_name} marked Present (${nextStreak}d streak)`);
  } else {
    const { error: delErr } = await supabaseClient
      .from("attendance")
      .delete()
      .eq("member_id", member.id)
      .eq("checkin_date", todayStr);

    if (delErr) {
      setButtonLoading(btnEl, false);
      showToast("Could not undo today's attendance.", true);
      return;
    }

    const revertedStreak = Math.max(0, Number(member.current_streak || 1) - 1);
    await supabaseClient
      .from("members")
      .update({ current_streak: revertedStreak })
      .eq("id", member.id);

    showToast(`Attendance removed for Roll #${member.roll_number}`);
  }

  await refreshAllDashboardData();
}

// =========================================================
// ADD MEMBER & PERMANENT ROLL NUMBER SLOT LOGIC
// =========================================================
function getSuggestedNextRollNumber() {
  const used = new Set(membersData.map((m) => Number(m.roll_number)));
  let candidate = 1;
  while (used.has(candidate)) {
    candidate++;
  }
  return candidate;
}

function openAddMemberModal() {
  const suggestedRoll = getSuggestedNextRollNumber();
  document.getElementById("newRollNumber").value = suggestedRoll;
  document.getElementById("rollHintText").textContent =
    `Lowest open roll number: #${suggestedRoll}. Removing a member keeps other roll numbers fixed.`;

  document.getElementById("newMemberName").value = "";
  document.getElementById("newMemberAge").value = "";
  document.getElementById("newMemberWhatsapp").value = "";
  document.getElementById("newMemberPlan").value = "Monthly";

  const defaultFee = getPlanBaseFee("Monthly", currentGym);
  document.getElementById("newMemberActualPrice").value = defaultFee;
  document.getElementById("newMemberPaidNow").value = defaultFee;
  document.getElementById("newMemberNote").value = "";
  updateNewMemberPendingPreview();

  document.getElementById("addMemberModal").classList.add("open");
}

function closeAddMemberModal() {
  document.getElementById("addMemberModal").classList.remove("open");
}

function updateNewMemberPendingPreview() {
  const actual = Math.max(0, Number(document.getElementById("newMemberActualPrice").value || 0));
  const paid = Math.max(0, Number(document.getElementById("newMemberPaidNow").value || 0));
  const pending = Math.max(0, actual - paid);
  const el = document.getElementById("newMemberPendingPreview");
  el.textContent = formatMoney(pending, currentGym.currency || "PKR");
  el.className = pending > 0 ? "badge badge-danger" : "badge badge-success";
  el.style.padding = "10px 12px";
  el.style.width = "100%";
  el.style.justifyContent = "flex-start";
}

async function handleCreateMember(e) {
  e.preventDefault();

  const rollNumber = Number(document.getElementById("newRollNumber").value);
  const fullName = document.getElementById("newMemberName").value.trim();
  const age = Number(document.getElementById("newMemberAge").value);
  const whatsapp = document.getElementById("newMemberWhatsapp").value.trim();
  const planType = document.getElementById("newMemberPlan").value;
  const actualPrice = Math.max(0, Number(document.getElementById("newMemberActualPrice").value || 0));
  const amountPaid = Math.max(0, Number(document.getElementById("newMemberPaidNow").value || 0));
  const note = document.getElementById("newMemberNote").value.trim().slice(0, 200);

  if (!rollNumber || rollNumber < 1) {
    showToast("Please enter a valid positive roll number.", true);
    return;
  }

  const exists = membersData.some((m) => Number(m.roll_number) === rollNumber);
  if (exists) {
    showToast(`Roll #${rollNumber} is already assigned to another member.`, true);
    return;
  }

  const submitBtn = e.target.querySelector('button[type="submit"]');
  setButtonLoading(submitBtn, true, "Saving...");

  const pendingFee = Math.max(0, actualPrice - amountPaid);
  const startDate = toLocalDateStr(new Date());
  const days = PLAN_DAYS[planType] || 30;
  const endDate = addDaysToDateStr(startDate, days);

  const { data: created, error } = await supabaseClient
    .from("members")
    .insert([{
      gym_id: currentGym.id,
      roll_number: rollNumber,
      full_name: fullName,
      age,
      whatsapp,
      plan_type: planType,
      plan_start_date: startDate,
      plan_end_date: endDate,
      actual_price: actualPrice,
      amount_paid: amountPaid,
      pending_fee: pendingFee,
      current_streak: 0,
      note
    }])
    .select()
    .single();

  if (error) {
    setButtonLoading(submitBtn, false);
    showToast(error.message || "Could not add member.", true);
    return;
  }

  if (amountPaid > 0 && created) {
    await supabaseClient.from("fee_transactions").insert([{
      gym_id: currentGym.id,
      member_id: created.id,
      plan_type: planType,
      total_billed: actualPrice,
      amount_paid: amountPaid,
      remaining_pending: pendingFee,
      paid_on: startDate
    }]);
  }

  setButtonLoading(submitBtn, false);
  closeAddMemberModal();
  showToast(`Added Roll #${rollNumber} — ${fullName}`);
  await refreshAllDashboardData();
}

// =========================================================
// ALL DETAILS MODAL (PAY PENDING, ADD PENDING, PLAN RENEWAL, ATTENDANCE)
// =========================================================
function openMemberDetails(memberId) {
  const member = membersData.find((m) => m.id === memberId);
  if (!member) return;

  selectedDetailMemberId = member.id;
  selectedUpgradePlan = member.plan_type || "Monthly";

  document.getElementById("detailRollBadge").textContent = `Roll #${member.roll_number}`;
  document.getElementById("detailMemberName").textContent = member.full_name;

  const planInfo = getMemberPlanInfo(member);
  const isPresentToday = todayAttendanceSet.has(member.id);
  const streakVal = calculateEffectiveStreak(member, isPresentToday, currentGym, holidaySet);
  const currency = currentGym.currency || "PKR";
  const pending = Math.max(0, Number(member.pending_fee || 0));

  document.getElementById("detailSummaryGrid").innerHTML = `
    <div class="detail-cell">
      <div class="mini-stat-label">Phone / WhatsApp</div>
      <div class="mini-stat-val">${escapeHtml(member.whatsapp || "—")}</div>
    </div>
    <div class="detail-cell">
      <div class="mini-stat-label">Age</div>
      <div class="mini-stat-val">${member.age ? escapeHtml(member.age) : "—"}</div>
    </div>
    <div class="detail-cell">
      <div class="mini-stat-label">Plan & Status</div>
      <div class="mini-stat-val">${escapeHtml(planInfo.planType)} (${planInfo.isActive ? "Active" : "Inactive"})</div>
    </div>
    <div class="detail-cell">
      <div class="mini-stat-label">Current Streak</div>
      <div class="mini-stat-val">${streakVal} days</div>
    </div>
    <div class="detail-cell">
      <div class="mini-stat-label">Actual Price</div>
      <div class="mini-stat-val">${formatMoney(member.actual_price, currency)}</div>
    </div>
    <div class="detail-cell">
      <div class="mini-stat-label">Amount Paid</div>
      <div class="mini-stat-val">${formatMoney(member.amount_paid, currency)}</div>
    </div>
    <div class="detail-cell">
      <div class="mini-stat-label">Pending Fee</div>
      <div class="mini-stat-val" style="color:${pending > 0 ? "var(--danger)" : "var(--success)"};">
        ${pending > 0 ? formatMoney(pending, currency) : "Clear (0)"}
      </div>
    </div>
    <div class="detail-cell">
      <div class="mini-stat-label">Days Remaining</div>
      <div class="mini-stat-val">${Math.max(0, planInfo.daysLeft)} days</div>
    </div>
  `;

  document.getElementById("clearPendingStatusText").innerHTML =
    pending > 0
      ? `Current Pending Fee: <strong style="color:var(--danger);">${formatMoney(pending, currency)}</strong>`
      : `Current Pending Fee: <strong style="color:var(--success);">Clear (0)</strong> — No pending fee to clear.`;

  document.getElementById("clearPendingAmountInput").value = "";
  document.getElementById("addPendingOnlyInput").value = "";

  const noteInput = document.getElementById("detailNoteTextarea");
  noteInput.value = member.note || "";
  updateNoteCounter();

  selectUpgradePlan(selectedUpgradePlan);
  document.getElementById("detailsModal").classList.add("open");
}

function closeDetailsModal() {
  selectedDetailMemberId = null;
  document.getElementById("detailsModal").classList.remove("open");
}

function fillFullPendingAmount() {
  const member = membersData.find((m) => m.id === selectedDetailMemberId);
  if (!member) return;
  const pending = Math.max(0, Number(member.pending_fee || 0));
  document.getElementById("clearPendingAmountInput").value = pending;
  if (pending > 0) {
    showToast("Full pending amount filled. Click 'Apply Pending Payment' to clear it.");
  }
}

async function handleApplyClearPending() {
  const member = membersData.find((m) => m.id === selectedDetailMemberId);
  if (!member) return;

  const currentPending = Math.max(0, Number(member.pending_fee || 0));
  const payAmount = Math.max(0, Number(document.getElementById("clearPendingAmountInput").value || 0));

  if (payAmount <= 0) {
    showToast("Enter the amount the member paid toward pending fee.", true);
    return;
  }

  if (currentPending <= 0) {
    showToast("This member already has zero pending fee.", true);
    return;
  }

  setButtonLoading("applyClearPendingBtn", true, "Applying...");

  const appliedAmount = Math.min(currentPending, payAmount);
  const newPending = Math.max(0, currentPending - payAmount);
  const updatedPaid = Math.max(0, Number(member.amount_paid || 0)) + appliedAmount;

  const { error } = await supabaseClient
    .from("members")
    .update({
      amount_paid: updatedPaid,
      pending_fee: newPending
    })
    .eq("id", member.id);

  if (error) {
    setButtonLoading("applyClearPendingBtn", false);
    showToast("Could not update pending fee.", true);
    return;
  }

  const todayStr = toLocalDateStr(new Date());
  await supabaseClient.from("fee_transactions").insert([{
    gym_id: currentGym.id,
    member_id: member.id,
    plan_type: member.plan_type || "Monthly",
    total_billed: currentPending,
    amount_paid: appliedAmount,
    remaining_pending: newPending,
    paid_on: todayStr
  }]);

  setButtonLoading("applyClearPendingBtn", false);

  const currency = currentGym.currency || "PKR";
  showToast(
    newPending > 0
      ? `Recorded ${formatMoney(appliedAmount, currency)} — Remaining Pending: ${formatMoney(newPending, currency)}`
      : `Cleared pending fee (${formatMoney(appliedAmount, currency)}) — Pending Fee is now Clear!`
  );

  await refreshAllDashboardData();
  openMemberDetails(member.id);
}

async function handleAddPendingOnly() {
  const member = membersData.find((m) => m.id === selectedDetailMemberId);
  if (!member) return;

  const extraAmount = Math.max(0, Number(document.getElementById("addPendingOnlyInput").value || 0));
  if (extraAmount <= 0) {
    showToast("Enter a positive amount to add to pending fee.", true);
    return;
  }

  setButtonLoading("addPendingOnlyBtn", true, "Adding...");

  const updatedPending = Math.max(0, Number(member.pending_fee || 0)) + extraAmount;
  const { error } = await supabaseClient
    .from("members")
    .update({ pending_fee: updatedPending })
    .eq("id", member.id);

  setButtonLoading("addPendingOnlyBtn", false);

  if (error) {
    showToast("Could not add pending fee.", true);
    return;
  }

  const currency = currentGym.currency || "PKR";
  showToast(`Added ${formatMoney(extraAmount, currency)} to pending fee (Plan unchanged)`);
  await refreshAllDashboardData();
  openMemberDetails(member.id);
}

// =========================================================
// LAST 30 DAYS ATTENDANCE POPUP (DAY-BY-DAY WITH WEEKDAYS)
// =========================================================
async function openAttendanceModal() {
  const member = membersData.find((m) => m.id === selectedDetailMemberId);
  if (!member) return;

  setButtonLoading("seeAttendanceBtn", true, "Loading...");

  const todayStr = toLocalDateStr(new Date());
  const thirtyDaysAgoStr = addDaysToDateStr(todayStr, -29);

  const { data, error } = await supabaseClient
    .from("attendance")
    .select("checkin_date")
    .eq("gym_id", currentGym.id)
    .eq("member_id", member.id)
    .gte("checkin_date", thirtyDaysAgoStr)
    .lte("checkin_date", todayStr);

  setButtonLoading("seeAttendanceBtn", false);

  if (error) {
    showToast("Could not load attendance history.", true);
    return;
  }

  const presentDatesSet = new Set((data || []).map((r) => String(r.checkin_date).slice(0, 10)));

  document.getElementById("attModalRollBadge").textContent = `Roll #${member.roll_number}`;
  document.getElementById("attModalTitle").textContent = `${member.full_name} — Last 30 Days Attendance`;

  const rows = [];
  let presentCount = 0;

  for (let offset = 0; offset < 30; offset++) {
    const dateStr = addDaysToDateStr(todayStr, -offset);
    const dayIdx = getDayOfWeekFromStr(dateStr);
    const dayName = DAY_NAMES[dayIdx];
    const isFriday = dayIdx === 5;
    const isPresent = presentDatesSet.has(dateStr);
    const isClosed = isGymClosedOnDate(dateStr, currentGym, holidaySet);

    if (isPresent) presentCount++;

    let badgeHtml = `<span class="badge badge-danger">Not Came</span>`;
    if (isPresent) {
      badgeHtml = `<span class="badge badge-success">Came ✓</span>`;
    } else if (isClosed) {
      badgeHtml = `<span class="badge">Closed / Off-Day</span>`;
    }

    rows.push(`
      <div class="alert-row" style="padding:10px 14px;">
        <div>
          <strong>${escapeHtml(dateStr)}</strong>
          <span class="badge" style="margin-left:8px;${isFriday ? "border-color:var(--accent);color:var(--accent);" : ""}">
            ${escapeHtml(dayName)}
          </span>
        </div>
        ${badgeHtml}
      </div>
    `);
  }

  document.getElementById("attFridayBanner").innerHTML = `
    <div><strong>Present Days (Last 30 Days):</strong> ${presentCount} / 30 days</div>
  `;

  document.getElementById("attLast30List").innerHTML = rows.join("");
  document.getElementById("attendanceModal").classList.add("open");
}

function closeAttendanceModal() {
  document.getElementById("attendanceModal").classList.remove("open");
}

function selectUpgradePlan(planName) {
  selectedUpgradePlan = planName;
  document.querySelectorAll(".plan-select-btn").forEach((btn) => {
    const active = btn.dataset.plan === planName;
    btn.className = `btn btn-sm plan-select-btn ${active ? "btn-forest" : "btn-outline"}`;
  });

  const member = membersData.find((m) => m.id === selectedDetailMemberId);
  if (!member) return;

  const currency = currentGym.currency || "PKR";
  const calc = calculateRenewalKhata(member, selectedUpgradePlan, currentGym, 0);

  document.getElementById("khataMathBox").innerHTML = `
    <div><strong>Selected Plan:</strong> ${selectedUpgradePlan} (${calc.planDays} days) — <strong>${formatMoney(calc.planFee, currency)}</strong></div>
    <div><strong>Previous Pending Fee:</strong> ${formatMoney(calc.existingPending, currency)}</div>
    <div style="margin-top:6px;padding-top:6px;border-top:1px solid var(--border);color:var(--primary);">
      <strong>Total Payable Now:</strong> ${formatMoney(calc.totalPayable, currency)}
    </div>
  `;

  document.getElementById("khataPaidAmountInput").value = calc.totalPayable;
}

function setFullFeeReceived() {
  const member = membersData.find((m) => m.id === selectedDetailMemberId);
  if (!member) return;
  const calc = calculateRenewalKhata(member, selectedUpgradePlan, currentGym, 0);
  document.getElementById("khataPaidAmountInput").value = calc.totalPayable;
  showToast("Full fee amount filled. Click 'Save Plan Payment' to clear khata.");
}

async function handleSaveKhataPayment() {
  const member = membersData.find((m) => m.id === selectedDetailMemberId);
  if (!member) return;

  setButtonLoading("applyKhataPaymentBtn", true, "Saving...");

  const paidInputVal = Math.max(0, Number(document.getElementById("khataPaidAmountInput").value || 0));
  const calc = calculateRenewalKhata(member, selectedUpgradePlan, currentGym, paidInputVal);

  const todayStr = toLocalDateStr(new Date());
  const currentEnd = member.plan_end_date && diffDaysFromToday(member.plan_end_date) > 0
    ? String(member.plan_end_date).slice(0, 10)
    : todayStr;
  const newEndDate = addDaysToDateStr(currentEnd, calc.planDays);
  const updatedTotalPaid = Number(member.amount_paid || 0) + calc.paidNow;

  const { error } = await supabaseClient
    .from("members")
    .update({
      plan_type: selectedUpgradePlan,
      plan_start_date: todayStr,
      plan_end_date: newEndDate,
      actual_price: calc.planFee,
      amount_paid: updatedTotalPaid,
      pending_fee: calc.remainingPending
    })
    .eq("id", member.id);

  if (error) {
    setButtonLoading("applyKhataPaymentBtn", false);
    showToast("Could not update fee & plan.", true);
    return;
  }

  await supabaseClient.from("fee_transactions").insert([{
    gym_id: currentGym.id,
    member_id: member.id,
    plan_type: selectedUpgradePlan,
    total_billed: calc.totalPayable,
    amount_paid: calc.paidNow,
    remaining_pending: calc.remainingPending,
    paid_on: todayStr
  }]);

  setButtonLoading("applyKhataPaymentBtn", false);

  const currency = currentGym.currency || "PKR";
  showToast(
    calc.remainingPending > 0
      ? `Saved ${formatMoney(calc.paidNow, currency)}. Pending: ${formatMoney(calc.remainingPending, currency)}`
      : "Full fee received — Khata is clear!"
  );

  await refreshAllDashboardData();
  openMemberDetails(member.id);
}

function updateNoteCounter() {
  const txt = document.getElementById("detailNoteTextarea");
  document.getElementById("detailNoteCounter").textContent = `${txt.value.length} / 200`;
}

async function handleSaveMemberNote() {
  const member = membersData.find((m) => m.id === selectedDetailMemberId);
  if (!member) return;

  setButtonLoading("saveMemberNoteBtn", true, "Saving...");

  const note = document.getElementById("detailNoteTextarea").value.trim().slice(0, 200);
  const { error } = await supabaseClient
    .from("members")
    .update({ note })
    .eq("id", member.id);

  setButtonLoading("saveMemberNoteBtn", false);

  if (error) {
    showToast("Failed to save note.", true);
    return;
  }

  member.note = note;
  showToast("Member note saved.");
}

async function handleRemoveMember() {
  const member = membersData.find((m) => m.id === selectedDetailMemberId);
  if (!member) return;

  const confirmed = window.confirm(
    `Remove Roll #${member.roll_number} (${member.full_name})? Other members will keep their roll numbers, and Roll #${member.roll_number} can be assigned to a new member later.`
  );
  if (!confirmed) return;

  setButtonLoading("removeMemberBtn", true, "Removing...");

  const { error } = await supabaseClient
    .from("members")
    .delete()
    .eq("id", member.id);

  setButtonLoading("removeMemberBtn", false);

  if (error) {
    showToast("Could not remove member.", true);
    return;
  }

  closeDetailsModal();
  showToast(`Removed Roll #${member.roll_number} (${member.full_name})`);
  await refreshAllDashboardData();
}

// =========================================================
// 2. STREAK LEADERBOARD (GOLD #1, SILVER #2, BRONZE #3, NONE #4+)
// =========================================================
function getMedalBadgeHtml(rank) {
  const medals = {
    1: { cls: "gold", title: "1st Place Gold Medal" },
    2: { cls: "silver", title: "2nd Place Silver Medal" },
    3: { cls: "bronze", title: "3rd Place Bronze Medal" }
  };

  const info = medals[rank];
  if (!info) return "";

  return `
    <span class="streak-medal ${info.cls}" title="${info.title}" aria-label="${info.title}">
      <span class="streak-medal-ribbons">
        <span></span>
        <span></span>
      </span>
      <span class="streak-medal-coin"></span>
    </span>
  `;
}

function renderStreakLeaderboard() {
  const container = document.getElementById("streakLeaderboardList");
  if (isLoadingSectionData) {
    renderSectionLoadingState("streakLeaderboardList", "Loading streak leaderboard...");
    return;
  }

  const ranked = membersData
    .map((m) => {
      const isPresentToday = todayAttendanceSet.has(m.id);
      const streak = calculateEffectiveStreak(m, isPresentToday, currentGym, holidaySet);
      return { ...m, liveStreak: streak };
    })
    .sort((a, b) => b.liveStreak - a.liveStreak || a.roll_number - b.roll_number);

  if (ranked.length === 0) {
    container.innerHTML = `<div class="panel-card"><p style="margin:0;">No members yet.</p></div>`;
    return;
  }

  container.innerHTML = ranked
    .map((m, idx) => {
      const rank = idx + 1;
      const medalHtml = rank <= 3 ? getMedalBadgeHtml(rank) : "";

      return `
        <div class="leader-row">
          <div class="leader-left">
            <div class="rank-num">#${rank}</div>
            <div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <strong style="font-family:var(--font-headline);font-size:17px;color:var(--text-main);">
                  ${escapeHtml(m.full_name)}
                </strong>
                <span class="roll-tag" style="margin:0;">Roll #${escapeHtml(m.roll_number)}</span>
                ${medalHtml}
              </div>
              <div style="font-size:13px;color:var(--text-muted);margin-top:2px;">
                ${m.liveStreak} days streak
              </div>
            </div>
          </div>
          <button type="button" class="btn btn-outline btn-sm" onclick="openMemberDetails('${m.id}')">
            All Details
          </button>
        </div>
      `;
    })
    .join("");
}

// =========================================================
// 3. NOT COME FOR 3 DAYS STRAIGHT + WHATSAPP REMINDER
// =========================================================
function getAbsentThreePlusDaysMembers() {
  return membersData.filter((m) => {
    const isPresentToday = todayAttendanceSet.has(m.id);
    const missedOpenDays = getMissedOpenDaysCount(m, isPresentToday, currentGym, holidaySet);
    return missedOpenDays >= 3;
  });
}

function renderAbsentThreeDaysSection() {
  const container = document.getElementById("absent3List");
  if (isLoadingSectionData) {
    renderSectionLoadingState("absent3List", "Checking 3+ day absentees...");
    return;
  }

  const list = getAbsentThreePlusDaysMembers();

  if (list.length === 0) {
    container.innerHTML = `
      <div class="panel-card">
        <p style="margin:0;">No members have missed 3 or more open gym days.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = list
    .map((m) => {
      const isPresentToday = todayAttendanceSet.has(m.id);
      const missedDays = getMissedOpenDaysCount(m, isPresentToday, currentGym, holidaySet);
      const msg = encodeURIComponent(
        `Assalam-o-Alaikum ${m.full_name} (Roll #${m.roll_number}), we missed you at ${currentGym.gym_name}! It's been ${missedDays} gym days since your last visit — see you back soon to rebuild your streak.`
      );
      const phone = cleanWhatsAppNumber(m.whatsapp);
      const waLink = phone ? `https://wa.me/${phone}?text=${msg}` : "#";

      return `
        <div class="alert-row">
          <div>
            <span class="roll-tag">Roll #${escapeHtml(m.roll_number)}</span>
            <strong style="font-size:16px;margin-left:6px;">${escapeHtml(m.full_name)}</strong>
            <div style="font-size:13px;color:var(--text-muted);margin-top:3px;">
              Missed ${missedDays} open gym days • WhatsApp: ${escapeHtml(m.whatsapp || "—")}
            </div>
          </div>
          <a
            href="${waLink}"
            target="_blank"
            rel="noopener"
            class="btn btn-primary btn-sm"
            ${!phone ? 'onclick="showToast(\'No valid WhatsApp number\', true); return false;"' : ""}
          >
            WhatsApp Reminder
          </a>
        </div>
      `;
    })
    .join("");
}

// =========================================================
// 4. MEMBERSHIP ENDING TOMORROW + WHATSAPP REMINDER
// =========================================================
function getEndingTomorrowMembers() {
  return membersData.filter((m) => getMemberPlanInfo(m).endingTomorrow);
}

function renderEndingTomorrowSection() {
  const container = document.getElementById("endingTomorrowList");
  if (isLoadingSectionData) {
    renderSectionLoadingState("endingTomorrowList", "Checking memberships ending tomorrow...");
    return;
  }

  const list = getEndingTomorrowMembers();
  const currency = currentGym.currency || "PKR";

  if (list.length === 0) {
    container.innerHTML = `
      <div class="panel-card">
        <p style="margin:0;">No memberships are ending tomorrow.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = list
    .map((m) => {
      const msg = encodeURIComponent(
        `Assalam-o-Alaikum ${m.full_name} (Roll #${m.roll_number}), friendly reminder from ${currentGym.gym_name}: your ${m.plan_type} membership is ending tomorrow. Please renew on time to keep your workout streak going!`
      );
      const phone = cleanWhatsAppNumber(m.whatsapp);
      const waLink = phone ? `https://wa.me/${phone}?text=${msg}` : "#";

      return `
        <div class="alert-row">
          <div>
            <span class="roll-tag">Roll #${escapeHtml(m.roll_number)}</span>
            <strong style="font-size:16px;margin-left:6px;">${escapeHtml(m.full_name)}</strong>
            <div style="font-size:13px;color:var(--text-muted);margin-top:3px;">
              Plan: ${escapeHtml(m.plan_type)} • Ending Tomorrow • Pending: ${formatMoney(m.pending_fee, currency)}
            </div>
          </div>
          <a
            href="${waLink}"
            target="_blank"
            rel="noopener"
            class="btn btn-primary btn-sm"
            ${!phone ? 'onclick="showToast(\'No valid WhatsApp number\', true); return false;"' : ""}
          >
            WhatsApp Reminder
          </a>
        </div>
      `;
    })
    .join("");
}

// =========================================================
// 5. SETTINGS & GYM CLOSED DAYS (STREAK SAFE)
// =========================================================
function populateSettingsForm() {
  document.getElementById("setGymName").value = currentGym.gym_name || "";
  document.getElementById("setLocation").value = currentGym.location || "";
  document.getElementById("setTiming").value = currentGym.timing || "";
  document.getElementById("setOpenDays").value = currentGym.open_days || "";
  document.getElementById("setWeeklyOffDay").value = String(
    currentGym.weekly_off_day !== undefined && currentGym.weekly_off_day !== null
      ? currentGym.weekly_off_day
      : 0
  );
  document.getElementById("setCurrency").value = currentGym.currency || "PKR";
  document.getElementById("setWeeklyFee").value = currentGym.weekly_fee ?? 1000;
  document.getElementById("setMonthlyFee").value = currentGym.monthly_fee ?? 3000;
  document.getElementById("setYearlyFee").value = currentGym.yearly_fee ?? 30000;
  document.getElementById("closedDateInput").value = toLocalDateStr(new Date());
}

async function handleSaveSettings(e) {
  e.preventDefault();
  const submitBtn = e.target.querySelector('button[type="submit"]');
  setButtonLoading(submitBtn, true, "Saving...");

  const payload = {
    gym_name: document.getElementById("setGymName").value.trim(),
    location: document.getElementById("setLocation").value.trim(),
    timing: document.getElementById("setTiming").value.trim(),
    open_days: document.getElementById("setOpenDays").value.trim(),
    weekly_off_day: Number(document.getElementById("setWeeklyOffDay").value),
    currency: document.getElementById("setCurrency").value,
    weekly_fee: Math.max(0, Number(document.getElementById("setWeeklyFee").value || 0)),
    monthly_fee: Math.max(0, Number(document.getElementById("setMonthlyFee").value || 0)),
    yearly_fee: Math.max(0, Number(document.getElementById("setYearlyFee").value || 0))
  };

  const { data: updated, error } = await supabaseClient
    .from("gyms")
    .update(payload)
    .eq("id", currentGym.id)
    .select()
    .single();

  setButtonLoading(submitBtn, false);

  if (error) {
    showToast("Failed to save settings.", true);
    return;
  }

  currentGym = updated;
  renderGymHeaderInfo();
  showToast("Gym settings updated.");
  await refreshAllDashboardData();
}

async function markDateAsClosed(dateStr, reason = "Gym Closed", triggerBtn = null) {
  setButtonLoading(triggerBtn, true, "Saving...");

  const { error } = await supabaseClient
    .from("gym_holidays")
    .upsert(
      [{
        gym_id: currentGym.id,
        closed_date: dateStr,
        reason: reason.trim() || "Gym Closed"
      }],
      { onConflict: "gym_id,closed_date" }
    );

  setButtonLoading(triggerBtn, false);

  if (error) {
    showToast("Could not save closed date.", true);
    return;
  }

  showToast(`Marked ${dateStr} as closed — streaks protected!`);
  await refreshAllDashboardData();
}

async function handleAddClosedDateForm(e) {
  e.preventDefault();
  const submitBtn = e.target.querySelector('button[type="submit"]');
  const dateVal = document.getElementById("closedDateInput").value;
  const reasonVal = document.getElementById("closedReasonInput").value;
  if (!dateVal) return;
  await markDateAsClosed(dateVal, reasonVal || "Gym Closed", submitBtn);
  document.getElementById("closedReasonInput").value = "";
}

async function deleteClosedDate(holidayId, btnEl) {
  setButtonLoading(btnEl, true, "Removing...");

  const { error } = await supabaseClient
    .from("gym_holidays")
    .delete()
    .eq("id", holidayId);

  setButtonLoading(btnEl, false);

  if (error) {
    showToast("Could not remove closed date.", true);
    return;
  }

  showToast("Closed date removed.");
  await refreshAllDashboardData();
}

function renderClosedDatesList() {
  const container = document.getElementById("closedDatesList");
  if (isLoadingSectionData) {
    renderSectionLoadingState("closedDatesList", "Loading closed dates...");
    return;
  }

  if (!holidaysData.length) {
    container.innerHTML = `<p style="font-size:13px;margin:0;">No extra closed dates added yet.</p>`;
    return;
  }

  container.innerHTML = holidaysData
    .map(
      (h) => `
      <div class="alert-row" style="padding:10px 12px;">
        <div>
          <strong>${escapeHtml(h.closed_date)}</strong> — <span>${escapeHtml(h.reason || "Gym Closed")}</span>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" onclick="deleteClosedDate('${h.id}', this)">
          Remove
        </button>
      </div>
    `
    )
    .join("");
}

// =========================================================
// SIDEBAR, MODALS & EVENT BINDINGS
// =========================================================
function bindDashboardEvents() {
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeSection = btn.dataset.section;
      document.getElementById("sidebar").classList.remove("mobile-open");
      renderCurrentSection();
    });
  });

  document.getElementById("toggleSidebarBtn").addEventListener("click", () => {
    const sidebar = document.getElementById("sidebar");
    if (window.innerWidth <= 860) {
      sidebar.classList.toggle("mobile-open");
    } else {
      sidebar.classList.toggle("collapsed");
    }
  });

  document.getElementById("memberSearchInput").addEventListener("input", (e) => {
    searchQuery = e.target.value;
    renderMembersSection();
  });

  document.getElementById("openAddMemberBtn").addEventListener("click", openAddMemberModal);
  document.getElementById("addMemberHeaderBtn").addEventListener("click", openAddMemberModal);
  document.getElementById("closeAddMemberModalBtn").addEventListener("click", closeAddMemberModal);
  document.getElementById("cancelAddMemberBtn").addEventListener("click", closeAddMemberModal);

  document.getElementById("newMemberPlan").addEventListener("change", (e) => {
    const fee = getPlanBaseFee(e.target.value, currentGym);
    document.getElementById("newMemberActualPrice").value = fee;
    document.getElementById("newMemberPaidNow").value = fee;
    updateNewMemberPendingPreview();
  });

  document.getElementById("newMemberActualPrice").addEventListener("input", updateNewMemberPendingPreview);
  document.getElementById("newMemberPaidNow").addEventListener("input", updateNewMemberPendingPreview);
  document.getElementById("addMemberForm").addEventListener("submit", handleCreateMember);

  document.getElementById("seeAttendanceBtn").addEventListener("click", openAttendanceModal);
  document.getElementById("closeAttendanceModalBtn").addEventListener("click", closeAttendanceModal);
  document.getElementById("doneAttendanceModalBtn").addEventListener("click", closeAttendanceModal);

  document.getElementById("closeDetailsModalBtn").addEventListener("click", closeDetailsModal);
  document.getElementById("doneDetailsModalBtn").addEventListener("click", closeDetailsModal);

  document.querySelectorAll(".plan-select-btn").forEach((btn) => {
    btn.addEventListener("click", () => selectUpgradePlan(btn.dataset.plan));
  });

  document.getElementById("fillFullPendingBtn").addEventListener("click", fillFullPendingAmount);
  document.getElementById("applyClearPendingBtn").addEventListener("click", handleApplyClearPending);
  document.getElementById("fullFeeReceivedBtn").addEventListener("click", setFullFeeReceived);
  document.getElementById("applyKhataPaymentBtn").addEventListener("click", handleSaveKhataPayment);
  document.getElementById("addPendingOnlyBtn").addEventListener("click", handleAddPendingOnly);
  document.getElementById("detailNoteTextarea").addEventListener("input", updateNoteCounter);
  document.getElementById("saveMemberNoteBtn").addEventListener("click", handleSaveMemberNote);
  document.getElementById("removeMemberBtn").addEventListener("click", handleRemoveMember);

  document.getElementById("gymSettingsForm").addEventListener("submit", handleSaveSettings);
  document.getElementById("addClosedDateForm").addEventListener("submit", handleAddClosedDateForm);

  document.getElementById("quickCloseTodayBtn").addEventListener("click", async (e) => {
    const todayStr = toLocalDateStr(new Date());
    await markDateAsClosed(todayStr, "Gym Closed Today", e.currentTarget);
  });

  document.getElementById("settingsCloseTodayBtn").addEventListener("click", async (e) => {
    const todayStr = toLocalDateStr(new Date());
    await markDateAsClosed(todayStr, "Gym Closed Today", e.currentTarget);
  });

  const handleLogoutAction = async (e) => {
    setButtonLoading(e.currentTarget, true, "Logging out...");
    if (supabaseClient) {
      await supabaseClient.auth.signOut();
    }
    window.location.href = "login.html";
  };

  document.getElementById("logoutBtn").addEventListener("click", handleLogoutAction);
  document.getElementById("lockedLogoutBtn")?.addEventListener("click", handleLogoutAction);

  let lastKnownDate = toLocalDateStr(new Date());
  setInterval(() => {
    if (!currentGym) return;
    const nowDateStr = toLocalDateStr(new Date());
    if (nowDateStr !== lastKnownDate) {
      lastKnownDate = nowDateStr;
      refreshAllDashboardData();
    }
  }, 30000);
}
