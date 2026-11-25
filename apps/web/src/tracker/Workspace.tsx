import { useEffect, useRef, useState } from "react";
import type { Account, Application } from "@tracker/shared";
import { api, loadData, type Data, type Run } from "./client";
import { JobDetail, JobForm, JobList } from "./Jobs";
import { Library } from "./Library";
import { Recommendations } from "./Recommendations";
import { Stats } from "./Stats";
import "./workspace.css";

function path() { return location.hash.slice(1) || "applications"; }
const navigate = (view: string) => { location.hash = view; };
export function Workspace({ account }: { account: Account }) {
  const [view, setView] = useState(path);
  const [data, setData] = useState<Data>();
  const [detail, setDetail] = useState<Application>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const locked = useRef(false);
  const sequence = useRef(0);
  async function refresh() {
    const ticket = ++sequence.current;
    const current = path();
    setView(current); setBusy(true);
    try {
      const [fresh, selected] = await Promise.all([loadData(), current.startsWith("job/") ? api<Application>("applications/" + current.slice(4)) : undefined]);
      if (sequence.current === ticket) { setData(fresh); setDetail(selected); }
    } catch (err) {
      if (sequence.current === ticket) setError(err instanceof Error ? err.message : "Unable to load workspace.");
    } finally { if (sequence.current === ticket) setBusy(false); }
  }
  useEffect(() => {
    const change = () => { setError(""); void refresh(); };
    change(); window.addEventListener("hashchange", change);
    return () => { sequence.current++; window.removeEventListener("hashchange", change); };
  }, []);
  const run: Run = async action => {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError("");
    try { await action(); await refresh(); }
    catch (err) { setError(err instanceof Error ? err.message : "Request failed."); setBusy(false); }
    finally { locked.current = false; }
  };
  const open = (id: string) => navigate("job/" + id);
  return <div className="layout workspace">
    <header><a className="brand" href="#applications"><span className="mark" aria-hidden="true">▤</span>Job Tracker</a>
      <nav aria-label="Workspace">{[["applications", "Applications"], ["library", "Resume library"], ["recommendations", "Recommendations"], ["stats", "Statistics"], ["account", "Account"]].map(([route, label]) =>
        <a key={route} href={"#" + route} aria-current={(route === view || (route === "applications" && (view === "new" || view.startsWith("job/")))) ? "page" : undefined}>{label}</a>)}</nav></header>
    <main aria-busy={busy}>
      {busy && <p role="status">Loading…</p>}
      {error && <div role="alert">{error} <button className="link" onClick={() => { setError(""); void refresh(); }}>Refresh</button></div>}
      <fieldset disabled={busy}>
      {view === "account" ? <><h1>Your account</h1><p>Signed in as <strong>{account.email}</strong></p><button onClick={() => void run(async () => {
        await api("auth/logout", { method: "POST" }); location.replace("/");
      })}>Sign out</button><section><h2>Delete account</h2><p>Deleting your account permanently removes your applications, resumes and snapshots.</p>
        <button className="danger" onClick={() => { if (confirm("Permanently delete your account and all its files?")) void run(async () => {
          await api("account", { method: "DELETE" }); location.replace("/");
        }); }}>Delete my account</button></section></>
      : data && (view === "new" ? <JobForm run={run} open={open} cancel={() => navigate("applications")}/>
        : view === "library" ? <Library library={data.library} run={run}/>
        : view === "recommendations" ? <Recommendations library={data.library}/>
        : view === "stats" ? <Stats stats={data.stats}/>
        : view.startsWith("job/") ? detail?.id === view.slice(4) && <JobDetail key={detail.id} job={detail} library={data.library} run={run} update={setDetail} back={() => navigate("applications")} toLibrary={() => navigate("library")}/>
        : <JobList jobs={data.jobs} open={open} create={() => navigate("new")}/>)}
      </fieldset>
    </main></div>;
}
