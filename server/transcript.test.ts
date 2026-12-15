import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { lastTalk } from "./transcript.ts";

const folder = await mkdtemp(join(tmpdir(), "workspace-groups-"));
after(() => rm(folder, { recursive: true }));

let minute = 0;
const stamp = () => new Date(Date.UTC(2026, 11, 3, 0, (minute += 1))).toISOString();

/** Text a person typed. `patch` makes other kinds of user entries */
const ask = (content: unknown, patch: object = {}) => ({ type: "user", promptSource: "typed", timestamp: stamp(), message: { role: "user", content }, ...patch });
/** Text sent while running and queued */
const queued = (prompt: unknown, patch: object = {}) => ({
  type: "attachment",
  timestamp: stamp(),
  attachment: { type: "queued_command", commandMode: "prompt", origin: { kind: "human" }, prompt, ...patch },
});
const answer = (text: string | null, patch: object = {}, message: object = {}) => ({
  type: "assistant",
  timestamp: stamp(),
  effort: "max",
  message: {
    model: "claude-opus-5-5",
    usage: { input_tokens: 2, cache_read_input_tokens: 300_000, cache_creation_input_tokens: 24_098, output_tokens: 9 },
    content: text === null ? [{ type: "tool_use", id: "t1", name: "Bash", input: {} }] : [{ type: "text", text }],
    ...message,
  },
  ...patch,
});
const toolResult = (text: string) => ({ type: "user", timestamp: stamp(), message: { role: "user", content: [{ tool_use_id: "t1", type: "tool_result", content: text }] } });

let files = 0;
/** A transcript file with one entry per line. `tail` is a line still being written at the end */
async function record(items: object[], tail = ""): Promise<string> {
  const path = join(folder, `${(files += 1)}.jsonl`);
  await writeFile(path, items.map((item) => `${JSON.stringify(item)}\n`).join("") + tail);
  return path;
}
const lastAsk = async (...items: object[]) => (await lastTalk(await record(items))).ask;

test("text counted as a prompt", async () => {
  const image = { type: "image", source: { type: "base64", data: "AAAA" } };
  assert.equal(await lastAsk(ask("README 최신화해줘")), "README 최신화해줘");
  assert.equal(await lastAsk(ask([image, { type: "text", text: "이 화면 봐줘" }], { promptSource: "sdk" })), "이 화면 봐줘");
  assert.equal(await lastAsk(ask("먼저 보낸 글"), queued("실행 중에 보낸 글")), "실행 중에 보낸 글");
  assert.equal(await lastAsk(queued([{ type: "text", text: "그림과 함께" }, image], { origin: undefined })), "그림과 함께");
  const skill = "<command-message>review</command-message>\n<command-name>/review</command-name>\n<command-args>에러 원인 봐줘</command-args>";
  assert.equal(await lastAsk(ask(skill, { promptSource: undefined })), "/review 에러 원인 봐줘");
  assert.equal(await lastAsk(ask('이것 봐줘 <pasted_content id="1">붙여 넣은 글</pasted_content id="1">')), "이것 봐줘 붙여 넣은 글");
});

test("a prompt sent by another agent counts as a prompt", async () => {
  const mark = (kind: string, text: string, rest = "") => `${text}\n\n<paseo-message kind="${kind}" message-id="m1" source-agent-id="a1" source-agent-title="&quot;앞&quot; 작업"${rest} length="${text.length}"/>`;
  const notice = mark("agent-notification", "Agent a1 (앞 작업) finished.", ' event="finished"');
  assert.equal(await lastAsk(ask(mark("agent-message", "감시를 다시\n시작해줘"), { promptSource: "sdk" })), "감시를 다시 시작해줘");
  assert.equal(await lastAsk(ask(`${notice}\n\n${mark("user-message", "<paseo-message 가 뭐야?")}`, { promptSource: "sdk" })), "<paseo-message 가 뭐야?");
  // A person's text and a notice received together
  assert.equal(await lastAsk(ask(`${mark("user-message", "이어서 해줘")}\n${notice}`, { promptSource: "sdk" })), "이어서 해줘");
  // Transcripts up to Paseo 0.18.0
  const wrapped = '<paseo-system version="1" kind="agent-message" source-agent-id="a1" message-id="m1">\n사용자 요청: &quot;A &amp;amp; B&quot; 확인\n</paseo-system>';
  assert.equal(await lastAsk(ask(wrapped, { promptSource: "sdk" })), '사용자 요청: "A &amp; B" 확인');
});

