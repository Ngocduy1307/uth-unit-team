export const authConfig = {
  demoMode: false,
  loginEndpoint: "http://localhost:8080/api/auth/login",
  sessionEndpoint: "http://localhost:8080/api/auth/session",
};

const AUTH_STORAGE_KEY = "finsight_tab_auth";
const LEGACY_LOCAL_KEYS = [
  "accessToken",
  "token",
  "jwt",
  "user",
  "role",
  "finsight_auth",
  "finsight_tab_auth",
];

export function clearLegacyLocalAuth() {
  try {
    for (const key of LEGACY_LOCAL_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {
  }
}

export function normalizeRole(value) {
  const roles = {
    MAKER: "maker",
    CHECKER: "checker",
    ADMIN: "admin",
    BANK_ADMIN: "admin",
  };

  return roles[String(value).trim().toUpperCase()] ?? null;
}

export function isRole(value) {
  return normalizeRole(value) !== null;
}

export function saveTabAuth(loginData) {
  clearLegacyLocalAuth();
  if (!loginData || !loginData.accessToken) {
    return;
  }
  const payload = {
    accessToken: loginData.accessToken,
    role: normalizeRole(loginData.role || loginData.user?.role),
    employeeId: loginData.user?.employeeId || "",
    fullName: loginData.user?.fullName || "",
    userId: loginData.user?.id || "",
    bankCode: loginData.user?.bankCode || loginData.bankCode || "",
  };
  sessionStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(payload));
}

export function getTabAuth() {
  clearLegacyLocalAuth();
  try {
    const raw = sessionStorage.getItem(AUTH_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function getTabToken() {
  return getTabAuth()?.accessToken || null;
}

export function clearTabAuth() {
  clearLegacyLocalAuth();
  try {
    sessionStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
  }
}

export function logoutTab() {
  clearTabAuth();
  window.location.replace(new URL("./index.html", import.meta.url));
}

export async function getSessionRole() {
  const token = getTabToken();
  if (!token) {
    throw new Error("No tab session.");
  }

  const response = await fetch(authConfig.sessionEndpoint, {
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
    },
    credentials: "include",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    clearTabAuth();
    throw new Error("Session unavailable.");
  }

  const session = await response.json();
  const role = normalizeRole(session.role);

  if (session.authenticated !== true || !role) {
    clearTabAuth();
    throw new Error("Invalid session role.");
  }

  return role;
}
