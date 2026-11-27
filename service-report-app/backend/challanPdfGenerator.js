
const PDFDocument = require("pdfkit");
const fs = require("fs");
const path = require("path");

function generateChallanPDF(challan, filePath) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: "A4",
        margins: { top: 18, bottom: 18, left: 35, right: 35 },
      });

      const stream = fs.createWriteStream(filePath);
      doc.pipe(stream);

      const left = 35;
      const pageWidth = 525;
      const right = left + pageWidth;

      const blue = "#174A7E";
      const teal = "#159B9A";
      const lightBlue = "#EAF4FA";
      const text = "#222222";
      const border = "#174A7E";

      const safe = (value) =>
        value === undefined || value === null || value === ""
          ? "—"
          : String(value);

      const formatDate = (value) => {
        if (!value) return "—";

        const date = new Date(value);

        if (Number.isNaN(date.getTime())) return String(value);

        return new Intl.DateTimeFormat("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
          timeZone: "Asia/Kolkata",
        }).format(date);
      };

      const logoPath = path.join(
        __dirname,
        "..",
        "public",
        "intense-logo.png"
      );

      let materials = Array.isArray(challan.materials)
        ? challan.materials
        : [];

      if (typeof challan.materials === "string") {
        try {
          materials = JSON.parse(challan.materials);
          if (!Array.isArray(materials)) materials = [];
        } catch {
          materials = [];
        }
      }

      // ONE CHALLAN COPY
      function drawChallanCopy(topY, copyLabel) {
        const copyHeight = 390;

        // OUTER DOUBLE BORDER
        doc.roundedRect(left, topY, pageWidth, copyHeight, 10)
          .lineWidth(1.8)
          .stroke(blue);

        doc.roundedRect(left + 5, topY + 5, pageWidth - 10, copyHeight - 10, 7)
          .lineWidth(0.7)
          .stroke(teal);

        // HEADER
        if (fs.existsSync(logoPath)) {
          doc.image(logoPath, left + 14, topY + 10, {
            fit: [65, 43],
          });
        }

        doc.font("Helvetica-Bold")
          .fontSize(22)
          .fillColor(blue)
          .text("CHALLAN", left, topY + 10, {
            width: pageWidth,
            align: "center",
          });

        doc.font("Helvetica-Bold")
          .fontSize(9)
          .fillColor(teal)
          .text("INTENSE TECHNOLOGIES", left, topY + 37, {
            width: pageWidth,
            align: "center",
          });

        // COPY LABEL
        doc.font("Helvetica-Bold")
          .fontSize(9)
          .fillColor(blue)
          .text(copyLabel, left + 365, topY + 12, {
            width: 145,
            align: "right",
          });

        // DATE
        doc.font("Helvetica-Bold")
          .fontSize(9)
          .fillColor(text)
          .text(
            "Date: " + formatDate(challan.challan_date || challan.date),
            left + 300,
            topY + 48,
            {
              width: 210,
              align: "right",
            }
          );

        // TITLE LINE
        doc.moveTo(left + 12, topY + 68)
          .lineTo(right - 12, topY + 68)
          .lineWidth(1.2)
          .stroke(teal);

        // CUSTOMER AND CHALLAN DETAILS
        const gap = 12;
        const colWidth = (pageWidth - 30 - gap) / 2;
        const boxY = topY + 78;
        const boxHeight = 65;

        function drawInfoBox(x, title, fields) {
          doc.roundedRect(x, boxY, colWidth, boxHeight, 5)
            .fillAndStroke(lightBlue, border);

          doc.font("Helvetica-Bold")
            .fontSize(9)
            .fillColor(blue)
            .text(title, x + 8, boxY + 7);

          let fieldY = boxY + 25;

          fields.forEach(([label, value]) => {
            doc.font("Helvetica-Bold")
              .fontSize(7.5)
              .fillColor(text)
              .text(label + ": ", x + 8, fieldY, {
                continued: true,
              });

            doc.font("Helvetica")
              .fontSize(7.5)
              .text(safe(value), {
                width: colWidth - 18,
                ellipsis: true,
              });

            fieldY += 17;
          });
        }

        drawInfoBox(left + 10, "CUSTOMER DETAILS", [
          ["Customer Name", challan.customer_name || challan.customerName],
          ["Address", challan.address],
        ]);

        drawInfoBox(left + 10 + colWidth + gap, "CHALLAN DETAILS", [
          ["Challan No.", challan.challan_no || challan.challanNo],
          ["Call ID", challan.call_id || challan.callId],
        ]);

        // MATERIAL TABLE HEADING
        const headingY = topY + 151;

        doc.roundedRect(left + 10, headingY, pageWidth - 20, 19, 3)
          .fill(teal);

        doc.font("Helvetica-Bold")
          .fontSize(9)
          .fillColor("#FFFFFF")
          .text("MATERIAL DETAILS", left + 17, headingY + 5);

        // TABLE COLUMNS
        const columns = [
          { title: "Sr. No.", x: left + 10, width: 55 },
          { title: "Material", x: left + 65, width: 205 },
          { title: "Qty", x: left + 270, width: 55 },
          { title: "Rate", x: left + 325, width: 80 },
          { title: "Amount", x: left + 405, width: 110 },
        ];

        const tableY = headingY + 19;
        const headerHeight = 20;

        columns.forEach((col) => {
          doc.rect(col.x, tableY, col.width, headerHeight)
            .fillAndStroke(lightBlue, border);

          doc.font("Helvetica-Bold")
            .fontSize(8)
            .fillColor(blue)
            .text(col.title, col.x + 3, tableY + 6, {
              width: col.width - 6,
              align: "center",
            });
        });

        // MATERIAL ROWS
        const rowItems = materials.length > 0
          ? materials
          : [{ material: "No materials", qty: "", rate: 0, amount: 0 }];

        const footerY = topY + 370;
        const maxRowsHeight = Math.max(
          8,
          footerY - tableY - headerHeight - 42
        );

        const rowHeight = Math.min(
          19,
          maxRowsHeight / rowItems.length
        );

        let total = 0;

        rowItems.forEach((item, index) => {
          const qty = Number(item.qty || 0);
          const rate = Number(item.rate || 0);
          const amount = Number(
            item.amount !== undefined ? item.amount : qty * rate
          );

          total += amount;

          const values = [
            String(index + 1),
            safe(item.material),
            safe(item.qty),
            rate.toFixed(2),
            amount.toFixed(2),
          ];

          const rowY = tableY + headerHeight + index * rowHeight;
          const fontSize = Math.max(5, Math.min(8, rowHeight * 0.48));

          columns.forEach((col, i) => {
            doc.rect(col.x, rowY, col.width, rowHeight)
              .lineWidth(0.6)
              .stroke(border);

            doc.font("Helvetica")
              .fontSize(fontSize)
              .fillColor(text)
              .text(values[i], col.x + 3, rowY + Math.max(2, (rowHeight - fontSize) / 2), {
                width: col.width - 6,
                align: i === 1 ? "left" : "center",
                ellipsis: true,
              });
          });
        });

        // TOTAL
        const savedTotal = Number(challan.total_amount);
        const finalTotal = Number.isFinite(savedTotal)
          ? savedTotal
          : total;

        const totalY =
          tableY + headerHeight + rowItems.length * rowHeight + 5;

        doc.roundedRect(left + 300, totalY, 215, 27, 4)
          .fillAndStroke(lightBlue, teal);

        doc.font("Helvetica-Bold")
          .fontSize(10)
          .fillColor(blue)
          .text(
            "TOTAL: Rs. " + finalTotal.toFixed(2),
            left + 308,
            totalY + 8,
            {
              width: 199,
              align: "center",
            }
          );

        // FOOTER
        doc.font("Helvetica-Bold")
          .fontSize(8)
          .fillColor(blue)
          .text(
            "INTENSE TECHNOLOGIES | SERVICE REPORT",
            left + 10,
            footerY,
            {
              width: pageWidth - 20,
              align: "center",
            }
          );
      }

      // TOP: OFFICE COPY
      drawChallanCopy(18, "OFFICE COPY");

      // CUTTING LINE
      doc.save();
      doc.strokeColor("#888888")
        .lineWidth(0.8)
        .dash(4, { space: 4 })
        .moveTo(35, 421)
        .lineTo(560, 421)
        .stroke();
      doc.undash();
      doc.restore();

      // BOTTOM: CUSTOMER COPY
      drawChallanCopy(434, "CUSTOMER COPY");

      doc.end();

      stream.on("finish", () => resolve(filePath));
      stream.on("error", reject);
    } catch (error) {
      reject(error);
    }
  });
}

module.exports = { generateChallanPDF };
