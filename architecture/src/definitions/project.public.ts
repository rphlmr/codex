import { resolve } from "node:path";
import { z } from "zod";

import type { Discovery } from "../adoption/contract.ts";
import type { Architecture, Checked, ModuleOptions } from "../engine/config/contract.ts";
import type { Report } from "../engine/model/contract.ts";
import type { Rules } from "../engine/rules/contract.ts";
import type { Binding, Inspectable, Request, Scan } from "./inspection.ts";
import type { Layout } from "./layout.ts";
import type { InLayer, Ownership, RootDefinitions } from "./ownership.public.ts";
import type { RuleSet } from "./rules.public.ts";
import { isSynchronous, parseDefinition } from "../engine/config/validation.public.ts";
import { inspectConfigured } from "../engine/inspect.public.ts";
import { compileRules } from "./compile.ts";
import { ProjectPathSchema, assertRecord, implementationFiles } from "./contract.ts";
import { listGitFiles } from "./git.public.ts";
import {
  gitFixture,
  inspectBoundRule,
  inspectInventory,
  inspectPolicy,
  readScan,
} from "./inspection.ts";
import { prepareLayout } from "./layout.ts";
import { markedOwners } from "./ownership.public.ts";

interface Coding extends Pick<
  Rules,
  "noLintDisable" | "maxParameters" | "reviewInterface" | "explicitMembers"
> {
  /** Check every path segment. Use "strict" to reject special routing names like [id] and _index. */
  readonly kebabCasePaths?: NonNullable<Rules["kebabCase"]>;
}

const InventorySchema = z.strictObject({
  source: z.literal("git"),
  exclude: z.array(ProjectPathSchema).readonly().exactOptional(),
});

/** Both selectors share the complete inventory of the current scan. */
export interface RuleContext {
  readonly inLayer: InLayer;
  readonly markedOwners: (
    options: Parameters<typeof markedOwners>[1],
  ) => ReturnType<typeof markedOwners>;
}

const migrated = new Map(
  Object.entries({
    featuresIn:
      "layout.ownership with by: 'feature', or layout.extend.featuresIn to add to the defaults",
    wireServicesIn: "layout.composition, or layout.extend.wireServicesIn to add to the defaults",
    rootWorkspace: "layout.rootWorkspace",
    isPublicFile: "layout.publicEntries",
    isTool: "layout.production",
    ownership: "layout.ownership",
    owner: "layout.ownership with the project inventory",
  }),
);

interface Policy extends Pick<Architecture, "allowWiring"> {
  /** Omit for starter conventions. Supply a complete layout to replace them, or explicitly extend them. */
  readonly layout?: Layout;
  readonly coding?: Coding;
  /** First matching import wins. Factories run once per scan, before scoping. */
  readonly rules?: readonly RuleSet[] | ((context: RuleContext) => readonly RuleSet[]);
}

type Inventory =
  | { readonly files?: readonly string[]; readonly inventory?: never }
  | { readonly inventory: z.input<typeof InventorySchema>; readonly files?: never };

/** A project defines the complete graph. Only the caller chooses which findings to report. */
export type ProjectDefinition = Policy & Inventory & ModuleOptions;

type ProjectInput<
  Keys extends string,
  LayoutKeys extends string,
  Roots extends RootDefinitions,
> = Checked<ProjectDefinition, Keys> & {
  readonly layout?: Checked<Layout, LayoutKeys> & {
    readonly ownership?: Roots & (Roots extends Ownership ? unknown : never);
  };
};

interface Context {
  readonly root: string;
  readonly signal?: AbortSignal;
}

/** A local project that can inspect a checkout without reading the checkout's configuration as code. */
export interface Project extends Inspectable {
  readonly [gitFixture]: boolean;
  readonly inspect: (options?: Scan) => Report;
  /** Explain the whole inventory and propose a baseline. No files are written. */
  readonly discover: (options?: Omit<Scan, "scope">) => ReturnType<typeof discoverProject>;
}

function sourceChecks(coding: Coding = {}) {
  assertRecord(coding, "coding");
  const { kebabCasePaths, ...rest } = coding;

  for (const key of Object.keys(rest)) {
    if (!["noLintDisable", "maxParameters", "reviewInterface", "explicitMembers"].includes(key)) {
      throw new Error(`Unknown coding option "${key}".`);
    }
  }

  return kebabCasePaths === undefined ? rest : { ...rest, kebabCase: kebabCasePaths };
}

function registeredRules(groups: readonly RuleSet[], binding: Binding | undefined) {
  const checks = compileRules(groups);

  if (binding && !groups.some((group) => group[binding.id] === binding.rule)) {
    throw new Error(
      `Rule "${binding.id}" is not registered from the supplied group. Import the same group in project.ts or test the full project with testProject.`,
    );
  }

  return checks;
}

