import { createHash, randomBytes } from "node:crypto";
import mongoose, { Types, type ClientSession } from "mongoose";
import { mutate } from "../repositories/tracker.js";
import { digest } from "./auth.js";
import { ApiError } from "./errors.js";

interface Credential {
  _id: string;
  kind: "code" | "session";
  owner: string;
  version: number;
  expiresAt: Date;
  challenge?: string;
}
const credentials = () =>
  mongoose.connection.db!.collection<Credential>("extensionCredentials");
export async function initExtension() {
  await credentials().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await credentials().createIndex({ owner: 1 });
}
const secret = () => randomBytes(32).toString("hex");
const denied = () =>
  new ApiError(
    401,
    "UNAUTHENTICATED",
    "Reconnect the extension to Job Tracker.",
  );
const users = () =>
  mongoose.connection.db!.collection<{
    _id: Types.ObjectId;
    email: string;
    sessionVersion: number;
  }>("users");
export async function authorize(
  owner: string,
  cookie: string,
  challenge: string,
) {
  return mutate(owner, async (session) => {
    const user = await users().findOne(
      { _id: new Types.ObjectId(owner) },
      { session },
    );
    const active =
      user &&
      (await mongoose.connection
        .db!.collection<{ _id: string }>("sessions")
        .findOne(
          {
            _id: digest(cookie),
            userId: user._id,
            version: user.sessionVersion,
            expiresAt: { $gt: new Date() },
          },
          { session },
        ));
    if (!active) throw denied();
    const code = secret();
    await credentials().insertOne(
      {
        _id: digest(code),
        owner,
        kind: "code",
        version: user.sessionVersion,
        challenge,
        expiresAt: new Date(Date.now() + 120000),
      },
      { session },
    );
    return code;
  });
}
export async function exchange(code: string, verifier: string) {
  const match = {
    _id: digest(code),
    kind: "code" as const,
    challenge: createHash("sha256").update(verifier).digest("base64url"),
    expiresAt: { $gt: new Date() },
  };
  const grant = await credentials().findOne(match);
  if (!grant) throw denied();
  return mutate(grant.owner, async (session) => {
    const consumed = await credentials().findOneAndDelete(
      { ...match, expiresAt: { $gt: new Date() } },
      { session },
    );
    const user = await users().findOne(
      { _id: new Types.ObjectId(grant.owner), sessionVersion: grant.version },
      { session },
    );
    if (!consumed || !user) throw denied();
    const token = secret();
    await credentials().insertOne(
      {
        _id: digest(token),
        kind: "session",
        owner: grant.owner,
        version: grant.version,
        expiresAt: new Date(Date.now() + 7 * 86400000),
      },
      { session },
    );
    return { token, account: { id: grant.owner, email: user.email } };
  });
}
export async function extensionOwner(token: string, session?: ClientSession) {
  const item = await credentials().findOne(
    { _id: digest(token), kind: "session", expiresAt: { $gt: new Date() } },
    { session },
  );
  if (
    !item ||
    !(await users().findOne(
      { _id: new Types.ObjectId(item.owner), sessionVersion: item.version },
      { session },
    ))
  )
    throw denied();
  return item.owner;
}
export const disconnect = (token: string) =>
  credentials().deleteOne({ _id: digest(token), kind: "session" });
