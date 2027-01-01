import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Plugin, Skill } from "@opencode/plugin";
import type { CommandDefinition } from "@opencode/plugin/promise/command";
import { parse as parseYaml } from "yaml";
import { SUBMISSION, type Submission } from "./evidence.ts";
import { findChain, fromRef, isModelFailure, ownDelay, type Route, shouldMove, toRef } from "./fallback.ts";
import { createGate, WRITE_TOOLS } from "./gate.ts";
import { isRemoteWrite, shellProblem } from "./coordinator.ts";
import { addRow, lastRows, logFile, ROW, type Row } from "./log.ts";
import { REPORT, type Report } from "./mistakes.ts";
import { createNoodle, isNoodle } from "./noodle.ts";
import { createPrevention } from "./prevention.ts";
import { createReport } from "./report.ts";
import { type AvailableModel, COORDINATOR_ROLE, FALLBACK, findProblems, isModel, parseRoles, resolveChain } from "./models.ts";
import { choosePreset, type Config, hasOnlySettings, parseConfig } from "./presets.ts";
import { loadedSkills, resumeNote } from "./resume.ts";
import { callsUpTo, modelFor, roleOf, roleOfModel, withRole } from "./role.ts";
import { createStart } from "./start.ts";
import { type Question, STATUS, type Status } from "./status.ts";
import { parseCommand, TODO_FILE } from "./tasks.ts";
import { worktreeOf, worktreeProblem } from "./worktree.ts";
import { eachHour } from "./weekly.ts";

const PACKAGE = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PSTACK = join(PACKAGE, "vendor/pstack");
const ENTRY = "pstack";
const RESUME = "pstack-resume";
const CONFIG_DIR = join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "opencode");
const MODELS_FILE = join(CONFIG_DIR, "opencode2-pstack.jsonc");
/** The models file of versions before presets. It counts only while there is no `MODELS_FILE`. */
const OLD_MODELS_FILE = join(CONFIG_DIR, "pstack-models.md");
const DATA_DIR = process.env.XDG_DATA_HOME ?? join(homedir(), ".local/share");

/** Starts every skill ID, command name, and agent ID. OpenCode keeps one skill per ID, and the user's own skill folders win, so this keeps pstack's `tdd` apart from theirs. */
const PREFIX = "pstack:";
const GENERAL = `${PREFIX}generalPurpose`;
const READONLY = `${PREFIX}generalPurpose-readonly`;
/** The agents that pstack brings as files. */
const AGENT_FILES = ["poteto-agent", "comment-sicko"];
/** The only agent that can record a verdict on a pull request. */
const VERIFIER = `${PREFIX}verifier`;
const VERDICT = "pstack_verdict";
/** Hands out the work, and never does it. */
const COORDINATOR = `${PREFIX}coordinator`;
const LOG = "pstack_log";
/** Looks for the same mistake after a bug fix. */
const SCOUT = `${PREFIX}mistake-scout`;
const MISTAKE = "pstack_mistake";
const AGENTS = [GENERAL, READONLY, VERIFIER, COORDINATOR, SCOUT, ...AGENT_FILES.map((name) => PREFIX + name)];

