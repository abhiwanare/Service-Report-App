const fs = require("fs");
require("dotenv").config();

const express = require("express");
const session = require("express-session");
const PgSession = require("connect-pg-simple")(session);
const bcrypt = require("bcrypt");
const crypto = require("crypto");
const pool = require("./database");
const path = require("path");
const os = require("os");


const { generateReportPDF } = require("./pdfGenerator");
const { generateChallanPDF } = require("./challanPdfGenerator");
const { getReportPDFPath } = require("./pdfStorage");

const app = express();

const PORT = process.env.PORT || 5000;

app.use(express.json({ limit: "2mb" }));

if (process.env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}

app.use(
  session({
    store: new PgSession({
      pool,
      createTableIfMissing: true,
    }),
    name: "service_report_sid",
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 8 * 60 * 60 * 1000,
    },
  })
);


// SECURITY: Check employee active status on every request
app.use(async (req, res, next) => {
  const user = req.session?.user;

  // Allow unauthenticated users and Admin accounts
  if (!user || user.role !== "employee") {
    return next();
  }

  try {
    const result = await pool.query(
      `SELECT active
       FROM employees
       WHERE id = $1
         AND company_id = $2
         AND role = 'employee'`,
      [user.id, user.companyId]
    );

    const isActive =
      result.rowCount > 0 && result.rows[0].active === true;

    if (!isActive) {
      return req.session.destroy((error) => {
        if (error) {
          console.error("Inactive employee session destroy error:", error.message);
        }

        res.clearCookie("service_report_sid", {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
        });

        return res.status(401).json({
          message: "Your account is inactive. Please contact Admin.",
        });
      });
    }

    return next();
  } catch (error) {
    console.error("Employee active status check error:", error.message);

    return res.status(503).json({
      message: "Unable to verify your account status. Please try again.",
    });
  }
});


app.get("/api/csrf", (req, res) => {
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString("hex");
  }

  req.session.save((err) => {
    if (err) {
      return res.status(500).json({
        message: "Unable to create CSRF token",
      });
    }

    res.json({ csrfToken: req.session.csrfToken });
  });
});



// Health check
app.get("/api/health", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT current_database() AS database_name"
    );

    res.json({
      status: "OK",
      message: "Backend and PostgreSQL connected",
      database: result.rows[0].database_name,
    });
  } catch (error) {
    console.error("Health check failed:", error.message);
    res.status(500).json({
      message: "Database connection failed",
    });
  }
});

