
import { useState } from "react";
import "./NewCall.css";

function NewCall({ onBack }) {
  const [formData, setFormData] = useState({
    customerName: "",
    contactNumber: "",
    reportedBy: "",
    communicationOn: "",
    siteAddress: "",
    callType: "",
    problemDescription: "",
  });

  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const handleChange = (event) => {
    const { name, value } = event.target;

    setFormData((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setMessage("");
    setSaving(true);

    try {
      const csrfResponse = await fetch("/api/csrf", {
        credentials: "include",
      });

      const csrfData = await csrfResponse.json();

      if (!csrfResponse.ok || !csrfData.csrfToken) {
        throw new Error("Unable to verify security token.");
      }

      const response = await fetch("/api/service-calls", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfData.csrfToken,
        },
        body: JSON.stringify(formData),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Unable to save service call.");
      }

        const callNumber = data.call?.call_number || data.call?.id || "Saved";

      setMessage(
         `Service Call created successfully! Call No: ${callNumber}`
         );

      setFormData({
        customerName: "",
        contactNumber: "",
        reportedBy: "",
        communicationOn: "",
        siteAddress: "",
        callType: "",
        problemDescription: "",
      });
    } catch (error) {
      setMessage(error.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="new-call-page">
      <div className="new-call-header">
        <div>
          <h2>New Service Call</h2>
          <p>Create a service call visible to all employees.</p>
        </div>

        <button type="button" onClick={onBack}>
          ← Back
        </button>
      </div>

      {message && (
        <p role="alert" className="new-call-message">
          {message}
        </p>
      )}

      <form className="new-call-form" onSubmit={handleSubmit}>
        <h3>Customer Details</h3>

        <label>Customer Name</label>
        <input
          name="customerName"
          value={formData.customerName}
          onChange={handleChange}
          required
        />

        <label>Contact Number</label>
        <input
          name="contactNumber"
          type="tel"
          maxLength="10"
          value={formData.contactNumber}
          onChange={handleChange}
          required
        />

        <label>Reported By</label>
        <input
          name="reportedBy"
          value={formData.reportedBy}
          onChange={handleChange}
          placeholder="Enter reporter name"
          required
        />

        <label>Communication On</label>
        <input
          name="communicationOn"
          value={formData.communicationOn}
          onChange={handleChange}
          placeholder="Enter communication method"
          required
        />

        <label>Site Address</label>
        <textarea
          name="siteAddress"
          value={formData.siteAddress}
          onChange={handleChange}
          required
        />

        <h3>Service Call Details</h3>

        <label>Call Type</label>
        <select
          name="callType"
          value={formData.callType}
          onChange={handleChange}
          required
        >
          <option value="">Select Call Type</option>
          <option value="Installation">C</option>
          <option value="Complaint">A</option>
          <option value="Maintenance">W</option>
        </select>

        <label>Problem Description</label>
        <textarea
          name="problemDescription"
          value={formData.problemDescription}
          onChange={handleChange}
          required
        />

        <button
          type="submit"
          className="new-call-submit"
          disabled={saving}
        >
          {saving ? "Saving..." : "Submit Service Call"}
        </button>
      </form>
    </div>
  );
}

export default NewCall;
