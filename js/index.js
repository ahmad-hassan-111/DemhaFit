// =========================================================
// DEMHAFIT LANDING PAGE CONTROLLER
// =========================================================

document.addEventListener("DOMContentLoaded", async () => {
  initFaqAccordion();
  initContactForm();
  await updateNavbarAuthButton();
});

async function updateNavbarAuthButton() {
  const btn = document.getElementById("navAuthBtn");
  if (!btn || !supabaseClient) return;

  try {
    const { data } = await supabaseClient.auth.getSession();
    if (data && data.session) {
      btn.textContent = "Dashboard";
      btn.href = "dashboard.html";
      btn.className = "btn btn-forest btn-sm";
    } else {
      btn.textContent = "Login";
      btn.href = "login.html";
      btn.className = "btn btn-primary btn-sm";
    }
  } catch (_) {
    btn.textContent = "Login";
    btn.href = "login.html";
  }
}

function initFaqAccordion() {
  document.querySelectorAll(".faq-question").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = btn.closest(".faq-item");
      const isOpen = item.classList.toggle("open");
      const icon = btn.querySelector("span:last-child");
      if (icon) icon.textContent = isOpen ? "−" : "+";
    });
  });
}

function initContactForm() {
  const form = document.getElementById("contactForm");
  if (!form) return;

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("contactName").value.trim();
    const phone = document.getElementById("contactPhone").value.trim();
    const msg = document.getElementById("contactMessage").value.trim();

    if (!name || !phone || !msg) {
      showToast("Please fill out all contact fields.", true);
      return;
    }

    showToast("Thanks! Your message has been noted.");
    form.reset();
  });
}