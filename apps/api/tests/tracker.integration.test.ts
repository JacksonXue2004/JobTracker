import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import mongoose, { Types } from "mongoose";
import { startDatabase } from "./database.js";
import { randomUUID, createHash } from "node:crypto";
import request from "supertest";
import { extensionOrigin,extensionCallback } from "@tracker/shared";
import { initExtension } from "../src/services/extension.js";
import compound from "cfb";
import { createApp } from "../src/app.js";
import { initIndexes } from "../src/repositories/auth.js";
import type { RecommendationRun } from "@tracker/shared";
import { initJobCache } from "../src/repositories/recommendations.js";
import { initTracker, tables } from "../src/repositories/tracker.js";

const origin = "http://localhost:5173";
let token: string;
const app = createApp(origin, { async send(_to, _purpose, link) { token = new URLSearchParams(new URL(link).hash.slice(1)).get("token")!; } });
const http = request(app);
const pdf = Buffer.concat([Buffer.from("%PDF-1.7\n% Portfolio fixture\n"), Buffer.alloc(530000, 32), Buffer.from("\n%%EOF")]);
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
let mongo: MongoMemoryReplSet;
beforeAll(async () => {
  mongo = await startDatabase();
  await mongoose.connect(mongo.getUri("workspace_test"));
  await Promise.all([initIndexes(), initTracker(), initExtension(), initJobCache()]);
}, 180000);
beforeEach(async () => {
  for (const c of await mongoose.connection.db!.collections()) await c.deleteMany({});
});
afterAll(async () => { await mongoose.disconnect(); await mongo?.stop(); });