// Get active companies for registration
app.get("/api/companies", async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, company_name
       FROM companies
       WHERE active = TRUE
       ORDER BY company_name`
    );

    res.json({ companies: result.rows });
  } catch (error) {
    console.error("Companies fetch failed:", error.message);
    res.status(500).json({
      message: "Unable to load companies.",
    });
  }
});


 // Employee Registration Request

function checkCsrf(req, res, next) {
  const token = req.get("X-CSRF-Token");
  const expected = req.session?.csrfToken;

  if (
    !token ||
    !expected ||
    typeof token !== "string" ||
    token.length !== expected.length ||
    !crypto.timingSafeEqual(
      Buffer.from(token),
      Buffer.from(expected)
    )
  ) {
    return res.status(403).json({
      message: "Invalid security token. Please refresh and try again.",
    });
  }

  next();
}


app.post("/api/auth/register", checkCsrf, async (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    const mobile = String(req.body.mobile || "").trim();
    const password = req.body.password;
    const companyId = Number(req.body.companyId);

    if (name.length < 2 || name.length > 100) {
      return res.status(400).json({
        message: "Enter a name between 2 and 100 characters.",
      });
    }

    if (!/^[6-9]\d{9}$/.test(mobile)) {
      return res.status(400).json({
        message: "Enter a valid 10-digit mobile number.",
      });
    }

    if (
      typeof password !== "string" ||
      password.length < 8 ||
      password.length > 72
    ) {
      return res.status(400).json({
        message: "Password must be 8 to 72 characters long.",
      });
    }

    if (!Number.isSafeInteger(companyId) || companyId <= 0) {
      return res.status(400).json({
        message: "Select a valid company.",
      });
    }

    const company = await pool.query(
      "SELECT id FROM companies WHERE id = $1 AND active = TRUE",
      [companyId]
    );

    if (company.rowCount === 0) {
      return res.status(400).json({
        message: "Company not found or inactive.",
      });
    }

    const existing = await pool.query(
      `SELECT mobile FROM employees WHERE mobile = $1
       UNION
       SELECT mobile FROM employee_registration_requests WHERE mobile = $1`,
      [mobile]
    );

    if (existing.rowCount > 0) {
      return res.status(409).json({
        message: "This mobile number is already registered or has a pending request.",
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    await pool.query(
      `INSERT INTO employee_registration_requests
       (name, mobile, password_hash, company_id, status)
       VALUES ($1, $2, $3, $4, 'pending')`,
      [name, mobile, passwordHash, companyId]
    );

    return res.status(201).json({
      message: "Registration request submitted. Please wait for Admin approval.",
    });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({
        message: "This mobile number already has a registration request.",
      });
    }

    console.error("Registration failed:", error.message);
    return res.status(500).json({
      message: "Unable to submit registration request.",
    });
  }
});


// Login
app.post("/api/auth/login", checkCsrf, async (req, res) => {
  try {
    const mobile = String(req.body.mobile || "").trim();
    const password = req.body.password;

    if (!/^\d{10}$/.test(mobile) || typeof password !== "string") {
      return res.status(400).json({
        message: "Enter a valid 10-digit mobile number and password.",
      });
    }

    const result = await pool.query(
      `SELECT id, name, mobile, password_hash, role, company_id
       FROM employees
       WHERE mobile = $1 AND active = TRUE`,
      [mobile]
    );

    const employee = result.rows[0];

    if (
      !employee ||
      !employee.company_id ||
      !(await bcrypt.compare(password, employee.password_hash))
    ) {
      return res.status(401).json({
        message: "Invalid mobile number or password.",
      });
    }

    req.session.regenerate((error) => {
      if (error) {
        console.error("Session regeneration failed:", error.message);
        return res.status(500).json({ message: "Login failed." });
      }

      req.session.user = {
        id: employee.id,
        name: employee.name,
        mobile: employee.mobile,
        role: employee.role,
        companyId: employee.company_id,
      };

      req.session.csrfToken = crypto.randomBytes(32).toString("hex");

      req.session.save((saveError) => {
        if (saveError) {
          console.error("Session save failed:", saveError.message);
          return res.status(500).json({ message: "Login failed." });
        }

        res.json({
          message: "Login successful.",
          user: req.session.user,
          csrfToken: req.session.csrfToken,
        });
      });
    });
  } catch (error) {
    console.error("Login failed:", error.message);
    res.status(500).json({ message: "Unable to login right now." });
  }
});


app.get("/api/admin/all-reports", async (req, res) => {
  try {
    if (!req.session.user || req.session.user.role !== "admin") {
      return res.status(403).json({
        message: "Admin access required.",
      });
    }

    const companyId = req.session.user.companyId;

    const result = await pool.query(
      `SELECT
         r.id,
         r.report_no,
         r.report_data,
         r.created_at,
         r.pdf_path,
         e.name AS employee_name
       FROM reports r
       JOIN employees e ON e.id = r.employee_id
       WHERE e.company_id = $1
       ORDER BY r.created_at DESC`,
      [companyId]
    );

    const reports = result.rows.map((row) => {
      const data =
        typeof row.report_data === "string"
          ? JSON.parse(row.report_data)
          : row.report_data || {};

      return {
        id: row.id,
        reportNo: row.report_no,
        customerName: data.customer || "—",
        address: data.address || "—",
        department: data.department || "—",
        callType: data.callType || "—",
        date: data.date || row.created_at,
        problem: data.problem || "—",
        observation: data.observation || "—",
        status: data.status || "Pending",
        engineerName: data.engineer || row.employee_name || "—",
        pdfAvailable: Boolean(row.pdf_path),
      };
    });

    return res.json({
      totalReports: reports.length,
      reports,
    });
  } catch (error) {
    console.error("All reports error:", error.message);

    return res.status(500).json({
      message: "Unable to load all service reports.",
    });
  }
});


 // Admin: Get pending registration requests
app.get("/api/admin/registration-requests", async (req, res) => {
  try {
    if (!req.session.user || req.session.user.role !== "admin") {
      return res.status(403).json({
        message: "Admin access required.",
      });
    }

    const companyId = req.session.user.companyId;

    const result = await pool.query(
      `SELECT id, name, mobile, company_id, created_at
       FROM employee_registration_requests
       WHERE company_id = $1
         AND status = 'pending'
       ORDER BY created_at DESC`,
      [companyId]
    );

    return res.json({
      requests: result.rows,
    });
  } catch (error) {
    console.error("Registration requests error:", error.message);

    return res.status(500).json({
      message: "Unable to load registration requests.",
    });
  }
});


app.post(
  "/api/admin/registration-requests/:id/approve",
  checkCsrf,
  async (req, res) => {
    if (!req.session.user || req.session.user.role !== "admin") {
      return res.status(403).json({
        message: "Admin access required.",
      });
    }

    const requestId = Number(req.params.id);
    const companyId = req.session.user.companyId;

    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({
        message: "Invalid registration request ID.",
      });
    }

    let client;

    try {
      client = await pool.connect();
      await client.query("BEGIN");
    

      const result = await client.query(
        `SELECT id, name, mobile, password_hash, company_id
         FROM employee_registration_requests
         WHERE id = $1
           AND company_id = $2
           AND status = 'pending'
         FOR UPDATE`,
        [requestId, companyId]
      );

      if (result.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({
          message: "Pending request not found for your company.",
        });
      }

      const registration = result.rows[0];

      const existing = await client.query(
        "SELECT id FROM employees WHERE mobile = $1",
        [registration.mobile]
      );

      if (existing.rows.length > 0) {
        await client.query("ROLLBACK");
        return res.status(409).json({
          message: "An employee with this mobile number already exists.",
        });
      }

      await client.query(
        `INSERT INTO employees
          (name, mobile, password_hash, role, active, company_id)
         VALUES ($1, $2, $3, 'employee', TRUE, $4)`,
        [
          registration.name,
          registration.mobile,
          registration.password_hash,
          registration.company_id,
        ]
      );

      await client.query(
        `UPDATE employee_registration_requests
         SET status = 'approved',
             reviewed_by = $1,
             reviewed_at = CURRENT_TIMESTAMP
         WHERE id = $2
           AND company_id = $3
           AND status = 'pending'`,
        [req.session.user.id, requestId, companyId]
      );

      await client.query("COMMIT");

      return res.json({
        message: "Employee registration approved successfully.",
      });
    } catch (error) {
      if (client) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          console.error("Rollback error:", rollbackError.message);
        }
      }

      console.error("Approve registration error:", error.message);

      if (error.code === "23505") {
        return res.status(409).json({
          message: "This mobile number is already registered.",
        });
      }

      return res.status(500).json({
        message: "Unable to approve registration.",
      });
    } finally {
      if (client) {
        client.release();
      }
    }
  }
);


 // Admin: Reject an employee registration request
app.post(
  "/api/admin/registration-requests/:id/reject",
  checkCsrf,
  async (req, res) => {
    const requestId = Number(req.params.id);

    if (!req.session.user || req.session.user.role !== "admin") {
      return res.status(403).json({
        message: "Admin access required.",
      });
    }

    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({
        message: "Invalid registration request ID.",
      });
    }

    try {
      const result = await pool.query(
        `UPDATE employee_registration_requests
         SET status = 'rejected',
             reviewed_by = $1,
             reviewed_at = CURRENT_TIMESTAMP
         WHERE id = $2
           AND company_id = $3
           AND status = 'pending'
         RETURNING id`,
        [
          req.session.user.id,
          requestId,
          req.session.user.companyId,
        ]
      );

      if (result.rowCount === 0) {
        return res.status(404).json({
          message: "Pending request not found for your company.",
        });
      }

      return res.json({
        message: "Employee registration rejected successfully.",
      });
    } catch (error) {
      console.error("Reject registration error:", error.message);

      return res.status(500).json({
        message: "Unable to reject registration.",
      });
    }
  }
);


// Current logged-in user
app.get("/api/auth/me", (req, res) => {
  if (!req.session.user) {
    return res.status(401).json({ message: "Please login." });
  }

  res.json({ user: req.session.user });
});

// Logout
app.post("/api/auth/logout", checkCsrf, (req, res, next) => {
  req.session.destroy((error) => {
    if (error) return next(error);

    res.clearCookie("service_report_sid", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });

    res.json({ message: "Logout successful." });
  });
});

// Admin: Get company employees
app.get("/api/admin/employees", async (req, res) => {
  try {
    if (!req.session.user || req.session.user.role !== "admin") {
      return res.status(403).json({
        message: "Admin access required.",
      });
    }

    const result = await pool.query(
      `SELECT id, name, mobile, active
       FROM employees
       WHERE company_id = $1
         AND role = 'employee'
       ORDER BY id DESC`,
      [req.session.user.companyId]
    );

    return res.json({
      employees: result.rows,
    });
  } catch (error) {
    console.error("Admin employees error:", error.message);

    return res.status(500).json({
      message: "Unable to load employees.",
    });
  }
});


// Admin: Activate or Deactivate employee
app.patch(
  "/api/admin/employees/:id/status",
  checkCsrf,
  async (req, res) => {
    try {
      if (!req.session.user || req.session.user.role !== "admin") {
        return res.status(403).json({
          message: "Admin access required.",
        });
      }

      const employeeId = Number(req.params.id);
      const active = req.body.active;

      if (!Number.isInteger(employeeId) || employeeId <= 0) {
        return res.status(400).json({
          message: "Invalid employee ID.",
        });
      }

      if (typeof active !== "boolean") {
        return res.status(400).json({
          message: "Valid Active or Inactive status is required.",
        });
      }

      if (employeeId === req.session.user.id) {
        return res.status(400).json({
          message: "You cannot change your own account status.",
        });
      }

      const result = await pool.query(
        `UPDATE employees
         SET active = $1
         WHERE id = $2
           AND company_id = $3
           AND role = 'employee'
         RETURNING id, name, mobile, active`,
        [active, employeeId, req.session.user.companyId]
      );

      if (result.rowCount === 0) {
        return res.status(404).json({
          message: "Employee not found.",
        });
      }

      return res.json({
        message: active
          ? "Employee activated successfully."
          : "Employee deactivated successfully.",
        employee: result.rows[0],
      });
    } catch (error) {
      console.error("Employee status update error:", error.message);

      return res.status(500).json({
        message: "Unable to update employee status.",
      });
    }
  }
);



// Employee + Admin: Create New Service Call
app.post("/api/service-calls", checkCsrf, async (req, res) => {
  try {
    if (
      !req.session.user ||
      !["employee", "admin"].includes(req.session.user.role)
    ) {
      return res.status(403).json({
        message: "Employee or Admin access required.",
      });
    }

    const {
      customerName,
      contactNumber,
      reportedBy,
      communicationOn,
      siteAddress,
      callType,
      problemDescription,
    } = req.body;

    const employeeId = req.session.user.id;
    const companyId = req.session.user.companyId;
    const engineerName = req.session.user.name;

    if (
      !customerName?.trim() ||
      !contactNumber?.trim() ||
      !reportedBy?.trim() ||
      !communicationOn?.trim() ||
      !siteAddress?.trim() ||
      !callType?.trim() ||
      !problemDescription?.trim()
    ) {
      return res.status(400).json({
        message: "Please fill all required fields.",
      });
    }

    if (!/^[6-9]\d{9}$/.test(contactNumber.trim())) {
      return res.status(400).json({
        message: "Enter a valid 10-digit contact number.",
      });
    }

    const result = await pool.query(
      `WITH new_call AS (
        INSERT INTO service_calls
          (
            company_id,
            employee_id,
            customer_name,
            contact_number,
            reported_by,
            communication_on,
            site_address,
            call_type,
            problem_description,
            engineer_name
          )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        RETURNING id
      )
      UPDATE service_calls AS sc
      SET call_number = new_call.id::text
      FROM new_call
      WHERE sc.id = new_call.id
      RETURNING
        sc.id,
        sc.call_number,
        sc.customer_name,
        sc.created_at`,
      [
        companyId,
        employeeId,
        customerName.trim(),
        contactNumber.trim(),
        reportedBy.trim(),
        communicationOn.trim(),
        siteAddress.trim(),
        callType.trim(),
        problemDescription.trim(),
        engineerName,
      ]
    );

    return res.status(201).json({
      message: "New Service Call created successfully.",
      call: result.rows[0],
    });

  } catch (error) {
    console.error("Create service call error:", error.message);

    return res.status(500).json({
      message: "Unable to create service call.",
    });
  }
});

// Employee: Get only my service reports
app.get("/api/my-reports", async (req, res) => {
  try {
    if (
      !req.session.user ||
      req.session.user.role !== "employee"
    ) {
      return res.status(403).json({
        message: "Employee access required.",
      });
    }

    const result = await pool.query(
      `SELECT id, report_no, report_data, created_at, pdf_path
       FROM reports
       WHERE employee_id = $1
       ORDER BY created_at DESC`,
      [req.session.user.id]
    );

    const reports = result.rows.map((row) => {
      const data =
        typeof row.report_data === "string"
          ? JSON.parse(row.report_data)
          : row.report_data || {};

      return {
        id: row.id,
        reportNo: row.report_no,
        customerName: data.customer || "—",
        address: data.address || "—",
        department: data.department || "—",
        callType: data.callType || "—",
        date: data.date || row.created_at,
        problem: data.problem || "—",
        observation: data.observation || "—",
        status: data.status || "Pending",
        engineerName: data.engineer || req.session.user.name,
        pdfAvailable: Boolean(row.pdf_path),
      };
    });

    return res.json({ reports });
  } catch (error) {
    console.error("My reports error:", error.message);
    return res.status(500).json({
      message: "Unable to load your service reports.",
    });
  }
});



// EMPLOYEE + ADMIN - GET ALL COMPANY SERVICE CALLS
app.get("/api/service-calls", async (req, res) => {
  try {
    const user = req.session.user;

    if (!user || !["employee", "admin"].includes(user.role)) {
      return res.status(403).json({
        message: "Access denied.",
      });
    }

 const result = await pool.query(
  `SELECT
     sc.id,
     sc.call_number,
     sc.customer_name,
     sc.contact_number,
     sc.reported_by,
     sc.communication_on,
     sc.site_address,
     sc.call_type,
     sc.problem_description,
     sc.engineer_name,
     sc.status,
     sc.created_at,

     (
       SELECT COUNT(*)
       FROM reports r
       JOIN employees e ON e.id = r.employee_id
       WHERE e.company_id = sc.company_id
         AND r.report_data->>'callId' = sc.id::text
     ) AS attempt_count

  FROM service_calls sc
  WHERE sc.company_id = $1
    AND LOWER(COALESCE(sc.status, 'pending')) <> 'completed'
  ORDER BY sc.created_at DESC`,
  [user.companyId]
);

    return res.json({
      calls: result.rows,
    });
  } catch (error) {
    console.error("Fetch service calls error:", error.message);

    return res.status(500).json({
      message: "Unable to load service calls.",
    });
  }
});




 // Employee: Save Service Report and Generate PDF
app.post("/api/reports", checkCsrf, async (req, res) => {
  let client;

  try {
    if (
      !req.session.user ||
      req.session.user.role !== "employee"
    ) {
      return res.status(403).json({
        message: "Employee access required.",
      });
    }

    const employeeId = req.session.user.id;
    const companyId = req.session.user.companyId;

    const {
      company,
      customer,
      address,
      department,
      machineId,
      callId,
      attemptNo,
      callType,
      engineer,
      reportedBy,
      date,
      time,
      commOn,
      problem,
      observation,
      inTime,
      outTime,
      status,
      engineerSign,
      userSign,
      officeSign,
      engineerSignature,
      customerSignature,
      parts,
      total,
    } = req.body;

    if (
      !customer?.trim() ||
      !address?.trim() ||
      !problem?.trim()
    ) {
      return res.status(400).json({
        message: "Required report details are missing.",
      });
    }

    client = await pool.connect();

    await client.query("BEGIN");

    // Verify employee is still active before submitting report
const employeeStatus = await client.query(
  `SELECT id
   FROM employees
   WHERE id = $1
     AND company_id = $2
     AND role = 'employee'
     AND active = TRUE
   FOR SHARE`,
  [employeeId, companyId]
);

if (employeeStatus.rowCount === 0) {
  await client.query("ROLLBACK");

  return res.status(401).json({
    message: "Your account is inactive. Please contact Admin.",
  });
}

    // Prevent duplicate numbers during simultaneous submissions
    await client.query(
      "SELECT pg_advisory_xact_lock($1)",
      [741852]
    );

    // Generate next number starting from SR-0001
    const numberResult = await client.query(
      `SELECT
         COALESCE(
           MAX(SUBSTRING(report_no FROM '^SR-([0-9]+)$')::BIGINT),
           0
         ) + 1 AS next_number
       FROM reports
       WHERE report_no ~ '^SR-[0-9]+$'`
    );

    const nextNumber = Number(numberResult.rows[0].next_number);
    const reportNo = `SR-${String(nextNumber).padStart(4, "0")}`;
    
        let calculatedAttemptNo = "";

    if (String(callId || "").trim()) {
      const serviceCallId = Number(callId);

      if (!Number.isSafeInteger(serviceCallId) || serviceCallId <= 0) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          message: "Invalid Service Call ID.",
        });
      }

      // Lock the Service Call during attempt calculation
      const serviceCallResult = await client.query(
        `SELECT id, status
         FROM service_calls
         WHERE id = $1
           AND company_id = $2
         FOR UPDATE`,
        [serviceCallId, companyId]
      );

      if (
        serviceCallResult.rowCount === 0 ||
        String(serviceCallResult.rows[0].status || "Pending").toLowerCase() === "completed"
      ) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          message: "This Service Call is already completed or not found.",
        });
      }

      // Count previously submitted reports for this Call ID
      const attemptResult = await client.query(
        `SELECT COUNT(*) AS attempt_count
         FROM reports r
         JOIN employees e ON e.id = r.employee_id
         WHERE e.company_id = $1
           AND r.report_data->>'callId' = $2`,
        [companyId, String(serviceCallId)]
      );

      calculatedAttemptNo =
        Number(attemptResult.rows[0].attempt_count) + 1;
    }

    const reportData = {
      reportNo,
      company,
      customer,
      address,
      department,
      machineId,
      callId,
      attemptNo: calculatedAttemptNo,
      callType,
      engineer,
      reportedBy,
      date,
      time,
      commOn,
      problem,
      observation,
      inTime,
      outTime,
      status,
      engineerSign,
      userSign,
      officeSign,
      engineerSignature,
      customerSignature,
      parts,
      total,
    };

    const result = await client.query(
      `INSERT INTO reports
        (report_no, employee_id, report_data)
       VALUES ($1, $2, $3)
       RETURNING id, report_no`,
      [
        reportNo,
        employeeId,
        JSON.stringify(reportData),
      ]
    );

        // Mark Service Call as Completed only when Report is Completed
    if (
      String(status || "").toLowerCase() === "completed" &&
      callId
    ) {
      const callIdNumber = Number(callId);

      if (!Number.isInteger(callIdNumber) || callIdNumber <= 0) {
        await client.query("ROLLBACK");

        return res.status(400).json({
          message: "Invalid Service Call ID.",
        });
      }

      const callUpdate = await client.query(
        `UPDATE service_calls
         SET status = 'Completed'
         WHERE id = $1
           AND company_id = $2
         RETURNING id`,
        [callIdNumber, companyId]
      );

      if (callUpdate.rowCount === 0) {
        await client.query("ROLLBACK");

        return res.status(404).json({
          message: "Service Call not found for your company.",
        });
      }
    }

    await client.query("COMMIT");

    let pdfGenerated = false;

    // Generate and store PDF
    try {
      const pdfPath = getReportPDFPath(reportNo);

      await generateReportPDF(reportData, pdfPath);

      await pool.query(
        `UPDATE reports
         SET pdf_path = $1
         WHERE id = $2`,
        [pdfPath, result.rows[0].id]
      );

      pdfGenerated = true;
    } catch (pdfError) {
      console.error("PDF generation error:", pdfError.message);
    }

    return res.status(201).json({
      message: pdfGenerated
        ? "Service report saved and PDF generated successfully."
        : "Service report saved, but PDF generation failed.",
      pdfGenerated,
      report: result.rows[0],
    });

  } catch (error) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Rollback error:", rollbackError.message);
      }
    }

    console.error("Save report error:", error.message);

    return res.status(500).json({
      message: "Unable to save service report.",
    });

  } finally {
    if (client) {
      client.release();
    }
  }
});


// Admin: Search Service Report by Report Number
app.get("/api/admin/reports/:reportNo", async (req, res) => {
  try {
    if (!req.session.user || req.session.user.role !== "admin") {
      return res.status(403).json({
        message: "Admin access required.",
      });
    }

    const result = await pool.query(
      `SELECT
         r.id,
         r.report_no AS "reportNo",
         r.report_data AS "reportData",
         r.created_at AS "createdAt",
         e.name AS "employeeName"
       FROM reports r
       JOIN employees e ON e.id = r.employee_id
       WHERE e.company_id = $1
         AND UPPER(r.report_no) = UPPER($2)
       LIMIT 1`,
      [req.session.user.companyId, req.params.reportNo]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: "Service Report not found.",
      });
    }

    return res.json(result.rows[0]);

  } catch (error) {
    console.error("Admin report search error:", error.message);

    return res.status(500).json({
      message: "Unable to search Service Report.",
    });
  }
});


// Admin: View or Download Service Report PDF
app.get("/api/admin/reports/:reportNo/pdf", async (req, res) => {
  try {
    if (!req.session.user || req.session.user.role !== "admin") {
      return res.status(403).json({
        message: "Admin access required.",
      });
    }

    const result = await pool.query(
      `SELECT r.pdf_path, r.report_data
 FROM reports r
 JOIN employees e ON e.id = r.employee_id
 WHERE e.company_id = $1
   AND UPPER(r.report_no) = UPPER($2)
 LIMIT 1`,
      [req.session.user.companyId, req.params.reportNo]
    );

    if (result.rows.length === 0 || !result.rows[0].pdf_path) {
      return res.status(404).json({
        message: "PDF not found.",
      });
    }

    const pdfPath = result.rows[0].pdf_path;

    if (!fs.existsSync(pdfPath)) {
      return res.status(404).json({
        message: "PDF file does not exist on server.",
      });
    }

    res.setHeader("Content-Type", "application/pdf");
   const disposition =
  req.query.download === "1" ? "attachment" : "inline";

const reportData = result.rows[0].report_data || {};

const customerName = String(reportData.customer || "Customer")
  .trim()
  .replace(/[^a-zA-Z0-9]+/g, "_")
  .replace(/^_+|_+$/g, "") || "Customer";

const downloadName = `${customerName}_${req.params.reportNo}.pdf`;

res.setHeader(
  "Content-Disposition",
  `${disposition}; filename="${downloadName}"`
);

    return res.sendFile(pdfPath);
  } catch (error) {
    console.error("Admin PDF error:", error.message);

    return res.status(500).json({
      message: "Unable to open PDF.",
    });
  }
});


// EMPLOYEE + ADMIN - VIEW / DOWNLOAD SAVED SERVICE REPORT PDF
app.get("/api/reports/:reportNo/pdf", async (req, res) => {
  try {
    const user = req.session.user;

    if (!user || !["employee", "admin"].includes(user.role)) {
      return res.status(403).json({
        message: "Access denied.",
      });
    }

    let result;

    if (user.role === "employee") {
      result = await pool.query(
       `SELECT pdf_path, report_data
 FROM reports
 WHERE employee_id = $1
   AND UPPER(report_no) = UPPER($2)
 LIMIT 1`,
        [user.id, req.params.reportNo]
      );
    } else {
      result = await pool.query(
        `SELECT r.pdf_path, r.report_data
 FROM reports r
 JOIN employees e ON e.id = r.employee_id
 WHERE e.company_id = $1
   AND UPPER(r.report_no) = UPPER($2)
 LIMIT 1`,
        [user.companyId, req.params.reportNo]
      );
    }

    if (result.rows.length === 0 || !result.rows[0].pdf_path) {
      return res.status(404).json({
        message: "Service Report PDF not found.",
      });
    }

    const pdfPath = result.rows[0].pdf_path;

    if (!fs.existsSync(pdfPath)) {
      return res.status(404).json({
        message: "PDF file does not exist on server.",
      });
    }

    const disposition =
      req.query.download === "1" ? "attachment" : "inline";

    res.setHeader("Content-Type", "application/pdf");
    const reportData = result.rows[0].report_data || {};

const customerName = String(reportData.customer || "Customer")
  .trim()
  .replace(/[^a-zA-Z0-9]+/g, "_")
  .replace(/^_+|_+$/g, "") || "Customer";

const safeReportNo = String(req.params.reportNo)
  .replace(/[^a-zA-Z0-9_-]/g, "_");

const downloadName = `${customerName}_${safeReportNo}.pdf`;

res.setHeader(
  "Content-Disposition",
  `${disposition}; filename="${downloadName}"`
);

    return res.sendFile(pdfPath);

  } catch (error) {
    console.error("Saved Service Report PDF error:", error.message);

    return res.status(500).json({
      message: "Unable to open Service Report PDF.",
    });
  }
});

// EMPLOYEE + ADMIN - GENERATE DRAFT SERVICE REPORT PDF
app.post("/api/reports/draft-pdf", checkCsrf, async (req, res) => {
  let tempPath;

  try {
    const user = req.session.user;

    if (!user || !["employee", "admin"].includes(user.role)) {
      return res.status(403).json({
        message: "Access denied.",
      });
    }

    const {
      reportNo,
      company,
      customer,
      address,
      department,
      machineId,
      callId,
      attemptNo,
      callType,
      engineer,
      reportedBy,
      date,
      time,
      commOn,
      problem,
      observation,
      inTime,
      outTime,
      status,
      engineerSign,
      userSign,
      officeSign,
      engineerSignature,
      customerSignature,
      parts,
      total,
    } = req.body;

    if (
      !reportNo?.trim() ||
      !customer?.trim() ||
      !address?.trim() ||
      !problem?.trim()
    ) {
      return res.status(400).json({
        message: "Please fill Report No., Customer, Address and Problem.",
      });
    }

    const reportData = {
      reportNo,
      company,
      customer,
      address,
      department,
      machineId,
      callId,
      attemptNo,
      callType,
      engineer,
      reportedBy,
      date,
      time,
      commOn,
      problem,
      observation,
      inTime,
      outTime,
      status,
      engineerSign,
      userSign,
      officeSign,
      engineerSignature,
      customerSignature,
      parts: Array.isArray(parts) ? parts : [],
      total,
    };

    tempPath = path.join(
      os.tmpdir(),
      `draft-service-report-${crypto.randomBytes(8).toString("hex")}.pdf`
    );

    await generateReportPDF(reportData, tempPath);

    const safeReportNo = String(reportNo).replace(/[^a-zA-Z0-9_-]/g, "_");

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="draft-service-report-${safeReportNo}.pdf"`
    );

    return res.sendFile(tempPath, (error) => {
      if (tempPath && fs.existsSync(tempPath)) {
        fs.unlink(tempPath, () => {});
      }

      if (error) {
        console.error("Draft Service Report send error:", error.message);

        if (!res.headersSent) {
          res.status(500).json({
            message: "Unable to send draft Service Report PDF.",
          });
        }
      }
    });
  } catch (error) {
    console.error("Draft Service Report PDF error:", error.message);

    if (tempPath && fs.existsSync(tempPath)) {
      fs.unlink(tempPath, () => {});
    }

    if (!res.headersSent) {
      return res.status(500).json({
        message: "Unable to generate draft Service Report PDF.",
      });
    }
  }
});

