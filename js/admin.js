// =========================================================
// DEMHAFIT ADMIN CONTROLLER (GYM TIER BILLING + POPUP MODAL)
// =========================================================

const ADMIN_EMAIL = "ahmadhassannazeer222@gmail.com";
let messagesList = [];
let gymsList = [];
let activeModalGymId = null;
let modalExtraPendingTemp = 0;

document.addEventListener("DOMContentLoaded", async () => {
  bindAdminEvents();
  await checkAdminSession();
});

function isAdminUser(user) {
  if (!user || !user.email) return false;
  return user.email.trim().toLowerCase() === ADMIN_EMAIL.trim().toLowerCase();
}

function bindAdminEvents() {
  document.getElementById("adminLoginForm")?.addEventListener("submit", handleAdminLogin);
  document.getElementById("refreshAllBtn")?.addEventListener("click", loadAllAdminData);
  document.getElementById("adminLogoutBtn")?.addEventListener("click", async () => {
    if (supabaseClient) await supabaseClient.auth.signOut();
    showLoginScreen();
  });

  document.getElementById("tabGymsBtn")?.addEventListener("click", () => switchAdminTab("gyms"));
  document.getElementById("tabMessagesBtn")?.addEventListener("click", () => switchAdminTab("messages"));

  document.getElementById("gymModalOverlay")?.addEventListener("click", (e) => {
    if (e.target.id === "gymModalOverlay") closeGymModal();
  });
}

function switchAdminTab(tab) {
  const isGyms = tab === "gyms";
  document.getElementById("tabGymsBtn").classList.toggle("active", isGyms);
  document.getElementById("tabMessagesBtn").classList.toggle("active", !isGyms);
  document.getElementById("gymsSection").style.display = isGyms ? "block" : "none";
  document.getElementById("messagesSection").style.display = isGyms ? "none" : "block";
}

async function checkAdminSession() {
  if (!supabaseClient) {
    showToast("Supabase is not configured in js/config.js.", true);
    return;
  }

  const { data } = await supabaseClient.auth.getSession();
  const user = data?.session?.user;

  if (user && isAdminUser(user)) {
    showDashboardScreen(user.email);
    await loadAllAdminData();
  } else {
    if (user) await supabaseClient.auth.signOut();
    showLoginScreen();
  }
}

function showLoginScreen() {
  document.getElementById("adminAuthCard").style.display = "block";
  document.getElementById("adminInboxView").style.display = "none";
  document.getElementById("adminHeaderActions").style.display = "none";
}

function showDashboardScreen(emailText) {
  document.getElementById("adminAuthCard").style.display = "none";
  document.getElementById("adminInboxView").style.display = "block";
  document.getElementById("adminHeaderActions").style.display = "flex";
  document.getElementById("adminSessionInfo").textContent = `Signed in as ${emailText}`;
}

async function handleAdminLogin(e) {
  e.preventDefault();
  const btn = document.getElementById("adminLoginSubmitBtn");
  const email = document.getElementById("adminEmailInput").value.trim();
  const password = document.getElementById("adminPasswordInput").value;

  btn.disabled = true;
  btn.textContent = "Signing in...";

  const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });

  if (error || !data.user) {
    btn.disabled = false;
    btn.textContent = "Sign In";
    showToast(error?.message || "Invalid login credentials.", true);
    return;
  }

  if (!isAdminUser(data.user)) {
    await supabaseClient.auth.signOut();
    btn.disabled = false;
    btn.textContent = "Sign In";
    showToast("Access denied: this account is not authorized for admin.", true);
    return;
  }

  btn.disabled = false;
  btn.textContent = "Sign In";
  showDashboardScreen(data.user.email);
  await loadAllAdminData();
}

async function loadAllAdminData() {
  await Promise.all([loadGymsOverview(), loadContactMessages()]);
}

// ---------- TIER BILLING HELPERS ----------
// 0 - 300 members (active + inactive): Free / shows nothing for tier fee
// 301 - 800 members: 1,499 PKR / month
// 801+ members: 2,499 PKR / month

