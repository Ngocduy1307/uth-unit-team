const API_BASE_URL = "http://localhost:8080/api/v1";

export async function apiRequest(endpoint, options = {}) {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
        ...options,
        credentials: "include",
        headers: {
            "Accept": "application/json",
            "Content-Type": "application/json",
            ...options.headers
        }
    });

    const result = await response.json().catch(() => null);

    if (!response.ok) {
        throw new Error(
            result?.message || `HTTP Error: ${response.status}`
        );
    }

    if (result?.success === false) {
        throw new Error(
            result.message || "API request failed"
        );
    }

    return result?.data ?? result;
}
