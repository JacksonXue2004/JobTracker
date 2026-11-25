import { afterEach, expect, it, vi } from "vitest";
import { rerank } from "../src/recommendations/gemini.js";
import { keywordRank, terms } from "../src/recommendations/ranking.js";
import { fetchBoard } from "../src/recommendations/providers.js";

const job = {
  id: "one",
  company: "Example",
  title: "C++ Developer",
  jd: ".NET C# Backend",
  url: "https://example.com",
  location: "Remote",
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it("retains punctuation in technical skills and provides deterministic keyword reasons", () => {
  expect([...terms("C C++ C# .NET Node.js")]).toEqual([
    "c",
    "c++",
    "c#",
    ".net",
    "node.js",
  ]);
  const ranking = keywordRank("C++ .NET", [
    job,
    { ...job, id: "two", title: "Writer", jd: "Editing" },
  ]);
  expect(ranking.map((j) => j.id)).toEqual(["one", "two"]);
  expect(ranking[0]!.reason).toContain("c++");
});
it("backs off on 429, sends approved text and validates every candidate", async () => {
  vi.stubEnv("GEMINI_API_KEY", "fixture-key");
  const generated = {
    candidates: [
      {
        content: {
          parts: [
            {
              text: JSON.stringify([
                { id: "one", score: 87, reason: "C++ experience matches." },
              ]),
            },
          ],
        },
      },
    ],
  };
  const remote = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      new Response(null, { status: 429, headers: { "Retry-After": "1" } }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockResolvedValueOnce(Response.json(generated));
  const wait = vi.fn(async (_ms: number) => {});
  vi.stubGlobal("fetch", remote);
  expect((await rerank("My edited resume", [job], wait))[0]?.score).toBe(87);
  expect(wait.mock.calls).toEqual([[1000], [1000]]);
  const payload = JSON.parse(String(remote.mock.calls[2]![1]!.body));
  expect(JSON.parse(payload.contents[0].parts[0].text).resume).toBe(
    "My edited resume",
  );
  remote.mockResolvedValueOnce(Response.json(generated));
  await expect(rerank("A", [job, { ...job, id: "two" }])).rejects.toThrow();
});
it("does not retry beyond the project's quota window or use a paid fallback", async () => {
  vi.stubEnv("GEMINI_API_KEY", "fixture-key");
  const remote = vi
    .fn()
    .mockResolvedValue(
      new Response(null, { status: 429, headers: { "Retry-After": "7200" } }),
    );
  vi.stubGlobal("fetch", remote);
  const wait = vi.fn(async () => {});
  await expect(rerank("A", [job], wait)).rejects.toThrow("quota");
  expect(remote).toHaveBeenCalledTimes(1);
  expect(wait).not.toHaveBeenCalled();
});
it("reads each source's JD and filters unlisted Ashby postings", async () => {
  const remote = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({
        jobs: [
          {
            id: 1,
            title: "Engineer",
            content: "&lt;p&gt;Build APIs&lt;/p&gt;",
            absolute_url: job.url,
          },
        ],
      }),
    )
    .mockResolvedValueOnce(
      Response.json([
        {
          id: "a",
          text: "Engineer",
          hostedUrl: job.url,
          descriptionPlain: "Opening",
          lists: [{ text: "Skills", content: "<ul><li>C++</li></ul>" }],
          additionalPlain: "Closing",
        },
      ]),
    )
    .mockResolvedValueOnce(
      Response.json({
        jobs: [
          {
            id: "b",
            title: "Engineer",
            jobUrl: job.url,
            descriptionPlain: "Plain JD",
          },
          { isListed: false },
        ],
      }),
    );
  vi.stubGlobal("fetch", remote);
  for (const [platform, part] of [
    ["greenhouse", "Build APIs"],
    ["lever", "C++"],
    ["ashby", "Plain JD"],
  ] as const) {
    const found = await fetchBoard({
      slug: "fixture",
      company: "Fixture",
      platform,
    });
    expect(found).toHaveLength(1);
    expect(found[0]?.jd).toContain(part);
  }
});