function getMemberTierInfo(totalMembersCount) {
  const count = Math.max(0, Number(totalMembersCount || 0));

  if (count <= 300) {
    return {
      tierLabel: "0–300 Free",
      showTierFee: false,
      tierFee: 0
    };
  }

  if (count <= 800) {
    return {
      tierLabel: "301–800 Tier",
      showTierFee: true,
      tierFee: 1499
    };
  }

  return {
    tierLabel: "801+ Tier",
    showTierFee: true,
    tierFee: 2499
  };
}

function getGymBillState(gym, overrides = {}) {
  const totalMembers = Math.max(0, Number(gym.total_members || 0));
  const tier = getMemberTierInfo(totalMembers);
  const lastMonthPending = Math.max(
    0,
    Number(overrides.lastMonthPending ?? gym.last_month_pending ?? 0)
  );
  const extraPending = Math.max(
    0,
    Number(overrides.extraPending ?? gym.extra_pending ?? 0)
  );
  const paidAmount = Math.max(
    0,
    Number(overrides.paidAmount ?? gym.paid_amount ?? 0)
  );

  const totalDue = tier.tierFee + lastMonthPending + extraPending;
  const pending = Math.max(0, totalDue - paidAmount);
  const isCleared = pending === 0;

  return {
    totalMembers,
    tierLabel: tier.tierLabel,
    showTierFee: tier.showTierFee,
    tierFee: tier.tierFee,
    lastMonthPending,
    extraPending,
    paidAmount,
    totalDue,
    pending,
    isCleared
  };
}

// ---------- GYMS & BILLING ----------

async function loadGymsOverview() {
  const container = document.getElementById("gymsContainer");
  container.innerHTML = `<div class="panel-card"><p style="margin:0;">Loading gyms...</p></div>`;

  const { data, error } = await supabaseClient.rpc("get_admin_gyms_overview");

  if (error) {
    container.innerHTML = `<div class="panel-card"><p style="margin:0;">Could not load gyms. Run the SQL in Supabase SQL Editor first.</p></div>`;
    showToast("Failed to load gyms.", true);
    return;
  }

  gymsList = (data || []).map((g) => {
    const currentActive = Number(g.current_active_members || 0);
    const inactiveCount = Number(g.inactive_members || 0);
    const totalMembers =
      g.total_members !== undefined && g.total_members !== null
        ? Number(g.total_members)
        : currentActive + inactiveCount;

    return {
      ...g,
      owner_phone: g.owner_phone || "",
      total_members: totalMembers,
      current_active_members: currentActive,
      billing_day_active_members: Number(g.billing_day_active_members || currentActive),
      inactive_members: inactiveCount,
      billing_day: Number(g.billing_day || 1),
      paid_amount: Math.max(0, Number(g.paid_amount ?? 0)),
      extra_pending: Math.max(0, Number(g.extra_pending ?? 0)),
      last_month_pending: Math.max(0, Number(g.last_month_pending ?? 0)),
      is_active: g.is_active !== false,
      billing_note: g.billing_note || ""
    };
  });

  renderGymCards();
}

function formatPkr(amount) {
  return `PKR ${Number(amount || 0).toLocaleString("en-PK")}`;
}

