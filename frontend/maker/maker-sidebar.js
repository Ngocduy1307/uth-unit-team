import("../services/auth-guard.js?v=20261214c").then(({ requireRole }) => requireRole("maker"));

const sidebar = document.querySelector("#maker-sidebar");

if (sidebar) {
  const page = location.pathname.split("/").pop();
  const workflowPages = [
    "customer-cases.html",
    "document-upload.html",
    "document-review.html",
    "income-analysis.html",
    "expenses-liabilities.html",
    "affordability-analysis.html",
    "review-submit.html",
  ];

  // Tinh gọn menu: chỉ đi theo luồng chính từ Customer Cases
  const links = [
    ["dashboard.html", "Dashboard", "house"],
    ["customer-cases.html", "Customer Cases", "folder"],
    ["create-case.html", "Create Cases", "square-plus", "createCaseBtn"],
    ["document-upload.html", "Document Upload", "upload"],
    ["document-review.html", "Document Review", "clipboard-check"],
    ["income-analysis.html", "Income Analysis", "chart-no-axes-combined"],
    ["expenses-liabilities.html", "Expenses & Liabilities", "wallet"],
    ["affordability-analysis.html", "Affordability Analysis", "calculator"],
    ["review-submit.html", "Review & Submit", "file-check"],
  ];

  const brand = document.createElement("div");
  brand.className = "maker-brand";

  const logo = document.createElement("img");
  logo.src = "../assets/logo.svg";
  logo.alt = "";
  logo.addEventListener("error", () => logo.remove(), { once: true });
  brand.append(logo, "FinSight AI");

  const nav = document.createElement("nav");
  nav.setAttribute("aria-label", "Maker navigation");

  for (const [href, label, iconName, id] of links) {
    const link = document.createElement("a");
    link.href = "./" + href;
    if (id) link.id = id;

    const isActive =
      page === href ||
      (href === "customer-cases.html" && workflowPages.includes(page));
    if (isActive) link.setAttribute("aria-current", "page");

    const icon = document.createElement("i");
    icon.dataset.lucide = iconName;
    icon.setAttribute("aria-hidden", "true");

    link.append(icon, label);
    nav.append(link);
  }

  sidebar.replaceChildren(brand, nav);
  window.lucide?.createIcons();
}

import("../services/logout-menu.js");