import mongoose, { Types } from "mongoose";
import { randomBytes } from "node:crypto";
import { gzip, gunzip } from "node:zlib";
import { promisify } from "node:util";
import {
  boardKey,
  type Board,
  type BoardStatus,
  type CandidateJob,
} from "@tracker/shared";
import { defaults } from "../recommendations/defaults.js";
import { fetchBoard } from "../recommendations/providers.js";
import { mutate, missing } from "./tracker.js";

const pack = promisify(gzip),
  unpack = promisify(gunzip);
interface Preferences {
  added: Board[];
  removed: string[];
}
const users = () =>
  mongoose.connection.db!.collection<{
    _id: Types.ObjectId;
    recommendationBoards?: Preferences;
    recommendationKey?: string;
  }>("users");
export async function companies(owner: string) {
  const user = await users().findOne(
    { _id: new Types.ObjectId(owner) },
    { projection: { recommendationBoards: 1 } },
  );
  if (!user) throw missing();
  const prefs = user.recommendationBoards;
  const selected = new Map(
    defaults
      .filter((b) => !prefs?.removed.includes(boardKey(b)))
      .map((b) => [boardKey(b), b]),
  );
  for (const board of prefs?.added ?? []) selected.set(boardKey(board), board);
  return [...selected.values()];
}
export async function setCompanies(owner: string, list: Board[]) {
  const selected = new Set(list.map(boardKey));
  const prefs = {
    added: list.filter(
      (b) =>
        !defaults.some(
          (d) => boardKey(b) === boardKey(d) && d.company === b.company,
        ),
    ),
    removed: defaults.map(boardKey).filter((key) => !selected.has(key)),
  };
  await mutate(owner, async (session) => {
    await users().updateOne(
      { _id: new Types.ObjectId(owner) },
      { $set: { recommendationBoards: prefs } },
      { session },
    );
  });
}
export async function signingKey(owner: string) {
  const _id = new Types.ObjectId(owner);
  const read = () =>
    users().findOne({ _id }, { projection: { recommendationKey: 1 } });
  const found = await read();
  if (!found) throw missing();
  if (found.recommendationKey) return found.recommendationKey;
  await users().updateOne(
    { _id, recommendationKey: { $exists: false } },
    { $set: { recommendationKey: randomBytes(32).toString("hex") } },
  );
  const key = (await read())?.recommendationKey;
  if (!key) throw missing();
  return key;
}
interface Cache {
  _id: string;
  packed: mongoose.mongo.Binary;
  fetchedAt: Date;
  purgeAt: Date;
}
const cache = () =>
  mongoose.connection.db!.collection<Cache>("publicJobBoards");
export const initJobCache = () =>
  cache().createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 });
type Pool = {
  jobs: CandidateJob[];
  state: BoardStatus["state"];
  fetchedAt: Date | null;
};
const pending = new Map<string, Promise<Pool>>();
const freshMs = 6 * 3600000,
  keepMs = 7 * 86400000;
async function load(board: Board): Promise<Pool> {
  const _id = boardKey(board);
  const cached = await cache().findOne({ _id, purgeAt: { $gt: new Date() } });
  const previous = async (state: "fresh" | "stale"): Promise<Pool> => ({
    jobs: JSON.parse((await unpack(cached!.packed.buffer)).toString("utf8")),
    state,
    fetchedAt: cached!.fetchedAt,
  });
  if (cached && Date.now() - cached.fetchedAt.getTime() < freshMs)
    return previous("fresh");
  try {
    const jobs = await fetchBoard({ ...board, company: board.slug });
    const packed = new mongoose.mongo.Binary(
      await pack(Buffer.from(JSON.stringify(jobs))),
    );
    if (packed.length() > 15 * 1024 * 1024)
      throw Error("Board exceeds cache size");
    const fetchedAt = new Date();
    await cache().replaceOne(
      { _id },
      { packed, fetchedAt, purgeAt: new Date(+fetchedAt + keepMs) },
      { upsert: true },
    );
    return { jobs, state: "fresh", fetchedAt };
  } catch {
    return cached
      ? previous("stale")
      : { jobs: [], state: "unavailable", fetchedAt: null };
  }
}
export async function pool(board: Board) {
  const key = boardKey(board);
  let work = pending.get(key);
  if (!work) {
    work = load(board).finally(() => pending.delete(key));
    pending.set(key, work);
  }
  const result = await work;
  return {
    jobs: result.jobs.map((job) => ({ ...job, company: board.company })),
    status: {
      company: board.company,
      state: result.state,
      fetchedAt: result.fetchedAt?.toISOString() ?? null,
      count: result.jobs.length,
    },
  };
}