async function client(email = "owner@example.com") {
  const creds = { email, password: "portfolio-test-password" };
  const auth = (p: string, data: object) => http.post("/api/auth/" + p).set("Origin", origin).send(data);
  await auth("register", creds).expect(202);
  await auth("verify-email", { token }).expect(204);
  const login = await auth("login", creds).expect(200);
  const cookie = login.get("Set-Cookie")![0]!.split(";")[0]!;
  const post = (path: string, data: object) => http.post("/api/" + path).set("Origin", origin).set("Cookie", cookie).send(data);
  const get = (path: string) => http.get("/api/" + path).set("Cookie", cookie);
  const del = (path: string) => http.delete("/api/" + path).set("Origin", origin).set("Cookie", cookie);
  const save = (title: string) => post("applications", { company: "Acme", jd: "Build software", title, requestId: randomUUID() });
  const group = () => post("resume-groups", { name: "Backend", requestId: randomUUID() });
  const upload = (gid: string, bytes = pdf, filename = "Backend.pdf", key: string = randomUUID()) =>
    http.post("/api/resume-groups/" + gid + "/versions").set("Origin", origin).set("Cookie", cookie)
      .set("Idempotency-Key", key).set("X-Filename", encodeURIComponent(filename)).type("application/octet-stream").send(bytes);
  const move = (id: string, status: string, versionId?: string) => post("applications/" + id + "/transitions", { status, versionId });
  return { owner: login.body.user.id as string, cookie, post, get, del, save, group, upload, move };
}
it("preserves v1 bytes across v2 upload, library deletion and shared application deletion; erases only the closed account", async () => {
  const a = await client(); const b = await client("other@example.com");
  const first = (await a.save("Engineer").expect(201)).body;
  const second = (await a.save("Developer").expect(201)).body;
  const gid = (await a.group()).body.id;
  const v1 = (await a.upload(gid).expect(201)).body.id;
  for (const j of [first, second]) await a.move(j.id, "Applied", v1).expect(200);
  await a.upload(gid, Buffer.concat([pdf, Buffer.from("v2")])).expect(201);
  await a.del("resume-versions/" + v1).expect(204);
  const versions = (await a.get("resume-groups/" + gid + "/versions")).body;
  expect(versions.map((v: { number: number }) => v.number)).toEqual([2]);
  const detail = (await a.get("applications/" + first.id)).body;
  expect(detail).toMatchObject({ jd: first.jd, source: "manual", resume: { group: "Backend", number: 1, filename: "Backend.pdf" } });
  expect(sha((await a.get("applications/" + first.id + "/resume").expect(200)).body)).toBe(sha(pdf));
  await a.del("applications/" + first.id).expect(204);
  expect(sha((await a.get("applications/" + second.id + "/resume").expect(200)).body)).toBe(sha(pdf));
  const bg = (await b.group()).body.id;
  const bv = (await b.upload(bg)).body.id;
  const bj = (await b.save("Engineer")).body.id;
  await b.move(bj, "Applied", bv).expect(200);
  const files = tables().files;
  expect(await files.countDocuments({ "metadata.sha256": sha(pdf) })).toBe(2);
  const ids = await files.distinct("_id", { "metadata.owner": a.owner });
  await a.del("account").expect(204);
  await a.get("auth/me").expect(401);
  const t = tables();
  for (const c of [t.jobs, t.versions, t.groups, t.receipts, t.events]) expect(await c.countDocuments({ owner: a.owner })).toBe(0);
  expect(await files.countDocuments({ "metadata.owner": a.owner })).toBe(0);
  expect(await t.chunks.countDocuments({ files_id: { $in: ids } })).toBe(0);
  const uid = new Types.ObjectId(a.owner);
  expect(await mongoose.connection.collection("users").countDocuments({ _id: uid })).toBe(0);
  expect(await mongoose.connection.collection("sessions").countDocuments({ userId: uid })).toBe(0);
  expect(sha((await b.get("applications/" + bj + "/resume").expect(200)).body)).toBe(sha(pdf));
});
it("distinguishes simultaneous retries from duplicate content and enforces immutable request identity", async () => {
  const a = await client();
  const input = { title: "Backend Engineer", company: "Acme", jd: "Build\n software.", requestId: randomUUID() };
  const res = await Promise.all([a.post("applications", input), a.post("applications", input)]);
  expect(res.map(r => r.status).sort()).toEqual([200, 201]);
  expect(res[0]!.body.id).toBe(res[1]!.body.id);
  await a.post("applications", { ...input, company: "Other" }).expect(409);
  const similar = { ...input, company: "Other", title: "BackendEngineer", jd: "Ｂuild software.", requestId: randomUUID() };
  expect((await a.post("applications", similar).expect(409)).body.existing.id).toBe(res[0]!.body.id);
  const allowed = { ...similar, allowDuplicate: true };
  const created = await a.post("applications", allowed).expect(201);
  await a.post("applications", allowed).expect(200);
  expect(await tables().events.countDocuments({ owner: a.owner })).toBe(2);
  await a.del("applications/" + created.body.id).expect(204);
  await a.post("applications", allowed).expect(404);
});
it("validates all transitions, owner boundaries and exact statistics", async () => {
  const a = await client(); const b = await client("other@example.com");
  const gid = (await a.group()).body.id;
  const vid = (await a.upload(gid)).body.id;
  await a.save("Saved only");
  for (const [i, path] of [
    ["Rejected"], ["OA", "Rejected"], ["Interview", "Rejected"], ["OA", "Interview", "Offer"], ["Interview"], []
  ].entries()) {
    const j = (await a.save("Engineer " + i)).body.id;
    await a.move(j, "Offer").expect(409);
    await a.move(j, "Applied").expect(400);
    await b.move(j, "Applied", vid).expect(404);
    await a.move(j, "Applied", vid).expect(200);
    for (const status of path) await a.move(j, status).expect(200);
    await a.move(j, "Saved").expect(409);
    await b.get("applications/" + j + "/resume").expect(404);
  }
  const foreign = (await b.save("Foreign")).body.id;
  await b.move(foreign, "Applied", vid).expect(404);
  await b.del("resume-versions/" + vid).expect(404);
  await http.delete("/api/account").set("Origin", "https://elsewhere.example").set("Cookie", a.cookie).expect(403);
  expect((await a.get("stats")).body).toEqual({ counts: { Saved: 1, Applied: 1, OA: 0, Interview: 1, Offer: 1, Rejected: 3 },
    rejected: { Applied: 1, OA: 1, Interview: 1 }, totalApplied: 6, interviewed: 3 });
});
it("serializes last-reference deletion against new references, uploads and duplicate transitions", async () => {
  const a = await client();
  const gid = (await a.group()).body.id;
  const first = (await a.upload(gid)).body.id;
  const key = randomUUID();
  const replies = await Promise.all([a.del("resume-versions/" + first), a.upload(gid, pdf, "same.pdf", key), a.upload(gid, pdf, "same.pdf", key)]);
  expect(replies.map(r => r.status)).toEqual([204, 201, 201]);
  const version = replies[1]!.body.id;
  expect(replies[2]!.body.id).toBe(version);
  const j = (await a.save("Concurrent")).body.id;
  const moves = await Promise.all([a.move(j, "Applied", version), a.move(j, "Applied", version)]);
  expect(moves.map(r => r.status).sort()).toEqual([200, 409]);
  const job2 = (await a.save("Another")).body.id;
  const [remove, bind] = await Promise.all([a.del("resume-versions/" + version), a.move(job2, "Applied", version)]);
  expect(remove.status).toBe(204); expect([200, 404]).toContain(bind.status);
  const file = await tables().files.findOne({ "metadata.owner": a.owner });
  expect(file?.metadata.refs).toBe(bind.status === 200 ? 2 : 1);
  expect(sha((await a.get("applications/" + j + "/resume")).body)).toBe(sha(pdf));
  await a.del("applications/" + j).expect(204);
  await a.del("applications/" + job2).expect(204);
  expect(await tables().files.countDocuments()).toBe(0);
  expect(await tables().chunks.countDocuments()).toBe(0);
});
it("validates Word and PDF containers and rejects mismatched extensions", async () => {
  const a = await client(); const gid = (await a.group()).body.id;
  await a.upload(gid, Buffer.from("plain text"), "fake.pdf").expect(415);
  await a.upload(gid, pdf, "wrong.docx").expect(415);
  const doc = compound.utils.cfb_new();
  compound.utils.cfb_add(doc, "WordDocument", Buffer.alloc(4096));
  await a.upload(gid, compound.write(doc, { type: "buffer" }), "简历.doc").expect(201);
  const docx = compound.utils.cfb_new();
  compound.utils.cfb_add(docx, "[Content_Types].xml", Buffer.from('<Types><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'));
  compound.utils.cfb_add(docx, "word/document.xml", Buffer.from("<w:document/>"));
  await a.upload(gid, compound.write(docx, { type: "buffer", fileType: "zip" }), "resume.docx").expect(201);
  expect(await tables().versions.countDocuments()).toBe(2);
});

