import "dotenv/config";
import { initJobCache } from "./repositories/recommendations.js";
import { initExtension } from "./services/extension.js";
import mongoose from "mongoose";
import { createApp } from "./app.js";
import { initTracker } from "./repositories/tracker.js";
import { initIndexes } from "./repositories/auth.js";
import { GmailMailer } from "./services/mail.js";

const origin = new URL(process.env.WEB_ORIGIN ?? "http://localhost:5173").origin;
if (process.env.NODE_ENV === "production" && !origin.startsWith("https://")) throw new Error("WEB_ORIGIN requires HTTPS in production.");
const mongo = process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/job_tracker";
await mongoose.connect(mongo, { serverSelectionTimeoutMS: 10000 });
const topology = await mongoose.connection.db!.admin().command({ hello: 1 });
if (!topology.setName && topology.msg !== "isdbgrid") {
  await mongoose.disconnect();
  throw new Error("Job Tracker requires MongoDB transactions. Use npm run dev:db or a replica-set URI.");
}
await Promise.all([initIndexes(), initTracker(), initExtension(), initJobCache()]);
const mailer = new GmailMailer({ clientId: process.env.GMAIL_CLIENT_ID, clientSecret: process.env.GMAIL_CLIENT_SECRET, refreshToken: process.env.GMAIL_REFRESH_TOKEN });
const port = Number(process.env.PORT ?? 3001);
// In production the API is only reachable through Render's proxy (the web app adds Vercel's rewrite in
// front), so the visitor's address comes from X-Forwarded-For. TRUST_PROXY overrides: true, false, a
// hop count, or proxy addresses.
const trustSetting = process.env.TRUST_PROXY ?? (process.env.NODE_ENV === "production" ? "true" : "false");
const trustProxy = /^\d+$/.test(trustSetting) ? Number(trustSetting)
  : trustSetting === "true" ? true : trustSetting === "false" ? false : trustSetting;
const server = createApp(origin, mailer, { trustProxy }).listen(port, () => console.log("Job Tracker API listening on port", port));
function close() { server.close(() => { void mongoose.disconnect(); }); }
process.once("SIGTERM", close);
process.once("SIGINT", close);
