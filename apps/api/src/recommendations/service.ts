import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  CandidateJob,
  SignedJob,
  RecommendationRun,
  RankResult,
} from "@tracker/shared";
import {
  companies,
  pool,
  signingKey,
} from "../repositories/recommendations.js";
import { ownedVersion, resumeText } from "./resume.js";
import { keywordRank } from "./ranking.js";
import { rerank, aiEnabled } from "./gemini.js";
import { ApiError } from "../services/errors.js";
function sign(key: string, owner: string, version: string, j: CandidateJob) {
  return createHmac("sha256", key)
    .update(
      JSON.stringify([
        owner,
        version,
        j.id,
        j.company,
        j.title,
        j.url,
        j.location,
        j.jd,
      ]),
    )
    .digest("hex");
}
export async function verifyCandidates(
  owner: string,
  version: string,
  candidates: SignedJob[],
) {
  const key = await signingKey(owner);
  for (const { signature, job } of candidates) {
    if (
      !timingSafeEqual(
        Buffer.from(signature, "hex"),
        Buffer.from(sign(key, owner, version, job), "hex"),
      )
    )
      throw new ApiError(
        400,
        "INVALID_INPUT",
        "The recommendation changed. Run the search again.",
      );
  }
}
export async function run(
  owner: string,
  versionId: string,
): Promise<RecommendationRun> {
  const resume = await resumeText(owner, versionId);
  const boards = await companies(owner);
  const pools = await Promise.all(boards.map(pool));
  const jobs = pools.flatMap((p) => p.jobs);
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const ranked = keywordRank(resume.text, jobs).slice(0, 10);
  const key = await signingKey(owner);
  const candidates = ranked.map((r) => {
    const job = byId.get(r.id)!;
    return { job, signature: sign(key, owner, versionId, job) };
  });
  return {
    versionId,
    ...resume,
    candidates,
    keyword: ranked.slice(0, 5),
    boards: pools.map((p) => p.status),
    aiEnabled: aiEnabled(),
  };
}
export async function rank(
  owner: string,
  version: string,
  text: string,
  candidates: SignedJob[],
): Promise<RankResult> {
  await ownedVersion(owner, version);
  await verifyCandidates(owner, version, candidates);
  const jobs = candidates.map((c) => c.job);
  const keyword = keywordRank(text, jobs).slice(0, 5);
  try {
    const ranking = (await rerank(text, jobs)).slice(0, 5);
    return { method: "gemini", ranking, keyword };
  } catch {
    return {
      method: "keyword",
      ranking: keyword,
      keyword,
      notice:
        "Gemini is unavailable, over quota, or returned an incomplete ranking. Showing keyword results.",
    };
  }
}