// CREATE CHALLAN - Employee and Admin
app.post("/api/challans", checkCsrf, async (req, res) => {
  try {
    const user = req.session.user;

    if (!user || !["admin", "employee"].includes(user.role)) {
      return res.status(403).json({ message: "Access denied" });
    }

    const {
      challanNo,
      callId,
      customerName,
      address,
      date,
      materials,
    } = req.body;

    if (!challanNo || !customerName || !address || !date) {
      return res.status(400).json({
        message: "Please fill all required fields",
      });
    }

    if (!Array.isArray(materials) || materials.length === 0) {
      return res.status(400).json({
        message: "Add at least one material",
      });
    }

    const cleanMaterials = materials.map((item) => {
      const qty = Number(item.qty);
      const rate = Number(item.rate);

      if (!item.material?.trim() || !Number.isFinite(qty) ||
          !Number.isFinite(rate) || qty <= 0 || rate < 0) {
        throw new Error("Invalid material details");
      }

      return {
        material: item.material.trim(),
        qty,
        rate,
        amount: Number((qty * rate).toFixed(2)),
      };
    });

    const total = Number(
      cleanMaterials.reduce((sum, item) => sum + item.amount, 0).toFixed(2)
    );

   // Check whether a challan already exists for this Call ID
if (callId) {
  const existingChallan = await pool.query(
    `SELECT id, challan_no
     FROM challans
     WHERE call_id = $1
       AND company_id = $2
     LIMIT 1`,
    [callId, user.companyId]
  );

  if (existingChallan.rows.length > 0) {
    return res.status(409).json({
      success: false,
      message: `A challan ($DIL1) already exists for this Call ID.`,
    });
  }
}

    const result = await pool.query(
      `INSERT INTO challans
       (challan_no, call_id, customer_name, address, challan_date,
        materials, total_amount, company_id, created_by, created_by_role)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING *`,
      [
        challanNo.trim(),
        callId || null,
        customerName.trim(),
        address.trim(),
        date,
        JSON.stringify(cleanMaterials),
        total,
        user.companyId,
        user.id,
        user.role,
      ]
    );

    res.status(201).json({
      message: "Challan saved successfully",
      challan: result.rows[0],
    });
  } catch (error) {
    console.error("Challan save error:", error);

    if (error.code === "23505") {
      return res.status(409).json({
        message: "This Challan Number already exists",
      });
    }

    res.status(400).json({
      message: error.message || "Unable to save challan",
    });
  }
});


