import type { Account, CaptureInfo } from "@tracker/shared";
declare global {
  const TRACKER_ORIGIN: string;
}
export interface Connection {
  account: Account;
  token: string;
}
export interface Capture {
  platform: CaptureInfo["platform"];
  company: string;
  title: string;
  recognized: string;
  page: string;
  selection: string;
  url: string;
}
export interface Draft {
  owner: string;
  original: Capture;
  company: string;
  title: string;
  jd: string;
  mode: CaptureInfo["mode"];
  requestId: string;
}
export interface Reply {
  ok: boolean;
  error?: string;
  existing?: { id: string; company: string; title: string };
  id?: string;
}
export const draftKey = (owner: string) => "draft:" + owner;
export const getConnection = async (): Promise<Connection | undefined> =>
  (await chrome.storage.local.get("connection")).connection as
    Connection | undefined;
