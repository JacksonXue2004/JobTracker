import { useRef, useState, type FormEvent } from "react";
import { applicationInput, transitions, type Application, type Listing, type Status } from "@tracker/shared";
import { api, date, post, TrackerError, type Duplicate, type LibraryGroup, type Run } from "./client";

export function JobForm({ run, open, cancel }: { run: Run; open: (id: string) => void; cancel: () => void }) {
  const [fields, setFields] = useState({ title: "", company: "", jd: "", url: "" });
  const [duplicate, setDuplicate] = useState<Duplicate>();
  const requestId = useRef(crypto.randomUUID());
  function edit(key: keyof typeof fields, value: string) {
    setFields({ ...fields, [key]: value }); setDuplicate(undefined); requestId.current = crypto.randomUUID();
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      const parsed = applicationInput.safeParse({ ...fields, url: fields.url || undefined, requestId: requestId.current, allowDuplicate: !!duplicate });
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the form.");
      try { open((await post<Application>("applications", parsed.data)).id); }
      catch (err) { if (err instanceof TrackerError && err.existing) setDuplicate(err.existing); else throw err; }
    });
  }
  return <><h1>Save a job</h1><form onSubmit={submit}>
    <div className="pair"><label>Job title<input required maxLength={300} value={fields.title} onChange={e => edit("title", e.target.value)}/></label>
    <label>Company<input required maxLength={200} value={fields.company} onChange={e => edit("company", e.target.value)}/></label></div>
    <label>Original link (optional)<input type="url" value={fields.url} onChange={e => edit("url", e.target.value)}/></label>
    <label>Job description<textarea required rows={9} maxLength={200000} value={fields.jd} onChange={e => edit("jd", e.target.value)}/><small>The description is saved as a permanent snapshot.</small></label>
    {duplicate && <p role="alert">Possible duplicate: <button type="button" className="link" onClick={() => open(duplicate.id)}>{duplicate.title} · {duplicate.company}</button></p>}
    <div className="actions"><button>{duplicate ? "Save anyway" : "Save job"}</button><button type="button" className="secondary" onClick={cancel}>Cancel</button></div>
  </form></>;
}
export function JobList({ jobs, open, create }: { jobs: Listing[]; open: (id: string) => void; create: () => void }) {
  return <><div className="heading"><h1>Applications</h1><button onClick={create}>Save a job</button></div>
    {!jobs.length && <p>No saved jobs yet. Save your first job to keep its description.</p>}
    <ul className="records">{jobs.map(job => <li key={job.id}><button className="record" onClick={() => open(job.id)}>
      <span><strong>{job.title}</strong><small>{job.company} · {date(job.createdAt)}</small></span><span className="badge">{job.status}</span>
    </button></li>)}</ul></>;
}
export function JobDetail({ job, library, run, update, back, toLibrary }: {
  job: Application; library: LibraryGroup[]; run: Run; update: (job: Application) => void; back: () => void; toLibrary: () => void
}) {
  const [status, setStatus] = useState<Status | "">("");
  const [versionId, setVersion] = useState("");
  const next = transitions[job.status];
  const hasVersion = library.some(group => group.versions.length);
  function move(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      const result = await post<Application>("applications/" + job.id + "/transitions", { status, ...(status === "Applied" && { versionId }) });
      update(result); setStatus(""); setVersion("");
    });
  }
  return <><button className="link" onClick={back}>← Applications</button>
    <div className="heading"><h1>{job.title}</h1><span className="badge">{job.status}</span></div><p>{job.company} · Saved {date(job.createdAt)}</p>
    {job.url && <a href={job.url} target="_blank" rel="noreferrer">Original listing ↗</a>}
    {job.resume && <section><h2>Submitted resume</h2><p>Applied {date(job.appliedAt!)} with {job.resume.group} · v{job.resume.number}</p>
      <a href={"/api/applications/" + job.id + "/resume"}>Download {job.resume.filename}</a>
      {job.resume.filename.toLowerCase().endsWith(".pdf") && <> · <a target="_blank" rel="noreferrer" href={"/api/applications/" + job.id + "/resume?view=1"}>View PDF</a></>}</section>}
    {job.rejectedAtStage && <p>Rejected at {job.rejectedAtStage}</p>}
    {next.length > 0 && <section><h2>Update status</h2><form onSubmit={move}><label>Next stage<select value={status} required onChange={e => setStatus(e.target.value as Status)}>
      <option value="">Choose a stage</option>{next.map(s => <option key={s}>{s}</option>)}</select></label>
      {status === "Applied" && <label>Submitted resume<select required value={versionId} onChange={e => setVersion(e.target.value)}><option value="">Choose a version</option>
        {library.map(g => <optgroup key={g.id} label={g.name}>{g.versions.map(v => <option key={v.id} value={v.id}>v{v.number} · {v.filename}</option>)}</optgroup>)}</select>
        {!hasVersion && <button type="button" className="link" onClick={toLibrary}>Upload a resume first</button>}</label>}
      <button disabled={!status || (status === "Applied" && !versionId)}>Update status</button></form></section>}
    <section><h2>Job description</h2><div className="jd">{job.jd}</div></section>
    <button className="danger" onClick={() => { if (confirm("Delete this application and its snapshots?")) void run(async () => { await api("applications/" + job.id, { method: "DELETE" }); back(); }); }}>Delete application</button>
  </>;
}
