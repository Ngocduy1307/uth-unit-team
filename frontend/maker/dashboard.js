import { requireRole } from "../services/auth-guard.js?v=20261214c";

window.addEventListener("DOMContentLoaded", async () => {
    const ok = await requireRole("maker");
    if (!ok) {
        return;
    }

    // Khởi tạo icon Lucide
    if (window.lucide) {
        window.lucide.createIcons();
    }

    console.log("Maker Dashboard loaded successfully");

});
