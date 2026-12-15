
import { getSessionRole, normalizeRole } from "../auth-config.js?v=20261214c";

export async function requireRole(expectedRole) {
  try {
    const sessionRole = await getSessionRole();
    const expected = normalizeRole(expectedRole) ?? String(expectedRole || "").trim().toLowerCase();

    if (sessionRole !== expected) {
      throw new Error("Access denied.");
    }

    return true;

  } catch (error) {
    console.error("Authentication:", error.message);

    window.location.replace(
      new URL("../index.html", import.meta.url)
    );

    return false;
  }
}
