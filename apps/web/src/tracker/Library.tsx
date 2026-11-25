import { useRef, useState } from "react";
import { maxResumeBytes } from "@tracker/shared";
import { api, date, post, type LibraryGroup, type Run } from "./client";

function GroupCard({ group, run }: { group: LibraryGroup; run: Run }) {
  const [file, setFile] = useState<File>();
  const key = useRef(crypto.randomUUID());
  const input = useRef<HTMLInputElement>(null);
  return <section><h2>{group.name}</h2>
    <ul className="records">{group.versions.map(v => <li key={v.id} className="version"><span><strong>v{v.number} · {v.filename}</strong><small>{date(v.uploadedAt)}</small></span>
      <button className="link danger" onClick={() => {
        if (confirm("Delete this library version? Submitted snapshots stay available.")) void run(async () => { await api("resume-versions/" + v.id, { method: "DELETE" }); });
      }}>Delete version</button></li>)}</ul>
    <form onSubmit={e => { e.preventDefault(); void run(async () => {
      if (!file || file.size > maxResumeBytes) throw new Error("Choose a file up to 8 MiB.");
      await api("resume-groups/" + group.id + "/versions", { method: "POST", headers: {
        "Content-Type": "application/octet-stream", "X-Filename": encodeURIComponent(file.name), "Idempotency-Key": key.current
      }, body: file });
      setFile(undefined); if (input.current) input.current.value = ""; key.current = crypto.randomUUID();
    }); }}>
    <label>New version<input type="file" ref={input} accept=".pdf,.doc,.docx" onChange={e => { setFile(e.target.files?.[0]); key.current = crypto.randomUUID(); }}/><small>PDF or Word · up to 8 MiB</small></label>
    <button disabled={!file}>Upload version</button></form></section>;
}
export function Library({ library, run }: { library: LibraryGroup[]; run: Run }) {
  const [name, setName] = useState("");
  const key = useRef(crypto.randomUUID());
  return <><h1>Resume library</h1><form onSubmit={e => { e.preventDefault(); void run(async () => {
    await post("resume-groups", { name, requestId: key.current }); setName(""); key.current = crypto.randomUUID();
  }); }}><label>Group name<input placeholder="Backend" required maxLength={120} value={name} onChange={e => { setName(e.target.value); key.current = crypto.randomUUID(); }}/></label>
    <button>Create group</button></form>{library.map(g => <GroupCard key={g.id} group={g} run={run}/>)}</>;
}
