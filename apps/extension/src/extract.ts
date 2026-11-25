import type { Capture } from "./types";

// Chrome serializes this function into the active tab. Keep its dependencies inside the function.
export function extract(): Capture {
  const host = location.hostname.toLowerCase();
  const platform = /^(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io$/.test(host)
    ? "greenhouse"
    : /^jobs(?:\.eu)?\.lever\.co$/.test(host)
      ? "lever"
      : host === "jobs.ashbyhq.com"
        ? "ashby"
        : "generic";
  const text = (selector: string) =>
    document.querySelector<HTMLElement>(selector)?.innerText.trim() ?? "";
  function plain(html: string) {
    const template = document.createElement("template");
    template.innerHTML = html;
    template.content
      .querySelectorAll("script,style,noscript")
      .forEach((el) => el.remove());
    template.content
      .querySelectorAll("br,p,div,li,h1,h2,h3,h4,section")
      .forEach((el) => {
        el.before("\n");
        el.after("\n");
      });
    return (template.content.textContent ?? "")
      .replace(/[ \t]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }
  let title = "",
    company = "",
    recognized = "";
  if (platform !== "generic") {
    for (const script of document.querySelectorAll(
      'script[type="application/ld+json"]',
    )) {
      try {
        const root = JSON.parse(script.textContent || "null");
        const entries = Array.isArray(root)
          ? root
          : (root?.["@graph"] ?? [root]);
        const posting = entries.find(
          (v: Record<string, unknown> | null) => v?.["@type"] === "JobPosting",
        );
        if (!posting) continue;
        if (typeof posting.title === "string") title = plain(posting.title);
        if (typeof posting.hiringOrganization?.name === "string")
          company = posting.hiringOrganization.name.trim();
        if (typeof posting.description === "string")
          recognized = plain(posting.description);
        break;
      } catch {
        /* Some pages carry unrelated or malformed structured data. */
      }
    }
    if (platform === "greenhouse") {
      title ||= text("h1");
      company ||=
        document.title.split(" at ").at(-1) === document.title
          ? ""
          : document.title.split(" at ").at(-1)!.trim();
      recognized ||= text(".job__description") || text("#content");
    } else if (platform === "lever") {
      title ||= text(".posting-headline h2");
      company ||= (
        document.querySelector<HTMLImageElement>(
          ".main-header-logo img, .main-header img",
        )?.alt ?? ""
      )
        .replace(/\s+logo$/i, "")
        .trim();
      recognized ||= [
        ...document.querySelectorAll<HTMLElement>(
          ".posting-page .section.page-centered",
        ),
      ]
        .map((el) => el.innerText.trim())
        .filter(Boolean)
        .join("\n\n");
    } else {
      title ||= text("h1");
      company ||= document.title.split(" @ ")[1]?.trim() ?? "";
      recognized ||= text(".ashby-job-posting-description");
    }
  }
  const selection = window.getSelection()?.toString().trim() ?? "";
  return {
    platform,
    company,
    title,
    recognized,
    selection,
    page: document.body?.innerText.trim() ?? "",
    url: location.href,
  };
}
