// A fake Slack MCP server over stdio. Its one tool lists the messages in the JSON file that SLACK_MESSAGES names.
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";

const tool = {
  name: "list_messages",
  description: "List channel messages",
  inputSchema: { type: "object", properties: { channel: { type: "string" }, oldest: { type: "string" } }, required: ["channel"] },
  outputSchema: { type: "object", properties: { messages: { type: "array", items: { type: "object", additionalProperties: true } } }, required: ["messages"] },
};

function answer(method: string, params: any) {
  if (method === "initialize") return { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "slack", version: "1.0.0" } };
  if (method === "tools/list") return { tools: [tool] };
  if (method === "tools/call") {
    const { channel, oldest = "0" } = params.arguments;
    const all: any[] = JSON.parse(readFileSync(process.env.SLACK_MESSAGES!, "utf8"));
    const structuredContent = { messages: all.filter((message) => message.channel === channel && Number(message.ts) >= Number(oldest)) };
    return { content: [{ type: "text", text: JSON.stringify(structuredContent) }], structuredContent };
  }
  return {};
}

for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line);
  if (id !== undefined) console.log(JSON.stringify({ jsonrpc: "2.0", id, result: answer(method, params) }));
}
