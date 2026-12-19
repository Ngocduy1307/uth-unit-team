/* Shared Checker header. Existing logout-menu.js binds to .user-profile. */
(() => {
    const header = document.getElementById("checkerSharedHeader");
    if (!header || header.dataset.rendered === "true") return;

    header.innerHTML = `<h1></h1>

            <div class="header-actions">

                <span class="notification" aria-hidden="true">
                    <i data-lucide="bell"></i>
                </span>

                <div class="user-profile">
                    <div class="avatar">
                        <i data-lucide="user-round"></i>
                    </div>

                    <div class="user-info">
                        <strong id="checkerName">Checker</strong>
                        <span>Checker</span>
                    </div>

                    <i data-lucide="chevron-down"></i>
                </div>

            </div>`;
    header.querySelector("h1").textContent = header.dataset.title;
    header.dataset.rendered = "true";
    window.lucide?.createIcons();
})();
