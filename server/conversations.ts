import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { execCommand, type PluginHandlerContext } from "@getpaseo/plugin/server";
import type { LastTalk, Talk } from "../shared/rpc.ts";
import { lastTalk } from "./transcript.ts";

type Paseo = PluginHandlerContext["paseo"];

// Files written by Claude Code 2.1.337. This plugin only reads them
const SESSIONS = join(homedir(), ".claude", "sessions");
const PROJECTS = join(homedir(), ".claude", "projects");
const WATCH_EVERY = 5000;

/** State written in the session file. shell means the reply is done and a command runs in the background, so it can take a prompt */
const STATES: Record<string, Talk["state"]> = { waiting: "waiting", busy: "busy", idle: "idle", shell: "idle" };

interface LiveClaude extends Talk {
  pid: number;
  sessionId: string;
}

/** `pid start time` → workspace and terminal that started that claude. null when started outside Paseo */
const places = new Map<string, Pick<Talk, "workspaceId" | "id"> | null>();

/** claude running in a Paseo terminal */
async function liveClaudes(): Promise<LiveClaude[]> {
  if (!existsSync(SESSIONS)) return [];
  const names = (await readdir(SESSIONS)).filter((name) => name.endsWith(".json"));
  const found = await Promise.all(names.map((name) => readSession(join(SESSIONS, name))));
  return found.filter((claude) => claude !== null);
}

async function readSession(path: string): Promise<LiveClaude | null> {
  try {
    const { pid, startedAt, sessionId, entrypoint, status, statusUpdatedAt } = JSON.parse(await readFile(path, "utf8"));
    const state = STATES[status];
    // A changed file format must not reach the client: one bad event would close the stream for every workspace
    if (entrypoint !== "cli" || !state || typeof pid !== "number" || typeof startedAt !== "number" || typeof sessionId !== "string") return null;
    // Throws for a process that has ended
    process.kill(pid, 0);
    const key = `${pid} ${startedAt}`;
    if (!places.has(key)) places.set(key, await placeOf(pid));
    const place = places.get(key);
    const usedAt = typeof statusUpdatedAt === "number" ? statusUpdatedAt : startedAt;
    return place ? { ...place, kind: "terminal", state, usedAt, pid, sessionId } : null;
  } catch {
    // The process just ended, or the file is being written
    return null;
  }
}

/**
 * Takes only the workspace and terminal IDs from the process environment. Nothing else is kept. Inside tmux, screen or
 * Zellij the terminal may be showing a shell instead, where a typed prompt would run as a command, so those are left out
 */
async function placeOf(pid: number) {
  const { stdout } = await execCommand("/bin/ps", ["-Eww", "-o", "command=", "-p", String(pid)]);
  if (/ (TMUX|STY|ZELLIJ)=/.test(stdout)) return null;
  const valueOf = (name: string) => new RegExp(` ${name}=(\\S+)`).exec(stdout)?.[1];
  const workspaceId = valueOf("PASEO_WORKSPACE_ID");
  const id = valueOf("PASEO_TERMINAL_ID");
  return workspaceId && id ? { workspaceId, id } : null;
}

/** Polls the state of terminal claudes and sends it only on change. On a read failure sends an empty list so the client uses the Paseo status */
export async function followTerminals(push: (talks: Talk[]) => Promise<void>, signal: AbortSignal): Promise<void> {
  let sent = "";
  while (!signal.aborted) {
    const talks = await liveClaudes().catch(() => []);
    const next = JSON.stringify(talks);
    if (next !== sent) await push(talks);
    sent = next;
    await wait(WATCH_EVERY, undefined, { signal }).catch(() => {});
  }
}

/** Types one line into a terminal claude and presses Enter */
export async function typeInto(paseo: Paseo, id: string, text: string): Promise<void> {
  const claude = (await liveClaudes()).find((item) => item.id === id);
  if (claude?.state === "waiting") throw new Error("terminal-asking");
  // If claude has exited or is stopped with Ctrl+Z, the typed text would run as a shell command
  if (!claude || !(await inForeground(claude.pid))) throw new Error("terminal-stopped");
  const terminal = paseo.terminals.ref(id);
  terminal.write(text.replace(/[\x00-\x1f\x7f-\x9f]+/g, " "));
  // Sent right after the text, Enter would count as part of the paste
  await wait(150);
  terminal.write("\r");
}

async function inForeground(pid: number): Promise<boolean> {
  // ps fails when the process has just ended
  const { stdout } = await execCommand("/bin/ps", ["-o", "stat=", "-p", String(pid)]).catch(() => ({ stdout: "" }));
  return stdout.includes("+");
}

/** Session ID → transcript file */
async function transcripts(): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  if (!existsSync(PROJECTS)) return found;
  for (const folder of await readdir(PROJECTS, { withFileTypes: true })) {
    if (!folder.isDirectory()) continue;
    for (const name of await readdir(join(PROJECTS, folder.name)))
      if (name.endsWith(".jsonl")) found.set(name.slice(0, -".jsonl".length), join(PROJECTS, folder.name, name));
  }
  return found;
}

/** Last prompt and reply of a conversation. Only the model when there is no Claude transcript */
export async function readLast(paseo: Paseo, { kind, id }: Pick<Talk, "kind" | "id">): Promise<LastTalk> {
  const agent = kind === "agent" ? (await paseo.agents.ref(id).refresh())?.agent : undefined;
  const session = agent ? sessionOf(agent) : (await liveClaudes()).find((claude) => claude.id === id)?.sessionId;
  const path = (await transcripts()).get(session ?? "");
  return path ? lastTalk(path) : { ask: "", answer: "", model: agent?.model ?? "", effort: "", context: 0 };
}

type Agent = Awaited<ReturnType<Paseo["agents"]["list"]>>["entries"][number]["agent"];
const sessionOf = ({ persistence }: Agent) => persistence?.nativeHandle ?? persistence?.sessionId ?? "";

export async function showFolder(paseo: Paseo, workspaceId: string): Promise<void> {
  const folder = (await paseo.workspaces.ref(workspaceId).refresh())?.workspaceDirectory;
  if (!folder || !existsSync(folder)) throw new Error("folder-missing");
  await execCommand("/usr/bin/open", ["-a", "Finder", folder]);
}
