
import { authConfig, clearTabAuth, getSessionRole, saveTabAuth } from "./auth-config.js?v=20261214c";

const form = document.querySelector("#login-form");
const employeeId = document.querySelector("#employee-id");
const password = document.querySelector("#password");
const button = document.querySelector("#sign-in");
const error = document.querySelector("#login-error");

// ================= ROLE ROUTING =================

const dashboards = {
  maker: "./maker/dashboard.html",
  checker: "./checker/dashboard.html",
  admin: "./admin/dashboard.html",
};

function redirectToDashboard(role) {
  const path = dashboards[role];

  if (!path) {
    error.textContent = "Invalid role.";
    return;
  }

  window.location.assign(path);
}

// ================= LOGIN =================

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (button.disabled) return;

  error.textContent = "";

  const id = employeeId.value.trim();
  const role = new FormData(form).get("role");

  // Validate employee ID
  if (!id) {
    error.textContent = "Enter your employee ID.";
    employeeId.focus();
    return;
  }

  // Validate password
  if (!password.value) {
    error.textContent = "Enter your password.";
    password.focus();
    return;
  }

  // Validate selected role
  if (!["maker", "checker", "admin"].includes(role)) {
    error.textContent = "Please select your role.";
    return;
  }

  button.disabled = true;
  button.textContent = "Signing in...";

  try {
    const response = await fetch(authConfig.loginEndpoint, {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },

      credentials: "include",
      redirect: "error",
      signal: AbortSignal.timeout(15000),

      body: JSON.stringify({
        employeeId: id,
        password: password.value,
        role: role,
      }),
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => null);
      if (errorBody?.code === "ACCOUNT_LOCKED") {
        error.textContent = errorBody.message || "Tài khoản đã bị khóa bởi admin";
        return;
      }

      if ([400, 401, 422].includes(response.status)) {
        error.textContent = "Check your employee ID and password.";
        return;
      }

      if (response.status === 403) {
        error.textContent = "Access denied for the selected role.";
        return;
      }

      if (response.status === 429) {
        error.textContent = "Too many attempts. Try again later.";
        return;
      }

      throw new Error("Login request failed.");
    }

    const loginData = await response.json();
    saveTabAuth(loginData);

    const sessionRole = await getSessionRole();

    if (sessionRole !== role) {
      clearTabAuth();
      error.textContent =
        "Your account does not have the selected role.";
      return;
    }

    password.value = "";

    redirectToDashboard(sessionRole);

  } catch (err) {
    console.error("Login error:", err.message);

    error.textContent =
      "Unable to sign in right now. Please try again.";

  } finally {
    button.disabled = false;
    button.textContent = "Sign in";
  }
});

button.disabled = false;
