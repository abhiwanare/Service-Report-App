const fs = require("fs");
const path = require("path");

const reportsDirectory = path.join(
  __dirname,
  "uploads",
  "reports"
);

function ensureReportsDirectory() {
  fs.mkdirSync(reportsDirectory, { recursive: true });
}

function getReportPDFPath(reportNo) {
  ensureReportsDirectory();

  const safeReportNo = String(reportNo).replace(/[^a-zA-Z0-9_-]/g, "_");

  return path.join(
    reportsDirectory,
    `service-report-${safeReportNo}.pdf`
  );
}

module.exports = {
  getReportPDFPath,
};