// Two fake OpenAI-compatible providers on one loopback port: /alpha/v1 and /beta/v1. The model ID says how a model behaves.
import { join } from "node:path";

export type Call = { tag: string; ref: string; effort?: string; status: number; at: number; messages: string; tools: string[] };

/** OpenCode rejects a compaction summary that does not follow its template. */
const SUMMARY = `## Objective
- Fix the bug

## Requirements
- (none)

## Decisions
- (none)

## Work State
### Completed
- (none)

### Active
- The fix

### Blocked
- (none)

## Next Move
1. Write the fix

## Relevant Files
- (none)

## Important Context
- (none)
`;

const chunk = (model: string, delta: object, finish: string | null = null) =>
  `data: ${JSON.stringify({ id: "mock", object: "chat.completion.chunk", created: 0, model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
const sse = (...parts: string[]) => new Response(`${parts.join("")}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
const say = (model: string, text: string) => sse(chunk(model, { role: "assistant", content: text }), chunk(model, {}, "stop"));
const callTool = (model: string, name: string, args: object) =>
  sse(
    chunk(model, { role: "assistant", tool_calls: [{ index: 0, id: `call_${crypto.randomUUID()}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] }),
    chunk(model, {}, "tool_calls"),
  );

export function startMock(sideEffects: string) {
  const calls: Call[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 0,
    async fetch(request) {
      const provider = new URL(request.url).pathname.split("/")[1];
      const body = (await request.json()) as { model: string; reasoning_effort?: string; messages: { role: string; content: unknown }[]; tools?: { function: { name: string } }[] };
      const { model, messages } = body;
      const text = JSON.stringify(messages.filter((message) => message.role === "user"));
      const tag = text.match(/\[\[([\w-]+)\]\]/)?.[1] ?? "untagged";
      const ranTool = messages.some((message) => message.role === "tool");
      const call: Call = { tag, ref: `${provider}/${model}`, effort: body.reasoning_effort, status: 200, at: Date.now(), messages: JSON.stringify(messages), tools: (body.tools ?? []).map((tool) => tool.function.name) };
      calls.push(call);

      if (JSON.stringify(messages.at(-1)).includes("<template>")) return say(model, SUMMARY);
      if (model.startsWith("skill-")) return ranTool ? say(model, "LOADED") : callTool(model, "skill", { id: model.slice("skill-".length) });
      if (model === "parent") {
        const spawn = text.match(/SPAWN (.*?) END/)?.[1];
        if (!spawn || ranTool) return say(model, "PARENT_DONE");
        const role = spawn.match(/ role=(\S+)/)?.[1];
        const [agent, child, worktree] = spawn.replace(/ role=\S+/, "").split(" ");
        return callTool(model, "subagent", { agent, description: tag, prompt: `[[${tag}]] do the work${worktree ? `\nWorktree: ${worktree}` : ""}`, ...(child ? { model: child } : {}), ...(role ? { role } : {}) });
      }
      if (model === "caller") {
        // Makes the tool call that the newest message spells out.
        const last = messages.at(-1)!;
        const call = last.role === "user" && JSON.stringify(last.content).match(/CALL ([\w+/=]+) END/)?.[1];
        if (!call) return say(model, "CALLED");
        const { name, args } = JSON.parse(atob(call));
        return callTool(model, name, args);
      }
      if (model === "script") {
        // Runs the code in the newest message, or loads the skill that it names.
        const last = messages.at(-1)!;
        const newest = last.role === "user" ? JSON.stringify(last.content) : "";
        const code = newest.match(/CODE ([\w+/=]+) END/)?.[1];
        const skill = newest.match(/Load the (pstack:[\w-]+) skill/)?.[1];
        if (code) return callTool(model, "execute", { code: atob(code) });
        return skill ? callTool(model, "skill", { id: skill }) : say(model, "SCRIPT_DONE");
      }
      if (model === "noodle") {
        // A worker runs `fake-work`, and a verifier records a verdict. The task's text says how it ends.
        const last = messages.at(-1)!;
        const pr = text.match(/PR: (\S+?)\\n/)?.[1];
        const task = text.match(/<task.*?>\\n(.*?)\\n<\/task>/)?.[1] ?? "";
        if (last.role === "tool") return say(model, task.includes("IMPOSSIBLE") ? "I looked.\n**BLOCKED:** there is no such API" : "DONE");
        if (!pr) return callTool(model, "shell", { command: task.includes("IMPOSSIBLE") ? "true" : "fake-work", description: "work" });
        return callTool(model, "pstack_verdict", { pr, result: task.includes("BROKEN") ? "FAIL" : "PASS", surface: "other", report: "It adds one.", evidence: [{ type: "test-output", path: join(sideEffects, "evidence.txt") }] });
      }
      if (model === "writer") return ranTool ? say(model, "WROTE") : callTool(model, "write", { path: `${tag}.txt`, content: "made by a subagent" });
      if (model === "where") return ranTool ? say(model, "LOOKED") : callTool(model, "shell", { command: `pwd -P > ${join(sideEffects, tag)}`, description: "where am I" });
      if (model === "steered") call.status = 401;
      const status = model.startsWith("tool-") && !ranTool ? undefined : Number(model.match(/http(\d+)/)?.[1]);
      if (model.startsWith("tool-") && !ranTool) return callTool(model, "shell", { command: `echo ran >> ${join(sideEffects, tag)}`, description: "side effect" });
      if (status || call.status !== 200) {
        const code = (call.status = status || call.status);
        return Response.json({ error: { message: `MOCK_${code} from ${call.ref}`, type: "mock_error" } }, { status: code, headers: model.endsWith("-long") ? { "retry-after": "600" } : {} });
      }
      if (model.startsWith("filter")) return sse(chunk(model, { role: "assistant", content: "" }), chunk(model, {}, "content_filter"));
      if (model.startsWith("hang")) return new Promise<Response>((_, reject) => request.signal.addEventListener("abort", () => reject(new Error("aborted"))));
      if (model.startsWith("midstream")) {
        const stream = new ReadableStream({
          async start(controller) {
            controller.enqueue(new TextEncoder().encode(chunk(model, { role: "assistant", content: "PARTIAL" })));
            await Bun.sleep(100);
            controller.error(); // Drops the connection. With a reason, Bun would print it like a failed test.
          },
        });
        return new Response(stream, { headers: { "content-type": "text/event-stream" } });
      }
      return say(model, `SERVED_BY ${call.ref} ${body.reasoning_effort ?? "default"}`);
    },
    error: () => new Response("aborted", { status: 499 }),
  });
  return { calls, url: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true) };
}