function renderGymCards() {
  const container = document.getElementById("gymsContainer");
  document.getElementById("totalGymsCount").textContent = String(gymsList.length);
  const totalMembersAllGyms = gymsList.reduce((sum, g) => sum + g.total_members, 0);
  document.getElementById("totalBillableActive").textContent = `${totalMembersAllGyms} Members`;

  if (!gymsList.length) {
    container.innerHTML = `<div class="panel-card"><h3 style="margin-bottom:6px;">No gyms yet</h3><p style="margin:0;">Gyms will appear as separate cards here.</p></div>`;
    return;
  }

  container.innerHTML = gymsList
    .map((g) => {
      const bill = getGymBillState(g);
      const hasAnyFeeOrBalance =
        bill.showTierFee || bill.lastMonthPending > 0 || bill.pending > 0;

      let feePreviewHtml = "";
      if (hasAnyFeeOrBalance) {
        const lines = [];
        if (bill.showTierFee) {
          lines.push(`
            <div class="gym-fee-row">
              <span>Monthly Fee (${escapeHtml(bill.tierLabel)}):</span>
              <strong>${formatPkr(bill.tierFee)}</strong>
            </div>
          `);
        }
        if (bill.lastMonthPending > 0) {
          lines.push(`
            <div class="gym-fee-row">
              <span>Last Month Pending:</span>
              <strong>${formatPkr(bill.lastMonthPending)}</strong>
            </div>
          `);
        }
        lines.push(`
          <div class="gym-fee-row">
            <span>Status:</span>
            <strong>${bill.isCleared ? "Clear" : `Pending ${formatPkr(bill.pending)}`}</strong>
          </div>
        `);
        feePreviewHtml = `<div class="gym-fee-preview" style="margin-top:12px;">${lines.join("")}</div>`;
      }

      const statusBadgeHtml = !hasAnyFeeOrBalance
        ? `<span class="status-pill cleared">Free (≤300)</span>`
        : `<span class="status-pill ${bill.isCleared ? "cleared" : "pending"}">${bill.isCleared ? "Fee Clear" : "Fee Pending"}</span>`;

      return `
        <div class="gym-box-card ${g.is_active ? "" : "inactive-gym"}">
          <div>
            <div class="gym-box-header">
              <div>
                <h3 class="gym-box-title">${escapeHtml(g.gym_name || "Unnamed Gym")}</h3>
                <div class="gym-box-sub">${escapeHtml([g.location, g.owner_phone].filter(Boolean).join(" • ") || g.owner_email || "DemhaFit Gym")}</div>
              </div>
              <div class="pill-row">
                <span class="status-pill ${g.is_active ? "cleared" : "inactive"}">${g.is_active ? "Active Gym" : "Inactive"}</span>
                ${statusBadgeHtml}
              </div>
            </div>

            <div class="gym-counts-line" style="margin-top:14px;">
              <div class="gym-count-box">
                <div class="gym-count-label">Total Members</div>
                <div class="gym-count-val">${bill.totalMembers}</div>
              </div>
              <div class="gym-count-box">
                <div class="gym-count-label">Active Members</div>
                <div class="gym-count-val">${g.current_active_members}</div>
              </div>
            </div>

            ${feePreviewHtml}
          </div>

          <button type="button" class="btn btn-outline btn-sm" style="width:100%;" onclick="openGymModal('${g.owner_id}')">
            All Details &amp; Fee
          </button>
        </div>
      `;
    })
    .join("");
}

// ---------- POPUP MODAL LOGIC ----------

function openGymModal(ownerId) {
  const gym = gymsList.find((g) => g.owner_id === ownerId);
  if (!gym) return;

  activeModalGymId = ownerId;
  modalExtraPendingTemp = gym.extra_pending;

  document.getElementById("modalGymName").textContent = gym.gym_name || "Unnamed Gym";
  document.getElementById("modalGymMeta").textContent =
    [gym.owner_phone ? `Phone: ${gym.owner_phone}` : "", gym.owner_email, gym.location].filter(Boolean).join(" • ") || "DemhaFit Gym";
  document.getElementById("modalBillingDayActive").textContent = String(gym.total_members);
  document.getElementById("modalCurrentActive").textContent = String(gym.current_active_members);

  document.getElementById("modalBillingDay").value = gym.billing_day;
  document.getElementById("modalGymStatus").value = gym.is_active ? "true" : "false";
  document.getElementById("modalLastMonthPendingInput").value = gym.last_month_pending;
  document.getElementById("modalPaidInput").value = gym.paid_amount;
  document.getElementById("modalExtraAddInput").value = "";
  document.getElementById("modalMinusPendingInput").value = "";
  document.getElementById("modalNoteInput").value = gym.billing_note || "";

  recalcModalSummary();
  const overlay = document.getElementById("gymModalOverlay");
  overlay.removeAttribute("aria-hidden");
  overlay.classList.add("open");
}

