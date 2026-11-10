import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { IForbiddenRuleType } from "dependency-cruiser";
import { describe, expect, it } from "vitest";

import boundaryRules from "../../.dependency-cruiser.mjs";

// Checks the package conventions documented in packages/README.md.

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const LIBRARY_LAYERS = ["packages", "modules", "adapters"] as const;
const LAYERS = ["apps", ...LIBRARY_LAYERS] as const;
const EXPORT_CONDITIONS = ["@ecosystem/source", "types", "default"];
const LEGACY_ENTRY_FIELDS = ["main", "module", "types", "typings", "browser"];

interface PackageJson {
  readonly name?: string;
  readonly private?: boolean;
  readonly type?: string;
  readonly exports?: Readonly<Record<string, unknown>>;
  readonly files?: readonly string[];
  readonly scripts?: Readonly<Record<string, string>>;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  readonly peerDependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
  readonly packageManager?: string;
  readonly engines?: Readonly<Record<string, string>>;
}

interface WorkspacePackage {
  readonly path: string;
  readonly directoryName: string;
  readonly absolutePath: string;
}

interface TsConfig {
  readonly extends?: string;
  readonly compilerOptions?: Readonly<Record<string, unknown>>;
  readonly include?: readonly string[];
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function layerDirectories(layer: string): WorkspacePackage[] {
  const layerPath = join(repoRoot, layer);
  if (!existsSync(layerPath)) {
    return [];
  }
  return readdirSync(layerPath, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({
      path: `${layer}/${entry.name}`,
      directoryName: entry.name,
      absolutePath: join(layerPath, entry.name),
    }));
}

function allDependencies(manifest: PackageJson): [string, string][] {
  return [
    manifest.dependencies,
    manifest.devDependencies,
    manifest.peerDependencies,
    manifest.optionalDependencies,
  ].flatMap((group) => Object.entries(group ?? {}));
}

const workspaceYaml = readFileSync(join(repoRoot, "pnpm-workspace.yaml"), "utf8");

function yamlBlock(key: string): string {
  return new RegExp(`^${key}:\\n((?:[ \\t]+.*\\n?)*)`, "m").exec(workspaceYaml)?.[1] ?? "";
}

const workspaceGlobs = [...yamlBlock("packages").matchAll(/^\s+-\s+(\S+)\s*$/gm)].map(
  (match) => match[1],
);
const catalogNames = [...yamlBlock("catalog").matchAll(/^\s+"?([^":\s]+)"?\s*:/gm)].map(
  (match) => match[1],
);
const libraryPackages = LIBRARY_LAYERS.flatMap(layerDirectories);
const rootManifest = readJson(join(repoRoot, "package.json")) as PackageJson;

describe("workspace layout", () => {
  it("covers exactly the four code layers", () => {
    expect(workspaceGlobs).toEqual(LAYERS.map((layer) => `${layer}/*`));
  });

  it("defines a version catalog for shared dependencies", () => {
    expect(catalogNames).toEqual(expect.arrayContaining(["typescript", "vitest", "zod"]));
  });

  it.each(LAYERS)("has only workspace packages directly inside %s/", (layer) => {
    for (const directory of layerDirectories(layer)) {
      expect(existsSync(join(directory.absolutePath, "package.json")), directory.path).toBe(true);
    }
  });

  it("keeps the root independent of workspace packages, so undeclared internal imports cannot resolve", () => {
    const internal = allDependencies(rootManifest).filter(
      ([name, specifier]) => name.startsWith("@ecosystem/") || specifier.startsWith("workspace:"),
    );
    expect(internal).toEqual([]);
  });

  it("pins the package manager and the supported Node.js versions", () => {
    expect(rootManifest.private).toBe(true);
    expect(rootManifest.packageManager).toMatch(/^pnpm@\d+\.\d+\.\d+$/);
    expect(rootManifest.engines?.["node"]).toBeDefined();
  });

  it("keeps pnpm's supply-chain defaults: no release-age exceptions, no dependency build scripts", () => {
    // pnpm adds `minimumReleaseAgeExclude` by itself when a requested version
    // is younger than the minimum release age. Declare an older version instead.
    const settings = workspaceYaml
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("#"))
      .join("\n");

    expect(settings).not.toMatch(/minimumReleaseAge/);
    expect(settings).not.toMatch(/strictDepBuilds/);
    expect(yamlBlock("allowBuilds")).not.toMatch(/:\s*true\b/);
  });
});

