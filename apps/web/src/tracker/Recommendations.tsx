import { useEffect, useRef, useState } from "react";
import {
  boardKey,
  companyBoard,
  type Board,
  type SignedJob,
  type RankedItem,
  type RecommendationRun,
  type RankResult,
} from "@tracker/shared";
import {
  api,
  post,
  TrackerError,
  type LibraryGroup,
  type Duplicate,
} from "./client";

type Mode = "keyword" | "gemini" | "blind";
function CompanySettings({
  boards,
  update,
}: {
  boards: Board[];
  update: (boards: Board[]) => Promise<void>;
}) {
  const [company, setCompany] = useState(""),
    [slug, setSlug] = useState("");
  const [platform, setPlatform] = useState<Board["platform"]>("greenhouse");
  const [error, setError] = useState("");
  return (
    <details>
      <summary>Company boards ({boards.length})</summary>
      <ul className="records">
        {boards.map((b) => (
          <li key={boardKey(b)} className="version">
            <span>
              {b.company} · {b.platform} / {b.slug}
            </span>
            <button
              type="button"
              className="link"
              onClick={() =>
                void update(boards.filter((x) => boardKey(x) !== boardKey(b)))
              }
            >
              Remove {b.company}
            </button>
          </li>
        ))}
      </ul>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          const parsed = companyBoard.safeParse({ company, slug, platform });
          if (!parsed.success) {
            setError(
              "Enter a company name and the board identifier from its URL.",
            );
            return;
          }
          if (boards.some((b) => boardKey(b) === boardKey(parsed.data))) {
            setError("This board is already included.");
            return;
          }
          await update([...boards, parsed.data]);
        }}
      >
        <label>
          Company name
          <input
            required
            value={company}
            onChange={(e) => setCompany(e.target.value)}
          />
        </label>
        <div className="pair">
          <label>
            Platform
            <select
              value={platform}
              onChange={(e) => setPlatform(e.target.value as Board["platform"])}
            >
              {["greenhouse", "lever", "ashby"].map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label>
            Board identifier
            <input
              required
              placeholder="e.g. discord"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
            />
          </label>
        </div>
        <button>Add company</button>
        {error && <p role="alert">{error}</p>}
      </form>
    </details>
  );
}
export function Recommendations({ library }: { library: LibraryGroup[] }) {
  const [boards, setBoards] = useState<Board[] | null>(null);
  const [version, setVersion] = useState(""),
    [mode, setMode] = useState<Mode>("keyword");
  const [preview, setPreview] = useState<RecommendationRun>(),
    [text, setText] = useState("");
  const [ranking, setRanking] = useState<RankResult>(),
    [consenting, setConsenting] = useState(false);
  const [flip, setFlip] = useState(false),
    [vote, setVote] = useState("");
  const [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<Record<string, string>>({}),
    [duplicates, setDuplicates] = useState<Record<string, Duplicate>>({});
  const requests = useRef(new Map<string, string>()),
    lock = useRef(false);
  function reset() {
    setPreview(undefined);
    setText("");
    setRanking(undefined);
    setConsenting(false);
    setVote("");
    setSaved({});
    setDuplicates({});
    requests.current.clear();
    setError("");
  }
  function load() {
    return api<Board[]>("recommendations/companies")
      .then(setBoards)
      .catch(() => setError("Could not load company boards."));
  }
  useEffect(() => {
    void load();
  }, []);
  async function act(label: string, fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage(label);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed.");
    } finally {
      lock.current = false;
      setBusy(false);
      setMessage("");
    }
  }
  async function update(next: Board[]) {
    await act("Saving company boards…", async () => {
      await api("recommendations/companies", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companies: next }),
      });
      setBoards(next);
      reset();
    });
  }
  async function start() {
    reset();
    await act("Reading the resume and checking company boards…", async () => {
      const data = await post<RecommendationRun>("recommendations/run", {
        versionId: version,
      });
      setPreview(data);
      setText(data.text);
      setConsenting(
        mode !== "keyword" && data.aiEnabled && data.candidates.length > 0,
      );
    });
  }
  async function send() {
    if (!preview || !consenting) return;
    await act("Waiting for Gemini…", async () => {
      // Close the confirmation for this invocation, including network failures.
      setConsenting(false);
      const result = await post<RankResult>("recommendations/rank", {
        versionId: preview.versionId,
        text,
        candidates: preview.candidates,
        consent: true,
      });
      setRanking(result);
      setFlip(crypto.getRandomValues(new Uint8Array(1))[0]! % 2 === 0);
      setVote("");
    });
  }
  async function save(candidate: SignedJob) {
    if (!preview) return;
    const id = candidate.job.id;
    await act("Saving the displayed job description…", async () => {
      const key = requests.current.get(id) ?? crypto.randomUUID();
      requests.current.set(id, key);
      try {
        const job = await post<{ id: string }>("recommendations/save", {
          versionId: preview.versionId,
          candidate,
          requestId: key,
          allowDuplicate: !!duplicates[id],
        });
        setSaved((old) => ({ ...old, [id]: job.id }));
      } catch (err) {
        if (err instanceof TrackerError && err.existing) {
          const dupe = err.existing;
          setDuplicates((old) => ({ ...old, [id]: dupe }));
        } else throw err;
      }
    });
  }
  const selected = library
    .flatMap((g) =>
      g.versions.map((v) => ({
        id: v.id,
        label: g.name + " · v" + v.number + " · " + v.filename,
      })),
    )
    .find((v) => v.id === version);
  function list(items: RankedItem[], blind = false) {
    return (
      <ol className="recommend-list">
        {items.map((item) => {
          const candidate = preview!.candidates.find(
            (c) => c.job.id === item.id,
          )!;
          const j = candidate.job;
          return (
            <li key={item.id}>
              <strong>{j.title}</strong>
              <p>
                {j.company}
                {j.location && " · " + j.location}
              </p>
              {!blind && (
                <>
                  <p>
                    {item.score}/100 · {item.reason}
                  </p>
                  <details>
                    <summary>Job description</summary>
                    <p className="jd">{j.jd}</p>
                    <a href={j.url} target="_blank" rel="noreferrer">
                      Original listing ↗
                    </a>
                  </details>
                  {saved[j.id] ? (
                    <a href={"#job/" + saved[j.id]}>Open saved application</a>
                  ) : (
                    <>
                      {duplicates[j.id] && (
                        <p>
                          Possible duplicate:{" "}
                          <a href={"#job/" + duplicates[j.id]!.id}>
                            {duplicates[j.id]!.title}
                          </a>
                        </p>
                      )}
                      <button onClick={() => void save(candidate)}>
                        {duplicates[j.id] ? "Save anyway" : "Save job"}
                      </button>
                    </>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ol>
    );
  }
  const blind = mode === "blind" && ranking?.method === "gemini";
  return (
    <>
      <h1>Recommendations</h1>
      <fieldset disabled={busy}>
        {boards && <CompanySettings boards={boards} update={update} />}
        {!boards && (
          <button onClick={() => void load()}>Reload company boards</button>
        )}
        <section>
          <label>
            Resume version
            <select
              value={version}
              onChange={(e) => {
                reset();
                setVersion(e.target.value);
              }}
            >
              <option value="">Choose a version</option>
              {library.map((g) => (
                <optgroup label={g.name} key={g.id}>
                  {g.versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      v{v.number} · {v.filename}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          {!library.some((g) => g.versions.length > 0) && (
            <p>
              <a href="#library">Upload a resume to get started</a>
            </p>
          )}
          <label>
            Ranking method
            <select
              value={mode}
              onChange={(e) => {
                reset();
                setMode(e.target.value as Mode);
              }}
            >
              <option value="keyword">Keywords only</option>
              <option value="gemini">Gemini reranking</option>
              <option value="blind">Blind comparison</option>
            </select>
          </label>
          <button
            disabled={!selected || !boards?.length}
            onClick={() => void start()}
          >
            Find matches
          </button>
        </section>
        {message && <p role="status">{message}</p>}
        {error && <p role="alert">{error}</p>}
        {preview && (
          <>
            <details>
              <summary>
                Job pool · {preview.boards.reduce((n, b) => n + b.count, 0)}{" "}
                listings
              </summary>
              {preview.boards.map((b, i) => (
                <p key={i}>
                  {b.company} · {b.state} · {b.count}
                  {b.fetchedAt &&
                    " · " + new Date(b.fetchedAt).toLocaleString()}
                </p>
              ))}
            </details>
            {preview.boards.some((b) => b.state !== "fresh") && (
              <p role="status">
                Some boards are stale or unavailable. See Job pool for dates.
              </p>
            )}
            {!preview.candidates.length ? (
              <p>
                No readable listings are available from the selected boards.
              </p>
            ) : (
              <>
                {mode !== "keyword" && !preview.aiEnabled && (
                  <p>
                    Gemini is disabled for this deployment. Showing keyword
                    matches.
                  </p>
                )}
                {consenting ? (
                  <section>
                    <h2>Review before sending</h2>
                    <p>{selected?.label}</p>
                    <p>
                      Google may use free-tier inputs and outputs to improve
                      products, and human reviewers may read them. Use fictional
                      data for demos. Remove personal details before sending.
                    </p>
                    {preview.truncated && (
                      <p>Preview limited to the first 24,000 characters.</p>
                    )}
                    <label>
                      Exact resume text to send
                      <textarea
                        rows={10}
                        maxLength={24000}
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                      />
                    </label>
                    <p>
                      This request includes the text above and excerpts from{" "}
                      {preview.candidates.length} public job listings.
                    </p>
                    <div className="actions">
                      <button
                        disabled={!text.trim()}
                        onClick={() => void send()}
                      >
                        Confirm and send to Gemini
                      </button>
                      <button
                        className="secondary"
                        onClick={() => setConsenting(false)}
                      >
                        Use keywords only
                      </button>
                    </div>
                  </section>
                ) : (
                  !busy && (
                    <>
                      {ranking?.notice && <p role="status">{ranking.notice}</p>}
                      {blind && ranking ? (
                        <>
                          <div className="pair">
                            {(flip
                              ? [ranking.ranking, ranking.keyword]
                              : [ranking.keyword, ranking.ranking]
                            ).map((items, i) => (
                              <section key={i}>
                                <h2>
                                  List {i ? "B" : "A"}
                                  {vote &&
                                    " · " +
                                      (!!i === flip ? "Keywords" : "Gemini")}
                                </h2>
                                {list(items, !vote)}
                              </section>
                            ))}
                          </div>
                          {vote ? (
                            <p>Your choice: {vote}</p>
                          ) : (
                            <div className="actions">
                              {["List A", "List B", "Tie"].map((v) => (
                                <button key={v} onClick={() => setVote(v)}>
                                  {v === "Tie" ? v : "Prefer " + v}
                                </button>
                              ))}
                            </div>
                          )}
                        </>
                      ) : (
                        <section>
                          <h2>
                            {ranking?.method === "gemini"
                              ? "Gemini"
                              : "Keyword"}{" "}
                            matches
                          </h2>
                          {list(ranking?.ranking ?? preview.keyword)}
                        </section>
                      )}
                      {mode !== "keyword" && preview.aiEnabled && (
                        <button
                          className="secondary"
                          onClick={() => {
                            setConsenting(true);
                            setRanking(undefined);
                            setVote("");
                          }}
                        >
                          Review text for another AI run
                        </button>
                      )}
                    </>
                  )
                )}
              </>
            )}
          </>
        )}
      </fieldset>
    </>
  );
}
