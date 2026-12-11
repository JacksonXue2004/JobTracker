import express from "express";
import {
  companiesInput,
  recommendationRun,
  recommendationRank,
  recommendationSave,
} from "@tracker/shared";
import { companies, setCompanies } from "../repositories/recommendations.js";
import { run, rank, verifyCandidates } from "../recommendations/service.js";
import { save } from "../services/applications.js";
import { parse, respondSave } from "../controllers/tracker.js";
import { userLimit } from "../middleware/security.js";
export function recommendationRouter() {
  const r = express.Router();
  r.get("/companies", async (_req, res) => {
    res.json(await companies(res.locals.account.id));
  });
  r.put("/companies", async (req, res) => {
    const input = parse(companiesInput, req.body);
    await setCompanies(res.locals.account.id, input.companies);
    res.sendStatus(204);
  });
  // A run may refetch job boards and a rank calls Gemini, so each user gets a fixed number per window.
  r.post("/run", userLimit("recommendations-run", 20), async (req, res) => {
    const input = parse(recommendationRun, req.body);
    res.json(await run(res.locals.account.id, input.versionId));
  });
  r.post("/rank", userLimit("recommendations-rank", 10), async (req, res) => {
    const input = parse(recommendationRank, req.body);
    res.json(
      await rank(
        res.locals.account.id,
        input.versionId,
        input.text,
        input.candidates,
      ),
    );
  });
  r.post("/save", async (req, res) => {
    const { candidate, versionId, requestId, allowDuplicate } = parse(
      recommendationSave,
      req.body,
    );
    const owner = res.locals.account.id;
    await verifyCandidates(owner, versionId, [candidate]);
    const { company, title, jd, url } = candidate.job;
    respondSave(
      res,
      await save(
        owner,
        { company, title, jd, url, requestId, allowDuplicate },
        "recommendation",
      ),
    );
  });
  return r;
}
