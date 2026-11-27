
import { useEffect, useState } from "react";
import SignatureCanvas from "react-signature-canvas";
import "./NewServiceReport.css";


const DRAFT_KEY = "service-report-draft";

const companies = [
  "Intense Technologies",
  "Intense Corporation",
  "Intense Fire Industries",
];

function readJSON(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

function blankForm(reportNo = "") {
  return {
    reportNo,
    company: companies[0],
    customer: "",
    address: "",
    department: "",
    machineId: "",
    callId: "",
    attemptNo: "",
    callType: "",
    engineer: "",
    reportedBy: "",
    date: new Date().toISOString().slice(0, 10),
    time: "",
    commOn: "",
    problem: "",
    observation: "",
    inTime: "",
    outTime: "",
    status: "Pending",
    engineerSign: "",
    userSign: "",
    officeSign: "",
  };
}

export default function NewServiceReport({
  onBack,
  initialData = null,
  readOnly = false,
}) {
  const reportInitialData = initialData?.reportData || initialData;

  const initialReportNo =
    initialData?.reportNo ||
    initialData?.report_no ||
    reportInitialData?.reportNo ||
    "";

 const [form, setForm] = useState(() => {
  if (reportInitialData) {
    return {
      ...blankForm(initialReportNo),
      ...reportInitialData,
      reportNo: initialReportNo,
    };
  }

  const draft = readJSON(DRAFT_KEY, null);

  if (draft?.form) {
    return {
      ...blankForm(""),
      ...draft.form,
      reportNo: "",
    };
  }

  return blankForm("");
});
  const [parts, setParts] = useState(() => {
    if (reportInitialData?.parts) {
      return reportInitialData.parts;
    }

    const draft = readJSON(DRAFT_KEY, null);
    return draft?.parts || [
      { description: "", qty: 1, price: 0 },
    ];
  });

  const [message, setMessage] = useState("");
  const [loggedInUser, setLoggedInUser] = useState(null);
  const [savedReportNo, setSavedReportNo] = useState(initialReportNo);
  const [sharing, setSharing] = useState(false);

 const [engineerSignature, setEngineerSignature] = useState(() => {
  const draft = readJSON(DRAFT_KEY, null);
  return reportInitialData?.engineerSignature || draft?.engineerSignature || "";
});

const [customerSignature, setCustomerSignature] = useState(() => {
  const draft = readJSON(DRAFT_KEY, null);
  return reportInitialData?.customerSignature || draft?.customerSignature || "";
});

useEffect(() => {
  if (engineerSignature && window.engineerSignaturePad) {
    window.engineerSignaturePad.fromDataURL(engineerSignature);
  }

  if (customerSignature && window.customerSignaturePad) {
    window.customerSignaturePad.fromDataURL(customerSignature);
  }
}, [engineerSignature, customerSignature]);

useEffect(() => {
  const loadLoggedInUser = async () => {
    try {
      const response = await fetch("/api/auth/me", {
        credentials: "include",
      });

      if (!response.ok) {
        throw new Error("Unable to load employee details.");
      }

      const data = await response.json();
      setLoggedInUser(data.user);
    } catch (error) {
      console.error("Login user error:", error);
    }
  };

  loadLoggedInUser();
}, []);


  const findServiceCall = async () => {
    const enteredCallId = form.callId.trim();

    if (!enteredCallId) return;

    try {
      setMessage("Searching Service Call...");

      const response = await fetch("/api/service-calls", {
        credentials: "include",
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Unable to search Service Call.");
      }

      const matchedCall = (data.calls || []).find(
      (call) => String(call.id) === enteredCallId
       );

      if (!matchedCall) {
        setMessage("Service Call ID not found.");
        return;
      }

   setForm((old) => ({
  ...old,
  callId: String(matchedCall.id),
  customer: matchedCall.customer_name || old.customer,
  address: matchedCall.site_address || old.address,
  problem: matchedCall.problem_description || old.problem,

  reportedBy: matchedCall.reported_by || old.reportedBy,
  commOn: matchedCall.communication_on || old.commOn,
  attemptNo: Number(matchedCall.attempt_count || 0) + 1,
  callType:
    matchedCall.call_type === "Complaint"
      ? "Breakdown"
      : matchedCall.call_type === "Maintenance"
      ? "Preventive Maintenance"
      : matchedCall.call_type === "Inspection"
      ? "Inspection"
      : matchedCall.call_type || old.callType,
}));

      setMessage("Service Call details filled successfully.");
    } catch (error) {
      setMessage(error.message);
    }
  };


  const update = (name, value) => {
    if (readOnly) return;

    setForm((old) => ({ ...old, [name]: value }));
    setMessage("");
  };

  const updatePart = (index, name, value) => {
    if (readOnly) return;

    setParts((old) =>
      old.map((part, i) =>
        i === index ? { ...part, [name]: value } : part
      )
    );
  };

  const addPart = () => {
    if (readOnly) return;

    setParts((old) => [
      ...old,
      { description: "", qty: 1, price: 0 },
    ]);
  };

  const removePart = (index) => {
    if (readOnly) return;

    setParts((old) => old.filter((_, i) => i !== index));
  };

  const total = parts.reduce(
    (sum, part) =>
      sum +
      (Number(part.qty) || 0) * (Number(part.price) || 0),
    0
  );

  const saveDraft = () => {
    if (readOnly) return;

    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
  form: {
    ...form,
    reportNo: "",
  },
  parts,
  engineerSignature,
  customerSignature,
})
    );

    setMessage("Draft saved successfully.");
  };

  const shareReportPDF = async (type) => {
  if (sharing) return;

  try {
    setSharing(true);
    setMessage("Preparing Service Report PDF...");

    let response;
    let fileName;
    let reportNo;

    if (type === "draft") {
      if (
        !form.customer?.trim() ||
        !form.address?.trim() ||
        !form.problem?.trim()
      ) {
        throw new Error("Please fill Customer, Address and Problem.");
      }

      const csrfResponse = await fetch("/api/csrf", {
        credentials: "include",
      });

      const csrfData = await csrfResponse.json();

      if (!csrfResponse.ok || !csrfData.csrfToken) {
        throw new Error("Unable to verify security token.");
      }

      response = await fetch("/api/reports/draft-pdf", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfData.csrfToken,
        },
        body: JSON.stringify({
          ...form,
          reportNo: "DRAFT",
          engineerSignature,
          customerSignature,
          parts,
          total,
        }),
      });

      fileName = "draft-service-report.pdf";
      reportNo = "DRAFT";
    } else {
      if (!savedReportNo) {
        throw new Error("No saved Service Report available.");
      }

      response = await fetch(
        `/api/reports/${encodeURIComponent(savedReportNo)}/pdf`,
        { credentials: "include" }
      );

      fileName = `service-report-${savedReportNo}.pdf`;
      reportNo = savedReportNo;
    }

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(
        errorData.message || "Unable to generate Service Report PDF."
      );
    }

    const blob = await response.blob();
    const file = new File([blob], fileName, {
      type: "application/pdf",
    });

    if (
      navigator.share &&
      navigator.canShare &&
      navigator.canShare({ files: [file] })
    ) {
      await navigator.share({
        files: [file],
        title: "Intense Technologies Service Report",
        text: `Service Report No. ${reportNo}`,
      });

      setMessage("PDF shared successfully.");
    } else {
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");

      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();

      URL.revokeObjectURL(url);

      window.open(
        `https://wa.me/?text=${encodeURIComponent(
          `Intense Technologies - Service Report No. ${reportNo}`
        )}`,
        "_blank"
      );

      setMessage("PDF downloaded. Attach the downloaded PDF in WhatsApp.");
    }
  } catch (error) {
    if (error.name === "AbortError") {
      setMessage("PDF sharing cancelled.");
    } else {
      console.error("Service Report sharing error:", error);
      setMessage(error.message || "Unable to share PDF.");
    }
  } finally {
    setSharing(false);
  }
};
  const handleSubmit = async (event) => {
  event.preventDefault();

  if (readOnly) return;

  const currentTime = new Date().toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  const updatedForm = {
    ...form,
    outTime: currentTime,
  };

  const requiredFields = [
    "customer",
    "address",
    "department",
    "date",
    "problem",
    "observation",
    "inTime",
    "outTime",
    "status",
  ];

  const missing = requiredFields.filter(
    (field) => !String(updatedForm[field] || "").trim()
  );

  if (missing.length) {
    setMessage("Please complete all required fields.");
    return;
  }

  if (!engineerSignature || !customerSignature) {
    setMessage("Please complete both digital signatures.");
    return;
  }

  try {
    setMessage("Saving service report...");

    const csrfResponse = await fetch("/api/csrf", {
  credentials: "include",
});

const csrfData = await csrfResponse.json();

if (!csrfResponse.ok || !csrfData.csrfToken) {
  throw new Error("Unable to verify security token. Please refresh and try again.");
}

const response = await fetch("/api/reports", {
  method: "POST",
  credentials: "include",
  headers: {
    "Content-Type": "application/json",
    "X-CSRF-Token": csrfData.csrfToken,
  },

      body: JSON.stringify({
        ...updatedForm,
        engineer: form.engineer,
        engineerSignature,
        customerSignature,
        parts,
        total,
        submittedAt: new Date().toISOString(),
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.message || "Unable to save report.");
    }

    localStorage.removeItem(DRAFT_KEY);

    const assignedReportNo = data.report.report_no;

    setSavedReportNo(assignedReportNo);

    setMessage(
      `Service report ${assignedReportNo} saved successfully.`
    );

    setForm(blankForm(""));
    setParts([{ description: "", qty: 1, price: 0 }]);

    window.engineerSignaturePad?.clear();
    window.customerSignaturePad?.clear();

    setEngineerSignature("");
    setCustomerSignature("");

  } catch (error) {
    console.error("Report submission error:", error);
    setMessage(error.message || "Unable to save service report.");
  }
};

    return (
  <main className="service-report-page">

<header className="service-report-header">

  <div className="header-left">
    <img
      src="/intense-logo.png"
      alt="Intense Technologies Logo"
      className="report-logo"
    />

    <div className="company-info">
      <h1>INTENSE TECHNOLOGIES</h1>

      <div className="company-contact">
        Cell: 8083272272 | Email: mail.intensegroup@gmail.com
      </div>

      <div className="company-options">
        {companies.map((company) => (
          <label className="company-option" key={company}>
            <input
              type="radio"
              name="company"
              value={company}
              checked={form.company === company}
              onChange={() => update("company", company)}
              disabled={readOnly}
            />
            {company}
          </label>
        ))}
      </div>
      <div className="report-number">
  {form.reportNo || " SR-NO"}
</div>
    </div>
  </div>
</header>
  

      <form onSubmit={handleSubmit}>
        {/* Admin mode मध्ये सर्व fields आपोआप disabled होतील */}
        <fieldset
          disabled={readOnly}
          className="report-fields"
        >
          <section className="report-section">
            <h2>Customer Details</h2>

            <div className="report-grid">
              <div className="report-field">
                <label>Customer Name *</label>
                <input
                  required
                  value={form.customer}
                  onChange={(e) =>
                    update("customer", e.target.value)
                  }
                />
              </div>

              <div className="report-field">
                <label>Department *</label>
                <input
                  required
                  value={form.department}
                  onChange={(e) =>
                    update("department", e.target.value)
                  }
                />
              </div>

              <div className="report-field full-width">
                <label>Address *</label>
                <textarea
                  required
                  value={form.address}
                  onChange={(e) =>
                    update("address", e.target.value)
                  }
                />
              </div>

              <div className="report-field">
                <label>Machine ID</label>
                <input
                  value={form.machineId}
                  onChange={(e) =>
                    update("machineId", e.target.value)
                  }
                />
              </div>

             <div className="report-field">
               <label>Call ID</label>
               <input
               value={form.callId}
               onChange={(e) => update("callId", e.target.value)}
               onBlur={findServiceCall}
               placeholder="Enter CALL-000001"
               />
               </div>

              <div className="report-field">
              <label>Attempt No.</label>
              <input
              value={form.attemptNo}
               readOnly
               />
               </div>

             <div className="report-field">
  <label>Call Type</label>
  <select
    value={form.callType}
    onChange={(e) =>
      update("callType", e.target.value)
    }
  >
    <option value="">Select Call Type</option>
    <option value="Installation">C</option>
    <option value="Breakdown">A</option>
    <option value="Preventive Maintenance">W</option>
    <option value="Inspection">Inspection</option>
  </select>
</div>

              <div className="report-field">
                <label>Reported By</label>
                <input
                  value={form.reportedBy}
                  onChange={(e) =>
                    update("reportedBy", e.target.value)
                  }
                />
              </div>

              <div className="report-field">
                <label>Date *</label>
                <input
                  type="date"
                  required
                  value={form.date}
                  onChange={(e) =>
                    update("date", e.target.value)
                  }
                />
              </div>

              <div className="report-field">
                <label>Time</label>
                <input
                  type="time"
                  value={form.time}
                  onChange={(e) =>
                    update("time", e.target.value)
                  }
                />
              </div>

              <div className="report-field">
                <label>Communication On</label>
                <input
                  value={form.commOn}
                  onChange={(e) =>
                    update("commOn", e.target.value)
                  }
                />
              </div>

              <div className="report-field full-width">
                <label>Description / Problem *</label>
                <textarea
                  required
                  value={form.problem}
                  onChange={(e) =>
                    update("problem", e.target.value)
                  }
                />
              </div>

              <div className="report-field full-width">
                <label>Observation *</label>
                <textarea
                  required
                  value={form.observation}
                  onChange={(e) =>
                    update("observation", e.target.value)
                  }
                />
              </div>
            </div>
          </section>

          <section className="report-section">
            <h2>Parts / Materials</h2>

            <div className="parts-table-wrap">
              <table className="parts-table">
                <thead>
                  <tr>
                    <th>Description</th>
                    <th>Qty</th>
                    <th>Unit Price</th>
                    <th>Amount</th>
                    {!readOnly && <th>Action</th>}
                  </tr>
                </thead>

                <tbody>
                  {parts.map((part, index) => (
                    <tr key={index}>
                      <td>
                        <input
                          aria-label="Part description"
                          value={part.description}
                          onChange={(e) =>
                            updatePart(
                              index,
                              "description",
                              e.target.value
                            )
                          }
                        />
                      </td>

                      <td>
                        <input
                          aria-label="Quantity"
                          type="number"
                          min="0"
                          value={part.qty}
                          onChange={(e) =>
                            updatePart(
                              index,
                              "qty",
                              e.target.value
                            )
                          }
                        />
                      </td>

                      <td>
                        <input
                          aria-label="Unit price"
                          type="number"
                          min="0"
                          step="0.01"
                          value={part.price}
                          onChange={(e) =>
                            updatePart(
                              index,
                              "price",
                              e.target.value
                            )
                          }
                        />
                      </td>

                      <td>
                        {(
                          (Number(part.qty) || 0) *
                          (Number(part.price) || 0)
                        ).toFixed(2)}
                      </td>

                      {!readOnly && (
                        <td>
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => removePart(index)}
                            disabled={parts.length === 1}
                          >
                            Remove
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="parts-actions">
              {!readOnly && (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={addPart}
                >
                  + Add Part
                </button>
              )}

              <strong>Total: ₹{total.toFixed(2)}</strong>
            </div>
          </section>

          <section className="report-section">
            <h2>Service Details</h2>

            <div className="report-grid">
            <div className="report-field">
  <label>Engineer Name *</label>
  <input
    required
    value={form.engineer}
    onChange={(e) => update("engineer", e.target.value)}
    placeholder="Enter Engineer Name"
  />
</div>
              <div className="report-field">
                <label>Status *</label>
                <select
                  required
                  value={form.status}
                  onChange={(e) =>
                    update("status", e.target.value)
                  }
                >
                  <option value="Pending">Pending</option>
                  <option value="Completed">Completed</option>
                </select>
              </div>

              <div className="report-field">
                <label>In Time *</label>
                <input
                  type="time"
                  required
                  value={form.inTime}
                  onChange={(e) =>
                    update("inTime", e.target.value)
                  }
                />
              </div>

              <div className="report-field">
  <label>Out Time </label>
  <input
    type="time"
    value={form.outTime}
    readOnly
  />
</div>
            </div>
          </section>

          <section className="report-section">
            <h2>Signatures</h2>

           <div className="report-grid">

  <div className="report-field full-width">
    <label>Engineer Digital Signature *</label>

    <SignatureCanvas
      ref={(ref) => (window.engineerSignaturePad = ref)}
      penColor="black"
     canvasProps={{
  width: 500,
  height: 150,
  className: "signature-canvas",
  style: {
    pointerEvents: readOnly ? "none" : "auto",
  },
}}
      onEnd={() => {
        const pad = window.engineerSignaturePad;
        if (pad && !pad.isEmpty()) {
          setEngineerSignature(pad.toDataURL("image/png"));
        }
      }}
    />

    <button
      type="button"
      className="secondary-button"
      onClick={() => {
        window.engineerSignaturePad?.clear();
        setEngineerSignature("");
      }}
    >
      Clear Engineer Signature
    </button>
  </div>

  <div className="report-field full-width">
    <label>Customer Digital Signature *</label>

    <SignatureCanvas
      ref={(ref) => (window.customerSignaturePad = ref)}
      penColor="black"
      canvasProps={{
        width: 500,
        height: 150,
        className: "signature-canvas",
      }}
      onEnd={() => {
        const pad = window.customerSignaturePad;
        if (pad && !pad.isEmpty()) {
          setCustomerSignature(pad.toDataURL("image/png"));
        }
      }}
    />

    <button
      type="button"
      className="secondary-button"
      onClick={() => {
        window.customerSignaturePad?.clear();
        setCustomerSignature("");
      }}
    >
      Clear Customer Signature
    </button>
  </div>

  <div className="report-field">
    <label>Office Sign</label>
    <input
      value={form.officeSign}
      onChange={(e) => update("officeSign", e.target.value)}
    />
  </div>

</div>
          </section>
        </fieldset>

        {message && (
          <p className="report-message" role="status">
            {message}
          </p>
        )}

        <div className="report-actions">
          {!readOnly && (
            <>
              <button
                type="button"
                className="secondary-button"
                onClick={saveDraft}
              >
                Save Draft
              </button>

              <button
                type="submit"
                className="primary-button"
              >
                Submit Report
              </button>
            </>
          )}

          {onBack && (
            <button
              type="button"
              className="secondary-button"
              onClick={onBack}
            >
              Back
            </button>
          )}
        </div>
      </form>

      <footer className="service-report-footer">
        <p>Intense Technologies | Service Report</p>

       
<div className="footer-share-options">
  <button
    type="button"
    className="secondary-button"
    onClick={() => window.print()}
  >
    Print / Save PDF
  </button>

  {!readOnly && (
    <button
      type="button"
      className="secondary-button"
      onClick={() => shareReportPDF("draft")}
      disabled={sharing}
    >
      {sharing ? "Preparing PDF..." : "Share Draft PDF"}
    </button>
  )}

  <button
    type="button"
    className="secondary-button"
    onClick={() => shareReportPDF("saved")}
    disabled={sharing || !savedReportNo}
  >
    Share Saved Report PDF
  </button>

</div>

      </footer>
    </main>
  );
}
