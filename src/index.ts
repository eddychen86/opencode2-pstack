import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Plugin, Skill } from "@opencode/plugin";
import { parse as parseYaml } from "yaml";
import { findChain, fromRef, isModelFailure, ownDelay, type Route, shouldMove, toRef } from "./fallback.ts";
import { type AvailableModel, FALLBACK, findProblems, parseRoles, resolveChain } from "./models.ts";

const PACKAGE = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PSTACK = join(PACKAGE, "vendor/pstack");
const ENTRY = "pstack";
const READONLY = "generalPurpose-readonly";
const AGENTS = ["poteto-agent", "comment-sicko"];
const MODELS_FILE = join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "opencode", "pstack-models.md");

type Source = { id: string; path: string; description: string; hidden: boolean; body: string };

function parseMarkdown(path: string) {
  const text = readFileSync(path, "utf8");
  const [, head = "", body = text] = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) ?? [];
  return { head: parseYaml(head) as Record<string, unknown>, body: body.trim() };
}

function skillsIn(dir: string): Source[] {
  return readdirSync(dir)
    .filter((id) => existsSync(join(dir, id, "SKILL.md")))
    .map((id) => {
      const path = join(dir, id, "SKILL.md");
      const { head, body } = parseMarkdown(path);
      return { id, path, body, description: String(head.description), hidden: head["disable-model-invocation"] === true };
    });
}

