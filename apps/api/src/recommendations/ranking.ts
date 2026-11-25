import type { CandidateJob, RankedItem } from "@tracker/shared";
const stop = new Set(
  "a an the and or for in on to of at from is are was were be with by you your our we as me i will this that it has have work working role team experience years skills candidate required responsibilities company about using strong excellent".split(
    " ",
  ),
);
export function terms(text: string) {
  const tokens =
    text
      .normalize("NFKC")
      .toLowerCase()
      .match(/c\+\+|c#|\.net\b|[\p{L}\p{N}]+(?:\.[\p{L}\p{N}]+)*/gu) ?? [];
  return new Set(tokens.filter((t) => !stop.has(t) && !/^\d+$/.test(t)));
}
export function keywordRank(text: string, jobs: CandidateJob[]): RankedItem[] {
  const resume = terms(text);
  return jobs
    .map((job) => {
      const title = terms(job.title),
        body = terms(job.jd);
      const all = new Set([...title, ...body]);
      const matches = [...all].filter((t) => resume.has(t));
      const weighted = (t: string) => (title.has(t) ? 4 : 1);
      const hit = matches.reduce((s, t) => s + weighted(t), 0);
      const possible = [...all].reduce((s, t) => s + weighted(t), 0);
      const resumeWeight =
        resume.size + 3 * matches.filter((t) => title.has(t)).length;
      const score = Math.round(
        (100 * hit) /
          Math.sqrt(Math.max(1, possible) * Math.max(1, resumeWeight)),
      );
      return {
        id: job.id,
        score,
        reason: matches.length
          ? "Matching terms: " + matches.slice(0, 8).join(", ")
          : "No shared keywords found.",
      };
    })
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}
