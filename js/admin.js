// =========================================================
// DEMHAFIT ADMIN MESSAGES CONTROLLER (ADMIN-ONLY)
// =========================================================

const ADMIN_EMAIL = "ahmadhassannazeer222@gmail.com";
let messagesList = [];

document.addEventListener("DOMContentLoaded", async () => {
  bindAdminEvents();
  await checkAdminSession();
});

function isAdminUser(user) {
  if (!user || !user.email) return false;
  return user.email.trim().toLowerCase() === ADMIN_EMAIL.trim().toLowerCase();
}

function bindAdminEvents() {
  const loginForm = document.getElementById("adminLoginForm");
  if (loginForm) {
    loginForm.addEventListener("submit", handleAdminLogin);
  }

  const refreshBtn = document.getElementById("refreshMessagesBtn");
  if (refreshBtn) {
    refreshBtn.addEventListener("click", loadContactMessages);
  }

  const logoutBtn = document.getElementById("adminLogoutBtn");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      if (supabaseClient) {
        await supabaseClient.auth.signOut();
      }
      showLoginScreen();
    });
  }
}

async function checkAdminSession() {
  if (!supabaseClient) {
    showToast("Supabase is not configured in js/config.js.", true);
    return;
  }

  const { data } = await supabaseClient.auth.getSession();
  const user = data?.session?.user;

  if (user && isAdminUser(user)) {
    showInboxScreen(user.email);
    await loadContactMessages();
  } else {
    if (user) {
      await supabaseClient.auth.signOut();
    }
    showLoginScreen();
  }
}

function showLoginScreen() {
  document.getElementById("adminAuthCard").style.display = "block";
  document.getElementById("adminInboxView").style.display = "none";
  document.getElementById("adminHeaderActions").style.display = "none";
}

function showInboxScreen(emailText) {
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

  const { data, error } = await supabaseClient.auth.signInWithPassword({
    email,
    password
  });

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
  showInboxScreen(data.user.email);
  await loadContactMessages();
}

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

  countBadge.textContent = `${messagesList.length} Total • ${unreadCount} Unread`;

  if (!messagesList.length) {
    container.innerHTML = `
      <div class="panel-card">
        <h3 style="margin-bottom:6px;">No messages yet</h3>
        <p style="margin:0;">Messages submitted from the landing page contact form will appear here.</p>
      </div>
    `;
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
              <span class="badge ${m.is_read ? "" : "badge-danger"}">
                ${m.is_read ? "Read" : "New"}
              </span>
            </div>
            <div class="message-actions">
              <button
                type="button"
                class="btn btn-outline btn-sm"
                onclick="toggleMessageRead('${m.id}', ${!m.is_read})"
              >
                Mark as ${m.is_read ? "Unread" : "Read"}
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                onclick="deleteContactMessage('${m.id}')"
              >
                Delete
              </button>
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
  const confirmed = window.confirm("Delete this message permanently?");
  if (!confirmed) return;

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