describe.each(libraryPackages)("library package $path", (workspacePackage) => {
  const manifest = readJson(join(workspacePackage.absolutePath, "package.json")) as PackageJson;
  const file = (relativePath: string): string => join(workspacePackage.absolutePath, relativePath);

  it("is a private ES module named after its directory", () => {
    expect(manifest.name).toBe(`@ecosystem/${workspacePackage.directoryName}`);
    expect(manifest.private).toBe(true);
    expect(manifest.type).toBe("module");
  });

  it("exposes its public API only through the conventional exports map", () => {
    expect(manifest.exports).toBeDefined();
    expect(Object.keys(manifest.exports ?? {})).toContain(".");
    for (const [subpath, target] of Object.entries(manifest.exports ?? {})) {
      const entry = subpath === "." ? "index" : subpath.replace(/^\.\//, "");
      expect(target, `exports["${subpath}"]`).toEqual({
        "@ecosystem/source": `./src/${entry}.ts`,
        types: `./dist/${entry}.d.ts`,
        default: `./dist/${entry}.js`,
      });
      // Condition order matters: the first matching condition wins.
      expect(Object.keys(target as object), `exports["${subpath}"] order`).toEqual(
        EXPORT_CONDITIONS,
      );
      expect(existsSync(file(`src/${entry}.ts`)), `src/${entry}.ts`).toBe(true);
    }
    for (const field of LEGACY_ENTRY_FIELDS) {
      expect(manifest, `legacy "${field}" field`).not.toHaveProperty(field);
    }
    // dist/ always ships; runtime assets such as migrations/ may ship too; source never does.
    expect(manifest.files?.[0]).toBe("dist");
    expect(manifest.files).not.toContain("src");
    for (const entry of manifest.files ?? []) {
      expect(existsSync(file(entry)) || entry === "dist", `files entry "${entry}" exists`).toBe(
        true,
      );
    }
  });

  it("builds and typechecks with the shared TypeScript configuration", () => {
    expect(manifest.scripts?.["build"]).toMatch(/tsc --project tsconfig\.build\.json/);
    expect(manifest.scripts?.["typecheck"]).toMatch(/tsc --project tsconfig\.json/);
    expect((readJson(file("tsconfig.json")) as TsConfig).extends).toBe("../../tsconfig.base.json");
    expect((readJson(file("tsconfig.build.json")) as TsConfig).extends).toBe(
      "../../tsconfig.build.base.json",
    );
  });

  it("declares internal dependencies with workspace:* and shared ones with catalog:", () => {
    for (const [name, specifier] of allDependencies(manifest)) {
      if (name.startsWith("@ecosystem/")) {
        expect(specifier, name).toBe("workspace:*");
      } else if (catalogNames.includes(name)) {
        expect(specifier, name).toBe("catalog:");
      }
    }
  });
});

// Apps are deployable entry points and are never imported. They come in two
// kinds. A service app is a Node.js process, started from dist/. A web app is
// a browser bundle built by Vite. The kind is decided here, in a reviewed
// list, never by the app itself: a web app's rules are different, not looser.
const WEB_APPS: readonly string[] = ["command-centre"];
const appPackages = layerDirectories("apps");
const serviceApps = appPackages.filter((app) => !WEB_APPS.includes(app.directoryName));
const webApps = appPackages.filter((app) => WEB_APPS.includes(app.directoryName));

function sourceFiles(directory: string): string[] {
  if (!existsSync(directory)) {
    return [];
  }
  return readdirSync(directory, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

function workspaceDependencies(group: Readonly<Record<string, string>> | undefined): string[] {
  return Object.keys(group ?? {}).filter((name) => name.startsWith("@ecosystem/"));
}

function boundaryRule(name: string): IForbiddenRuleType {
  const rule = (boundaryRules.forbidden ?? []).find((candidate) => candidate.name === name);
  if (rule === undefined) {
    throw new Error(`.dependency-cruiser.mjs has no rule named ${name}`);
  }
  return rule;
}

function patterns(value: string | readonly string[] | undefined): RegExp[] {
  return [value ?? []].flat().map((pattern) => new RegExp(pattern));
}

describe("app kinds", () => {
  it("lists only web apps that exist", () => {
    expect(webApps.map((app) => app.directoryName)).toEqual(WEB_APPS);
  });

  it.each(serviceApps)("$path is a service app: no browser entry, bundler or React", (app) => {
    const manifest = readJson(join(app.absolutePath, "package.json")) as PackageJson;
    const dependencies = allDependencies(manifest).map(([name]) => name);

    expect(existsSync(join(app.absolutePath, "index.html"))).toBe(false);
    expect(readdirSync(app.absolutePath).filter((name) => name.startsWith("vite.config"))).toEqual(
      [],
    );
    expect(
      sourceFiles(join(app.absolutePath, "src")).filter((file) => file.endsWith(".tsx")),
    ).toEqual([]);
    expect(dependencies).not.toEqual(expect.arrayContaining(["react"]));
    expect(dependencies).not.toEqual(expect.arrayContaining(["react-dom"]));
    expect(dependencies).not.toEqual(expect.arrayContaining(["vite"]));
  });

  it.each(webApps)(
    "$path is outside the database allowlist and inside both browser boundary rules",
    (app) => {
      const entry = `${app.path}/src/main.tsx`;
      const database = boundaryRule("database-only-in-trusted-control-plane");
      const contractsOnly = boundaryRule("browser-apps-depend-only-on-contracts");
      const noBuiltins = boundaryRule("no-node-builtins-in-browser-code");

      // Not exempted from the database rule...
      expect(patterns(database.from.pathNot).some((pattern) => pattern.test(entry))).toBe(false);
      // ...and bound by the rules for browser code.
      expect(patterns(contractsOnly.from.path).some((pattern) => pattern.test(entry))).toBe(true);
      expect(patterns(noBuiltins.from.path).some((pattern) => pattern.test(entry))).toBe(true);
    },
  );
});

describe.each(webApps)("web app $path", (workspacePackage) => {
  const manifest = readJson(join(workspacePackage.absolutePath, "package.json")) as PackageJson;
  const file = (relativePath: string): string => join(workspacePackage.absolutePath, relativePath);

  it("is a private ES module named after its directory", () => {
    expect(manifest.name).toBe(`@ecosystem/${workspacePackage.directoryName}`);
    expect(manifest.private).toBe(true);
    // Also what makes TypeScript treat .tsx files as ES modules.
    expect(manifest.type).toBe("module");
  });

  it("cannot be imported: no exports or legacy entry fields", () => {
    expect(manifest).not.toHaveProperty("exports");
    for (const field of LEGACY_ENTRY_FIELDS) {
      expect(manifest, `"${field}" field`).not.toHaveProperty(field);
    }
  });

  it("has one browser entry point and loads no code from anywhere else", () => {
    const html = readFileSync(file("index.html"), "utf8");
    const scripts = [...html.matchAll(/<script\b[^>]*>/g)].map((match) => match[0]);

    expect(scripts).toEqual(['<script type="module" src="/src/main.tsx">']);
    // No inline script, inline style or event handler: a strict Content-Security-Policy stays possible.
    expect(html).not.toMatch(/<script\b[^>]*>\s*[^<\s]/);
    expect(html).not.toMatch(/<style\b|\sstyle=|\son[a-z]+=/i);
    // Nothing is fetched from another origin.
    expect(html).not.toMatch(/https?:\/\//);
    expect(existsSync(file("src/main.tsx"))).toBe(true);
    // Not a process entry point (which may read process.env).
    expect(existsSync(file("src/main.ts"))).toBe(false);
  });

  it("is typechecked, then built by Vite to dist/; it has no start command", () => {
    expect(manifest.files).toEqual(["dist"]);
    // vite build alone does not typecheck.
    expect(manifest.scripts?.["build"]).toBe("tsc --project tsconfig.json && vite build");
    expect(manifest.scripts?.["typecheck"]).toMatch(/^tsc --project tsconfig\.json( &&|$)/);
    expect(manifest.scripts?.["dev"]).toBe("vite");
    expect(manifest.scripts?.["preview"]).toBe("vite preview");
    // How the bundle is served in production is a deployment decision
    // (P0-010); `vite preview` must not become it by accident.
    expect(manifest.scripts).not.toHaveProperty("start");
    expect(existsSync(file("vite.config.ts"))).toBe(true);
    expect(existsSync(file("tsconfig.build.json"))).toBe(false);
  });

  it("compiles its browser code with the shared strict settings and without Node.js types", () => {
    const tsconfig = readJson(file("tsconfig.json")) as TsConfig;

    expect(tsconfig.extends).toBe("../../tsconfig.base.json");
    // Only what a browser program needs may differ; no strict option can be relaxed.
    expect(Object.keys(tsconfig.compilerOptions ?? {}).sort()).toEqual(["jsx", "lib", "types"]);
    expect(tsconfig.compilerOptions?.["lib"]).toEqual(["es2024", "dom"]);
    expect(tsconfig.compilerOptions?.["types"]).toEqual([]);
    expect(tsconfig.include).toEqual(["src"]);
  });

  it("keeps its Node.js-side end-to-end tests in a separate program", () => {
    const tsconfig = readJson(file("e2e/tsconfig.json")) as TsConfig;

    expect(tsconfig.extends).toBe("../../../tsconfig.base.json");
    expect(Object.keys(tsconfig.compilerOptions ?? {}).sort()).toEqual(["lib", "types"]);
    expect(manifest.scripts?.["typecheck"]).toBe(
      "tsc --project tsconfig.json && tsc --project e2e/tsconfig.json",
    );
  });

  it("depends on no workspace package except contracts (and testing, for its tests)", () => {
    expect(workspaceDependencies(manifest.dependencies)).toEqual(["@ecosystem/contracts"]);
    expect(workspaceDependencies(manifest.devDependencies)).toEqual(["@ecosystem/testing"]);
    expect(workspaceDependencies(manifest.peerDependencies)).toEqual([]);
    expect(workspaceDependencies(manifest.optionalDependencies)).toEqual([]);
  });

  it("declares internal dependencies with workspace:* and shared ones with catalog:", () => {
    for (const [name, specifier] of allDependencies(manifest)) {
      if (name.startsWith("@ecosystem/")) {
        expect(specifier, name).toBe("workspace:*");
      } else if (catalogNames.includes(name)) {
        expect(specifier, name).toBe("catalog:");
      }
    }
  });
});

describe.each(serviceApps)("app $path", (workspacePackage) => {
  const manifest = readJson(join(workspacePackage.absolutePath, "package.json")) as PackageJson;
  const file = (relativePath: string): string => join(workspacePackage.absolutePath, relativePath);

  it("is a private ES module named after its directory", () => {
    expect(manifest.name).toBe(`@ecosystem/${workspacePackage.directoryName}`);
    expect(manifest.private).toBe(true);
    expect(manifest.type).toBe("module");
  });

  it("cannot be imported: no exports or legacy entry fields", () => {
    expect(manifest).not.toHaveProperty("exports");
    for (const field of LEGACY_ENTRY_FIELDS) {
      expect(manifest, `"${field}" field`).not.toHaveProperty(field);
    }
  });

  it("has one process entry point, built to dist/ and started from there", () => {
    expect(existsSync(file("src/main.ts"))).toBe(true);
    expect(manifest.files).toEqual(["dist"]);
    expect(manifest.scripts?.["build"]).toMatch(/tsc --project tsconfig\.build\.json/);
    expect(manifest.scripts?.["typecheck"]).toMatch(/tsc --project tsconfig\.json/);
    expect(manifest.scripts?.["start"]).toMatch(/^node .*dist\/main\.js$/);
    expect(manifest.scripts?.["dev"]).toMatch(/src\/main\.ts$/);
    expect((readJson(file("tsconfig.json")) as TsConfig).extends).toBe("../../tsconfig.base.json");
    expect((readJson(file("tsconfig.build.json")) as TsConfig).extends).toBe(
      "../../tsconfig.build.base.json",
    );
  });

  it("declares internal dependencies with workspace:* and shared ones with catalog:", () => {
    for (const [name, specifier] of allDependencies(manifest)) {
      if (name.startsWith("@ecosystem/")) {
        expect(specifier, name).toBe("workspace:*");
      } else if (catalogNames.includes(name)) {
        expect(specifier, name).toBe("catalog:");
      }
    }
  });
});
