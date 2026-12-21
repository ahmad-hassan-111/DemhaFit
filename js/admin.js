// =========================================================
// DEMHAFIT ADMIN CONTROLLER (GYM CARDS + POPUP BILLING MODAL)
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

  gymsList = (data || []).map((g) => ({
    ...g,
    owner_phone: g.owner_phone || "",
    total_members: Number(g.total_members || 0),
    current_active_members: Number(g.current_active_members || 0),
    billing_day_active_members: Number(g.billing_day_active_members || 0),
    inactive_members: Number(g.inactive_members || 0),
    billing_day: Number(g.billing_day || 1),
    rate_per_active_member: Math.max(0, Number(g.rate_per_active_member ?? 60)),
    paid_amount: Math.max(0, Number(g.paid_amount ?? 0)),
    extra_pending: Math.max(0, Number(g.extra_pending ?? 0)),
    is_active: g.is_active !== false,
    billing_note: g.billing_note || ""
  }));

  renderGymCards();
}

function formatPkr(amount) {
  return `PKR ${Number(amount || 0).toLocaleString("en-PK")}`;
}

function getGymBillState(gym) {
  const baseBill = gym.billing_day_active_members * gym.rate_per_active_member;
  const totalDue = baseBill + gym.extra_pending;
  const pending = Math.max(0, totalDue - gym.paid_amount);
  const isCleared = pending === 0;
  return { baseBill, totalDue, pending, isCleared };
}

function renderGymCards() {
  const container = document.getElementById("gymsContainer");
  document.getElementById("totalGymsCount").textContent = String(gymsList.length);
  const billableSum = gymsList.reduce((sum, g) => sum + g.billing_day_active_members, 0);
  document.getElementById("totalBillableActive").textContent = `${billableSum} Active`;

  if (!gymsList.length) {
    container.innerHTML = `<div class="panel-card"><h3 style="margin-bottom:6px;">No gyms yet</h3><p style="margin:0;">Gyms will appear as separate cards here.</p></div>`;
    return;
  }

  container.innerHTML = gymsList
    .map((g) => {
      const { pending, isCleared } = getGymBillState(g);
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
                <span class="status-pill ${isCleared ? "cleared" : "pending"}">${isCleared ? "Fee Clear" : "Fee Pending"}</span>
              </div>
            </div>

            <div class="gym-counts-line" style="margin-top:14px;">
              <div class="gym-count-box">
                <div class="gym-count-label">Billing Day (${g.billing_day})</div>
                <div class="gym-count-val">${g.billing_day_active_members}</div>
              </div>
              <div class="gym-count-box">
                <div class="gym-count-label">Current Active</div>
                <div class="gym-count-val">${g.current_active_members}</div>
              </div>
            </div>

            <div class="gym-fee-preview" style="margin-top:12px;">
              <span>Rate: <strong>${g.rate_per_active_member} PKR</strong></span>
              <span>Pending: <strong>${formatPkr(pending)}</strong></span>
            </div>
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
  document.getElementById("modalBillingDateLabel").textContent = `Active on ${gym.last_billing_date || `Day ${gym.billing_day}`}`;
  document.getElementById("modalBillingDayActive").textContent = String(gym.billing_day_active_members);
  document.getElementById("modalCurrentActive").textContent = String(gym.current_active_members);

  document.getElementById("modalBillingDay").value = gym.billing_day;
  document.getElementById("modalGymStatus").value = gym.is_active ? "true" : "false";
  document.getElementById("modalRateInput").value = gym.rate_per_active_member;
  document.getElementById("modalPaidInput").value = gym.paid_amount;
  document.getElementById("modalExtraAddInput").value = "";
  document.getElementById("modalMinusPendingInput").value = "";
  document.getElementById("modalNoteInput").value = gym.billing_note || "";

  recalcModalSummary();
  document.getElementById("gymModalOverlay").classList.add("open");
}

function closeGymModal() {
  activeModalGymId = null;
  document.getElementById("gymModalOverlay").classList.remove("open");
}

function recalcModalSummary() {
  const gym = gymsList.find((g) => g.owner_id === activeModalGymId);
  if (!gym) return;

  const rate = Math.max(0, Number(document.getElementById("modalRateInput").value || 0));
  const paid = Math.max(0, Number(document.getElementById("modalPaidInput").value || 0));
  const baseBill = gym.billing_day_active_members * rate;
  const totalDue = baseBill + modalExtraPendingTemp;
  const pending = Math.max(0, totalDue - paid);

  document.getElementById("modalBaseBill").textContent = formatPkr(baseBill);
  document.getElementById("modalExtraPending").textContent = formatPkr(modalExtraPendingTemp);
  document.getElementById("modalTotalDue").textContent = formatPkr(totalDue);
  document.getElementById("modalPaidDisplay").textContent = formatPkr(paid);
  document.getElementById("modalPendingDisplay").textContent = formatPkr(pending);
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

  const rate = Math.max(0, Number(document.getElementById("modalRateInput").value || 0));
  const currentPaid = Math.max(0, Number(document.getElementById("modalPaidInput").value || 0));
  const totalDue = gym.billing_day_active_members * rate + modalExtraPendingTemp;
  const currentPending = Math.max(0, totalDue - currentPaid);

  const applied = Math.min(minusVal, currentPending);
  document.getElementById("modalPaidInput").value = currentPaid + applied;
  document.getElementById("modalMinusPendingInput").value = "";
  recalcModalSummary();
}

function clearModalPending() {
  const gym = gymsList.find((g) => g.owner_id === activeModalGymId);
  if (!gym) return;
  const rate = Math.max(0, Number(document.getElementById("modalRateInput").value || 0));
  const totalDue = gym.billing_day_active_members * rate + modalExtraPendingTemp;
  document.getElementById("modalPaidInput").value = totalDue;
  document.getElementById("modalMinusPendingInput").value = "";
  recalcModalSummary();
}

async function saveGymModal() {
  const gym = gymsList.find((g) => g.owner_id === activeModalGymId);
  if (!gym) return;

  const btn = document.getElementById("modalSaveBtn");
  const billingDay = Math.min(28, Math.max(1, parseInt(document.getElementById("modalBillingDay").value || "1", 10)));
  const isActive = document.getElementById("modalGymStatus").value === "true";
  const rate = Math.max(0, Number(document.getElementById("modalRateInput").value || 0));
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
        rate_per_active_member: rate,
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
    showToast("Could not save gym billing.", true);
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
