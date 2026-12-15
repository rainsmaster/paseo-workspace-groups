import { open } from "node:fs/promises";
import type { LastTalk } from "../shared/rpc.ts";

// Claude Code 2.1.337 transcripts (one JSON per line). Only this file knows the format

interface Block {
  type: string;
  text?: string;
}
interface Item {
  type: string;
  isMeta?: boolean;
  isCompactSummary?: boolean;
  isSidechain?: boolean;
  isApiErrorMessage?: boolean;
  promptSource?: string;
  effort?: string;
  message?: { content?: string | Block[]; model?: string; usage?: Record<string, number> };
  attachment?: { type: string; commandMode?: string; isMeta?: boolean; origin?: { kind: string }; prompt?: string | Block[] };
  customTitle?: string;
  aiTitle?: string;
  cwd?: string;
}

/** One message taken from a transcript. A reply that only used tools has an empty `text` */
type Saying =
  | { who: "ask"; text: string }
  | { who: "answer"; text: string; model: string; effort: string; context: number };

/** Bytes read at a time */
const CHUNK = 4 * 1024 * 1024;
const NEWLINE = 10;
/** The card shows only a few lines, so send only this much */
const TEXT_LIMIT = 600;

/** Last prompt and the last reply after it. While running, the reply so far */
export async function lastTalk(path: string, size = CHUNK): Promise<LastTalk> {
  const talk: LastTalk = { ask: "", answer: "", model: "", effort: "", context: 0 };
  for await (const chunk of chunksFromEnd(path, size))
    for (let end = chunk.length; end > 0; ) {
      const start = chunk.lastIndexOf(NEWLINE, end - 1) + 1;
      const said = readClaude(chunk.subarray(start, end));
      end = start - 1;
      if (said?.who === "ask") talk.ask ||= said.text.slice(0, TEXT_LIMIT);
      if (said?.who === "answer") {
        // A reply before the prompt does not answer it
        if (!talk.ask) talk.answer ||= said.text.slice(0, TEXT_LIMIT);
        if (!talk.model) ({ model: talk.model, effort: talk.effort, context: talk.context } = said);
      }
      if (talk.ask && talk.model) return talk;
    }
  return talk;
}

/** Yields chunks of whole lines from the end of the file. Transcripts can be very large, so the file is never read whole */
async function* chunksFromEnd(path: string, size: number): AsyncGenerator<Buffer> {
  const file = await open(path);
  try {
    let at = (await file.stat()).size;
    /** End of a line whose start is in the next chunk to read (earlier in the file) */
    let rest = Buffer.alloc(0);
    while (at > 0) {
      const length = Math.min(size, at);
      at -= length;
      const chunk = Buffer.alloc(length + rest.length);
      await file.read(chunk, 0, length, at);
      rest.copy(chunk, length);
      const from = at === 0 ? 0 : chunk.indexOf(NEWLINE) + 1;
      const whole = at === 0 || from > 0;
      if (whole) yield chunk.subarray(from);
      rest = whole ? chunk.subarray(0, from) : chunk;
    }
  } finally {
    await file.close();
  }
}

/** Takes the user's message or the reply from one Claude transcript line. null for other lines */
function readClaude(line: Buffer): Saying | null {
  // A tool result line can be several MB, so filter before parsing JSON
  const wanted = line.includes('"type":"user"')
    ? !line.includes('"tool_use_id":')
    : line.includes('"type":"assistant"') || line.includes('"queued_command"');
  if (!wanted) return null;
  let item: Item;
  try {
    item = JSON.parse(line.toString());
  } catch {
    // Last line, still being written
    return null;
  }
  if (item.isSidechain) return null;
  if (item.type !== "assistant") {
    const text = plain(withoutNotices(askOf(item)));
    return text ? { who: "ask", text } : null;
  }
  const { content, model = "", usage = {} } = item.message ?? {};
  // Replies written by Claude Code itself. Only error notices are shown
  const synthetic = model === "<synthetic>";
  return {
    who: "answer",
    text: synthetic && !item.isApiErrorMessage ? "" : plain(textOf(content)),
    model: synthetic ? "" : model,
    effort: item.effort ?? "",
    context: (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0),
  };
}

const textOf = (content: string | Block[] = "") =>
  typeof content === "string" ? content : content.map((block) => (block.type === "text" ? block.text : "")).join("\n");

/** Text the user sent. Empty when Claude Code inserted it */
function askOf({ type, attachment, message, isMeta, isCompactSummary, promptSource }: Item): string {
  if (type === "attachment") {
    // Text queued while a turn was running
    const typed = attachment?.type === "queued_command" && attachment.commandMode === "prompt" && !attachment.isMeta;
    return typed && (attachment.origin?.kind ?? "human") === "human" ? textOf(attachment.prompt) : "";
  }
  if (type !== "user" || isMeta || isCompactSummary) return "";
  const text = textOf(message?.content);
  // For skills, only the name and arguments were typed by the user
  if (text.startsWith("<command-message>")) {
    const inside = (tag: string) => text.split(`<${tag}>`)[1]?.split(`</${tag}>`)[0] ?? "";
    return `${inside("command-name")} ${inside("command-args")}`;
  }
  return !promptSource || promptSource === "system" ? "" : text;
}

const SYMBOLS: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/**
 * Drops notices Paseo inserted (agent finished, permission needed, schedules) and keeps text from people and other agents.
 * Paseo writes the sender right after the text. Up to 0.18.0 it wrapped the text in a `<paseo-system>` tag
 */
function withoutNotices(text: string): string {
  const parts = text
    .replace(/<paseo-system([^>]*)>\n([\s\S]*?)\n<\/paseo-system>/g, (_, marks: string, body: string) =>
      marks.includes('kind="agent-message"') ? body.replace(/&(amp|lt|gt|quot|apos);/g, (symbol, name) => SYMBOLS[name] ?? symbol) : "",
    )
    .split(/\n\n<paseo-message kind="([a-z-]+)"[^>]*\/>/);
  // Text and its sender alternate. No sender means a person
  return parts.filter((_, at) => at % 2 === 0 && /^(user|agent)-message$/.test(parts[at + 1] ?? "user-message")).join("\n");
}

/** Strips Markdown marks and line breaks into one line */
function plain(text: string): string {
  return text
    .replace(/<\/?pasted_content[^>]*>/g, " ")
    .replace(/^\s*```.*$/gm, "")
    .replace(/^[\s|:-]+$/gm, " ")
    .replace(/^\s*\|.*\|\s*$/gm, (row) => row.replaceAll("|", " "))
    .replace(/^\s*(?:#{1,6}|>)\s+/gm, "")
    .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, "$1")
    .replace(/\*\*(\S(?:.*?\S)?)\*\*/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}
