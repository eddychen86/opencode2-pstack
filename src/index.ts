import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Plugin, Skill } from "@opencode/plugin";
import type { CommandDefinition } from "@opencode/plugin/promise/command";
import { parse as parseYaml } from "yaml";
import { findChain, fromRef, isModelFailure, ownDelay, type Route, shouldMove, toRef } from "./fallback.ts";
import { type AvailableModel, FALLBACK, findProblems, parseRoles, resolveChain } from "./models.ts";
import { loadedSkills, resumeNote } from "./resume.ts";

const PACKAGE = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PSTACK = join(PACKAGE, "vendor/pstack");
const ENTRY = "pstack";
const RESUME = "pstack-resume";
const READONLY = "generalPurpose-readonly";
const AGENTS = ["poteto-agent", "comment-sicko"];
const MODELS_FILE = join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "opencode", "pstack-models.md");

/** OpenCode keeps one skill per ID, and the user's own skill folders win. The prefix keeps pstack's `tdd` apart from theirs. */
const PREFIX = "pstack-";

type Source = { id: string; name: string; path: string; description: string; hidden: boolean; body: string };

function parseMarkdown(path: string) {
  const text = readFileSync(path, "utf8");
  const [, head = "", body = text] = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) ?? [];
  return { head: parseYaml(head) as Record<string, unknown>, body: body.trim() };
}

function skillsIn(dir: string): Source[] {
  return readdirSync(dir)
    .filter((name) => existsSync(join(dir, name, "SKILL.md")))
    .map((name) => {
      const path = join(dir, name, "SKILL.md");
      const { head, body } = parseMarkdown(path);
      return { id: PREFIX + name, name, path, body, description: String(head.description), hidden: head["disable-model-invocation"] === true };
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

    /** Command names that another skill or command already has. pstack's version of those gets the prefix. */
    let taken = new Set<string>();
    const commandName = (name: string) => (taken.has(name) ? PREFIX + name : name);

    async function activate(sessionID: string) {
      const renamed = [...taken].sort().map((name) => `\`/${commandName(name)}\``);
      const session = [
        "## This session",
        "",
        `- \`<package>\` is \`${PACKAGE}\`. \`<pstack>\` is \`${PSTACK}\`. poteto-mode is \`${join(PSTACK, "skills/poteto-mode/SKILL.md")}\`.`,
        `- This session's ID is \`${sessionID}\`.`,
        `- The models file is \`${MODELS_FILE}\`.`,
        ...(renamed.length ? [`- Another skill or command has the short name, so tell the user to run pstack's version as ${renamed.join(", ")}.`] : []),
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
          // Reading pstack's own files must not stop an unattended run on a permission prompt.
          agent.permissions.push({ action: "external_directory", resource: `${PACKAGE}/*`, effect: "allow" });
        });
      }
    });

    const commands: CommandDefinition[] = skills.map((skill) => ({
      name: skill.name,
      description: skill.description,
      execute: async ({ sessionID, prompt, delivery }) => {
        const attached = [...(prompt.skills ?? []), { id: Skill.ID.make(skill.id) }];
        await ctx.session.prompt({ ...prompt, sessionID, delivery, text: `/${skill.name} ${prompt.text}`.trim(), skills: attached });
      },
    }));
    commands.push({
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

    /** An installed copy of the same pstack skill is not a clash. */
    const isForeign = (skill: Source, installed?: { content: string }) => installed !== undefined && installed.content.trim() !== skill.body;

    async function findTaken() {
      const installed = new Map((await ctx.skill.list()).data.map((item) => [item.id as string, item]));
      const registered = new Map((await ctx.command.list()).data.map((item) => [item.name, item]));
      const names = skills.filter((skill) => isForeign(skill, installed.get(skill.name))).map((skill) => skill.name);
      for (const { name, description } of commands) {
        const current = registered.get(name);
        if (current && current.description !== description) names.push(name);
      }
      return new Set(names);
    }

    taken = await findTaken();
    await ctx.command.transform((editor) => {
      for (const command of commands) editor.add({ ...command, name: commandName(command.name) });
    });

    // The user's own skills and commands load after plugins do, and can change while OpenCode runs.
    const stop = new AbortController();
    async function followNames() {
      for await (const event of ctx.event.subscribe({ signal: stop.signal })) {
        if (event.type !== "skill.updated" && event.type !== "command.updated") continue;
        const next = await findTaken();
        if (next.size === taken.size && [...next].every((name) => taken.has(name))) continue;
        taken = next;
        await ctx.command.reload();
      }
    }
    followNames().catch((error) => {
      if (!stop.signal.aborted) console.error(`[opencode2-pstack] no longer follows skill names: ${error}`);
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

    await ctx.tool.hook("execute.before", async (event) => {
      const { tool, sessionID } = event;
      const { id, path } = (event.input ?? {}) as { id?: unknown; path?: unknown };
      if (tool === "skill" && typeof id === "string") {
        // pstack's own text says "the **how** skill". Load pstack's, unless the user has another skill with that ID.
        const skill = byId.get(PREFIX + id);
        const installed = skill && (await ctx.skill.list()).data.find((item) => item.id === id);
        const own = skill && !isForeign(skill, installed) ? skill.id : id;
        if (own !== id) event.input = { ...(event.input as object), id: own };
        if (byId.has(own) && !(await active(sessionID))) await activate(sessionID);
      }
      const isOwnFile = tool === "read" && typeof path === "string" && path.endsWith(".md") && path.startsWith(`${PACKAGE}/`);
      if (isOwnFile && !(await active(sessionID))) await activate(sessionID);
    });

    // A compaction replaces the text of loaded skills with a summary. This entry stays in every later request.
    await ctx.session.hook("compaction", async ({ sessionID }) => {
      const entries = await ctx.session.instructions.entry.list({ sessionID });
      const earlier = String(entries.find((entry) => entry.key === RESUME)?.value ?? "");
      const loaded = loadedSkills(await ctx.session.context({ sessionID }), skills, earlier);
      if (loaded.length) await ctx.session.instructions.entry.put({ sessionID, key: RESUME, value: resumeNote(loaded) });
    });

    return () => stop.abort();
  },
});
