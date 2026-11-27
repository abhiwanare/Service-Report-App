
import { useEffect, useState } from "react";

function AllCalls() {
  const [calls, setCalls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadCalls = async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/service-calls", {
        credentials: "include",
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Unable to load calls.");
      }

      setCalls(data.calls || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCalls();
  }, []);

  return (
    <div className="admin-panel">
      <h2>All Service Calls</h2>
      <p>All service calls created in your company.</p>

      <button type="button" onClick={loadCalls} disabled={loading}>
        {loading ? "Loading..." : "↻ Refresh"}
      </button>

      {error && <p style={{ color: "red" }}>{error}</p>}

      {loading ? (
        <p>Loading service calls...</p>
      ) : calls.length === 0 ? (
        <p>No service calls found.</p>
      ) : (
        <div style={{ overflowX: "auto", marginTop: "20px" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th>Call No.</th>
                <th>Customer</th>
                <th>Contact</th>
                <th>Reported By</th>
                <th>Communication On</th>
                <th>Address</th>
                <th>Call Type</th>
                <th>Problem</th>
                <th>Created By</th>
                <th>Status</th>
              </tr>
            </thead>

            <tbody>
              {calls.map((call) => (
                <tr key={call.id}>
                  <td>{call.id}</td>
                  <td>{call.customer_name}</td>
                  <td>{call.contact_number}</td>
                  <td>{call.reported_by || "—"}</td>
                  <td>{call.communication_on || "—"}</td>
                  <td>{call.site_address}</td>
                  <td>{call.call_type}</td>
                  <td>{call.problem_description}</td>
                  <td>{call.engineer_name}</td>
                  <td>{call.status || "Pending"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default AllCalls;
