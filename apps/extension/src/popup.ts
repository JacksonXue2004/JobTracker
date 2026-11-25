import { extract } from "./extract";
import {
  draftKey,
  getConnection,
  type Connection,
  type Draft,
  type Reply,
} from "./types";
const element = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const editor = element<HTMLFormElement>("editor");
const company = element<HTMLInputElement>("company"),
  title = element<HTMLInputElement>("title"),
  jd = element<HTMLTextAreaElement>("jd");
const mode = element<HTMLSelectElement>("mode");
const existing = element<HTMLAnchorElement>("existing"),
  saved = element<HTMLAnchorElement>("saved");
const submit = element<HTMLButtonElement>("save");
const info = (text: string) => {
  element("message").textContent = text;
};
let connection: Connection | undefined, draft: Draft | undefined;
let confirmedDuplicate = false,
  busy = false;
let writes = Promise.resolve();
function persist() {
  if (!draft) return Promise.resolve();
  const snapshot = structuredClone(draft);
  writes = writes
    .catch(() => {})
    .then(() =>
      chrome.storage.local.set({ [draftKey(snapshot.owner)]: snapshot }),
    );
  return writes;
}
function clearDuplicate() {
  confirmedDuplicate = false;
  existing.hidden = true;
  submit.textContent = "Save to applications";
}
function show(d: Draft) {
  draft = d;
  editor.hidden = false;
  saved.hidden = true;
  clearDuplicate();
  company.value = d.company;
  title.value = d.title;
  jd.value = d.jd;
  mode.replaceChildren();
  const methods = [
    ["selection", "Selected text", d.original.selection],
    ["recognized", "Recognized description", d.original.recognized],
    ["page", "Whole page", d.original.page],
  ];
  for (const [value, label, available] of methods)
    if (available) mode.add(new Option(label, value));
  mode.value = d.mode;
  element("url").textContent = d.original.url;
}
async function capture() {
  if (!connection) return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !/^https?:\/\//.test(tab.url ?? ""))
    throw Error("Open a regular job webpage, then click the extension.");
  let original;
  try {
    original = (
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: extract,
      })
    )[0]?.result;
  } catch {
    throw Error(
      "Chrome cannot read this page. Use manual entry in Job Tracker.",
    );
  }
  if (
    !original ||
    !(original.page || original.recognized || original.selection)
  )
    throw Error("No page text found. Wait for the listing to load and retry.");
  const method = original.selection
    ? "selection"
    : original.recognized
      ? "recognized"
      : "page";
  show({
    owner: connection.account.id,
    original,
    company: original.company,
    title: original.title,
    mode: method,
    jd: original[method],
    requestId: crypto.randomUUID(),
  });
  await persist();
  info("Review the details before saving.");
}
function action(fn: () => Promise<void>, waiting: string) {
  return async () => {
    if (busy) return;
    busy = true;
    info(waiting);
    document
      .querySelectorAll<HTMLButtonElement | HTMLFieldSetElement>(
        "button,fieldset",
      )
      .forEach((el) => (el.disabled = true));
    try {
      await fn();
    } catch (err) {
      info(err instanceof Error ? err.message : "Please try again.");
    } finally {
      busy = false;
      document
        .querySelectorAll<HTMLButtonElement | HTMLFieldSetElement>(
          "button,fieldset",
        )
        .forEach((el) => (el.disabled = false));
    }
  };
}
async function start() {
  connection = await getConnection();
  element("connect").hidden = !!connection;
  element("disconnect").hidden = !connection;
  element("capture").hidden = !connection;
  element("account").textContent = connection?.account.email ?? "";
  editor.hidden = true;
  if (!connection) {
    info("Connect to your Job Tracker account to save this page.");
    return;
  }
  const key = draftKey(connection.account.id);
  const pending = (await chrome.storage.local.get(key))[key] as
    Draft | undefined;
  if (pending?.owner === connection.account.id) {
    show(pending);
    info("Restored your draft. Check the original URL before saving.");
  } else await capture();
}
element("capture").onclick = action(async () => {
  if (draft && !confirm("Replace the current draft with this page?")) {
    info("Draft retained.");
    return;
  }
  await capture();
}, "Reading page…");
element("connect").onclick = action(async () => {
  const result: Reply = await chrome.runtime.sendMessage({ action: "connect" });
  if (!result.ok) throw Error(result.error);
  await start();
}, "Waiting for account approval…");
element("disconnect").onclick = action(async () => {
  await writes;
  const result: Reply = await chrome.runtime.sendMessage({
    action: "disconnect",
    owner: connection?.account.id,
  });
  if (!result.ok) throw Error(result.error);
  draft = undefined;
  saved.hidden = true;
  await start();
}, "Disconnecting…");
editor.oninput = (event) => {
  if (!draft) return;
  clearDuplicate();
  if (event.target === mode) {
    draft.mode = mode.value as Draft["mode"];
    jd.value = draft.original[draft.mode];
  }
  Object.assign(draft, {
    company: company.value,
    title: title.value,
    jd: jd.value,
    requestId: crypto.randomUUID(),
  });
  void persist().catch(() =>
    info("Draft could not be stored. Check browser storage."),
  );
};
editor.onsubmit = (event) => {
  event.preventDefault();
  void action(async () => {
    if (!draft || !connection) return;
    await persist();
    const result: Reply = await chrome.runtime.sendMessage({
      action: "save",
      owner: connection.account.id,
      requestId: draft.requestId,
      allowDuplicate: confirmedDuplicate,
    });
    if (result.existing) {
      existing.href =
        TRACKER_ORIGIN + "/#job/" + encodeURIComponent(result.existing.id);
      existing.textContent =
        "View " + result.existing.title + " · " + result.existing.company;
      existing.hidden = false;
      confirmedDuplicate = true;
      submit.textContent = "Save anyway";
      info("Possible duplicate.");
      return;
    }
    if (!result.ok) {
      if (!(await getConnection())) await start();
      throw Error(result.error);
    }
    const key = draftKey(connection.account.id);
    if (
      ((await chrome.storage.local.get(key))[key] as Draft | undefined)
        ?.requestId === draft.requestId
    )
      await chrome.storage.local.remove(key);
    draft = undefined;
    editor.hidden = true;
    saved.href = TRACKER_ORIGIN + "/#job/" + encodeURIComponent(result.id!);
    saved.hidden = false;
    info("Saved to applications.");
  }, "Saving… Waiting for Job Tracker to respond.")();
};
void action(start, "Loading…")();
