import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { startDatabase } from "./database.js";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import request from "supertest";
import { createApp } from "../src/app.js";
import { initIndexes, type Purpose } from "../src/repositories/auth.js";
import { digest } from "../src/services/auth.js";
import { ApiError } from "../src/services/errors.js";

const origin = "http://localhost:5173";
const inbox: { to: string; purpose: Purpose; token: string }[] = [];
let deliveryFails = false;
const app = createApp(origin, { async send(to, purpose, link) {
  if (deliveryFails) throw new ApiError(503, "MAIL_UNAVAILABLE", "Delivery unavailable.");
  const url = new URL(link);
  expect(url.origin).toBe(origin);
  expect(url.search).toBe("");
  inbox.push({ to, purpose, token: new URLSearchParams(url.hash.slice(1)).get("token")! });
} });
const email = "first@example.com";
const password = "Portfolio password 1!";
const newPassword = "Updated password 2!";
const post = (path: string, body: object) => request(app).post("/api/auth/" + path).set("Origin", origin).send(body);
const me = (cookie: string) => request(app).get("/api/auth/me").set("Cookie", cookie);
const latest = (to = email) => inbox.filter(message => message.to === to).at(-1)!.token;
async function registerVerified(to = email) {
  await post("register", { email: to, password }).expect(202);
  await post("verify-email", { token: latest(to) }).expect(204);
}
async function login(to = email, pass = password) {
  const res = await post("login", { email: to, password: pass }).expect(200);
  const cookie = res.get("Set-Cookie")![0]!;
  expect(cookie).toMatch(/HttpOnly/);
  expect(cookie).toMatch(/SameSite=Lax/);
  return cookie.split(";")[0]!;
}
let mongo: MongoMemoryReplSet;
const collection = (name: string) => mongoose.connection.collection(name);

beforeAll(async () => {
  mongo = await startDatabase();
  await mongoose.connect(mongo.getUri("auth_test"));
  await initIndexes();
}, 180000);
beforeEach(async () => {
  inbox.length = 0; deliveryFails = false;
  await Promise.all(Object.values(mongoose.connection.collections).map(c => c.deleteMany({})));
});
afterAll(async () => { await mongoose.disconnect(); await mongo?.stop(); });

describe("Account lifecycle", () => {
  it("enforces one canonical email under concurrency and preserves the original password", async () => {
    const results = await Promise.all([email, " FIRST@Example.COM "].map(address => post("register", { email: address, password })));
    expect(results.map(r => r.status)).toEqual([202, 202]);
    expect(await collection("users").countDocuments()).toBe(1);
    expect(inbox).toHaveLength(1);
    const stored = await collection("users").findOne({ email });
    expect(stored?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(stored?.verification.digest).toBe(digest(latest()));
    await post("register", { email, password: newPassword }).expect(202);
    expect((await post("login", { email, password })).body.error.code).toBe("UNVERIFIED");
    await post("verify-email", { token: latest() }).expect(204);
    await post("verify-email", { token: latest() }).expect(400);
    await login();
    await post("login", { email, password: newPassword }).expect(401);
  });
  it("recovers from undelivered mail, rejects expired and superseded verification links", async () => {
    deliveryFails = true;
    await post("register", { email, password }).expect(503);
    deliveryFails = false;
    await post("resend-verification", { email }).expect(202);
    const first = latest();
    await collection("users").updateOne({ email }, { $set: { "verification.expiresAt": new Date(0) } });
    await post("verify-email", { token: first }).expect(400);
    await post("resend-verification", { email }).expect(202);
    const replaced = latest();
    await post("resend-verification", { email }).expect(202);
    await post("verify-email", { token: replaced }).expect(400);
    await post("verify-email", { token: latest() }).expect(204);
  });
  it("consumes a reset link once and revokes all old sessions", async () => {
    await registerVerified();
    const old = await Promise.all([login(), login()]);
    await post("forgot-password", { email }).expect(202);
    const payload = { token: latest(), password: newPassword };
    const results = await Promise.all([post("reset-password", payload), post("reset-password", payload)]);
    expect(results.map(r => r.status).sort()).toEqual([204, 400]);
    for (const cookie of old) await me(cookie).expect(401);
    await post("login", { email, password }).expect(401);
    await me(await login(email, newPassword)).expect(200);
  });
  it("isolates accounts and revokes only the logged-out session", async () => {
    const other = "second@example.com";
    await registerVerified(); await registerVerified(other);
    const a = await login(); const b = await login(other);
    const first = await me(a).query({ userId: "other" }).expect(200);
    const second = await me(b).expect(200);
    expect(first.body.user).toEqual({ id: expect.any(String), email });
    expect(second.body.user.email).toBe(other);
    expect(second.body.user.id).not.toBe(first.body.user.id);
    await post("logout", {}).set("Cookie", a).expect(204);
    await me(a).expect(401); await me(b).expect(200);
  });
  it("rejects expired sessions and expired resets before TTL cleanup", async () => {
    await registerVerified();
    const cookie = await login();
    await collection("sessions").updateMany({}, { $set: { expiresAt: new Date(0) } });
    await me(cookie).expect(401);
    await post("forgot-password", { email }).expect(202);
    await collection("users").updateOne({ email }, { $set: { "reset.expiresAt": new Date(0) } });
    await post("reset-password", { token: latest(), password: newPassword }).expect(400);
    await login();
  });
  it("gives equivalent reset replies and rejects cross-origin or invalid inputs", async () => {
    await registerVerified();
    const known = await post("forgot-password", { email }).expect(202);
    const unknown = await post("forgot-password", { email: "unknown@example.com" }).expect(202);
    expect(known.text).toBe(unknown.text);
    await request(app).post("/api/auth/login").set("Origin", "https://other.example").send({ email, password }).expect(403);
    await post("register", { email, password: "short" }).expect(400);
    await request(app).get("/api/auth/me").expect(401);
  });
  it("limits repeated delivery requests", async () => {
    for (let i = 0; i < 5; i++) await post("forgot-password", { email }).expect(202);
    const limited = await post("forgot-password", { email }).expect(429);
    expect(Number(limited.get("Retry-After"))).toBeGreaterThan(0);
  });
});
