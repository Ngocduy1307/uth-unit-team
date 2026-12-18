import { apiRequest } from "./api.js";

// Lấy danh sách hồ sơ theo trạng thái
export async function getDossiersByStatus(status) {
    const params = new URLSearchParams({ status });

    const data = await apiRequest(
        `/dossiers?${params.toString()}`
    );

    if (!Array.isArray(data)) {
        throw new Error("Invalid dossier response.");
    }

    return data;
}

// Lấy chi tiết hồ sơ
export async function getDossierById(id) {
    return apiRequest(
        `/dossiers/${encodeURIComponent(id)}`
    );
}

// Lấy thông tin nhân viên đang đăng nhập
export async function getCurrentUser() {
    return apiRequest("/auth/me");
}

// Mapping trạng thái Dashboard
export const CHECKER_STATUSES = {
    pendingReview: ["PENDING_APPROVAL", "PENDING_REVIEW"],
    inReview: ["IN_REVIEW"],
    changesRequested: ["CHANGES_REQUESTED"],
    completedCases: ["COMPLETED", "COMPLETE"]
};

// Lấy dữ liệu Dashboard
export async function getCheckerDashboard() {
    const entries = await Promise.all(
        Object.entries(CHECKER_STATUSES).map(
            async ([key, statuses]) => {
                const results = await Promise.all(
                    statuses.map(getDossiersByStatus)
                );

                const uniqueCases = [
                    ...new Map(
                        results.flat().map(item => [
                            item.id,
                            item
                        ])
                    ).values()
                ];

                return [key, uniqueCases];
            }
        )
    );

    const groups = Object.fromEntries(entries);

    return {
        statistics: {
            pendingReview: groups.pendingReview.length,
            inReview: groups.inReview.length,
            changesRequested: groups.changesRequested.length,
            completedCases: groups.completedCases.length
        },

        reviewQueue: [
            ...groups.pendingReview,
            ...groups.inReview
        ]
    };
}

// Lấy danh sách hồ sơ Review Queue
export async function getCheckerReviewQueue() {

    const statuses = [
        ...CHECKER_STATUSES.pendingReview,
        ...CHECKER_STATUSES.inReview,
        ...CHECKER_STATUSES.changesRequested
    ];

    const results = await Promise.all(
        statuses.map(getDossiersByStatus)
    );

    const uniqueCases = new Map();

    results.flat().forEach(item => {

        if (!item || !item.id) {
            throw new Error("Dossier ID is missing.");
        }

        const previous = uniqueCases.get(item.id);

        const currentTime =
            Date.parse(item.updatedAt) || 0;

        const previousTime =
            Date.parse(previous?.updatedAt) || 0;

        if (!previous || currentTime >= previousTime) {
            uniqueCases.set(item.id, item);
        }
    });

    return [...uniqueCases.values()].sort((a, b) => {

        const dateA = Date.parse(a.updatedAt) || 0;
        const dateB = Date.parse(b.updatedAt) || 0;

        return dateB - dateA;
    });
}

//group-3.review.final   