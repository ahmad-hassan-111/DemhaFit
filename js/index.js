// =========================================================
// DEMHAFIT LANDING PAGE LOGIC
// =========================================================

document.addEventListener("DOMContentLoaded", async () => {
  // Mobile 3-line burger menu toggle
  const burgerBtn = document.getElementById("mobileMenuToggleBtn");
  const navLinks = document.getElementById("siteNavLinks");

  if (burgerBtn && navLinks) {
    burgerBtn.addEventListener("click", () => {
      const isOpen = navLinks.classList.toggle("mobile-open");
      burgerBtn.setAttribute("aria-expanded", String(isOpen));
    });

    navLinks.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => {
        navLinks.classList.remove("mobile-open");
        burgerBtn.setAttribute("aria-expanded", "false");
      });
    });
  }

  // Benefits: Desktop smooth column expand/compress; Mobile single-open green panel
  const benefitsStrip = document.getElementById("benefitsFlexStrip");
  const benefitPanels = Array.from(document.querySelectorAll(".benefit-panel"));
  const isMobileViewport = () => window.innerWidth <= 860;

  function applyDesktopGridTracks(activeIndex) {
    if (!benefitsStrip) return;
    const tracks = benefitPanels.map((_, idx) => (idx === activeIndex ? "2.4fr" : "1fr"));
    benefitsStrip.style.setProperty("--benefit-cols", tracks.join(" "));
  }

  function setDesktopActivePanel(targetPanel) {
    const activeIdx = benefitPanels.indexOf(targetPanel);
    applyDesktopGridTracks(activeIdx >= 0 ? activeIdx : 0);

    benefitPanels.forEach((panel) => {
      const active = panel === targetPanel;
      panel.classList.toggle("is-active", active);
      panel.setAttribute("aria-expanded", String(active));
    });
  }

  function setMobileOpenPanel(targetPanel) {
    benefitPanels.forEach((panel) => {
      const shouldOpen = panel === targetPanel && !panel.classList.contains("is-mobile-open");
      panel.classList.toggle("is-mobile-open", shouldOpen);
      panel.setAttribute("aria-expanded", String(shouldOpen));
    });
  }

  applyDesktopGridTracks(0);

  benefitPanels.forEach((panel) => {
    panel.addEventListener("mouseenter", () => {
      if (!isMobileViewport()) {
        setDesktopActivePanel(panel);
      }
    });

    panel.addEventListener("focusin", () => {
      if (!isMobileViewport()) {
        setDesktopActivePanel(panel);
      }
    });

    panel.addEventListener("click", () => {
      if (isMobileViewport()) {
        setMobileOpenPanel(panel);
      } else {
        setDesktopActivePanel(panel);
      }
    });
  });

  // FAQ accordion: only one item open at a time
  const faqItems = Array.from(document.querySelectorAll(".faq-item"));
  faqItems.forEach((item) => {
    const btn = item.querySelector(".faq-question");
    if (!btn) return;

    btn.addEventListener("click", () => {
      const willOpen = !item.classList.contains("open");
      faqItems.forEach((other) => {
        other.classList.remove("open");
        const otherBtn = other.querySelector(".faq-question");
        if (otherBtn) otherBtn.setAttribute("aria-expanded", "false");
      });

      if (willOpen) {
        item.classList.add("open");
        btn.setAttribute("aria-expanded", "true");
      }
    });
  });

  // Contact form submission -> saves to Supabase contact_messages
  const contactForm = document.getElementById("contactForm");
  if (contactForm) {
    contactForm.addEventListener("submit", async (e) => {
      e.preventDefault();

      const submitBtn = document.getElementById("contactSubmitBtn");
      const fullName = document.getElementById("contactName").value.trim();
      const email = document.getElementById("contactEmail").value.trim();
      const phone = document.getElementById("contactPhone").value.trim();
      const message = document.getElementById("contactMessage").value.trim();

      if (!fullName || !email || !phone || !message) {
        showToast("Please fill out all fields.", true);
        return;
      }

      if (!supabaseClient) {
        showToast("Database connection is not configured.", true);
        return;
      }

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "Sending...";
      }

      const { error } = await supabaseClient
        .from("contact_messages")
        .insert([{
          full_name: fullName,
          email,
          phone,
          message
        }]);

      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = "Send Message";
      }

      if (error) {
        showToast("Could not send message. Please try again.", true);
        return;
      }

      showToast("Message sent! We will get back to you soon.");
      contactForm.reset();
    });
  }

  // Switch Login -> Dashboard if owner is already signed in
  if (supabaseClient) {
    const { data } = await supabaseClient.auth.getSession();
    if (data && data.session) {
      const navBtn = document.getElementById("navAuthBtn");
      if (navBtn) {
        navBtn.textContent = "Dashboard";
        navBtn.href = "dashboard.html";
      }
    }
  }
});