it("keeps one file for independently uploaded equal bytes and atomically closes an account racing new writes", async () => {
  const a = await client();
  const gid = (await a.group()).body.id;
  const both = await Promise.all([a.upload(gid, pdf, "one.pdf"), a.upload(gid, pdf, "two.pdf")]);
  expect(both.map(r => r.status)).toEqual([201, 201]);
  expect(both[0]!.body.id).not.toBe(both[1]!.body.id);
  const t = tables();
  expect(await t.files.countDocuments()).toBe(1);
  expect((await t.files.findOne({ "metadata.owner": a.owner }))?.metadata.refs).toBe(2);
  const saves = await Promise.all([a.save("Identical"), a.save("Identical")]);
  expect(saves.map(r => r.status).sort()).toEqual([201, 409]);
  const [closure, upload, save] = await Promise.all([a.del("account"), a.upload(gid), a.save("Last write")]);
  expect(closure.status).toBe(204);
  expect([201, 401]).toContain(upload.status); expect([201, 401]).toContain(save.status);
  for (const c of [t.files, t.chunks, t.versions, t.groups, t.jobs, t.receipts, t.events]) expect(await c.countDocuments()).toBe(0);
});


async function authorization(a: Awaited<ReturnType<typeof client>>) {
  const verifier = "v".repeat(43);
  const input = { redirectUri:extensionCallback, state:randomUUID(), challenge:createHash("sha256").update(verifier).digest("base64url") };
  const grant = await a.post("extension/authorize",input).expect(200);
  const redirect = new URL(grant.body.redirect);
  expect(redirect.origin + redirect.pathname).toBe(extensionCallback);
  expect(redirect.searchParams.get("state")).toBe(input.state);
  const exchange = (v=verifier) => http.post("/api/extension/token").set("Origin",extensionOrigin)
    .send({ code:redirect.searchParams.get("code"),verifier:v,redirectUri:extensionCallback });
  return { exchange,input };
}
const capture = { platform:"lever",mode:"selection", fields:{company:"accepted",title:"corrected",jd:"selected"},
  detected:{company:true,title:true,jd:true},edited:{company:false,title:true,jd:false} };
