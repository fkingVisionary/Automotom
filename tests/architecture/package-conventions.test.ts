import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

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

// Apps are deployable entry points: never imported, started from dist/.
const appPackages = layerDirectories("apps");

describe.each(appPackages)("app $path", (workspacePackage) => {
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