function prepareProject(project: ProjectDefinition) {
  assertRecord(project, "project");

  if ("files" in project && "inventory" in project) {
    throw new Error("A Git inventory supplies files. Remove the explicit files list.");
  }

  const { files, inventory, layout, coding, rules = [], ...options } = project;

  for (const key of Object.keys(options)) {
    const replacement = migrated.get(key);
    if (replacement) {
      throw new Error(`Move "${key}" into layout. Use ${replacement}. See examples/layout.ts.`);
    }

    if (key !== "conventions" && key !== "publicTypeAliases" && key !== "allowWiring") {
      throw new Error(`Unknown project option "${key}".`);
    }
  }

  if (options.conventions) {
    assertRecord(options.conventions, "conventions");
  }

  if (typeof rules === "function" && !isSynchronous(rules)) {
    throw new Error("Provide a synchronous rule factory.");
  }

  const git = inventory === undefined ? undefined : parseDefinition(InventorySchema, inventory);
  const { conventions, bind } = prepareLayout(layout);
  const checks = sourceChecks(coding);

  function inspect(context: Context & Pick<Scan, "scope">, { binding, evidence, edit }: Request) {
    const fixed = typeof rules === "function" ? {} : registeredRules(rules, binding);
    const sources = git
      ? listGitFiles({
          root: context.root,
          ...(context.signal && { signal: context.signal }),
          ...(git.exclude && { exclude: git.exclude }),
        })
      : files;

    function configure(canonical: readonly string[]) {
      const implementations = implementationFiles(canonical);
      const ownership = bind?.(implementations);
      const selectors: RuleContext = {
        inLayer(names) {
          if (!ownership) {
            throw new Error("Declare ownership layers in layout.ownership before using inLayer.");
          }

          return ownership.inLayer(names);
        },
        markedOwners: (markers) => markedOwners(implementations, markers),
      };

      return {
        ...(ownership && { owner: ownership.owner }),
        ...(typeof rules === "function" && { rules: registeredRules(rules(selectors), binding) }),
      };
    }

    return inspectConfigured({
      options: {
        ...context,
        ...(sources !== undefined && { files: sources }),
        extends: [{ ...conventions, ...options, rules: { ...checks, ...fixed } }],
      },
      configure: bind || typeof rules === "function" ? configure : undefined,
      evidence,
      edit,
    });
  }

  return { inspect, git: git !== undefined };
}

/**
 * Set conventions and ordered rule groups. A synchronous factory runs once per scan, before scoping.
 * @example export default defineProject({ rules: [orders] })
 */
export function defineProject<
  Keys extends string = never,
  LayoutKeys extends string = never,
  const Roots extends RootDefinitions = RootDefinitions,
>(
  definition:
    | ProjectInput<Keys, LayoutKeys, Roots>
    | ((context: Context) => ProjectInput<Keys, LayoutKeys, Roots>),
): Project {
  if (typeof definition === "function" && !isSynchronous(definition)) {
    throw new Error("Provide a synchronous project factory.");
  }

  const prepared =
    typeof definition === "function"
      ? (context: Context) => prepareProject(definition(context))
      : prepareProject(definition);
  const project: Project = {
    [gitFixture]: typeof prepared !== "function" && prepared.git,
    inspect(options = {}) {
      if (this !== undefined && this !== project) {
        throw new Error(
          "Use the original project. Combine rule groups before calling defineProject.",
        );
      }

      return project[inspectBoundRule](options, {});
    },
    discover(options = {}) {
      if (this !== undefined && this !== project) {
        throw new Error(
          "Use the original project. Combine rule groups before calling defineProject.",
        );
      }

      return discoverProject(project, options);
    },
    [inspectBoundRule](options, request) {
      if (this !== project) {
        throw new Error(
          "Use the original project. Combine rule groups before calling defineProject.",
        );
      }

      const { root: directory, scope, signal } = readScan(options);
      const root = resolve(directory ?? process.cwd());
      const context = Object.freeze({ root, ...(signal ? { signal } : {}) });
      const policy = typeof prepared === "function" ? prepared(context) : prepared;

      return policy.inspect({ ...context, ...(scope !== undefined && { scope }) }, request);
    },
  };

  Object.defineProperty(project, inspectBoundRule, { enumerable: false });
  Object.defineProperty(project, gitFixture, { enumerable: false });

  return Object.freeze(project);
}

/** Run a project or a native preset. Only a definition created here may provide the file inventory. */
export function inspectArchitecture(project: Project | Architecture, options: Scan): Report {
  return inspectPolicy({ project, options });
}

/** Inspect the whole project with one policy. Use project.discover() on a local definition. */
export function discoverProject(
  project: Project | Architecture,
  options: Omit<Scan, "scope">,
): Discovery & Required<Pick<Discovery, "coding" | "decisions">> {
  return inspectInventory({ project, options, mode: "discover" });
}
