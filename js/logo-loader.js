// =========================================================
// DEMHAFIT SHARED LOGO LOADER (NAV BRAND + FAVICON + MANIFEST)
// =========================================================

(function () {
  const LOGO_PATH = "images/logo.png";

  function ensureHeadLinks() {
    if (!document.querySelector('link[rel="icon"]')) {
      const iconLink = document.createElement("link");
      iconLink.rel = "icon";
      iconLink.type = "image/png";
      iconLink.href = LOGO_PATH;
      document.head.appendChild(iconLink);
    }

    if (!document.querySelector('link[rel="manifest"]')) {
      const manifestLink = document.createElement("link");
      manifestLink.rel = "manifest";
      manifestLink.href = "manifest.json";
      document.head.appendChild(manifestLink);
    }
  }

  function injectBrandLogo() {
    // Remove any old floating bottom-left logo if present
    document.querySelectorAll(".demhafit-auto-logo").forEach((el) => el.remove());

    const brandTargets = document.querySelectorAll(
      ".site-brand, .admin-brand, #sidebarGymName, .brand-logo, .navbar-brand"
    );

    brandTargets.forEach((brandEl) => {
      if (brandEl.querySelector(".demhafit-nav-logo")) return;

      const img = document.createElement("img");
      img.src = LOGO_PATH;
      img.alt = "DemhaFit Logo";
      img.className = "demhafit-nav-logo";
      img.width = 28;
      img.height = 28;

      brandEl.prepend(img);
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    ensureHeadLinks();
    injectBrandLogo();
  });
})();
