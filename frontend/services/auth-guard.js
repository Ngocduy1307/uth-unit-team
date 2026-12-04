
import { getSessionRole } from "../auth-config.js";

export async function requireRole(expectedRole) {
  try {
    const sessionRole = await getSessionRole();

    if (sessionRole !== expectedRole) {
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
