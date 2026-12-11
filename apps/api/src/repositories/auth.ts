import { mutate } from "./tracker.js";
import { Schema, model, type Types } from "mongoose";

const challenge = new Schema({ digest: { type: String, required: true }, expiresAt: { type: Date, required: true } }, { _id: false });
const userSchema = new Schema({
  email: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true },
  verifiedAt: { type: Date, default: null },
  sessionVersion: { type: Number, required: true, default: 0 },
  verification: challenge,
  reset: challenge
}, { timestamps: true });
userSchema.index({ "verification.digest": 1 }, { sparse: true });
userSchema.index({ "reset.digest": 1 }, { sparse: true });
const User = model("User", userSchema);
const Session = model("Session", new Schema({
  _id: { type: String, required: true },
  userId: { type: Schema.Types.ObjectId, required: true, index: true },
  version: { type: Number, required: true },
  expiresAt: { type: Date, required: true, expires: 0 }
}));
const Limit = model("AuthLimit", new Schema({
  // emailKey is indexed for account deletion, which removes the counters tied to the account's email.
  _id: String, emailKey: { type: String, index: true }, count: { type: Number, required: true }, expiresAt: { type: Date, expires: 0 }
}));
export async function initIndexes() { await Promise.all([User.init(), Session.init(), Limit.init()]); }
function duplicate(error: unknown) { return error instanceof Error && "code" in error && error.code === 11000; }
export async function createUser(email: string, passwordHash: string, verification: Challenge) {
  try { await User.create({ email, passwordHash, verification }); return true; }
  catch (error) { if (duplicate(error)) return false; throw error; }
}
export type Purpose = "verification" | "reset";
export interface Challenge { digest: string; expiresAt: Date }
export async function replaceChallenge(email: string, purpose: Purpose, challenge: Challenge) {
  const verifiedAt = purpose === "verification" ? null : { $ne: null };
  return (await User.updateOne({ email, verifiedAt }, { $set: { [purpose]: challenge } })).modifiedCount === 1;
}
export async function consumeChallenge(purpose: Purpose, digest: string, passwordHash?: string) {
  const update = purpose === "reset"
    ? { $set: { passwordHash }, $inc: { sessionVersion: 1 } }
    : { $set: { verifiedAt: new Date() } };
  return (await User.updateOne({
    [purpose + ".digest"]: digest, [purpose + ".expiresAt"]: { $gt: new Date() }
  }, { ...update, $unset: { [purpose]: 1 } })).modifiedCount === 1;
}
export const userByEmail = (email: string) => User.findOne({ email }).lean();
export const addSession = (digest: string, userId: Types.ObjectId, version: number, expiresAt: Date) =>
  mutate(String(userId), async session => { await Session.create([{ _id: digest, userId, version, expiresAt }], { session }); });
export const revokeSession = (digest: string) => Session.deleteOne({ _id: digest });
export async function sessionOwner(digest: string) {
  const session = await Session.findOne({ _id: digest, expiresAt: { $gt: new Date() } }).lean();
  if (!session) return null;
  return User.findOne({ _id: session.userId, sessionVersion: session.version }, { email: 1 }).lean();
}
export async function incrementLimit(key: string, expiresAt: Date, emailKey?: string) {
  const update = { $inc: { count: 1 }, $setOnInsert: { expiresAt, emailKey } };
  try { return (await Limit.findByIdAndUpdate(key, update, { new: true, upsert: true }).orFail()).count; }
  catch (error) {
    if (!duplicate(error)) throw error;
    return (await Limit.findByIdAndUpdate(key, { $inc: { count: 1 } }, { new: true }).orFail()).count;
  }
}
