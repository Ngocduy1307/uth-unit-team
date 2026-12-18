
// ================= CHECKER SIDEBAR =================

function renderCheckerSidebar() {

    const sidebar = document.getElementById("checker-sidebar");

    if (!sidebar) return;

    const page = location.pathname.split("/").pop();

    // ================= MENU =================

    const links = [
        ["dashboard.html", "Dashboard", "house"],
        ["customer-cases.html", "Review Queue", "list-checks"],
        ["case-details.html", "Case Details", "file-text"],
        ["document-review.html", "Document Review", "clipboard-check"],
        ["financial-review.html", "Financial Review", "wallet"],
        ["affordability-analysis.html", "Affordability Analysis", "calculator"],
        ["review-decision.html", "Review & Decision", "file-check"],
        ["review-history.html", "Review History", "history"],
        ["reports-audit.html", "Reports & Audit", "clipboard-list"]
    ];

    const casePages = [
        "case-details.html",
        "document-review.html",
        "financial-review.html",
        "affordability-analysis.html",
        "review-decision.html"
    ];

    // ================= CASE CONTEXT =================

    function getSelectedCase() {

        const params = new URLSearchParams(location.search);

        const id = params.get("id");
        const version = params.get("version");

        if (id) {
            return { id, version };
        }

        try {
            return JSON.parse(
                sessionStorage.getItem("checkerSelectedCase")
            );
        } catch {
            return null;
        }
    }

    function getPageUrl(href) {

        const selectedCase = getSelectedCase();

        if (casePages.includes(href) && selectedCase?.id) {

            const params = new URLSearchParams({
                id: selectedCase.id
            });

            if (selectedCase.version != null) {
                params.set("version", selectedCase.version);
            }

            return `./${href}?${params.toString()}`;
        }

        // Allow navigation even when no case is selected.
        return `./${href}`;
    }

    // ================= BRAND =================

    const brand = document.createElement("div");

    brand.className = "checker-brand";

    const logo = document.createElement("img");

    logo.src = "../assets/logo.svg";
    logo.alt = "";

    logo.addEventListener("error", () => {
        logo.remove();
    }, { once: true });

    brand.append(logo, "FinSight AI");

    // ================= NAVIGATION =================

    const nav = document.createElement("nav");

    nav.setAttribute(
        "aria-label",
        "Checker navigation"
    );

    // ================= MENU ITEMS =================

    for (const [href, label, iconName] of links) {

        const link = document.createElement("a");

        link.href = getPageUrl(href);

        // Refresh case context before navigation.
        link.addEventListener("click", () => {
            link.href = getPageUrl(href);
        });

        // Highlight current page.
        if (page === href) {
            link.setAttribute("aria-current", "page");
        }

        const icon = document.createElement("i");

        icon.dataset.lucide = iconName;

        icon.setAttribute("aria-hidden", "true");

        link.append(icon, label);

        nav.append(link);
    }

    // ================= RENDER =================

    sidebar.replaceChildren(brand, nav);

    window.lucide?.createIcons();
}

// ================= INITIALIZE =================

if (document.readyState === "loading") {

    document.addEventListener(
        "DOMContentLoaded",
        renderCheckerSidebar
    );

} else {

    renderCheckerSidebar();
}

import("../services/logout-menu.js");
