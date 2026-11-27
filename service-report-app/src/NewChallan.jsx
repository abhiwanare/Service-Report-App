
import "./NewChallan.css";
import { useState } from "react";

function NewChallan({ onBack, role = "employee" }) {
  const [form, setForm] = useState({
    challanNo: "",
    callId: "",
    customerName: "",
    address: "",
    date: new Date().toISOString().slice(0, 10),
  });

  const [materials, setMaterials] = useState([
    { material: "", qty: 1, rate: 0 },
  ]);

  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [savedChallanId, setSavedChallanId] = useState(null);
const [sharing, setSharing] = useState(false);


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
      customerName: matchedCall.customer_name || old.customerName,
      address: matchedCall.site_address || old.address,
    }));

    setMessage("Service Call details filled successfully.");
  } catch (error) {
    setMessage(error.message);
  }
};


  const updateForm = (name, value) => {
  setSavedChallanId(null);
  setForm((old) => ({ ...old, [name]: value }));
};
  const updateMaterial = (index, name, value) => {
  setSavedChallanId(null);

  setMaterials((old) =>
    old.map((item, i) =>
      i === index ? { ...item, [name]: value } : item
    )
  );
};

 const addMaterial = () => {
  setSavedChallanId(null);

  setMaterials((old) => [
    ...old,
    { material: "", qty: 1, rate: 0 },
  ]);
};

