import { tables, missing } from "../repositories/tracker.js";
import { download } from "../services/resumes.js";
import { ApiError } from "../services/errors.js";
export async function ownedVersion(owner: string, versionId: string) {
  const version = await tables().versions.findOne({ owner, _id: versionId });
  if (!version) throw missing();
  return version;
}
export async function resumeText(owner: string, versionId: string) {
  const v = await ownedVersion(owner, versionId);
  const chunks: Buffer[] = [];
  for await (const chunk of download(v.fileId)) chunks.push(Buffer.from(chunk));
  const buffer = Buffer.concat(chunks);
  let text = "";
  try {
    if (v.mime === "application/pdf") {
      const { PDFParse } = await import("pdf-parse");
      const parser = new PDFParse({ data: buffer, isEvalSupported: false });
      try {
        text = (await parser.getText({ pageJoiner: "\n" })).pages
          .map((page) => page.text)
          .join("\n");
      } finally {
        await parser.destroy();
      }
    } else if (v.mime === "application/msword") {
      const { default: WordExtractor } = await import("word-extractor");
      text = (await new WordExtractor().extract(buffer)).getBody();
    } else {
      const { extractRawText } = await import("mammoth");
      text = (await extractRawText({ buffer })).value;
    }
  } catch {
    /* A corrupt or encrypted file has no usable recommendation text. */
  }
  text = text.replace(/\u0000/g, "").trim();
  if (!/[\p{L}\p{N}]/u.test(text))
    throw new ApiError(
      422,
      "INVALID_INPUT",
      "No readable resume text. Choose a text-based PDF or Word version; scanned images require OCR.",
    );
  return { text: text.slice(0, 24000), truncated: text.length > 24000 };
}
