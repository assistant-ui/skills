#!/usr/bin/env node
// Checks every skill against a built assistant-ui checkout.
//
//   node scripts/check-skills.mjs --assistant-ui ../assistant-ui [--skill <name>] [--fix] [--verbose]
//     [--extra-modules <node_modules>] [--keep]
//
// The checkout needs `pnpm install` and `pnpm build`, because code blocks are
// compiled against packages/*/dist and the element sources in packages/ui.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const has = (name) => args.includes(name);

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const pluginRoot = path.join(repoRoot, "assistant-ui");
const skillsRoot = path.join(pluginRoot, "skills");
const auiRoot = flag("--assistant-ui") && path.resolve(flag("--assistant-ui"));
const onlySkill = flag("--skill");
if (!auiRoot) {
  console.error("pass --assistant-ui <built checkout>");
  process.exit(2);
}

const problems = [];
const notes = [];
const stats = { files: 0, blocks: 0, compiled: 0, skipped: 0 };

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const walk = (dir, keep) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full, keep);
    return keep(full) ? [full] : [];
  });

const skills = fs
  .readdirSync(skillsRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
if (onlySkill && !skills.includes(onlySkill)) {
  console.error(`no skill named ${onlySkill}`);
  process.exit(2);
}
const selected = onlySkill ? [onlySkill] : skills;

// Conventions the current release replaced. Blocks that show old code on
// purpose start with a `// Before` comment and are not checked.
const RETIRED = [
  [
    /from ["']@assistant-ui\/react-ai-sdk["']/,
    "import from @assistant-ui/ai-sdk",
  ],
  [
    /from ["']@assistant-ui\/react-generative-ui/,
    "import from @assistant-ui/generative-ui",
  ],
  [
    /from ["']@assistant-ui\/(react-ui|styles|cloud-ai-sdk)["']/,
    "the package is retired",
  ],
  [/useAui\(\s*\{/, "useAui() takes no config; build one with AuiConfig()"],
  [/<AuiProvider[^>]*\svalue=/, "AuiProvider takes extends= and config="],
  [
    /@\/components\/assistant-ui\/(?!elements\/|utils\/|trajectory-ui\/)[\w-]+["']/,
    "elements live in @/components/assistant-ui/elements/",
    ["vue", "react-native"],
  ],
  [/threadListItem\.switched(To|Away)/, "use threads.selectionChanged"],
  [
    /\b(?:streamText|generateText|useChat)\([\s\S]*?\bmaxSteps\b|toDataStreamResponse/,
    "removed from the AI SDK",
  ],
  [/\bstepCountIs\b/, "AI SDK 7 names it isStepCount"],
  [
    /\bto(UIMessage|Text)StreamResponse\(/,
    "AI SDK 7 uses createUIMessageStreamResponse({ stream: toUIMessageStream({ stream: result.stream }) })",
  ],
  [
    /\b(?:streamText|generateText)\(\{(?:(?!\n\}\);)[\s\S])*?\n\s*system[,:]/,
    "AI SDK 7 names the option instructions",
  ],
  [
    /\bopenai\(["'](?!gpt-6-luna["'])/,
    "the docs use gpt-6-luna for OpenAI examples",
  ],
];

// ---------------------------------------------------------------- structure

const contentRoot = path.join(auiRoot, "apps/docs/content");
const siteRoutes = new Set(
  ["docs", "elements"].flatMap((section) =>
    walk(path.join(contentRoot, section), (f) => f.endsWith(".mdx")).map(
      (file) =>
        path
          .relative(contentRoot, file)
          .replace(/\.mdx$/, "")
          .split(path.sep)
          .filter((part) => !/^\(.*\)$/.test(part))
          .join("/")
          .replace(/\/index$/, ""),
    ),
  ),
);
siteRoutes.add("docs").add("elements");

const slug = (heading) =>
  heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
const anchorsOf = (file) =>
  new Set(
    [
      ...fs
        .readFileSync(file, "utf8")
        .replace(/^```[\s\S]*?^```/gm, "")
        .matchAll(/^#{1,6}\s+(.+)$/gm),
    ].map((match) => slug(match[1])),
  );

const LANGS = {
  ts: "ts",
  typescript: "ts",
  tsx: "tsx",
  vue: "vue",
  svelte: "svelte",
  json: "json",
  bash: "sh",
  sh: "sh",
  python: "py",
  py: "py",
};
const TYPED = new Set(["ts", "tsx", "vue", "svelte"]);
const blocks = [];

function checkFile(skill, file) {
  const rel = path.relative(skillsRoot, file);
  const src = fs.readFileSync(file, "utf8");
  const report = (line, message) =>
    problems.push(`${rel}${line ? `:${line}` : ""}: ${message}`);
  const lineAt = (index) => src.slice(0, index).split("\n").length;
  stats.files++;

  if (path.basename(file) === "SKILL.md") {
    const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(src)?.[1];
    if (!frontmatter) report(1, "missing frontmatter");
    else {
      const field = (key) =>
        new RegExp(`^${key}:\\s*(.*)$`, "m").exec(frontmatter)?.[1] ?? "";
      if (field("name") !== skill) report(1, "name does not match its folder");
      const raw = field("description");
      const text = raw.startsWith('"') ? JSON.parse(raw) : raw;
      if (!text) report(1, "missing description");
      // The Agent Skills specification allows 1024.
      if (text.length > 1024)
        report(1, `description is ${text.length} characters, over 1024`);
    }
    for (const reference of walk(path.dirname(file), (f) =>
      f.endsWith(".md"),
    )) {
      const target = `./${path.relative(path.dirname(file), reference)}`;
      if (reference !== file && !src.includes(`](${target}`))
        report(0, `never links ${target}`);
    }
  }

  const prose = src.replace(/^```[\s\S]*?^```/gm, (code) =>
    code.replace(/[^\n]/g, " "),
  );
  for (const match of prose.matchAll(
    /\]\((\.{1,2}\/[^)#\s]+)?(#[^)\s]*)?\)/g,
  )) {
    const [, target, hash] = match;
    if (!target && !hash) continue;
    const resolved = target ? path.resolve(path.dirname(file), target) : file;
    if (!fs.existsSync(resolved))
      report(lineAt(match.index), `broken link ${target}`);
    else if (hash && !anchorsOf(resolved).has(hash.slice(1)))
      report(lineAt(match.index), `broken anchor ${target ?? ""}${hash}`);
  }
  for (const match of src.matchAll(
    /https:\/\/(?:www\.)?assistant-ui\.com\/((?:docs|elements)\b[\w./-]*)/g,
  )) {
    const route = match[1].replace(/\.mdx?$/, "").replace(/[/.]+$/, "");
    if (!siteRoutes.has(route))
      report(lineAt(match.index), `no page at /${route}`);
  }
  for (const match of src.matchAll(/[\u2013\u2014]/g))
    report(lineAt(match.index), "contains an en dash or em dash");

  for (const match of src.matchAll(
    /^([ \t]*)```(\w+)?([^\n]*)\n([\s\S]*?)^\1```[ \t]*$/gm,
  )) {
    const [, indent, language, , body] = match;
    const kind = LANGS[language];
    stats.blocks++;
    const line = lineAt(match.index) + 1;
    const code = indent
      ? body.replace(new RegExp(`^${indent}`, "gm"), "")
      : body;
    if (/^\s*(\/\/|#|<!--)\s*(Before|Legacy)\b/.test(code)) {
      stats.skipped++;
      continue;
    }
    if (TYPED.has(kind))
      for (const [pattern, why, except] of RETIRED)
        if (pattern.test(code) && !except?.includes(skill))
          report(line, `retired: ${why}`);
    if (kind)
      blocks.push({
        skill,
        file,
        rel,
        line,
        kind,
        code,
        indent,
        start: match.index + match[0].indexOf("\n") + 1,
        length: body.length,
      });
  }
}

for (const skill of selected)
  for (const file of walk(path.join(skillsRoot, skill), (f) =>
    f.endsWith(".md"),
  ))
    checkFile(skill, file);

if (!onlySkill) {
  const listed = readJson(
    path.join(repoRoot, ".claude-plugin/marketplace.json"),
  ).plugins.flatMap((plugin) => plugin.skills.map((s) => path.basename(s)));
  const readme = fs.readFileSync(path.join(repoRoot, "README.md"), "utf8");
  for (const skill of skills) {
    if (!listed.includes(skill))
      problems.push(`marketplace.json: does not list ${skill}`);
    if (!readme.includes(`\`/${skill}\``))
      problems.push(`README.md: does not list ${skill}`);
  }
  for (const skill of listed)
    if (!skills.includes(skill))
      problems.push(`marketplace.json: lists ${skill}, which has no folder`);
}

// --------------------------------------------------------------- code blocks

const work = fs.mkdtempSync(path.join(os.tmpdir(), "check-skills-"));
const modules = path.join(work, "node_modules");
const run = (command, argv, options = {}) =>
  spawnSync(command, argv, {
    encoding: "utf8",
    maxBuffer: 1 << 28,
    ...options,
  });

// One flat node_modules: the workspace packages, then whatever any workspace
// depends on. Links resolve to their real location, so each package still
// finds its own dependencies.
function linkModules() {
  const link = (name, target) => {
    const to = path.join(modules, name);
    if (fs.existsSync(to)) return;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.symlinkSync(fs.realpathSync(target), to);
  };
  const linkAll = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const name of fs.readdirSync(dir)) {
      if (name.startsWith(".")) continue;
      const full = path.join(dir, name);
      if (name.startsWith("@"))
        for (const child of fs.readdirSync(full))
          link(`${name}/${child}`, path.join(full, child));
      else link(name, full);
    }
  };
  const workspaces = ["packages", "templates", "apps", "examples"].flatMap(
    (group) =>
      fs.existsSync(path.join(auiRoot, group))
        ? fs
            .readdirSync(path.join(auiRoot, group))
            .map((name) => path.join(auiRoot, group, name))
            .filter((dir) => fs.existsSync(path.join(dir, "package.json")))
        : [],
  );
  for (const dir of workspaces)
    if (dir.startsWith(path.join(auiRoot, "packages")))
      link(readJson(path.join(dir, "package.json")).name, dir);
  linkAll(path.join(auiRoot, "packages/ui/node_modules"));
  for (const dir of workspaces) linkAll(path.join(dir, "node_modules"));
  linkAll(path.join(auiRoot, "node_modules"));
  if (flag("--extra-modules")) linkAll(path.resolve(flag("--extra-modules")));
}

const uiSource = path.join(auiRoot, "packages/ui/src");
const PLATFORM = { "react-native": "react-native", vue: "vue" };

const compilerOptions = (skill) => {
  const elements = path.join(
    uiSource,
    "components",
    PLATFORM[skill] ?? "react",
    "assistant-ui/*",
  );
  return {
    target: "ESNext",
    // Outside the browser, DOM globals such as Text would hide a missing import.
    lib: ["react-native", "ink"].includes(skill)
      ? ["ESNext"]
      : ["DOM", "DOM.Iterable", "ESNext"],
    module: "ESNext",
    moduleResolution: "bundler",
    // Expo's base tsconfig sets the same condition.
    ...(skill === "react-native" && { customConditions: ["react-native"] }),
    jsx: ["vue", "solid"].includes(skill) ? "preserve" : "react-jsx",
    ...(skill === "solid" && { jsxImportSource: "@solidjs/web" }),
    strict: true,
    allowImportingTsExtensions: true,
    skipLibCheck: true,
    noEmit: true,
    types: ["node", "react"],
    paths: {
      "@/components/assistant-ui/*": [elements],
      "@/components/ui/*": [
        path.join(uiSource, "components/react/ui/base/*"),
        path.join(uiSource, "components/react/ui/radix/*"),
      ],
      "@/*": [path.join(uiSource, "*")],
    },
  };
};

const resolves = (specifier) => {
  try {
    createRequire(path.join(work, "index.js")).resolve(specifier);
    return true;
  } catch {
    return false;
  }
};

// svelte-check also reports compiler warnings, which a reader would see too.
function compileSvelte(dir, skill) {
  const result = run(
    path.join(auiRoot, "examples/with-svelte/node_modules/.bin/svelte-check"),
    ["--tsconfig", "tsconfig.json", "--output", "machine-verbose"],
    { cwd: dir },
  );
  const output = result.stdout ?? "";
  if (result.error || !/ COMPLETED /.test(output))
    throw new Error(
      `the compiler failed for ${skill}: ${output}${result.stderr ?? ""}`,
    );
  return [...output.matchAll(/^\d+ (\{.*\})$/gm)].map((match) => {
    const { filename, start, code, message } = JSON.parse(match[1]);
    return {
      file: path.basename(filename),
      line: start.line + 1,
      code:
        typeof code === "string" && /^\d+$/.test(code) ? Number(code) : code,
      message,
    };
  });
}

function compile(dir, skill, files) {
  fs.writeFileSync(
    path.join(dir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: compilerOptions(skill), include: files }),
  );
  if (files.some((file) => file.endsWith(".svelte")))
    return compileSvelte(dir, skill);
  const usesVue = files.some((file) => file.endsWith(".vue"));
  const bin = usesVue
    ? path.join(auiRoot, "packages/ui/node_modules/.bin/vue-tsc")
    : path.join(auiRoot, "node_modules/.bin/tsc");
  const result = run(bin, ["-p", dir, "--pretty", "false"], { cwd: dir });
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  if (result.error || (result.status !== 0 && !/error TS/.test(output)))
    throw new Error(`the compiler failed for ${skill}: ${output}`);
  return [
    ...output.matchAll(
      /^([^\s(][^(\n]*)\((\d+),(\d+)\): error TS(\d+): ([\s\S]*?)(?=^[^\s(][^(\n]*\(\d+,\d+\): error TS|(?![\s\S]))/gm,
    ),
  ].map((match) => ({
    file: path.basename(match[1]),
    line: Number(match[2]),
    code: Number(match[4]),
    message: match[5].trim(),
  }));
}

// A block may leave its surroundings out, so a name or a project file it does
// not define is a note. Everything else the compiler says is a problem.
const FREE_NAME = new Set([2304, 2503, 2552, 18004]);
const NO_MODULE = new Set([2307, 2882]);
const RETURN_OUTSIDE = 1108;
// A callback loses its parameter types when a free name should provide them.
const IMPLICIT_ANY = new Set([7005, 7006, 7019, 7031, 7034, 7053]);

function checkCode(skill, items) {
  const dir = path.join(work, "blocks", skill);
  fs.mkdirSync(dir, { recursive: true });
  const byName = new Map();
  items.forEach((block, i) => {
    const name = `block-${i}.${block.kind}`;
    byName.set(name, block);
    fs.writeFileSync(
      path.join(dir, name),
      ["vue", "svelte"].includes(block.kind)
        ? block.code
        : `${block.code}\nexport {};\n`,
    );
  });
  stats.compiled += items.length;

  const free = new Map();
  const errors = compile(dir, skill, [...byName.keys()]);
  const moduleOf = (error) =>
    NO_MODULE.has(error.code) && /'([^']+)'/.exec(error.message)?.[1];
  // A class or value from a package that is not installed has no members.
  const untyped = new Set(
    errors
      .filter((error) =>
        /^(?!@\/|@assistant-ui\/)[@\w]/.test(moduleOf(error) || ""),
      )
      .map((error) => error.file),
  );
  for (const error of errors) {
    const block = byName.get(error.file);
    if (!block || error.code === RETURN_OUTSIDE) continue;
    if (IMPLICIT_ANY.has(error.code)) continue;
    if (error.code === 2339 && untyped.has(error.file)) continue;
    // TanStack types the path from the app's generated route tree.
    if (
      error.code === 2345 &&
      block.code.split("\n")[error.line - 1]?.includes("createFileRoute(")
    )
      continue;
    const where = `${block.rel}:${block.line + error.line - 1}`;
    const name = /'([^']+)'/.exec(error.message)?.[1] ?? "";
    if (FREE_NAME.has(error.code)) {
      if (!free.has(name)) free.set(name, new Set());
      free.get(name).add(where);
    } else if (NO_MODULE.has(error.code)) {
      if (name.endsWith(".css") && resolves(name)) continue;
      if (name.startsWith("@/components/assistant-ui/"))
        problems.push(`${where}: no element at ${name}`);
      else if (name.startsWith("@assistant-ui/"))
        problems.push(`${where}: ${error.message}`);
      else if (!/^(\.|@\/|~|#|\$app\/)/.test(name))
        notes.push(`${where}: not installed, so not checked: ${name}`);
    } else
      problems.push(
        `${where}: ${typeof error.code === "number" ? "TS" : ""}${error.code} ${error.message}`,
      );
  }

  // A free name that an assistant-ui package exports is a missing import, save
  // for the message component that every custom thread names itself.
  const names = [...free.keys()].filter(
    (name) => /^[\w$]+$/.test(name) && name !== "AssistantMessage",
  );
  if (names.length === 0) return;
  const sources = ["vue", "solid", "svelte"].includes(skill)
    ? [`@assistant-ui/${skill}`]
    : skill === "react-native"
      ? ["@assistant-ui/react-native", "@assistant-ui/ai-sdk"]
      : skill === "ink"
        ? ["@assistant-ui/react-ink", "@assistant-ui/ai-sdk"]
        : [
            "@assistant-ui/react",
            "@assistant-ui/ai-sdk",
            "assistant-stream",
            "assistant-cloud",
          ];
  const probe = path.join(work, "probe", skill);
  fs.mkdirSync(probe, { recursive: true });
  const lines = names.flatMap((name) =>
    sources.map((source) => ({ name, source })),
  );
  fs.writeFileSync(
    path.join(probe, "probe.ts"),
    `${lines
      .map(
        ({ name, source }, i) =>
          `import type { ${name} as n${i} } from "${source}";`,
      )
      .join("\n")}\n`,
  );
  const missing = new Set(
    compile(probe, skill, ["probe.ts"]).map((error) => error.line),
  );
  const exported = new Map();
  lines.forEach(({ name, source }, i) => {
    if (!missing.has(i + 1) && !exported.has(name)) exported.set(name, source);
  });
  for (const [name, places] of free)
    for (const where of places)
      if (exported.has(name))
        problems.push(
          `${where}: ${name} is not imported; ${exported.get(name)} exports it`,
        );
      else notes.push(`${where}: free name ${name}`);
}

function checkOther(block, i) {
  const where = `${block.rel}:${block.line}`;
  if (block.kind === "json") {
    try {
      JSON.parse(block.code);
    } catch (error) {
      problems.push(`${where}: invalid JSON, ${error.message}`);
    }
    return;
  }
  const file = path.join(work, `other-${i}.${block.kind}`);
  fs.writeFileSync(file, block.code);
  const result =
    block.kind === "sh"
      ? run("bash", ["-n", file])
      : run("python3", [
          "-I",
          "-c",
          "import ast,sys; ast.parse(open(sys.argv[1]).read(), feature_version=(3, 10))",
          file,
        ]);
  if (result.status !== 0)
    problems.push(
      `${where}: does not parse, ${result.stderr.trim().split("\n").pop()}`,
    );
}

function checkFormat(items) {
  const dir = path.join(work, "format");
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(
    path.join(auiRoot, ".oxfmtrc.json"),
    path.join(dir, ".oxfmtrc.json"),
  );
  items.forEach((block, i) =>
    fs.writeFileSync(path.join(dir, `block-${i}.${block.kind}`), block.code),
  );
  run(path.join(auiRoot, "node_modules/.bin/oxfmt"), ["."], { cwd: dir });
  const edits = new Map();
  items.forEach((block, i) => {
    const formatted = fs.readFileSync(
      path.join(dir, `block-${i}.${block.kind}`),
      "utf8",
    );
    if (formatted === block.code) return;
    if (!has("--fix")) {
      problems.push(`${block.rel}:${block.line}: not formatted, run --fix`);
      return;
    }
    if (!edits.has(block.file)) edits.set(block.file, []);
    edits.get(block.file).push({ block, formatted });
  });
  for (const [file, changes] of edits) {
    let src = fs.readFileSync(file, "utf8");
    for (const { block, formatted } of changes.sort(
      (a, b) => b.block.start - a.block.start,
    ))
      src =
        src.slice(0, block.start) +
        formatted.replace(/^(?=.)/gm, block.indent) +
        src.slice(block.start + block.length);
    fs.writeFileSync(file, src);
    notes.push(`${path.relative(skillsRoot, file)}: formatted`);
  }
}

try {
  linkModules();
  const typed = blocks.filter((block) => TYPED.has(block.kind));
  for (const skill of selected) {
    const items = typed.filter((block) => block.skill === skill);
    if (items.length) checkCode(skill, items);
  }
  blocks.filter((block) => !typed.includes(block)).forEach(checkOther);
  // oxfmt does not format Svelte.
  checkFormat(typed.filter((block) => block.kind !== "svelte"));
} finally {
  if (has("--keep")) console.log(`kept ${work}`);
  else fs.rmSync(work, { recursive: true, force: true });
}

if (has("--verbose")) for (const note of notes) console.log(`note ${note}`);
for (const problem of problems) console.log(problem);
console.log(
  `${stats.files} files, ${stats.blocks} code blocks, ${stats.compiled} compiled, ${stats.skipped} skipped, ${problems.length} problems`,
);
process.exit(problems.length ? 1 : 0);
