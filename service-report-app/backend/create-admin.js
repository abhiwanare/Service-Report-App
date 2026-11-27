
require("dotenv").config();

const bcrypt = require("bcrypt");
const pool = require("./database");
const readline = require("readline");

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

function ask(question) {
  return new Promise((resolve) => rl.question(question, resolve));
}

async function main() {
  const client = await pool.connect();

  try {
    const companyName = (await ask("Company name: ")).trim();
    const name = (await ask("Admin name: ")).trim();
    const mobile = (await ask("Admin mobile (10 digits): ")).trim();
    const password = await ask("Create admin password (12+ characters): ");

    if (
      !companyName ||
      !name ||
      !/^\d{10}$/.test(mobile) ||
      password.length < 12
    ) {
      throw new Error(
        "Company name and admin name are required; mobile must be 10 digits and password at least 12 characters."
      );
    }

    await client.query("BEGIN");

    const existing = await client.query(
      "SELECT id FROM employees WHERE mobile = $1",
      [mobile]
    );

    if (existing.rowCount > 0) {
      throw new Error("This mobile number is already registered.");
    }

    const companyResult = await client.query(
      "INSERT INTO companies (company_name) VALUES ($1) RETURNING id",
      [companyName]
    );

    const companyId = companyResult.rows[0].id;
    const passwordHash = await bcrypt.hash(password, 12);

    await client.query(
      `INSERT INTO employees
       (name, mobile, password_hash, role, company_id)
       VALUES ($1, $2, $3, 'admin', $4)`,
      [name, mobile, passwordHash, companyId]
    );

    await client.query("COMMIT");

    console.log("Company and Company Admin created successfully.");
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Creation failed:", error.message);
    process.exitCode = 1;
  } finally {
    client.release();
    rl.close();
    await pool.end();
  }
}

main();