type Field = { key: string; type: "string"; title: string; required: true; minLength?: number; default?: string; options?: { value: string; label: string; description: string }[] };
type Source = { id: string; path: string; description: string; hidden: boolean; body: string };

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
      return { id: PREFIX + name, path, body, description: String(head.description), hidden: head["disable-model-invocation"] === true };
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

    /** Shows the user a line in the chat, without a model call. */
    const tell = (sessionID: string, text: string) => ctx.session.synthetic({ sessionID, text, description: text, resume: false });
    const gate = createGate(ctx, { userFile: MODELS_FILE, data: DATA_DIR, tell, passed: (...pass) => prevention.passed(...pass), isNoodle: (repository) => isNoodle(ctx, repository) });

    const readConfig = (): Config | undefined => {
      const text = existsSync(MODELS_FILE) ? readFileSync(MODELS_FILE, "utf8") : undefined;
      return text === undefined || hasOnlySettings(text) ? undefined : parseConfig(text, defaults.keys());
    };
    const roleKey = (sessionID: string) => `role:${sessionID}`;
    const noteRole = (sessionID: string, role: string) => ctx.storage.set(roleKey(sessionID), role);
    const presetKey = (sessionID: string) => `preset:${sessionID}`;

    /** The preset that the user chose for this session, or for the session that started it. */
    async function chosenPreset(sessionID: string): Promise<string | undefined> {
      const name = await ctx.storage.get(presetKey(sessionID));
      if (typeof name === "string") return name;
      const { parentID } = await ctx.session.get({ sessionID });
      return parentID ? chosenPreset(parentID) : undefined;
    }

    async function readModels(sessionID: string) {
      const listed = await ctx.model.list();
      const available = listed.data.filter((model) => model.enabled) as readonly AvailableModel[];
      const config = readConfig();
      if (config) {
        const { name, roles, problems } = choosePreset(config, await chosenPreset(sessionID));
        return { available, chosen: roles, preset: name, standard: config.preset, problems };
      }
      const chosen = existsSync(OLD_MODELS_FILE) ? parseRoles(readFileSync(OLD_MODELS_FILE, "utf8")) : new Map<string, string[]>();
      return { available, chosen, problems: [] };
    }

    /** Every role, with the models of each seat in the order to try them. */
    async function seatsOf(sessionID: string) {
      const { available, chosen, preset, standard, problems } = await readModels(sessionID);
      const roles = [...defaults].map(([role, slugs]) => [role, chosen.get(role) ?? slugs] as const);
      const extra = [COORDINATOR_ROLE, FALLBACK].flatMap((role) => (chosen.has(role) ? [[role, chosen.get(role)!] as const] : []));
      return {
        chosen,
        preset,
        standard,
        problems: [...problems, ...findProblems(chosen, available)],
        roles: [...roles, ...extra].map(([role, entries]) => ({ role, seats: entries.map((entry) => resolveChain(entry, available)) })),
      };
    }

    async function models(sessionID: string): Promise<string> {
      const { chosen, preset, problems, roles } = await seatsOf(sessionID);
      const describe = ([first, ...rest]: string[]) => (rest.length ? `${first} (if it fails: ${rest.join(", then ")})` : first);
      const lines = roles.map(({ role, seats }) => `- ${role}: ${seats.map(describe).join(", ")}`);
      const origin = preset
        ? `They come from the preset \`${preset}\` in the models file. The user switches with \`/pstack:preset\`.`
        : chosen.size
          ? `They come from \`${OLD_MODELS_FILE}\`, the models file of an earlier version. It counts until the models file exists.`
          : "The user has not run `/pstack:setup-pstack`, so these are the skill defaults.";
      const report = problems.length ? `\n\nTell the user about these problems in the models file:\n\n${problems.map((problem) => `- ${problem}`).join("\n")}` : "";
      return `Role models. ${origin}\n\n${lines.join("\n")}${report}`;
    }

    /** The session that the user talks to. */
    async function rootOf(sessionID: string) {
      let session = await ctx.session.get({ sessionID });
      while (session.parentID) session = await ctx.session.get({ sessionID: session.parentID });
      return session;
    }
    const logOf = async (sessionID: string) => {
      const root = await rootOf(sessionID);
      return logFile(DATA_DIR, root.location.directory, root.id);
    };

    const start = createStart(ctx, async (sessionID, role) => {
      const { available, chosen } = await readModels(sessionID);
      const [model] = resolveChain((chosen.get(role) ?? defaults.get(role) ?? ["auto"])[0], available);
      if (isModel(model)) return model;
      const { model: own } = await ctx.session.get({ sessionID });
      return own && toRef(own);
    }, noteRole);
    const workerRules = join(PSTACK, "skills/poteto-mode/worker.md");

    const prevention = createPrevention(ctx, {
      data: DATA_DIR,
      scout: SCOUT,
      worker: `${PREFIX}poteto-agent`,
      workerRules,
      correct: join(PSTACK, "skills/correct/SKILL.md"),
      settings: gate.settings,
      rootOf,
      start,
      tell,
    });

    const report = createReport(ctx, { data: DATA_DIR, settings: gate.settings });

    async function activate(sessionID: string) {
      // A subagent keeps the preset it started on, so its backups still match its model when the parent switches.
      const { parentID, agent } = await ctx.session.get({ sessionID });
      const checks = await gate.checks(sessionID);
      const preset = parentID ? (await readModels(sessionID)).preset : undefined;
      if (preset && !(await ctx.storage.get(presetKey(sessionID)))) await ctx.storage.set(presetKey(sessionID), preset);
      const session = [
        "## This session",
        "",
        `- \`<package>\` is \`${PACKAGE}\`. \`<pstack>\` is \`${PSTACK}\`. poteto-mode is \`${join(PSTACK, "skills/poteto-mode/SKILL.md")}\`.`,
        `- This session's ID is \`${sessionID}\`.`,
        `- The models file is \`${MODELS_FILE}\`.`,
        `- The run's decision log is \`${await logOf(sessionID)}\`.`,
        `- The browser tool for checks is \`${checks.uiDriver}\`.`,
        ...(agent === VERIFIER && checks.uiRecording ? ["- Recordings of user interfaces are on."] : []),
        ...(agent === VERIFIER && checks.bombadil ? [`- Bombadil is on. For a web page or a full-screen terminal program, read \`${join(PACKAGE, "docs/bombadil.md")}\`, and follow it after your own checks.`] : []),
        ...(agent === VERIFIER && checks.noNewLintViolations ? [`- Lint violations must not increase. Read \`${join(PACKAGE, "docs/lint.md")}\`, and follow it as part of the project's own checks.`] : []),
        "",
        await models(sessionID),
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
      editor.update(GENERAL, (agent) => {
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
      editor.update(VERIFIER, (agent) => {
        const { head, body } = parseMarkdown(join(PACKAGE, "docs/verifier.md"));
        agent.description = String(head.description);
        agent.mode = "subagent";
        agent.instructions = body;
        agent.permissions.push(
          { action: "question", resource: "*", effect: "deny" },
          { action: "edit", resource: "*", effect: "deny" },
          { action: "subagent", resource: "*", effect: "deny" },
        );
      });
      editor.update(SCOUT, (agent) => {
        const { head, body } = parseMarkdown(join(PACKAGE, "docs/scout.md"));
        agent.description = String(head.description);
        agent.mode = "subagent";
        agent.instructions = body;
        agent.permissions.push(
          { action: "question", resource: "*", effect: "deny" },
          { action: "edit", resource: "*", effect: "deny" },
          { action: "subagent", resource: "*", effect: "deny" },
        );
      });
      editor.update(COORDINATOR, (agent) => {
        const { head, body } = parseMarkdown(join(PACKAGE, "docs/coordinator.md"));
        agent.description = String(head.description);
        agent.mode = "primary";
        agent.instructions = body;
        agent.permissions.push({ action: "edit", resource: "*", effect: "deny" });
      });
      for (const name of AGENT_FILES) {
        const { head, body } = parseMarkdown(join(PSTACK, "agents", `${name}.md`));
        editor.update(PREFIX + name, (agent) => {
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

    /** The user corrects the main session, so only that one notes corrections. */
    async function recordsMistakes(sessionID: string) {
      const { parentID, location } = await ctx.session.get({ sessionID });
      return !parentID && gate.settingsNow(location.directory).prevention.afterBugFix !== "off" && active(sessionID);
    }

    await ctx.tool.transform((editor) => {
      editor.add({
        name: VERDICT,
        description: "Record your verdict on a pull request, with the evidence for it. Call it once, when you are done.",
        input: SUBMISSION,
        options: { codemode: false },
        execute: async (input, { agent, sessionID }) => {
          if (agent !== VERIFIER) throw new Error(`Only \`${VERIFIER}\` can record a verdict.`);
          return { content: await gate.submit(input as Submission, sessionID) };
        },
      });
    });
    await ctx.tool.transform((editor) => {
      editor.add({
        name: LOG,
        description: "Add one row to this run's decision log. Rows cannot be changed later, so correct a wrong one with a new row.",
        input: ROW,
        options: { codemode: false },
        execute: async (input, { sessionID }) => {
          const file = await logOf(sessionID);
          addRow(file, input as Row);
          return { content: `Added to ${file}.` };
        },
      });
    });
    await ctx.tool.transform((editor) => {
      editor.add({
        name: MISTAKE,
        description: "Record one kind of mistake that agents make in this project, so that it can be made impossible once it repeats. Use it when the user corrects something that you or another agent wrote.",
        input: REPORT,
        options: { codemode: false },
        execute: async (input, { sessionID }) => ({ content: await prevention.record(input as Report, sessionID) }),
      });
    });
    // Other agents do not see the tool, so their requests stay as they were. The verifier loses the tools that write, because a user's
    // `"*": allow` rule comes after its own rules and would give them back.
    await ctx.session.hook("context", async ({ agent, sessionID, tools }) => {
      if (agent !== VERIFIER) delete tools[VERDICT];
      if ([VERIFIER, COORDINATOR, SCOUT].includes(agent)) for (const name of WRITE_TOOLS) delete tools[name];
      if (agent !== COORDINATOR && (await rootOf(sessionID)).agent !== COORDINATOR) delete tools[LOG];
      if (agent !== SCOUT && !(await recordsMistakes(sessionID))) delete tools[MISTAKE];
      // A field is harder to forget than a line in the brief. `execute.before` copies it into the brief, and fills in the model.
      if (tools.subagent && (await active(sessionID))) tools.subagent.input = withRole(tools.subagent.input, await roleNames(sessionID));
    });

    const commands: CommandDefinition[] = skills.map((skill) => ({
      name: skill.id,
      description: skill.description,
      execute: async ({ sessionID, prompt, delivery }) => {
        const attached = [...(prompt.skills ?? []), { id: Skill.ID.make(skill.id) }];
        await ctx.session.prompt({ ...prompt, sessionID, delivery, text: `/${skill.id} ${prompt.text}`.trim(), skills: attached });
      },
    }));
    commands.push({
      name: `${PREFIX}loop`,
      description: "Repeat a prompt in this session on an interval until its check passes, such as /pstack:loop 1h babysit PR 12",
      execute: async ({ sessionID, prompt, delivery }) => {
        await activate(sessionID);
        const text = `/${PREFIX}loop ${prompt.text}`.trim();
        const how =
          "Start this loop with `tools.automation.create`, as the Automations section of the pstack instructions says. " +
          "With no interval, pick one that fits what the loop waits for. With no prompt, list this project's automations. " +
          "Then run the first iteration now, and reply with the automation's ID, its interval, and the check that ends it.";
        await ctx.session.prompt({ ...prompt, sessionID, delivery, text: `${text}\n\n${how}` });
      },
    });

    async function usePreset(sessionID: string, name: string) {
      await ctx.storage.set(presetKey(sessionID), name);
      if (await active(sessionID)) await activate(sessionID);
      await tell(sessionID, `pstack: this session now uses the preset "${name}" for new subagents.`);
    }

    const openForms = new Map<string, string>();

    /** Asks one question with OpenCode's own form, which only the user can answer. Resolves once the form is open, and `answer` once the user has answered or cancelled. */
    async function ask(sessionID: string, title: string, field: Field) {
      const earlier = openForms.get(sessionID);
      if (earlier) await ctx.session.form.cancel({ sessionID, formID: earlier }).catch(() => {});
      const form = await ctx.session.form.create({ sessionID, title, fields: [field] });
      openForms.set(sessionID, form.id);
      const read = async (): Promise<string | undefined> => {
        for (;;) {
          const { state } = await ctx.session.form.get({ sessionID, formID: form.id });
          if (state.status === "answered") return String(state.answer[field.key]);
          if (state.status === "cancelled") return;
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
      };
      const answer = read().finally(() => {
        if (openForms.get(sessionID) === form.id) openForms.delete(sessionID);
      });
      return { answer };
    }

    function askPreset(sessionID: string, names: string[], current?: string, standard?: string) {
      const options = names.map((name) => ({ value: name, label: name, description: [name === current && "this session", name === standard && "default"].filter(Boolean).join(", ") }));
      return ask(sessionID, "pstack preset for this session", { key: "preset", type: "string", title: "Preset", required: true, options, ...(current ? { default: current } : {}) });
    }

    commands.push({
      name: `${PREFIX}preset`,
      description: "Choose which preset of models pstack uses in this session, such as /pstack:preset or /pstack:preset cheap",
      execute: async ({ sessionID, prompt }) => {
        const config = readConfig();
        if (!config?.preset) {
          const why = config ? config.problems.join(" ") : `Run /${PREFIX}setup-pstack to write them to ${MODELS_FILE}.`;
          await tell(sessionID, `pstack has no presets. ${why}`);
          return;
        }
        const names = [...config.presets.keys()];
        const wanted = prompt.text.trim();
        if (names.includes(wanted)) return usePreset(sessionID, wanted);
        if (wanted) {
          await tell(sessionID, `pstack has no preset "${wanted}". The presets: ${names.join(", ")}.`);
          return;
        }
        const { name: current } = choosePreset(config, await chosenPreset(sessionID));
        const { answer } = await askPreset(sessionID, names, current, config.preset);
        // The command returns while the form is open.
        void answer
          .then((name) => (name ? usePreset(sessionID, name) : undefined))
          .catch((error) => console.error("pstack preset:", error));
      },
    });

    const beforeKey = (sessionID: string) => `coordinator:${sessionID}`;

    async function stopCoordinator(sessionID: string) {
      const session = await ctx.session.get({ sessionID });
      if (session.agent !== COORDINATOR) return tell(sessionID, "pstack: this session is not a coordinator.");
      const before = (await ctx.storage.get(beforeKey(sessionID))) as { agent: string; model?: string } | undefined;
      const agent = before?.agent ?? (await ctx.agent.list()).data.find((item) => item.mode !== "subagent" && !item.hidden && item.id !== COORDINATOR)!.id;
      await ctx.session.switchAgent({ sessionID, agent });
      if (before?.model) await ctx.session.switchModel({ sessionID, model: fromRef(before.model) });
      await ctx.storage.remove(beforeKey(sessionID));
      await tell(sessionID, `pstack: this session is \`${agent}\` again, and can change files. Workers that are still running go on.`);
    }

    async function startCoordinator(sessionID: string) {
      const session = await ctx.session.get({ sessionID });
      if (session.agent === COORDINATOR) return;
      const { available, chosen } = await readModels(sessionID);
      const [model] = resolveChain(chosen.get(COORDINATOR_ROLE)?.[0] ?? "auto", available);
      const switches = isModel(model);
      const agent = session.agent ?? (await ctx.agent.list()).data.find((item) => item.mode !== "subagent" && !item.hidden && item.id !== COORDINATOR)!.id;
      // A session that never switched has no model of its own, and runs on the default.
      const standard = switches && !session.model ? (await ctx.model.default({ location: { directory: session.location.directory } })).data : undefined;
      const own = session.model ? toRef(session.model) : standard ? `${standard.providerID}/${standard.id}` : undefined;
      await ctx.storage.set(beforeKey(sessionID), { agent, ...(switches && own ? { model: own } : {}) });
      await ctx.session.switchAgent({ sessionID, agent: COORDINATOR });
      if (switches) await ctx.session.switchModel({ sessionID, model: fromRef(model) });
      await activate(sessionID);
    }

    commands.push({
      name: COORDINATOR,
      description: "Turn this session into a coordinator that hands a goal to workers and changes no code, such as /pstack:coordinator <goal>, or /pstack:coordinator off",
      execute: async ({ sessionID, prompt, delivery }) => {
        const goal = prompt.text.trim();
        if (goal === "off") {
          await stopCoordinator(sessionID);
          return;
        }
        if (!goal) {
          await tell(sessionID, `Name the goal, such as \`/${COORDINATOR} <goal>\`. \`/${COORDINATOR} off\` goes back.`);
          return;
        }
        if ((await ctx.session.get({ sessionID })).parentID) {
          await tell(sessionID, "pstack: only the main session can be a coordinator, because a worker cannot start workers of its own workers.");
          return;
        }
        await startCoordinator(sessionID);
        await ctx.session.prompt({ ...prompt, sessionID, delivery, text: goal });
      },
    });

    commands.push({
      name: `${PREFIX}evidence`,
      description: "Show a pull request's state, its verdict, and where the evidence is, such as /pstack:evidence 12",
      execute: async ({ sessionID, prompt }) => {
        await tell(sessionID, await gate.describe(sessionID, prompt.text.trim()).catch((error) => `pstack cannot show this pull request: ${error.message}.`));
      },
    });

    commands.push({
      name: `${PREFIX}review`,
      description: "List the pull requests that wait for you, and what happened since you last looked",
      execute: async ({ sessionID }) => {
        prevention.advance(sessionID);
        const tasks = await noodle.report(sessionID);
        if (tasks) await tell(sessionID, tasks);
        await tell(sessionID, await gate.review(sessionID).catch((error) => `pstack cannot list the pull requests: ${error.message}.`));
        // Its place, and not its numbers, because the agents of this session read what is here.
        const weekly = await report.latest((await ctx.session.get({ sessionID })).location.directory);
        if (weekly) await tell(sessionID, `The weekly report, for the user only: ${weekly}`);
      },
    });

    commands.push({
      name: `${PREFIX}approve`,
      description: "Approve a pull request that touches sign-in, payment, secrets, or the gate itself, such as /pstack:approve 12",
      execute: async ({ sessionID, prompt }) => {
        const [, pr, reason = ""] = prompt.text.trim().match(/^(#?\d+)(?:\s+([\s\S]+))?$/) ?? [];
        if (!pr) {
          await tell(sessionID, `Name the pull request, such as \`/${PREFIX}approve 12\`. \`/${PREFIX}review\` lists those that wait for you.`);
          return;
        }
        const found = await gate.approval(sessionID, pr).catch((error) => ({ text: `pstack cannot show this pull request: ${error.message}.`, change: undefined, cwd: "" }));
        await tell(sessionID, found.text);
        const { change, cwd } = found;
        if (!change) return;
        const options = [
          { value: "approve", label: "Approve", description: "It may merge as it is now, once a verifier has passed it" },
          { value: "wait", label: "Not now", description: "It stays on the list" },
        ];
        const { answer } = await ask(sessionID, `Approve PR ${change.number}?`, { key: "answer", type: "string", title: "Answer", required: true, options });
        void answer
          .then(async (choice) => (choice === "approve" ? tell(sessionID, await gate.approve(cwd, change, reason)) : undefined))
          .catch((error) => console.error("pstack approve:", error));
      },
    });

    commands.push({
      name: `${PREFIX}skip-gate`,
      description: "Let one pull request merge without a verdict, such as /pstack:skip-gate 12 only the README changes",
      execute: async ({ sessionID, prompt }) => {
        const [, what, reason] = prompt.text.trim().match(/^(push|#?\d+)(?:\s+([\s\S]+))?$/) ?? [];
        if (!what) {
          await tell(sessionID, `Name the pull request, such as \`/${PREFIX}skip-gate 12 <reason>\`, or \`/${PREFIX}skip-gate push <reason>\` for one push to the default branch.`);
          return;
        }
        const skip = async (why: string) => tell(sessionID, await gate.skip(sessionID, what, why).catch((error) => `pstack did not change anything: ${error.message}.`));
        if (reason) {
          await skip(reason);
          return;
        }
        const { answer } = await ask(sessionID, what === "push" ? "Let one push to the default branch through?" : `Let PR ${what.replace("#", "")} merge without a verdict?`, {
          key: "reason",
          type: "string",
          title: "Reason",
          required: true,
          minLength: 1,
        });
        void answer.then((why) => (why ? skip(why) : undefined)).catch((error) => console.error("pstack skip-gate:", error));
      },
    });

    const noodle = createNoodle(ctx, {
      data: DATA_DIR,
      worker: `${PREFIX}poteto-agent`,
      verifier: VERIFIER,
      workerRules,
      gate,
      start,
      tell,
      log: async (sessionID, { task, ...row }) => addRow(await logOf(sessionID), { phase: task, ...row }),
      async coordinate(sessionID) {
        if ((await ctx.session.get({ sessionID })).agent === COORDINATOR) return false;
        await startCoordinator(sessionID);
        return true;
      },
      release: stopCoordinator,
      choose: (sessionID, title, options) => ask(sessionID, title, { key: "choice", type: "string", title: "Source", required: true, options }),
    });
    /** The command returns while a form is open. */
    const runNoodle = (sessionID: string, text: string, onlyStart = false) => {
      const command = parseCommand(text);
      void noodle
        .command(sessionID, onlyStart && !["start", "wrong"].includes(command.action) ? { action: "start", extra: text } : command)
        .catch((error) => tell(sessionID, `Noodle mode: ${error instanceof Error ? error.message : error}`));
    };
    const all = commands.map((command): CommandDefinition => ({
      ...command,
      execute: async (input) => {
        const [, flag, rest] = input.prompt.text.match(/^\s*(--noodle)(?=\s|$)([\s\S]*)$/) ?? [];
        if (!flag) await command.execute(input);
        else if (command.name === `${PREFIX}poteto-mode`) runNoodle(input.sessionID, rest, true);
        else await tell(input.sessionID, `\`--noodle\` works only with \`/${PREFIX}poteto-mode\`, so nothing started. \`/${PREFIX}noodle-mode\` starts noodle mode too.`);
      },
    }));
    all.push({
      name: `${PREFIX}noodle-mode`,
      description: `Take ready tasks from ${TODO_FILE}, GitHub, Linear, or Jira one after the other, up to a verified pull request, such as /pstack:noodle-mode, --github, --linear, --jira, --auto, --for 3h, status, pause, resume, or stop`,
      execute: async ({ sessionID, prompt }) => runNoodle(sessionID, prompt.text),
    });

    await ctx.command.transform((editor) => {
      for (const command of all) editor.add(command);
    });

    /** Starts a subagent in the worktree that its brief names. An error here reaches the parent, and the subagent does not run. */
    async function enterWorktree(sessionID: string, path: string) {
      const problem = worktreeProblem(path);
      if (problem) throw new Error(`pstack did not start the subagent: ${problem}.`);
      const target = realpathSync(path);
      const where = async () => realpathSync((await ctx.session.get({ sessionID })).location.directory);
      if ((await where()) === target) return;
      await ctx.session.move({ sessionID, directory: target });
      if ((await where()) !== target) throw new Error(`pstack did not start the subagent: OpenCode did not move it to \`${path}\`.`);
    }

    const roleNames = async (sessionID: string) => {
      const { chosen } = await readModels(sessionID);
      return [...new Set([...defaults.keys(), ...chosen.keys()])].filter((role) => role !== FALLBACK && role !== COORDINATOR_ROLE);
    };

    /** The input of a `subagent` call with the model of its role. A subagent that goes on keeps the model it has. */
    async function withModel<T extends { prompt: string; model?: string; sessionID?: string }>(sessionID: string, id: string, input: T): Promise<T> {
      const calls = callsUpTo(await ctx.session.context({ sessionID }), id);
      const call = calls.at(-1);
      const { roles } = await seatsOf(sessionID);
      const found = roles.find(({ role }) => role === call?.role);
      if (!call || !found || input.sessionID) return input;
      const { model: _, ...rest } = input;
      const model = modelFor(found.role, found.seats, calls.filter(({ role }) => role === call.role));
      return { ...rest, prompt: `Role: ${found.role}\n${input.prompt}`, ...(model ? { model } : {}) } as T;
    }

    /** Keeps the role of a subagent for the sidebar: the one in its brief, else the only one that starts on its model. */
    async function findRole(sessionID: string, brief: string) {
      const { parentID, model } = await ctx.session.get({ sessionID });
      if (!parentID || !(await active(parentID))) return;
      const { roles } = await seatsOf(parentID);
      const named = roleOf(brief, roles.map(({ role }) => role));
      const role = named ?? ((await ctx.storage.get(roleKey(sessionID))) ? undefined : roleOfModel(model && toRef(model), roles));
      if (role) await noteRole(sessionID, role);
    }

    await ctx.session.hook("prompt", async ({ sessionID, prompt }) => {
      await findRole(sessionID, prompt.text).catch((error) => console.error("pstack role:", error));
      const worktree = worktreeOf(prompt.text);
      if (worktree) {
        const { parentID } = await ctx.session.get({ sessionID });
        if (parentID && (await active(parentID))) await enterWorktree(sessionID, worktree);
      }
      if (prompt.skills?.some((skill) => byId.has(skill.id))) return activate(sessionID);
      const session = await ctx.session.get({ sessionID });
      if (session.agent === VERIFIER) void gate.noteVerifier(sessionID, prompt.text).catch(() => {});
      if (session.agent && AGENTS.includes(session.agent)) return activate(sessionID);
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
      const { available, chosen } = await readModels(sessionID);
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

    /** What the sidebar of the terminal shows. */
    async function status({ sessionID, subagents }: Question): Promise<Status> {
      const { chosen, preset, standard, problems, roles } = await seatsOf(sessionID);
      const { agent } = await ctx.session.get({ sessionID });
      const mode = (await noodle.covers(sessionID)) ? "noodle" : agent === COORDINATOR ? "coordinator" : undefined;
      return {
        active: await active(sessionID),
        ...(mode ? { mode } : {}),
        ...(preset ? { preset } : {}),
        ...(standard ? { standard } : {}),
        source: preset ? "preset" : chosen.size ? "old file" : "defaults",
        roles,
        working: (await Promise.all(subagents.map(async (id) => ({ id, role: await ctx.storage.get(roleKey(id)) })))).filter((item): item is { id: string; role: string } => typeof item.role === "string"),
        problems,
      };
    }
    await ctx.rpc.register(STATUS, { read: (input) => status(input as Question) });

    /** An installed copy of the same pstack skill is not a clash. */
    const isForeign = (skill: Source, installed?: { content: string }) => installed !== undefined && installed.content.trim() !== skill.body;

    await ctx.tool.hook("execute.before", async (event) => {
      const { tool, sessionID } = event;
      const { id, path, agent, prompt, command } = (event.input ?? {}) as { id?: unknown; path?: unknown; agent?: unknown; prompt?: unknown; command?: unknown };
      const isCoordinator = event.agent === COORDINATOR;
      if (isCoordinator || event.agent === SCOUT) {
        const problem = tool === "shell" ? shellProblem(String(command)) : WRITE_TOOLS.includes(tool) || isRemoteWrite(tool) ? `\`${tool}\` changes files or pull requests` : undefined;
        if (problem) throw new Error(`pstack stopped this call: ${problem}, and \`${event.agent}\` changes nothing itself. ${isCoordinator ? "Give this step to a worker, or tell the user." : "Use another command that only reads."}`);
      }
      if (tool === "subagent" && (await active(sessionID))) {
        // pstack's own text says `poteto-agent`. Start pstack's, unless another agent has that ID.
        if (typeof agent === "string" && AGENTS.includes(PREFIX + agent) && !(await ctx.agent.list()).data.some((item) => item.id === agent)) {
          event.input = { ...(event.input as object), agent: PREFIX + agent };
        }
        event.input = await withModel(sessionID, event.id, event.input as { prompt: string; model?: string; sessionID?: string });
        const worktree = typeof prompt === "string" && worktreeOf(prompt);
        const problem = worktree && worktreeProblem(worktree);
        const { agent: chosen, sessionID: resumed } = event.input as { agent?: string; sessionID?: string };
        if (isCoordinator && !worktree && !resumed && ![READONLY, "explore"].includes(chosen ?? "")) {
          throw new Error("pstack did not start the subagent: a worker of the coordinator needs a worktree of its own. Create it with `git worktree add`, put `Worktree: <absolute path>` on a line of its own in the brief, then call again.");
        }
        if (problem) throw new Error(`pstack did not start the subagent: ${problem}. Create the worktree or correct the \`Worktree:\` line, which holds only the path, then call again.`);
      }
      if (tool === "skill" && typeof id === "string") {
        // pstack's own text says "the **how** skill". Load pstack's, unless the user has another skill with that ID.
        const skill = byId.get(PREFIX + id);
        const installed = skill && (await ctx.skill.list()).data.find((item) => item.id === id);
        const own = skill && !isForeign(skill, installed) ? skill.id : id;
        if (own !== id) event.input = { ...(event.input as object), id: own };
        if (byId.has(own) && !(await active(sessionID))) await activate(sessionID);
      }
      const isVerifier = event.agent === VERIFIER;
      const hasNoodle = await noodle.covers(sessionID);
      const touchesTodos = (typeof path === "string" && basename(path) === TODO_FILE) || (tool === "patch" && /^\*\*\* .*\btodos\.md\s*$/m.test(Object.values((event.input ?? {}) as object).join("\n")));
      if (hasNoodle && WRITE_TOOLS.includes(tool) && touchesTodos) throw new Error(`pstack stopped this call: \`${TODO_FILE}\` is the user's list while noodle mode runs, so no agent changes it.`);
      if (isVerifier || hasNoodle || (await active(sessionID))) event.input = await gate.check({ id: event.id, sessionID, agent: event.agent, tool, input: event.input, isVerifier });
      const isOwnFile = tool === "read" && typeof path === "string" && path.endsWith(".md") && path.startsWith(`${PACKAGE}/`);
      if (isOwnFile && !(await active(sessionID))) await activate(sessionID);
    });

    await ctx.tool.hook("execute.after", (event) => {
      const remark = gate.takeRemark(event.id);
      if (!remark || event.status !== "completed") return;
      const { content = [] } = event.result;
      event.result = { ...event.result, content: [...(typeof content === "string" ? [{ type: "text" as const, text: content }] : content), { type: "text", text: remark }] };
    });

    // A compaction replaces the text of loaded skills with a summary. This entry stays in every later request.
    await ctx.session.hook("compaction", async ({ sessionID }) => {
      const entries = await ctx.session.instructions.entry.list({ sessionID });
      const earlier = String(entries.find((entry) => entry.key === RESUME)?.value ?? "");
      const loaded = loadedSkills(await ctx.session.context({ sessionID }), skills, earlier);
      const isCoordinator = (await ctx.session.get({ sessionID })).agent === COORDINATOR;
      const file = isCoordinator ? await logOf(sessionID) : "";
      if (loaded.length || isCoordinator) await ctx.session.instructions.entry.put({ sessionID, key: RESUME, value: resumeNote(loaded, isCoordinator ? { file, rows: lastRows(file, 15) } : undefined) });
    });

    const stopNoodle = await noodle.resume();
    const stops = [eachHour(ctx.location.directory, "weekly look", prevention.scan), eachHour(ctx.location.directory, "weekly report", report.writeWhenDue)];
    return () => {
      stopNoodle();
      for (const stop of stops) stop();
    };
  },
});
