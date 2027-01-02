// =========================================================
// DEMHAFIT SUPABASE CONFIGURATION & SHARED HELPERS
// =========================================================
const SUPABASE_URL = "https://ltidtyavntlakbktbhie.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_5CMSNk3giFVe0BJmTrCLpg_MBHzRvje";

function isSupabaseConfigured() {
  return (
    typeof SUPABASE_URL === "string" &&
    SUPABASE_URL.startsWith("https://") &&
    SUPABASE_URL.endsWith(".supabase.co") &&
    !SUPABASE_URL.includes("YOUR_PROJECT_ID") &&
    typeof SUPABASE_ANON_KEY === "string" &&
    SUPABASE_ANON_KEY.length > 20 &&
    !SUPABASE_ANON_KEY.includes("YOUR_SUPABASE_ANON_KEY")
  );
}

const supabaseClient =
  window.supabase && isSupabaseConfigured()
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
    : null;

function showToast(message, isError = false) {
  let el = document.getElementById("demhaToast");
  if (!el) {
    el = document.createElement("div");
    el.id = "demhaToast";
    el.className = "toast-banner";
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.className = isError ? "toast-banner error show" : "toast-banner show";
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => {
    el.classList.remove("show");
  }, 3200);
}

function toLocalDateStr(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDaysToDateStr(dateStr, days) {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + Number(days));
  return toLocalDateStr(dt);
}

function getDayOfWeekFromStr(dateStr) {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  return new Date(y, m - 1, d).getDay();
}

function diffDaysFromToday(endDateStr) {
  if (!endDateStr) return 0;
  const todayStr = toLocalDateStr(new Date());
  const [ty, tm, td] = todayStr.split("-").map(Number);
  const [ey, em, ed] = String(endDateStr).split("-").map(Number);
  const tUtc = Date.UTC(ty, tm - 1, td);
  const eUtc = Date.UTC(ey, em - 1, ed);
  return Math.round((eUtc - tUtc) / (1000 * 60 * 60 * 24));
}

function formatMoney(amount, currency = "PKR") {
  const num = Number(amount || 0);
  const formatted = num.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return `${currency} ${formatted}`;
}

function cleanWhatsAppNumber(rawPhone) {
  let digits = String(rawPhone || "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("03") && digits.length === 11) {
    digits = "92" + digits.slice(1);
  }
  return digits;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
