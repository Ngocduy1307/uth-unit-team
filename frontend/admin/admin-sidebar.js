
// ================= ADMIN SIDEBAR =================

const sidebar = document.querySelector("#admin-sidebar");

if (sidebar) {

    const page = location.pathname.split("/").pop();

    // ================= MENU =================

    const links = [
        ["dashboard.html", "Dashboard", "house"],
        ["user-management.html", "User Management", "users"],
        ["case-monitoring.html", "Case Monitoring", "folder-search"],
        ["workflow-monitoring.html", "Workflow Monitoring", "workflow"],
        ["shadow-monitoring.html", "Thống kê Shadow & Thời gian xử lý", "activity"]
        //["reports-audit.html", "Reports & Audit", "clipboard-list"]
    ];

    // ================= BRAND =================

    const brand = document.createElement("div");

    brand.className = "admin-brand";

    const logo = document.createElement("img");

    logo.src = "../assets/logo.svg";
    logo.alt = "";

    logo.addEventListener(
        "error",
        () => logo.remove(),
        { once: true }
    );

    brand.append(logo, "FinSight AI");

    // ================= NAVIGATION =================

    const nav = document.createElement("nav");

    nav.setAttribute(
        "aria-label",
        "Admin navigation"
    );

    for (const [href, label, iconName] of links) {

        const link = document.createElement("a");

        link.href = "./" + href;

        // ================= ACTIVE MENU =================

        if (page === href) {

            link.setAttribute(
                "aria-current",
                "page"
            );
        }

        // ================= ICON =================

        const icon = document.createElement("i");

        icon.dataset.lucide = iconName;

        icon.setAttribute(
            "aria-hidden",
            "true"
        );

        // ================= APPEND MENU =================

        link.append(icon, label);

        nav.append(link);
    }

    // ================= RENDER SIDEBAR =================

    sidebar.replaceChildren(brand, nav);

    window.lucide?.createIcons();
}

import("../services/logout-menu.js");