const clip = () => ({title:"Engineer",company:"Acme",jd:"Build software",requestId:randomUUID(),capture});
const clipped = (bearer:string, data:object) => http.post("/api/extension/applications").set("Origin",extensionOrigin).auth(bearer,{type:"bearer"}).send(data);
it("binds consent to the web session, callback and one-time PKCE code; restricts the extension credential",async()=>{
  const a=await client();
  const {input,exchange}=await authorization(a);
  await a.post("extension/authorize",{...input,redirectUri:"https://elsewhere.example/"}).expect(400);
  await http.post("/api/extension/authorize").set("Origin",extensionOrigin).set("Cookie",a.cookie).send(input).expect(403);
  await exchange("x".repeat(43)).expect(401);
  const attempts=await Promise.all([exchange(),exchange()]);
  expect(attempts.map(r=>r.status).sort()).toEqual([200,401]);
  const bearer=attempts.find(r=>r.status===200)!.body.token;
  await http.get("/api/auth/me").auth(bearer,{type:"bearer"}).expect(401);
  await http.post("/api/extension/applications").set("Origin",origin).auth(bearer,{type:"bearer"}).send(clip()).expect(403);
  await http.post("/api/extension/applications").set("Origin",extensionOrigin).set("Cookie",a.cookie).send(clip()).expect(401);
  await http.delete("/api/extension/session").set("Origin",extensionOrigin).auth(bearer,{type:"bearer"}).expect(204);
  await clipped(bearer,clip()).expect(401);
});
it("shares duplicate detection with manual entry and records a corrected capture once across retries",async()=>{
  const a=await client();const b=await client("other@example.com");
  const bearer=(await (await authorization(a)).exchange()).body.token;
  const input=clip();
  const first=(await a.save(input.title)).body;
  const dup=await clipped(bearer,input).expect(409);
  expect(dup.body.existing.id).toBe(first.id);
  const payload={...input,allowDuplicate:true};
  const saves=await Promise.all([clipped(bearer,payload),clipped(bearer,payload)]);
  expect(saves.map(r=>r.status).sort()).toEqual([200,201]);
  const saved=saves[0]!.body;
  expect(saved).toMatchObject({status:"Saved",source:"extension",jd:input.jd});
  await b.get("applications/"+saved.id).expect(404);
  expect(await tables().events.countDocuments({jobId:saved.id})).toBe(1);
  expect(await tables().events.findOne({jobId:saved.id})).toMatchObject({capture,source:"extension"});
  await clipped(bearer,{...payload,title:"Different payload"}).expect(409);
  await a.del("account").expect(204);
  expect(await mongoose.connection.collection("extensionCredentials").countDocuments({owner:a.owner})).toBe(0);
  await clipped(bearer,input).expect(401);
});
it("revokes outstanding grants and extension sessions after password reset",async()=>{
  const a=await client();
  const bearer=(await (await authorization(a)).exchange()).body.token;
  const pending=await authorization(a);
  await a.post("auth/forgot-password",{email:"owner@example.com"}).expect(202);
  await a.post("auth/reset-password",{token,password:"a new portfolio password"}).expect(204);
  await pending.exchange().expect(401);
  await clipped(bearer,clip()).expect(401);
});