const removeMaterial = (index) => {
  setSavedChallanId(null);
  setMaterials((old) => old.filter((_, i) => i !== index));
};

  const total = materials.reduce(
    (sum, item) =>
      sum + (Number(item.qty) || 0) * (Number(item.rate) || 0),
    0
  );

  const handleSave = async () => {
  setMessage("");

  if (
    !form.challanNo.trim() ||
    !form.customerName.trim() ||
    !form.address.trim() ||
    !form.date
  ) {
    setMessage("Please fill all required fields.");
    return;
  }

  if (
    materials.some(
      (item) =>
        !item.material.trim() ||
        !Number.isFinite(Number(item.qty)) ||
        !Number.isFinite(Number(item.rate)) ||
        Number(item.qty) <= 0 ||
        Number(item.rate) < 0
    )
  ) {
    setMessage("Please enter valid material details.");
    return;
  }

  try {
    setSaving(true);

    const csrfResponse = await fetch("/api/csrf", {
      credentials: "include",
    });

    if (!csrfResponse.ok) {
      throw new Error("Unable to get security token.");
    }

    const csrfData = await csrfResponse.json();

    const response = await fetch("/api/challans", {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrfData.csrfToken,
      },
      body: JSON.stringify({
        ...form,
        materials,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.message || "Challan could not be saved.");
    }

    setSavedChallanId(data.challan.id);
    alert(data.message || "Challan saved successfully!");

  } catch (error) {
    setMessage(error.message);
  } finally {
    setSaving(false);
  }
};

  const shareChallanPDF = async (type) => {
  setMessage("");

  if (
    !form.challanNo.trim() ||
    !form.customerName.trim() ||
    !form.address.trim() ||
    !form.date ||
    materials.length === 0
  ) {
    setMessage("Please fill all required fields before sharing.");
    return;
  }

  try {
    setSharing(true);

    let response;

    if (type === "saved") {
      if (!savedChallanId) {
        throw new Error("Please save the Challan first.");
      }

      response = await fetch(
        `/api/challans/${savedChallanId}/pdf`,
        { credentials: "include" }
      );
    } else {
      const csrfResponse = await fetch("/api/csrf", {
        credentials: "include",
      });

      if (!csrfResponse.ok) {
        throw new Error("Unable to get security token.");
      }

      const csrfData = await csrfResponse.json();

      response = await fetch("/api/challans/draft-pdf", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfData.csrfToken,
        },
        body: JSON.stringify({
          ...form,
          materials,
        }),
      });
    }

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.message || "PDF generation failed.");
    }

    const blob = await response.blob();

    const fileName =
      type === "saved"
        ? `challan-${savedChallanId}.pdf`
        : `draft-challan-${form.challanNo}.pdf`;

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
        title: "Intense Technologies - Challan",
        text: `Challan No: ${form.challanNo}`,
      });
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
          `Intense Technologies - Challan No: ${form.challanNo}`
        )}`,
        "_blank"
      );

      alert(
        "PDF downloaded. Please attach the downloaded PDF manually in WhatsApp."
      );
    }
  } catch (error) {
    if (error.name !== "AbortError") {
      setMessage(error.message || "Unable to share PDF.");
    }
  } finally {
    setSharing(false);
  }
};
  return (
    <div className="challan-page">
      <div className="challan-header">
        <div className="challan-header-top">
          <div className="challan-logo">
            <img
              src="/intense-logo.png"
              alt="Intense Technologies Logo"
            />
          </div>

          <div className="challan-title-section">
            <h1>CHALLAN</h1>

            <div className="challan-date">
              <label>Date:</label>
              <input
                type="date"
                value={form.date}
                onChange={(e) => updateForm("date", e.target.value)}
              />
            </div>
          </div>

          <div className="challan-header-space"></div>
        </div>

        <div className="challan-header-details">
          <div className="challan-customer-details">
            <h3>Customer Details</h3>

            <label>Customer Name</label>
            <input
              value={form.customerName}
              onChange={(e) =>
                updateForm("customerName", e.target.value)
              }
            />

            <label>Address</label>
            <textarea
              value={form.address}
              onChange={(e) =>
                updateForm("address", e.target.value)
              }
            />
          </div>

          <div className="challan-number-details">
            <h3>Challan Details</h3>

            <label>Challan No.</label>
            <input
              value={form.challanNo}
              onChange={(e) =>
                updateForm("challanNo", e.target.value)
              }
            />

            <label>Call ID</label>
           <input
             value={form.callId}
             onChange={(e) =>
             updateForm("callId", e.target.value)
           }
             onBlur={findServiceCall}
             placeholder="Enter Call ID (e.g. 1)"
           />
          </div>
        </div>
      </div>

      <h2>Material Details</h2>

      <table border="1" cellPadding="10">
        <thead>
          <tr>
            <th>Sr. No.</th>
            <th>Material</th>
            <th>Qty</th>
            <th>Rate</th>
            <th>Amount</th>
            <th>Action</th>
          </tr>
        </thead>

        <tbody>
          {materials.map((item, index) => (
            <tr key={index}>
              <td>{index + 1}</td>

              <td>
                <input
                  value={item.material}
                  onChange={(e) =>
                    updateMaterial(index, "material", e.target.value)
                  }
                />
              </td>

              <td>
                <input
                  type="number"
                  min="1"
                  value={item.qty}
                  onChange={(e) =>
                    updateMaterial(index, "qty", e.target.value)
                  }
                />
              </td>

              <td>
                <input
                  type="number"
                  min="0"
                  value={item.rate}
                  onChange={(e) =>
                    updateMaterial(index, "rate", e.target.value)
                  }
                />
              </td>

              <td>
                ₹{(
                  (Number(item.qty) || 0) *
                  (Number(item.rate) || 0)
                ).toFixed(2)}
              </td>

              <td>
                <button
                  type="button"
                  onClick={() => removeMaterial(index)}
                  disabled={materials.length === 1}
                >
                  Remove
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <button type="button" onClick={addMaterial}>
        + Add Material
      </button>

      <h3>Total Amount: ₹{total.toFixed(2)}</h3>

      {message && (
        <p className="challan-error">{message}</p>
      )}

      <button type="button" onClick={onBack}>
        Back
      </button>

      <button
        type="button"
        onClick={handleSave}
        disabled={saving}
      >
        {saving
          ? "Saving..."
          : role === "admin"
          ? "Save Challan"
          : "Submit Challan"}
      </button>

      <footer className="challan-footer">
        <p>Intense Technologies | Service Report</p>

        <div className="challan-footer-actions">
          <button type="button" onClick={() => window.print()}>
            Print / Save PDF
          </button>

        <button
  type="button"
  onClick={() => shareChallanPDF("draft")}
  disabled={sharing}
>
  {sharing ? "Preparing PDF..." : "Share Draft PDF"}
</button>

<button
  type="button"
  onClick={() => shareChallanPDF("saved")}
  disabled={sharing || !savedChallanId}
>
  Share Saved Challan PDF
</button>
        </div>
      </footer>
    </div>
  );
}

export default NewChallan;