test("text not counted as a prompt", async () => {
  const real = ask("사람이 보낸 글");
  for (const item of [
    toolResult("도구 결과"),
    ask("대신 넣은 글", { isMeta: true }),
    ask("앞 대화 요약", { isCompactSummary: true }),
    ask("보조 대화", { isSidechain: true }),
    ask("알림", { promptSource: "system" }),
    ask("<command-name>/compact</command-name>", { promptSource: undefined }),
    ask("[Request interrupted by user]", { promptSource: undefined }),
    ask("<paseo-system>\n일정 실행\n</paseo-system>"),
    ask('<paseo-system version="1" kind="agent-notification" source-agent-id="a1" event="finished">\nAgent a1 finished.\n</paseo-system>', { promptSource: "sdk" }),
    ask('Agent a1 finished.\n\n<paseo-message kind="agent-notification" message-id="m1" source-agent-id="a1" event="finished" length="18"/>', { promptSource: "sdk" }),
    queued('Agent a1 needs permission.\n\n<paseo-message kind="agent-notification" message-id="m1" source-agent-id="a1" event="permission-required" length="26"/>', { origin: undefined }),
    queued("작업 알림", { commandMode: "task-notification", origin: { kind: "task-notification" } }),
    queued("다른 에이전트가 보낸 글", { isMeta: true, origin: { kind: "peer" } }),
  ])
    assert.equal(await lastAsk(real, item), "사람이 보낸 글", JSON.stringify(item));
});

test("text counted as an answer", async () => {
  const last = async (...items: object[]) => (await lastTalk(await record([ask("지시"), ...items]))).answer;
  assert.equal(await last(answer("첫 답변"), toolResult("결과"), answer("마지막 답변"), answer(null)), "마지막 답변");
  assert.equal(await last(answer("답변"), answer("보조 대화", { isSidechain: true })), "답변");
  assert.equal(await last(answer("답변"), answer("No response requested.", {}, { model: "<synthetic>" })), "답변");
  assert.equal(await last(answer("답변"), answer("API Error: 529", { isApiErrorMessage: true }, { model: "<synthetic>" })), "API Error: 529");
});

test("before the last prompt is answered, the answer is empty and the model is from the previous answer", async () => {
  const path = await record([ask("첫 지시"), answer("첫 답변"), ask("둘째 지시")]);
  assert.deepEqual(await lastTalk(path), { ask: "둘째 지시", answer: "", model: "claude-opus-5-5", effort: "max", context: 324_100 });
  assert.deepEqual(await lastTalk(await record([])), { ask: "", answer: "", model: "", effort: "", context: 0 });
});

test("a last line still being written is skipped", async () => {
  const half = JSON.stringify(answer("쓰는 중인 답변")).slice(0, -20);
  const path = await record([ask("지시"), answer("답변")], half);
  assert.equal((await lastTalk(path)).answer, "답변");
});

test("reading in chunks gives the same result", async () => {
  const items = [ask("주문 집계 결과를 비교해줘"), answer("가나다라마바사 ".repeat(40)), toolResult("주문 집계 ".repeat(50)), answer("주문 집계 건수는 1,608건")];
  const path = await record([...items, ask("다음 지시"), answer(null)]);
  const whole = await lastTalk(path);
  for (const size of [7, 64, 257]) assert.deepEqual(await lastTalk(path, size), whole, `${size} bytes`);
});