it("binds preview, consent, fixed candidates and immutable recommendation saves to their owner",async()=>{
  const a=await client(), b=await client("other@example.com");
  const board={platform:"ashby",slug:"fixture",company:"Fixture AI"};
  const configure=(companies:object[])=>http.put("/api/recommendations/companies").set("Origin",origin).set("Cookie",a.cookie).send({companies});
  await configure([board]).expect(204);
  expect((await a.get("recommendations/companies")).body).toEqual([board]);
  expect((await b.get("recommendations/companies")).body).not.toEqual([board]);
  const group=(await a.group()).body.id;
  const doc=compound.utils.cfb_new();
  compound.utils.cfb_add(doc,"[Content_Types].xml",Buffer.from('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'));
  compound.utils.cfb_add(doc,"word/document.xml",Buffer.from('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Fictional Private Name. C++ Python backend.</w:t></w:r></w:p></w:body></w:document>'));
  const versionId=(await a.upload(group,compound.write(doc,{type:"buffer",fileType:"zip"}),"fictional.docx").expect(201)).body.id;
  const jobs=Array.from({length:12},(_,i)=>({id:String(i),title:"Engineer "+i,descriptionPlain:"C++ Python backend",jobUrl:"https://example.com/job/"+i}));
  let aiCalls=0, boardCalls=0, failBoard=false, failAI=false;
  vi.stubEnv("GEMINI_API_KEY","fixture-key");
  vi.stubGlobal("fetch",vi.fn<typeof fetch>(async (url,options)=>{
    if(String(url).startsWith("https://api.ashbyhq.com/")){
      boardCalls++;if(failBoard)throw Error("offline");return Response.json({jobs});
    }
    aiCalls++;
    if(failAI)return new Response(null,{status:429,headers:{"Retry-After":"600"}});
    const payload=JSON.parse(String(options?.body));
    expect(String(options?.body)).not.toContain("Fictional Private Name");
    const data=JSON.parse(payload.contents[0].parts[0].text);
    expect(data.resume).toBe("Python only");
    const ranking=data.jobs.map((j:{id:string},i:number)=>({id:j.id,score:50+i,reason:"Python overlap with the job."}));
    return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(ranking)}]}}]});
  }));
  try {
    await b.post("recommendations/run",{versionId}).expect(404);
    const runs=await Promise.all([a.post("recommendations/run",{versionId}).expect(200),a.post("recommendations/run",{versionId}).expect(200)]);
    const result=runs[0]!.body as RecommendationRun;expect(result.text).toContain("Fictional Private Name");
    expect(boardCalls).toBe(1);expect(aiCalls).toBe(0);expect(result.candidates).toHaveLength(10);
    const approved={versionId,text:"Python only",consent:true,candidates:result.candidates};
    await a.post("recommendations/rank",{...approved,consent:false}).expect(400);
    await b.post("recommendations/rank",approved).expect(404);expect(aiCalls).toBe(0);
    const both=(await a.post("recommendations/rank",approved).expect(200)).body;
    expect(both.method).toBe("gemini");expect(both.ranking).toHaveLength(5);
    const ids=result.candidates.map(c=>c.job.id);
    for(const r of [...both.keyword,...both.ranking])expect(ids).toContain(r.id);
    failAI=true;const fallback=(await a.post("recommendations/rank",approved).expect(200)).body;
    expect(fallback.method).toBe("keyword");expect(fallback.ranking).toEqual(fallback.keyword);
    const cached=mongoose.connection.collection("publicJobBoards");
    await cached.updateMany({},{$set:{fetchedAt:new Date(0)}});
    failBoard=true;
    const stale=(await a.post("recommendations/run",{versionId}).expect(200)).body;
    expect(stale.boards[0].state).toBe("stale");expect(stale.candidates.length).toBe(10);
    failBoard=false;jobs.forEach(j=>j.descriptionPlain="New text");
    await a.post("recommendations/run",{versionId}).expect(200);
    const candidate=result.candidates[0]!;
    const payload={versionId,candidate,requestId:randomUUID()};
    await b.post("recommendations/save",payload).expect(400);
    await a.post("recommendations/save",{...payload,candidate:{...candidate,job:{...candidate.job,title:"Tampered"}}}).expect(400);
    const saved=(await a.post("recommendations/save",payload).expect(201)).body;
    expect(saved).toMatchObject({source:"recommendation",status:"Saved",jd:"C++ Python backend"});
    expect((await a.post("recommendations/save",payload).expect(200)).body.id).toBe(saved.id);
    const another={...payload,requestId:randomUUID()};
    expect((await a.post("recommendations/save",another).expect(409)).body.existing.id).toBe(saved.id);
    await a.post("recommendations/save",{...another,allowDuplicate:true}).expect(201);
  } finally {vi.unstubAllGlobals();vi.unstubAllEnvs();}
});

it("caps recommendation runs per user without affecting other users", async () => {
  const a = await client(), b = await client("other@example.com");
  for (let i = 0; i < 20; i++) await a.post("recommendations/run", {}).expect(400);
  const limited = await a.post("recommendations/run", {}).expect(429);
  expect(Number(limited.get("Retry-After"))).toBeGreaterThan(0);
  await b.post("recommendations/run", {}).expect(400);
});
it("lists a user's applications newest first straight from an index", async () => {
  const a = await client();
  for (const title of ["First", "Second", "Third"]) await a.save(title).expect(201);
  expect((await a.get("applications").expect(200)).body.map((job: { title: string }) => job.title)).toEqual(["Third", "Second", "First"]);
  // The plan's index bounds hold sentinel bytes that are not UTF-8, so skip that check when decoding.
  const plan = await tables().jobs.find({ owner: a.owner }, { enableUtf8Validation: false })
    .sort({ createdAt: -1 }).explain("queryPlanner");
  const winning = JSON.stringify(plan.queryPlanner.winningPlan);
  expect(winning).toContain("owner_1_createdAt_-1");
  expect(winning).not.toMatch(/"stage":"SORT"/);
});