function closeGymModal() {
  if (document.activeElement && document.getElementById("gymModalOverlay")?.contains(document.activeElement)) {
    document.activeElement.blur();
  }
  activeModalGymId = null;
  const overlay = document.getElementById("gymModalOverlay");
  overlay.classList.remove("open");
  overlay.setAttribute("aria-hidden", "true");
}

function recalcModalSummary() {
  const gym = gymsList.find((g) => g.owner_id === activeModalGymId);
  if (!gym) return;

  const lastMonthPending = Math.max(
    0,
    Number(document.getElementById("modalLastMonthPendingInput").value || 0)
  );
  const paid = Math.max(0, Number(document.getElementById("modalPaidInput").value || 0));

  const bill = getGymBillState(gym, {
    lastMonthPending,
    extraPending: modalExtraPendingTemp,
    paidAmount: paid
  });

  document.getElementById("modalTierLabel").textContent = bill.tierLabel;
  document.getElementById("modalBaseBill").textContent = formatPkr(bill.tierFee);
  document.getElementById("modalLastMonthDisplay").textContent = formatPkr(bill.lastMonthPending);
  document.getElementById("modalExtraPending").textContent = formatPkr(bill.extraPending);
  document.getElementById("modalTotalDue").textContent = formatPkr(bill.totalDue);
  document.getElementById("modalPaidDisplay").textContent = formatPkr(bill.paidAmount);

  const pendingEl = document.getElementById("modalPendingDisplay");
  if (bill.isCleared) {
    pendingEl.textContent = "Clear";
    pendingEl.style.color = "var(--primary)";
  } else {
    pendingEl.textContent = formatPkr(bill.pending);
    pendingEl.style.color = "var(--accent)";
  }
}

function addExtraPendingFee() {
  const addVal = Math.max(0, Number(document.getElementById("modalExtraAddInput").value || 0));
  if (!addVal) return;
  modalExtraPendingTemp += addVal;
  document.getElementById("modalExtraAddInput").value = "";
  recalcModalSummary();
}

function minusPendingFee() {
  const gym = gymsList.find((g) => g.owner_id === activeModalGymId);
  if (!gym) return;

  const minusVal = Math.max(0, Number(document.getElementById("modalMinusPendingInput").value || 0));
  if (!minusVal) return;

  const lastMonthPending = Math.max(
    0,
    Number(document.getElementById("modalLastMonthPendingInput").value || 0)
  );
  const currentPaid = Math.max(0, Number(document.getElementById("modalPaidInput").value || 0));

  const bill = getGymBillState(gym, {
    lastMonthPending,
    extraPending: modalExtraPendingTemp,
    paidAmount: currentPaid
  });

  const applied = Math.min(minusVal, bill.pending);
  document.getElementById("modalPaidInput").value = currentPaid + applied;
  document.getElementById("modalMinusPendingInput").value = "";
  recalcModalSummary();
}

function clearModalPending() {
  const gym = gymsList.find((g) => g.owner_id === activeModalGymId);
  if (!gym) return;

  const lastMonthPending = Math.max(
    0,
    Number(document.getElementById("modalLastMonthPendingInput").value || 0)
  );
  const bill = getGymBillState(gym, {
    lastMonthPending,
    extraPending: modalExtraPendingTemp,
    paidAmount: 0
  });

  document.getElementById("modalPaidInput").value = bill.totalDue;
  document.getElementById("modalMinusPendingInput").value = "";
  recalcModalSummary();
}

