import { z } from "zod";
import { applicationInput } from "./tracker.js";

export const companyBoard = z
  .object({
    company: applicationInput.shape.company,
    platform: z.enum(["greenhouse", "lever", "ashby"]),
    slug: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/),
  })
  .strict();
export type Board = z.infer<typeof companyBoard>;
export const boardKey = (b: Board) => b.platform + ":" + b.slug;
export const companiesInput = z
  .object({
    companies: z
      .array(companyBoard)
      .max(20)
      .refine(
        (list) => new Set(list.map(boardKey)).size === list.length,
        "Duplicate company board.",
      ),
  })
  .strict();
export const candidateJob = applicationInput
  .pick({ company: true, title: true, jd: true })
  .extend({
    id: z.string().min(1).max(300),
    url: z.url({ protocol: /^https?$/ }).max(2048),
    location: z.string().max(500),
  })
  .strict();
export type CandidateJob = z.infer<typeof candidateJob>;
export const signedJob = z
  .object({ job: candidateJob, signature: z.string().regex(/^[a-f0-9]{64}$/) })
  .strict();
export type SignedJob = z.infer<typeof signedJob>;
export const recommendationRun = z.object({ versionId: z.uuid() }).strict();
export const recommendationRank = recommendationRun.extend({
  consent: z.literal(true),
  text: z
    .string()
    .min(1)
    .max(24000)
    .refine((s) => !!s.trim()),
  candidates: z
    .array(signedJob)
    .min(1)
    .max(10)
    .refine((list) => new Set(list.map((x) => x.job.id)).size === list.length),
});
export const recommendationSave = recommendationRun.extend({
  candidate: signedJob,
  requestId: z.uuid(),
  allowDuplicate: z.boolean().default(false),
});
export const rankedItem = z
  .object({
    id: z.string(),
    score: z.number().int().min(0).max(100),
    reason: z.string().trim().min(1).max(1200),
  })
  .strict();
export const modelRanking = z.array(rankedItem).min(1).max(10);
export type RankedItem = z.infer<typeof rankedItem>;
export interface BoardStatus {
  company: string;
  state: "fresh" | "stale" | "unavailable";
  fetchedAt: string | null;
  count: number;
}
export interface RecommendationRun {
  versionId: string;
  text: string;
  truncated: boolean;
  candidates: SignedJob[];
  keyword: RankedItem[];
  boards: BoardStatus[];
  aiEnabled: boolean;
}
export interface RankResult {
  method: "gemini" | "keyword";
  ranking: RankedItem[];
  keyword: RankedItem[];
  notice?: string;
}
