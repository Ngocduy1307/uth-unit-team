import { requireRole} from "../services/auth-guard.js";

window.addEventListener("DOMContentLoaded", async () => {

    // Khởi tạo icon Lucide
    if (window.lucide) {
        window.lucide.createIcons();
    }

    console.log("Maker Dashboard loaded successfully");

});