// ADMIN - GET ALL CHALLANS
app.get("/api/admin/challans", async (req, res) => {
  try {
    const user = req.session.user;

    if (!user || user.role !== "admin") {
      return res.status(403).json({ message: "Access denied" });
    }

    const result = await pool.query(
      `SELECT c.*, e.name AS creator_name
       FROM challans c
       LEFT JOIN employees e ON e.id = c.created_by
       WHERE c.company_id = $1
       ORDER BY c.created_at DESC`,
      [user.companyId]
    );

    res.json(result.rows);
  } catch (error) {
    console.error("Fetch challans error:", error);
    res.status(500).json({ message: "Unable to fetch challans" });
  }
});

// ADMIN - VIEW / DOWNLOAD CHALLAN PDF
app.get("/api/admin/challans/:id/pdf", async (req, res) => {
  let tempPath;

  try {
    const user = req.session.user;

    if (!user || user.role !== "admin") {
      return res.status(403).json({
        message: "Access denied",
      });
    }

    const challanId = Number(req.params.id);

    if (!Number.isInteger(challanId) || challanId <= 0) {
      return res.status(400).json({
        message: "Invalid Challan ID",
      });
    }

    const result = await pool.query(
      `SELECT *
       FROM challans
       WHERE id = $1 AND company_id = $2`,
      [challanId, user.companyId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: "Challan not found",
      });
    }

    const challan = result.rows[0];

    const fileName = `challan-${challan.id}-${crypto.randomBytes(6).toString("hex")}.pdf`;

    tempPath = path.join(os.tmpdir(), fileName);

    await generateChallanPDF(challan, tempPath);

   const customerName = String(challan.customer_name || "Customer")
  .trim()
  .replace(/[^a-zA-Z0-9]+/g, "_")
  .replace(/^_+|_+$/g, "") || "Customer";

const safeChallanNo = String(challan.challan_no || challan.id)
  .trim()
  .replace(/[^a-zA-Z0-9_-]/g, "_");

const downloadName = `${customerName}_${safeChallanNo}.pdf`;
    const disposition =
      req.query.download === "1" ? "attachment" : "inline";

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `${disposition}; filename="${downloadName}"`
    );

    res.sendFile(tempPath, (error) => {
      fs.promises.unlink(tempPath).catch(() => {});

      if (error) {
        console.error("Challan PDF send error:", error);
      }
    });
  } catch (error) {
    console.error("Challan PDF Error:", error);

    if (tempPath) {
      fs.promises.unlink(tempPath).catch(() => {});
    }

    if (!res.headersSent) {
      res.status(500).json({
        message: "Unable to generate Challan PDF",
      });
    }
  }
});
// EMPLOYEE + ADMIN - VIEW / DOWNLOAD SAVED CHALLAN PDF
app.get("/api/challans/:id/pdf", async (req, res) => {
  let tempPath;

  try {
    const user = req.session.user;

    if (!user || !["admin", "employee"].includes(user.role)) {
      return res.status(403).json({ message: "Access denied" });
    }

    const challanId = Number(req.params.id);

    if (!Number.isInteger(challanId) || challanId <= 0) {
      return res.status(400).json({ message: "Invalid Challan ID" });
    }

    const result = await pool.query(
      `SELECT *
       FROM challans
       WHERE id = $1 AND company_id = $2`,
      [challanId, user.companyId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Challan not found" });
    }

    const challan = result.rows[0];

    const fileName = `challan-${challan.id}-${crypto.randomBytes(6).toString("hex")}.pdf`;
    tempPath = path.join(os.tmpdir(), fileName);

    await generateChallanPDF(challan, tempPath);

    res.setHeader("Content-Type", "application/pdf");
   const customerName = String(challan.customer_name || "Customer")
  .trim()
  .replace(/[^a-zA-Z0-9]+/g, "_")
  .replace(/^_+|_+$/g, "") || "Customer";

const safeChallanNo = String(challan.challan_no || challan.id)
  .trim()
  .replace(/[^a-zA-Z0-9_-]/g, "_");

const downloadName = `${customerName}_${safeChallanNo}.pdf`;

res.setHeader(
  "Content-Disposition",
  `attachment; filename="${downloadName}"`
);

    res.sendFile(tempPath, (error) => {
      fs.promises.unlink(tempPath).catch(() => {});
      if (error) console.error("Challan PDF send error:", error);
    });
  } catch (error) {
    console.error("Saved Challan PDF error:", error);

    if (tempPath) {
      fs.promises.unlink(tempPath).catch(() => {});
    }

    if (!res.headersSent) {
      res.status(500).json({ message: "Unable to generate Challan PDF" });
    }
  }
});

// EMPLOYEE + ADMIN - GENERATE DRAFT CHALLAN PDF
app.post("/api/challans/draft-pdf", checkCsrf, async (req, res) => {
  let tempPath;

  try {
    const user = req.session.user;

    if (!user || !["admin", "employee"].includes(user.role)) {
      return res.status(403).json({ message: "Access denied" });
    }

    const {
      challanNo,
      callId,
      customerName,
      address,
      date,
      materials,
    } = req.body;

    if (
      !challanNo?.trim() ||
      !customerName?.trim() ||
      !address?.trim() ||
      !date
    ) {
      return res.status(400).json({
        message: "Please fill all required fields",
      });
    }

    if (!Array.isArray(materials) || materials.length === 0) {
      return res.status(400).json({
        message: "Add at least one material",
      });
    }

    const cleanMaterials = materials.map((item) => {
      const qty = Number(item.qty);
      const rate = Number(item.rate);

      if (
        !item.material?.trim() ||
        !Number.isFinite(qty) ||
        !Number.isFinite(rate) ||
        qty <= 0 ||
        rate < 0
      ) {
        throw new Error("Invalid material details");
      }

      return {
        material: item.material.trim(),
        qty,
        rate,
        amount: Number((qty * rate).toFixed(2)),
      };
    });

    const total = Number(
      cleanMaterials
        .reduce((sum, item) => sum + item.amount, 0)
        .toFixed(2)
    );

    const draftChallan = {
      challan_no: challanNo.trim(),
      call_id: callId || null,
      customer_name: customerName.trim(),
      address: address.trim(),
      challan_date: date,
      materials: cleanMaterials,
      total_amount: total,
    };

    tempPath = path.join(
      os.tmpdir(),
      `draft-challan-${crypto.randomBytes(8).toString("hex")}.pdf`
    );

    await generateChallanPDF(draftChallan, tempPath);

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="draft-challan.pdf"'
    );

    res.sendFile(tempPath, (error) => {
      fs.promises.unlink(tempPath).catch(() => {});
      if (error) console.error("Draft Challan PDF send error:", error);
    });
  } catch (error) {
    console.error("Draft Challan PDF error:", error);

    if (tempPath) {
      fs.promises.unlink(tempPath).catch(() => {});
    }

    if (!res.headersSent) {
      res.status(400).json({
        message: error.message || "Unable to generate draft Challan PDF",
      });
    }
  }
});

