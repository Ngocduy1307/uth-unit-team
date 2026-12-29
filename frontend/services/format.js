/**
 * Rút gọn mã Case ID / Application ID dài (UUID) để hiển thị gọn trên UI.
 * @param {string|null|undefined} id
 * @param {number} maxLength - Độ dài tối đa trước khi cắt (mặc định 14)
 * @param {number} visibleLength - Số ký tự giữ lại khi cắt (mặc định 12)
 */
export function formatCaseId(id, maxLength = 14, visibleLength = 12) {
    if (!id) return "—";
    const str = String(id).trim();
    if (str.length <= maxLength) return str;
    return `${str.slice(0, visibleLength)}…`;
}

/**
 * Lấy mã hiển thị ưu tiên của hồ sơ (bỏ qua giá trị rác "string").
 */
export function getDisplayCaseId(item) {
    const applicationId = String(item?.applicationId || "").trim();
    if (applicationId && applicationId.toLowerCase() !== "string") {
        return applicationId;
    }
    return item?.id || "";
}