async function saveGymModal() {
  const gym = gymsList.find((g) => g.owner_id === activeModalGymId);
  if (!gym) return;

  const btn = document.getElementById("modalSaveBtn");
  const billingDay = Math.min(28, Math.max(1, parseInt(document.getElementById("modalBillingDay").value || "1", 10)));
  const isActive = document.getElementById("modalGymStatus").value === "true";
  const lastMonthPending = Math.max(
    0,
    Number(document.getElementById("modalLastMonthPendingInput").value || 0)
  );
  const paid = Math.max(0, Number(document.getElementById("modalPaidInput").value || 0));
  const note = document.getElementById("modalNoteInput").value.trim();

  btn.disabled = true;
  btn.textContent = "Saving...";

  const { error } = await supabaseClient
    .from("gym_billing_records")
    .upsert(
      {
        owner_id: gym.owner_id,
        gym_name: gym.gym_name || "Unnamed Gym",
        billing_day: billingDay,
        is_active: isActive,
        last_month_pending: lastMonthPending,
        paid_amount: paid,
        extra_pending: modalExtraPendingTemp,
        billing_note: note,
        updated_at: new Date().toISOString()
      },
      { onConflict: "owner_id" }
    );

  btn.disabled = false;
  btn.textContent = "Save Changes";

  if (error) {
    console.error("Save gym billing error:", error);
    showToast(error.message || "Could not save gym billing.", true);
    return;
  }

  showToast(`Saved changes for ${gym.gym_name}.`);
  closeGymModal();
  await loadGymsOverview();
}

// ---------- CONTACT MESSAGES ----------

async function loadContactMessages() {
  const container = document.getElementById("messagesContainer");
  container.innerHTML = `<div class="panel-card"><p style="margin:0;">Loading messages...</p></div>`;

  const { data, error } = await supabaseClient
    .from("contact_messages")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    container.innerHTML = `<div class="panel-card"><p style="margin:0;">Could not load messages.</p></div>`;
    showToast("Failed to load contact messages.", true);
    return;
  }

  messagesList = data || [];
  renderMessages();
}

function renderMessages() {
  const container = document.getElementById("messagesContainer");
  const countBadge = document.getElementById("messageCountBadge");
  const unreadCount = messagesList.filter((m) => !m.is_read).length;

  countBadge.textContent = `${messagesList.length} Messages • ${unreadCount} Unread`;

  if (!messagesList.length) {
    container.innerHTML = `<div class="panel-card"><h3 style="margin-bottom:6px;">No messages yet</h3><p style="margin:0;">Messages submitted from the landing page contact form will appear here.</p></div>`;
    return;
  }

  container.innerHTML = messagesList
    .map((m) => {
      const dateStr = m.created_at ? new Date(m.created_at).toLocaleString() : "";
      return `
        <div class="message-card ${m.is_read ? "" : "unread"}">
          <div class="message-top">
            <div class="flex items-center gap-8" style="flex-wrap:wrap;">
              <strong style="font-size:17px;color:var(--primary);">${escapeHtml(m.full_name)}</strong>
              <span class="badge ${m.is_read ? "" : "badge-danger"}">${m.is_read ? "Read" : "New"}</span>
            </div>
            <div class="message-actions">
              <button type="button" class="btn btn-outline btn-sm" onclick="toggleMessageRead('${m.id}', ${!m.is_read})">
                Mark as ${m.is_read ? "Unread" : "Read"}
              </button>
              <button type="button" class="btn btn-ghost btn-sm" onclick="deleteContactMessage('${m.id}')">Delete</button>
            </div>
          </div>
          <div class="message-meta">
            <span><strong>Email:</strong> ${escapeHtml(m.email)}</span>
            <span><strong>Phone / WhatsApp:</strong> ${escapeHtml(m.phone)}</span>
            <span><strong>Sent:</strong> ${escapeHtml(dateStr)}</span>
          </div>
          <p class="message-body">${escapeHtml(m.message)}</p>
        </div>
      `;
    })
    .join("");
}

async function toggleMessageRead(messageId, nextReadState) {
  const { error } = await supabaseClient
    .from("contact_messages")
    .update({ is_read: nextReadState })
    .eq("id", messageId);

  if (error) {
    showToast("Could not update message status.", true);
    return;
  }
  await loadContactMessages();
}

async function deleteContactMessage(messageId) {
  if (!window.confirm("Delete this message permanently?")) return;
  const { error } = await supabaseClient
    .from("contact_messages")
    .delete()
    .eq("id", messageId);

  if (error) {
    showToast("Could not delete message.", true);
    return;
  }
  showToast("Message deleted.");
  await loadContactMessages();
}