import {
    authConfig,
    getTabToken,
    logoutTab
} from "../auth-config.js?v=20261214c";

async function signOut(button) {
    if (!window.confirm("Are you sure you want to sign out?")) return;

    button.disabled = true;

    try {
        const token = getTabToken();

        const response = await fetch(
            new URL("./logout", authConfig.loginEndpoint),
            {
                method: "POST",
                credentials: "include",
                headers: token
                    ? { Authorization: `Bearer ${token}` }
                    : {},
                signal: AbortSignal.timeout(15000)
            }
        );

        if (!response.ok) {
            throw new Error("Logout failed");
        }

        sessionStorage.removeItem("checkerSelectedCase");
        logoutTab();

    } catch (error) {
        console.error("Logout:", error);
        alert("Unable to sign out. Please try again.");
    } finally {
        button.disabled = false;
    }
}

function initializeLogout() {
    if (document.getElementById("sharedLogoutMenu")) return;

    const profile =
    document.querySelector("header .user-profile") ||
    document.querySelector(
        "header .upload-account, header .account, header .profile, " +
        "header .fr-profile, header .aff-user, header .workflow-user, " +
        "header .header-right .user-info"
    );

    const menu = document.createElement("div");
    menu.id = "sharedLogoutMenu";
    menu.hidden = true;

    Object.assign(menu.style, {
        position: "fixed",
        zIndex: "9999",
        padding: "8px",
        background: "#fff",
        border: "1px solid #e2e8f0",
        borderRadius: "10px",
        boxShadow: "0 8px 24px #0002",
        minWidth: "160px"
    });

    const button = document.createElement("button");

    button.type = "button";
    button.textContent = "Sign out";

    Object.assign(button.style, {
        width: "100%",
        padding: "12px 16px",
        color: "#dc2626",
        background: "#fff",
        border: "0",
        borderRadius: "6px",
        cursor: "pointer",
        textAlign: "left",
        fontSize: "14px"
    });

    button.addEventListener("click", () => signOut(button));

    menu.append(button);
    document.body.append(menu);

    let trigger = profile;

    if (!profile) {
    trigger = document.createElement("button");
    trigger.type = "button";
    trigger.textContent = "Account";
    document.querySelector("header")?.append(trigger);
}

    if (!trigger) return;

    trigger.style.cursor = "pointer";
    trigger.setAttribute("role", "button");
    trigger.setAttribute("tabindex", "0");
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-controls", menu.id);

    function closeMenu() {
        menu.hidden = true;
        trigger.setAttribute("aria-expanded", "false");
    }

    function toggleMenu() {
        if (!menu.hidden) {
            closeMenu();
            return;
        }

        const rect = trigger.getBoundingClientRect();

        menu.style.top = `${rect.bottom + 8}px`;
        menu.style.left =
            `${Math.max(8, Math.min(rect.right - 180, innerWidth - 180))}px`;

        menu.hidden = false;
        trigger.setAttribute("aria-expanded", "true");
    }

    trigger.addEventListener("click", toggleMenu);

    trigger.addEventListener("keydown", event => {
        if (
            trigger.tagName !== "BUTTON" &&
            ["Enter", " "].includes(event.key)
        ) {
            event.preventDefault();
            toggleMenu();
        }
    });

    document.addEventListener("click", event => {
        if (
            !menu.contains(event.target) &&
            !trigger.contains(event.target)
        ) {
            closeMenu();
        }
    });

    document.addEventListener("keydown", event => {
        if (event.key === "Escape") closeMenu();
    });

    window.addEventListener("resize", closeMenu);
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializeLogout);
} else {
    initializeLogout();
}
