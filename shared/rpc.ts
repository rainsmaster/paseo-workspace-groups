import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

/** One conversation in a workspace: an agent, or claude running in a terminal */
const talk = z.object({
  workspaceId: z.string(),
  kind: z.enum(["agent", "terminal"]),
  /** Agent ID or terminal ID */
  id: z.string(),
  /** waiting: showing a question, busy: working, idle: ready for a prompt */
  state: z.enum(["waiting", "busy", "idle"]),
  /** Last activity. For terminals, when the state last changed */
  usedAt: z.number(),
});
export type Talk = z.infer<typeof talk>;

/** Every claude running in a terminal, sent on each change */
export const watchTerminals = defineSubscription({
  name: "terminals.watch",
  input: z.object({}),
  event: z.object({ talks: z.array(talk) }),
});

const lastTalk = z.object({
  ask: z.string(),
  answer: z.string(),
  model: z.string(),
  effort: z.string(),
  /** Tokens Claude read for its last reply */
  context: z.number(),
});
export type LastTalk = z.infer<typeof lastTalk>;

/** Last prompt and reply of a conversation. Missing parts are empty */
export const readTalk = defineRpc({ name: "talks.read", input: talk.pick({ kind: true, id: true }), output: lastTalk });

/** Prompt for claude in a terminal. Agents get their prompt from the client through Paseo */
export const askTerminal = defineRpc({ name: "terminals.ask", input: z.object({ id: z.string(), text: z.string().min(1) }), output: z.object({}) });

/** Opens the workspace folder in Finder on the daemon Mac */
export const openFolder = defineRpc({ name: "workspaces.open-folder", input: z.object({ workspaceId: z.string() }), output: z.object({}) });
