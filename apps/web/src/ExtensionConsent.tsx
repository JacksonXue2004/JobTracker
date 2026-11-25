import { useState } from "react";
import { authorizeInput, type Account } from "@tracker/shared";

export function ExtensionConsent({ account }: { account: Account }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = authorizeInput.safeParse(
    Object.fromEntries(new URLSearchParams(location.search)),
  );
  async function connect() {
    if (!input.success || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/extension/authorize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input.data),
        signal: AbortSignal.timeout(75000),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error?.message ?? "Unable to connect.");
      location.replace(result.redirect);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Please retry.");
      setBusy(false);
    }
  }
  return (
    <div className="layout">
      <main>
        <h1>Connect Job Tracker</h1>
        {input.success ? (
          <>
            <p>
              Allow the Job Tracker Chrome extension to save jobs to{" "}
              <strong>{account.email}</strong>?
            </p>
            <button disabled={busy} onClick={connect}>
              {busy ? "Connecting…" : "Allow saving jobs"}
            </button>
            <p>
              <a
                href={
                  input.data.redirectUri +
                  "?error=access_denied&state=" +
                  input.data.state
                }
              >
                Cancel
              </a>
            </p>
          </>
        ) : (
          <p role="alert">
            Open the extension and choose Connect account to start a new
            request.
          </p>
        )}
        {error && <p role="alert">{error}</p>}
      </main>
    </div>
  );
}
