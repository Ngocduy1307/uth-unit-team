
export const authConfig = {
  demoMode: false,
  loginEndpoint: "http://localhost:8080/api/auth/login",
  sessionEndpoint: "http://localhost:8080/api/auth/session",
};

// Chuẩn hóa role từ Backend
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

// Kiểm tra phiên đăng nhập
export async function getSessionRole() {
  const response = await fetch(authConfig.sessionEndpoint, {
    headers: {
      Accept: "application/json",
    },
    credentials: "include",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    throw new Error("Session unavailable.");
  }

  const session = await response.json();
  const role = normalizeRole(session.role);

  if (session.authenticated !== true || !role) {
    throw new Error("Invalid session role.");
  }

  return role;
}
