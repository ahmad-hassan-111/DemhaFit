// =========================================================
// DEMHAFIT AUTHENTICATION & GYM ONBOARDING CONTROLLER
// =========================================================

document.addEventListener("DOMContentLoaded", async () => {
  bindAuthEvents();

  if (!supabaseClient) {
    setAuthAlert(
      "authMessageBox",
      "Add your valid Supabase Project URL and Anon Key in js/config.js first.",
      "error"
    );
    return;
  }

  const params = new URLSearchParams(window.location.search);
  if (params.get("mode") === "signup") {
    switchAuthTab("signup");
  }

  await checkExistingSession();
});

function formatAuthError(err) {
  const msg = err?.message || "Something went wrong.";
  if (msg.toLowerCase().includes("fetch") || msg.toLowerCase().includes("network")) {
    return "Cannot reach Supabase server. Check your internet connection, DNS/VPN, and Supabase Project URL.";
  }
  return msg;
}

async function checkExistingSession() {
  if (!supabaseClient) return;
  try {
    const { data } = await supabaseClient.auth.getSession();
    if (!data?.session) return;

    const { data: gym } = await supabaseClient
      .from("gyms")
      .select("id")
      .eq("owner_id", data.session.user.id)
      .maybeSingle();

    if (gym) {
      window.location.href = "dashboard.html";
    } else {
      showGymSetupStep();
    }
  } catch (err) {
    setAuthAlert("authMessageBox", formatAuthError(err), "error");
  }
}

function switchAuthTab(tab) {
  const isLogin = tab === "login";
  document.getElementById("tabLoginBtn").classList.toggle("active", isLogin);
  document.getElementById("tabSignupBtn").classList.toggle("active", !isLogin);
  document.getElementById("loginForm").style.display = isLogin ? "block" : "none";
  document.getElementById("signupForm").style.display = isLogin ? "none" : "block";
  clearAuthAlert("authMessageBox");
}

function showGymSetupStep() {
  document.getElementById("authCard").style.display = "none";
  document.getElementById("setupCard").style.display = "block";
}

function setAuthAlert(boxId, msg, type = "info") {
  const el = document.getElementById(boxId);
  el.textContent = msg;
  el.className = `auth-alert show ${type === "error" ? "error" : type === "success" ? "success" : ""}`;
}

function clearAuthAlert(boxId) {
  const el = document.getElementById(boxId);
  el.textContent = "";
  el.className = "auth-alert";
}

function bindAuthEvents() {
  document.getElementById("tabLoginBtn").addEventListener("click", () => switchAuthTab("login"));
  document.getElementById("tabSignupBtn").addEventListener("click", () => switchAuthTab("signup"));

  document.getElementById("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    clearAuthAlert("authMessageBox");

    if (!supabaseClient) {
      setAuthAlert("authMessageBox", "Supabase is not configured in js/config.js.", "error");
      return;
    }

    const btn = document.getElementById("loginSubmitBtn");
    btn.disabled = true;
    btn.textContent = "Signing in...";

    const email = document.getElementById("loginEmail").value.trim();
    const password = document.getElementById("loginPassword").value;

    const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });

    btn.disabled = false;
    btn.textContent = "Open Gym Dashboard";

    if (error) {
      setAuthAlert("authMessageBox", formatAuthError(error), "error");
      return;
    }

    const { data: gym } = await supabaseClient
      .from("gyms")
      .select("id")
      .eq("owner_id", data.user.id)
      .maybeSingle();

    if (gym) {
      window.location.href = "dashboard.html";
    } else {
      showGymSetupStep();
    }
  });

  document.getElementById("signupForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    clearAuthAlert("authMessageBox");

    const agreementCheckbox = document.getElementById("legalAgreementCheckbox");
    if (!agreementCheckbox || !agreementCheckbox.checked) {
      setAuthAlert(
        "authMessageBox",
        "Please check the box to confirm that you have read and agree to the Privacy Policy and Terms of Service before creating your account.",
        "error"
      );
      agreementCheckbox?.focus();
      return;
    }

    if (!supabaseClient) {
      setAuthAlert("authMessageBox", "Supabase is not configured in js/config.js.", "error");
      return;
    }

    const email = document.getElementById("signupEmail").value.trim();
    const password = document.getElementById("signupPassword").value;

    if (!email || password.length < 6) {
      setAuthAlert(
        "authMessageBox",
        "Please enter a valid email address and a password of at least 6 characters.",
        "error"
      );
      return;
    }

    const btn = document.getElementById("signupSubmitBtn");
    btn.disabled = true;
    btn.textContent = "Creating account...";

    const { data, error } = await supabaseClient.auth.signUp({ email, password });

    btn.disabled = false;
    btn.textContent = "Continue to Gym Setup →";

    if (error) {
      setAuthAlert("authMessageBox", formatAuthError(error), "error");
      return;
    }

    if (data.session) {
      showGymSetupStep();
    } else {
      setAuthAlert(
        "authMessageBox",
        "Account created! Check your email to confirm, then log in.",
        "success"
      );
    }
  });

  document.getElementById("gymSetupForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    clearAuthAlert("setupMessageBox");

    if (!supabaseClient) {
      setAuthAlert("setupMessageBox", "Supabase is not configured in js/config.js.", "error");
      return;
    }

    const { data: sessionData } = await supabaseClient.auth.getSession();
    if (!sessionData?.session) {
      setAuthAlert("setupMessageBox", "Session expired. Please log in again.", "error");
      return;
    }

    const btn = document.getElementById("setupSubmitBtn");
    btn.disabled = true;
    btn.textContent = "Setting up your gym...";

    const payload = {
      owner_id: sessionData.session.user.id,
      gym_name: document.getElementById("setupGymName").value.trim(),
      owner_phone: document.getElementById("setupOwnerPhone").value.trim(),
      location: document.getElementById("setupLocation").value.trim(),
      timing: document.getElementById("setupTiming").value.trim() || "6:00 AM - 11:00 PM",
      open_days: document.getElementById("setupOpenDays").value.trim() || "Mon - Sat",
      weekly_off_day: Number(document.getElementById("setupWeeklyOffDay").value),
      currency: document.getElementById("setupCurrency").value,
      weekly_fee: Math.max(0, Number(document.getElementById("setupWeeklyFee").value || 0)),
      monthly_fee: Math.max(0, Number(document.getElementById("setupMonthlyFee").value || 0)),
      yearly_fee: Math.max(0, Number(document.getElementById("setupYearlyFee").value || 0))
    };

    const { error } = await supabaseClient.from("gyms").insert([payload]);

    btn.disabled = false;
    btn.textContent = "Launch My Gym Dashboard →";

    if (error) {
      setAuthAlert("setupMessageBox", formatAuthError(error), "error");
      return;
    }

    window.location.href = "dashboard.html";
  });

  document.getElementById("setupLogoutBtn").addEventListener("click", async () => {
    if (supabaseClient) {
      await supabaseClient.auth.signOut();
    }
    window.location.reload();
  });
}