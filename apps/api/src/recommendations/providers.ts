import {
  candidateJob,
  boardKey,
  type Board,
  type CandidateJob,
} from "@tracker/shared";
import { convert } from "html-to-text";
import { decode } from "he";
import { setTimeout as delay } from "node:timers/promises";

const plain = (html: string) =>
  convert(html, {
    wordwrap: false,
    selectors: [
      { selector: "a", options: { ignoreHref: true } },
      { selector: "img", format: "skip" },
    ],
  }).trim();
type Row = Record<string, unknown>;
function object(value: unknown): Row {
  return value && typeof value === "object" ? (value as Row) : {};
}
function string(value: unknown) {
  return typeof value === "string" ? value : "";
}
function rows(value: unknown): Row[] {
  if (!Array.isArray(value)) throw Error("Invalid job board response");
  return value.map(object);
}
async function json(url: string) {
  const r = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw Error("Job board unavailable");
  return r.json() as Promise<unknown>;
}
// The free Render deployment uses one API instance. Serialize Lever request starts across all boards.
let leverQueue = Promise.resolve();
let lastLeverStart = 0;
async function leverGet(url: string) {
  const slot = leverQueue.then(async () => {
    await delay(Math.max(0, 1000 - (Date.now() - lastLeverStart)));
    lastLeverStart = Date.now();
  });
  leverQueue = slot.catch(() => {});
  await slot;
  return json(url);
}
export async function fetchBoard(board: Board): Promise<CandidateJob[]> {
  const slug = encodeURIComponent(board.slug);
  let result: Row[];
  if (board.platform === "greenhouse") {
    result = rows(
      object(
        await json(
          "https://boards-api.greenhouse.io/v1/boards/" +
            slug +
            "/jobs?content=true",
        ),
      ).jobs,
    );
  } else if (board.platform === "ashby") {
    result = rows(
      object(
        await json("https://api.ashbyhq.com/posting-api/job-board/" + slug),
      ).jobs,
    ).filter((j) => j.isListed !== false);
  } else {
    result = [];
    for (let skip = 0; ; skip += 100) {
      const page = rows(
        await leverGet(
          "https://api.lever.co/v0/postings/" +
            slug +
            "?mode=json&limit=100&skip=" +
            skip,
        ),
      );
      result.push(...page);
      if (page.length < 100) break;
      if (skip >= 9900) throw Error("Board pagination limit exceeded");
    }
  }
  const unique = new Map<string, CandidateJob>();
  for (const j of result) {
    let jd = "",
      title = string(j.title),
      url = "",
      location = "";
    if (board.platform === "greenhouse") {
      const html = string(j.content);
      jd = plain(/&lt;\/?[a-z]/i.test(html) ? decode(html) : html);
      url = string(j.absolute_url);
      location = string(object(j.location).name);
    } else if (board.platform === "ashby") {
      jd = string(j.descriptionPlain) || plain(string(j.descriptionHtml));
      url = string(j.jobUrl);
      location = string(j.location);
    } else {
      const parts = [
        string(j.descriptionPlain) || plain(string(j.description)),
      ];
      for (const section of rows(j.lists ?? []))
        parts.push(string(section.text), plain(string(section.content)));
      parts.push(string(j.additionalPlain) || plain(string(j.additional)));
      jd = parts.filter(Boolean).join("\n\n");
      title = string(j.text);
      url = string(j.hostedUrl);
      location = string(object(j.categories).location);
    }
    const id = boardKey(board) + ":" + String(j.id ?? url);
    const parsed = candidateJob.safeParse({
      id,
      company: board.company,
      title,
      jd,
      url,
      location,
    });
    if (parsed.success) unique.set(id, parsed.data);
  }
  if (result.length && !unique.size)
    throw Error("No readable listings on board");
  return [...unique.values()];
}
