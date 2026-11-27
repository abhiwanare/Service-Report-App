
import AdminDashboard from "./AdminDashboard";
import { useEffect, useState } from "react";
import EmployeeDashboard from "./EmployeeDashboard";
import "./App.css";

function App() {
  const [showDashboard, setShowDashboard] = useState(false);
  const [role, setRole] = useState("employee");
  const [showPassword, setShowPassword] = useState(false);
  const [mobile, setMobile] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [loggedInUser, setLoggedInUser] = useState(null);
  const [showRegister, setShowRegister] = useState(false);
  const [registerName, setRegisterName] = useState("");
  const [registerMobile, setRegisterMobile] = useState("");
  const [registerPassword, setRegisterPassword] = useState("");
  const [registerCompany, setRegisterCompany] = useState("");
  const [registerMessage, setRegisterMessage] = useState("");

  // Check session every 5 seconds
  useEffect(() => {
    let intervalId;
    let isChecking = false;
    let isMounted = true;

    const checkSession = async () => {
      if (isChecking) return;

      isChecking = true;

      try {
        const response = await fetch("/api/auth/me", {
          credentials: "include",
          cache: "no-store",
        });

        if (!isMounted) return;

        if (!response.ok) {
          if (loggedInUser?.role === "employee") {
            setLoggedInUser(null);
            setShowDashboard(false);
            setMobile("");
            setPassword("");
            setError(
              "Your account is inactive. Please contact Admin."
            );
          } else if (response.status === 401) {
            setLoggedInUser(null);
            setShowDashboard(false);
          }

          return;
        }

        const data = await response.json();

        if (!isMounted) return;

        if (["admin", "employee"].includes(data.user?.role)) {
          setLoggedInUser(data.user);
          setShowDashboard(true);
        } else {
          setLoggedInUser(null);
          setShowDashboard(false);
        }
      } catch (err) {
        console.error("Session check failed:", err);
      } finally {
        isChecking = false;
      }
    };

    checkSession();

    intervalId = setInterval(checkSession, 5000);

    return () => {
      isMounted = false;
      clearInterval(intervalId);
    };
  }, [loggedInUser?.role]);

  // Open registration page
  const openRegister = () => {
    setShowRegister(true);
    setRegisterMessage("");
    setError("");
  };

  // Employee registration
  const handleRegister = async (event) => {
    event.preventDefault();
    setRegisterMessage("");
    setError("");

    if (registerName.trim().length < 2) {
      setRegisterMessage("Please enter your full name.");
      return;
    }

    if (!/^[6-9]\d{9}$/.test(registerMobile)) {
      setRegisterMessage("Enter a valid 10-digit mobile number.");
      return;
    }

    if (
      registerPassword.length < 8 ||
      registerPassword.length > 72
    ) {
      setRegisterMessage(
        "Password must be 8 to 72 characters long."
      );
      return;
    }

    setLoading(true);

    try {
      const csrfResponse = await fetch("/api/csrf", {
        credentials: "include",
      });

      if (!csrfResponse.ok) {
        throw new Error("Unable to connect to the server.");
      }

      const csrfData = await csrfResponse.json();

      const response = await fetch("/api/auth/register", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfData.csrfToken,
        },
        body: JSON.stringify({
          name: registerName.trim(),
          mobile: registerMobile,
          password: registerPassword,
          companyId: 1,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Registration failed.");
      }

      setRegisterMessage(
        "Registration request submitted! Please wait for Admin approval."
      );

      setRegisterName("");
      setRegisterMobile("");
      setRegisterPassword("");
    } catch (err) {
      setRegisterMessage(
        err.message || "Unable to submit registration request."
      );
    } finally {
      setLoading(false);
    }
  };

  // Logout
  const handleLogout = async () => {
    try {
      const csrfResponse = await fetch("/api/csrf", {
        credentials: "include",
      });

      if (!csrfResponse.ok) {
        throw new Error("Unable to get CSRF token.");
      }

      const csrfData = await csrfResponse.json();

      const logoutResponse = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
        headers: {
          "X-CSRF-Token": csrfData.csrfToken,
        },
      });

      if (!logoutResponse.ok) {
        throw new Error("Logout failed. Please try again.");
      }

      setShowDashboard(false);
      setLoggedInUser(null);
      setMobile("");
      setPassword("");
      setError("");
    } catch (err) {
      console.error("Logout error:", err);
      setError(err.message || "Unable to logout.");
    }
  };

  // Login
  const handleLogin = async (event) => {
    event.preventDefault();
    setError("");

    if (!/^[6-9]\d{9}$/.test(mobile)) {
      setError("Please enter a valid 10-digit mobile number.");
      return;
    }

    if (!password.trim()) {
      setError("Please enter your password.");
      return;
    }

    setLoading(true);

    try {
      const csrfResponse = await fetch("/api/csrf", {
        credentials: "include",
      });

      if (!csrfResponse.ok) {
        throw new Error("Unable to connect to the server.");
      }

      const csrfData = await csrfResponse.json();

      const loginResponse = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfData.csrfToken,
        },
        body: JSON.stringify({ mobile, password }),
      });

      const loginData = await loginResponse.json();

      if (!loginResponse.ok) {
        throw new Error(loginData.message || "Login failed.");
      }

      const user = loginData.user;

      if (
        !user ||
        !["admin", "employee"].includes(user.role) ||
        user.role !== role
      ) {
        if (loginData.csrfToken) {
          await fetch("/api/auth/logout", {
            method: "POST",
            credentials: "include",
            headers: {
              "X-CSRF-Token": loginData.csrfToken,
            },
          });
        }

        throw new Error(
          "Selected account type does not match your account."
        );
      }

      setLoggedInUser(user);
      setShowDashboard(true);
    } catch (err) {
      setError(
        err.message || "Unable to login. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  // Dashboard redirect
  if (showDashboard && loggedInUser) {
    if (loggedInUser.role === "admin") {
      return (
        <AdminDashboard
          user={loggedInUser}
          onLogout={handleLogout}
        />
      );
    }

    return (
      <EmployeeDashboard
        user={loggedInUser}
        onLogout={handleLogout}
      />
    );
  }

  // Registration page
  if (showRegister) {
    return (
      <div className="login-page">
        <div className="login-content">
          <div className="login-card">
            <h2>Employee Registration</h2>

            <p className="login-subtitle">
              Submit your request for Admin approval.
            </p>

            <form onSubmit={handleRegister}>
              <label>Employee Name</label>
              <input
                type="text"
                placeholder="Enter your full name"
                value={registerName}
                onChange={(e) =>
                  setRegisterName(e.target.value)
                }
                required
              />

              <label>Mobile Number</label>
              <input
                type="tel"
                placeholder="Enter 10-digit mobile number"
                maxLength={10}
                value={registerMobile}
                onChange={(e) =>
                  setRegisterMobile(
                    e.target.value.replace(/\D/g, "").slice(0, 10)
                  )
                }
                required
              />

              <label>Password</label>
              <input
                type="password"
                placeholder="Create password (minimum 8 characters)"
                value={registerPassword}
                onChange={(e) =>
                  setRegisterPassword(e.target.value)
                }
                minLength={8}
                required
              />

              <label>Company</label>
              <input
                type="text"
                value="Intense Group"
                readOnly
              />

              {registerMessage && <p>{registerMessage}</p>}

              <button
                type="submit"
                className="sign-in-button"
                disabled={loading}
              >
                {loading ? "Submitting..." : "Submit Registration"}
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowRegister(false);
                  setRegisterMessage("");
                  setError("");
                }}
              >
                Back to Login
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  // Login page
  return (
    <div className="login-page">
      <div className="login-brand">
        <img
          src="/intense-logo.png"
          alt="Intense Technology"
          className="brand-logo"
        />

        <h1>Service Report</h1>
        <p>INTENSE TECHNOLOGY</p>

        <div className="brand-line"></div>

        <h2>Field Service Management</h2>

        <p className="brand-description">
          Manage service calls, field reports and your team
          from one place.
        </p>

        <div className="brand-footer">
          Smart Service. Better Management.
        </div>
      </div>

      <div className="login-content">
        <div className="login-card">
          <img
            src="/intense-logo.png"
            alt="Intense Technology"
            className="mobile-logo"
          />

          <span className="welcome-label">WELCOME</span>

          <h2>
            {role === "admin"
              ? "Administrator Login"
              : "Employee Login"}
          </h2>

          <p className="login-subtitle">
            Sign in using your mobile number and password.
          </p>

          <div className="role-selector">
            <button
              type="button"
              className={
                role === "employee" ? "role active" : "role"
              }
              onClick={() => {
                setRole("employee");
                setError("");
              }}
            >
              <span>👷</span>
              Employee
            </button>

            <button
              type="button"
              className={
                role === "admin" ? "role active" : "role"
              }
              onClick={() => {
                setRole("admin");
                setError("");
              }}
            >
              <span>🛡️</span>
              Administrator
            </button>
          </div>

          <form onSubmit={handleLogin}>
            <label htmlFor="mobile">Mobile Number</label>

            <input
              id="mobile"
              type="tel"
              inputMode="numeric"
              autoComplete="tel"
              placeholder="Enter 10-digit mobile number"
              maxLength={10}
              value={mobile}
              onChange={(event) => {
                const value = event.target.value
                  .replace(/\D/g, "")
                  .slice(0, 10);

                setMobile(value);
                setError("");
              }}
              required
              disabled={loading}
            />

            <div className="password-heading">
              <label htmlFor="password">Password</label>
            </div>

            <div className="password-field">
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  setError("");
                }}
                required
                disabled={loading}
              />

              <button
                type="button"
                className="show-password"
                onClick={() =>
                  setShowPassword((value) => !value)
                }
                disabled={loading}
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>

            {error && (
              <p className="login-error" role="alert">
                {error}
              </p>
            )}

            <button
              type="submit"
              className="sign-in-button"
              disabled={loading}
            >
              {loading
                ? "Signing in..."
                : `Sign in as ${
                    role === "admin" ? "Admin" : "Employee"
                  }`}
              {!loading && <span> →</span>}
            </button>
          </form>

          {role === "employee" && (
            <p className="register-link">
              New employee?{" "}
              <button
                type="button"
                onClick={openRegister}
                disabled={loading}
              >
                Register here
              </button>
            </p>
          )}

          <p className="security-note">
            🔒 Secure access for authorized personnel only
          </p>

          <p className="company-footer">
            © Intense Technology
          </p>
        </div>
      </div>
    </div>
  );
}

export default App;
