import {
  captureFields,
  extensionSave,
  type CaptureInfo,
} from "@tracker/shared";
import { draftKey, getConnection, type Draft, type Reply } from "./types";

void chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
async function send(
  path: string,
  method: string,
  body?: object,
  token?: string,
) {
  return fetch(TRACKER_ORIGIN + "/api/extension/" + path, {
    method,
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(75000),
    headers: {
      "Content-Type": "application/json",
      ...(token && { Authorization: "Bearer " + token }),
    },
    ...(body && { body: JSON.stringify(body) }),
  });
}
const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
async function connect() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
    ),
  );
  const state = crypto.randomUUID();
  const redirectUri = chrome.identity.getRedirectURL("connect");
  const url = new URL("/extension/connect", TRACKER_ORIGIN);
  url.search = new URLSearchParams({
    challenge,
    state,
    redirectUri,
  }).toString();
  const result = await chrome.identity.launchWebAuthFlow({
    url: url.href,
    interactive: true,
  });
  if (!result) throw Error("Connection cancelled.");
  const callback = new URL(result);
  const code = callback.searchParams.get("code");
  if (
    callback.origin + callback.pathname !== redirectUri ||
    callback.searchParams.get("state") !== state ||
    !code
  )
    throw Error("Connection cancelled. Try again to connect.");
  const response = await send("token", "POST", { verifier, code, redirectUri });
  if (!response.ok) throw Error("Authorization expired. Connect again.");
  await chrome.storage.local.set({ connection: await response.json() });
}
async function handle(message: {
  action: string;
  owner?: string;
  allowDuplicate?: boolean;
  requestId?: string;
}): Promise<Reply> {
  if (message.action === "connect") {
    await connect();
    return { ok: true };
  }
  const connection = await getConnection();
  if (!connection || connection.account.id !== message.owner)
    throw Error("Connect your account and reopen the extension.");
  const key = draftKey(connection.account.id);
  if (message.action === "disconnect") {
    const response = await send(
      "session",
      "DELETE",
      undefined,
      connection.token,
    );
    if (!response.ok && response.status !== 401)
      throw Error("Unable to disconnect. Please retry.");
    await chrome.storage.local.remove(["connection", key]);
    return { ok: true };
  }
  if (message.action !== "save") throw Error("Unknown action.");
  const draft = (await chrome.storage.local.get(key))[key] as Draft | undefined;
  if (
    !draft ||
    draft.owner !== connection.account.id ||
    draft.requestId !== message.requestId
  )
    throw Error(
      "The draft changed in another window. Reopen the extension to review it.",
    );
  const { original, mode, company, title, jd, requestId } = draft;
  const fields = {} as CaptureInfo["fields"];
  for (const field of captureFields) {
    const detected = field === "jd" ? original.recognized : original[field];
    fields[field] =
      field === "jd" && mode !== "recognized"
        ? mode === "selection"
          ? "selected"
          : "page"
        : !detected
          ? "filled"
          : detected === draft[field]
            ? "accepted"
            : "corrected";
  }
  const input = extensionSave.safeParse({
    company,
    title,
    jd,
    url: original.url,
    requestId,
    allowDuplicate: !!message.allowDuplicate,
    capture: {
      platform: original.platform,
      mode,
      fields,
      detected: {
        company: !!original.company,
        title: !!original.title,
        jd: !!original.recognized,
      },
      edited: {
        company: company !== original.company,
        title: title !== original.title,
        jd: jd !== original[mode],
      },
    },
  });
  if (!input.success)
    throw Error(input.error.issues[0]?.message ?? "Check the job details.");
  const response = await send(
    "applications",
    "POST",
    input.data,
    connection.token,
  );
  const result = await response.json();
  if (
    response.status === 401 &&
    (await getConnection())?.token === connection.token
  )
    await chrome.storage.local.remove("connection");
  if (!response.ok)
    return {
      ok: false,
      error: result.error?.message ?? "Save failed. Please retry.",
      existing: result.existing,
    };
  return { ok: true, id: result.id };
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.url !== chrome.runtime.getURL("popup.html")) return false;
  void handle(message)
    .then(reply)
    .catch((err) =>
      reply({
        ok: false,
        error: err instanceof Error ? err.message : "Please retry.",
      }),
    );
  return true;
});