// ADMIN - DASHBOARD REPORTS OVERVIEW
app.get("/api/admin/reports-overview", async (req, res) => {
  try {
    if (!req.session.user || req.session.user.role !== "admin") {
      return res.status(403).json({
        message: "Admin access required.",
      });
    }

    const companyId = req.session.user.companyId;

    const summaryResult = await pool.query(
      `SELECT
         COUNT(*) AS total_reports,
         COUNT(*) FILTER (
           WHERE LOWER(COALESCE(r.report_data->>'status', 'pending')) = 'completed'
         ) AS completed_reports,
         COUNT(*) FILTER (
           WHERE LOWER(COALESCE(r.report_data->>'status', 'pending')) <> 'completed'
         ) AS pending_reports
       FROM reports r
       JOIN employees e ON e.id = r.employee_id
       WHERE e.company_id = $1`,
      [companyId]
    );

    const recentResult = await pool.query(
      `SELECT
         r.id,
         r.report_no AS "reportNo",
         r.report_data AS "reportData",
         r.created_at AS "createdAt",
         COALESCE(r.report_data->>'status', 'Pending') AS status
       FROM reports r
       JOIN employees e ON e.id = r.employee_id
       WHERE e.company_id = $1
       ORDER BY r.created_at DESC
       LIMIT 5`,
      [companyId]
    );

    const summary = summaryResult.rows[0];

    return res.json({
      totalReports: Number(summary.total_reports),
      completedReports: Number(summary.completed_reports),
      pendingReports: Number(summary.pending_reports),
      totalValue: 0,
      recentReports: recentResult.rows,
    });

  } catch (error) {
    console.error("Reports overview error:", error.message);

    return res.status(500).json({
      message: "Unable to load reports overview.",
    });
  }
});

app.listen(PORT, () => {
  console.log(`Backend running at http://localhost:${PORT}`);
});