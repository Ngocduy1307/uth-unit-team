
// ================= CHECKER SIDEBAR =================

const sidebar = document.querySelector("#checker-sidebar");

if (sidebar) {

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

    // ================= CASE PAGES =================

    const casePages = [
        "case-details.html",
        "document-review.html",
        "financial-review.html",
        "affordability-analysis.html",
        "review-decision.html"
    ];

    // ================= SELECTED CASE =================

    let selectedCase = null;

    try {

        selectedCase = JSON.parse(
            sessionStorage.getItem("checkerSelectedCase")
        );

    } catch {

        selectedCase = null;
    }

    // Get case information from current URL

    const currentParams = new URLSearchParams(
        window.location.search
    );

    const currentId = currentParams.get("id");
    const currentVersion = currentParams.get("version");

    if (currentId && currentVersion) {

        selectedCase = {
            id: currentId,
            version: currentVersion
        };
    }

    // ================= BRAND =================

    const brand = document.createElement("div");

    brand.className = "checker-brand";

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
        "Checker navigation"
    );

    for (const [href, label, iconName] of links) {

        const link = document.createElement("a");

        // ================= CASE NAVIGATION =================

        if (casePages.includes(href)) {

            if (selectedCase?.id && selectedCase?.version) {

                const params = new URLSearchParams({
                    id: selectedCase.id,
                    version: selectedCase.version
                });

                link.href =
                    `./${href}?${params.toString()}`;

            } else {

                // Require selecting a case first

                link.href = "./customer-cases.html";

                link.title =
                    "Select a case from the Review Queue first";
            }

        } else {

            link.href = "./" + href;
        }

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