export default Plugin.define({
  id: "opencode2-pstack",
  async setup(ctx) {
    const skills = [
      ...skillsIn(join(PSTACK, "skills")),
      ...skillsIn(join(PSTACK, "automations/benny/skills")),
      ...skillsIn(join(PACKAGE, "vendor/cursor-team-kit/skills")).map((skill) => ({ ...skill, hidden: true })),
    ];
    const byId = new Map(skills.map((skill) => [skill.id, skill]));
    const adapter = readFileSync(join(PACKAGE, "docs/adapter.md"), "utf8");
    const defaults = parseRoles(readFileSync(join(PSTACK, "skills/setup-pstack/SKILL.md"), "utf8"));

    async function readModels() {
      const listed = await ctx.model.list();
      const available = listed.data.filter((model) => model.enabled) as readonly AvailableModel[];
      const chosen = existsSync(MODELS_FILE) ? parseRoles(readFileSync(MODELS_FILE, "utf8")) : new Map<string, string[]>();
      return { available, chosen };
    }

    async function models(): Promise<string> {
      const { available, chosen } = await readModels();
      const describe = (entry: string) => {
        const [first, ...rest] = resolveChain(entry, available);
        return rest.length ? `${first} (if it fails: ${rest.join(", then ")})` : first;
      };
      const roles = [...defaults].map(([role, slugs]) => [role, chosen.get(role) ?? slugs] as const);
      const general = chosen.get(FALLBACK);
      const lines = [...roles, ...(general ? [[FALLBACK, general] as const] : [])].map(([role, entries]) => `- ${role}: ${entries.map(describe).join(", ")}`);
      const origin = chosen.size
        ? "They come from the models file."
        : "The user has not run `/setup-pstack`, so these are the skill defaults.";
      const problems = findProblems(chosen, available);
      const report = problems.length ? `\n\nTell the user about these problems in the models file:\n\n${problems.map((problem) => `- ${problem}`).join("\n")}` : "";
      return `Role models. ${origin}\n\n${lines.join("\n")}${report}`;
    }

    // Folders that hold pstack's own files. Reading them must not stop an unattended run on a permission prompt.
    const folders = new Set([`${PACKAGE}/*`]);

    /** Skills already installed under OpenCode's own skill folders win over the plugin's, so their copies count too. */
    async function trustInstalledCopies() {
      const known = folders.size;
      for (const item of (await ctx.skill.list()).data) {
        if (byId.get(item.id)?.body === item.content.trim() && !item.path.startsWith(`${PACKAGE}/`)) folders.add(`${dirname(item.path)}/*`);
      }
      if (folders.size > known) await ctx.agent.reload();
    }

    async function activate(sessionID: string) {
      await trustInstalledCopies();
      const session = [
        "## This session",
        "",
        `- \`<package>\` is \`${PACKAGE}\`. \`<pstack>\` is \`${PSTACK}\`. poteto-mode is \`${join(PSTACK, "skills/poteto-mode/SKILL.md")}\`.`,
        `- This session's ID is \`${sessionID}\`.`,
        `- The models file is \`${MODELS_FILE}\`.`,
        "",
        await models(),
      ].join("\n");
      await ctx.session.instructions.entry.put({ sessionID, key: ENTRY, value: `${adapter}\n${session}` });
    }

    async function active(sessionID: string) {
      const entries = await ctx.session.instructions.entry.list({ sessionID });
      return entries.some((entry) => entry.key === ENTRY);
    }

    await ctx.skill.transform((editor) => {
      for (const skill of skills) {
        editor.add({
          id: Skill.ID.make(skill.id),
          name: Skill.Name.make(skill.id),
          description: skill.description,
          autoinvoke: !skill.hidden,
          path: Skill.Info.fields.path.make(skill.path),
          content: skill.body,
        });
      }
    });

    await ctx.agent.transform((editor) => {
      // Another plugin can remove OpenCode's `general` and `explore`, so pstack brings its own.
      editor.update("generalPurpose", (agent) => {
        agent.description = "pstack's general worker. Use it where a pstack skill names generalPurpose.";
        agent.mode = "subagent";
        agent.permissions.push({ action: "question", resource: "*", effect: "deny" });
      });
      editor.update(READONLY, (agent) => {
        agent.description = "pstack's read-only worker. Use it where a pstack skill asks for a readonly subagent.";
        agent.mode = "subagent";
        agent.instructions = "You are read-only. Never create, edit, move, or delete a file, and run only shell commands that change nothing.";
        agent.permissions.push(
          { action: "question", resource: "*", effect: "deny" },
          { action: "edit", resource: "*", effect: "deny" },
          { action: "subagent", resource: "*", effect: "deny" },
        );
      });
      for (const id of AGENTS) {
        const { head, body } = parseMarkdown(join(PSTACK, "agents", `${id}.md`));
        editor.update(id, (agent) => {
          agent.description = String(head.description);
          agent.mode = "subagent";
          agent.instructions = body;
          agent.permissions.push({ action: "question", resource: "*", effect: "deny" });
        });
      }
      for (const { id } of editor.list()) {
        editor.update(id, (agent) => {
          for (const resource of folders) agent.permissions.push({ action: "external_directory", resource, effect: "allow" });
        });
      }
    });

    await ctx.command.transform((editor) => {
      for (const skill of skills) {
        editor.add({
          name: skill.id,
          description: skill.description,
          execute: async ({ sessionID, prompt, delivery }) => {
            const text = `/${skill.id} ${prompt.text}`.trim();
            const registered = (await ctx.skill.list()).data.find((item) => item.id === skill.id);
            // Another source can own the ID, such as oh-my-opencode-slim's `reflect`. Then point at pstack's file.
            if (registered?.content.trim() !== skill.body) {
              await activate(sessionID);
              const pointer = `Read ${skill.path} and follow it. It is pstack's ${skill.id} skill. Do not load that ID with the skill tool.`;
              await ctx.session.prompt({ ...prompt, sessionID, delivery, text: `${text}\n\n${pointer}` });
              return;
            }
            const attached = [...(prompt.skills ?? []), { id: Skill.ID.make(skill.id) }];
            await ctx.session.prompt({ ...prompt, sessionID, delivery, text, skills: attached });
          },
        });
      }
      editor.add({
        name: "loop",
        description: "Repeat a prompt in this session on an interval until its check passes, such as /loop 1h babysit PR 12",
        execute: async ({ sessionID, prompt, delivery }) => {
          await activate(sessionID);
          const text = `/loop ${prompt.text}`.trim();
          const how =
            "Start this loop with `tools.automation.create`, as the Automations section of the pstack instructions says. " +
            "With no interval, pick one that fits what the loop waits for. With no prompt, list this project's automations. " +
            "Then run the first iteration now, and reply with the automation's ID, its interval, and the check that ends it.";
          await ctx.session.prompt({ ...prompt, sessionID, delivery, text: `${text}\n\n${how}` });
        },
      });
    });

    await ctx.session.hook("prompt", async ({ sessionID, prompt }) => {
      if (prompt.skills?.some((skill) => byId.has(skill.id))) return activate(sessionID);
      const session = await ctx.session.get({ sessionID });
      if (session.agent && [...AGENTS, "generalPurpose", READONLY].includes(session.agent)) return activate(sessionID);
      if (session.parentID && !(await active(sessionID)) && (await active(session.parentID))) return activate(sessionID);
    });

    const routes = new Map<string, Route>();

    // OpenCode reads the session's model again before every retry, so a switch here moves the same step to the next model.
    // The history stays, so tools that already ran do not run again.
    await ctx.session.hook("retry", async (event) => {
      const { sessionID, error, attempt } = event;
      if (!isModelFailure(error.type) || !(await active(sessionID))) return;
      const from = toRef(event.model);
      const session = await ctx.session.get({ sessionID });
      // The user or another plugin, such as oh-my-opencode-slim, already chose the next model.
      if (session.model && toRef(session.model) !== from) return;

      const known = routes.get(sessionID);
      const { available, chosen } = await readModels();
      const chain = known?.chain[0] === from ? known.chain : findChain(from, chosen, available);
      if (!known && chain.length < 2) return;
      const sameRun = known?.chain[0] === from && attempt > 2;
      const route = { chain, since: sameRun ? known.since : attempt - 1 };
      routes.set(sessionID, route);
      if (!shouldMove(route, attempt, event.decision)) {
        if (event.decision.retry) event.decision.delay = ownDelay(route, attempt, event.decision.delay, error.retryAfterMs);
        return;
      }

      const to = chain[1];
      await ctx.session.switchModel({ sessionID, model: fromRef(to) });
      routes.set(sessionID, { chain: chain.slice(1), since: attempt });
      event.decision = { retry: true, delay: 0 };
      if (!session.parentID) return;
      const reason = `${error.type}${error.status ? ` ${error.status}` : ""}: ${error.message.slice(0, 200)}`;
      await ctx.session.synthetic({
        sessionID: session.parentID,
        text: `pstack moved subagent ${sessionID} from \`${from}\` to \`${to}\`, because the first model failed (${reason}). The subagent goes on with its work. Name the model that did the work when you report it.`,
        description: `pstack: ${from} -> ${to}`,
        resume: false,
      });
    });

    await ctx.tool.hook("execute.before", async ({ tool, input, sessionID }) => {
      const { id, path } = (input ?? {}) as { id?: unknown; path?: unknown };
      const usesPstack =
        (tool === "skill" && typeof id === "string" && byId.has(id)) ||
        (tool === "read" && typeof path === "string" && basename(path).endsWith(".md") && path.startsWith(`${PACKAGE}/`));
      if (usesPstack && !(await active(sessionID))) await activate(sessionID);
    });
  },
});
