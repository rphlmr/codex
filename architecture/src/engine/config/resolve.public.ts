import { posix } from "node:path";

import type { Conventions, ModuleConventions } from "../model/contract.ts";
import type { Policy, Rules } from "../rules/contract.ts";
import type { Architecture, RuleOverride } from "./contract.ts";
import { parseLayer, parseOptions } from "./schema.ts";

/** Postorder gives shared presets their original priority, even when two children extend the same base. */
function orderedLayers(config: unknown, name: string) {
  const layers: Omit<ReturnType<typeof parseLayer>, "extends">[] = [];
  const active = new Map<unknown, string>();
  const applied = new Set<unknown>();

  function visit(input: unknown, path: string) {
    if (applied.has(input)) {
      return;
    }

    const ancestor = active.get(input);

    if (ancestor) {
      throw new Error(`Circular config at ${path}. Remove the reference to ${ancestor}.`);
    }

    const { extends: parents, ...layer } = parseLayer(input, path);
    active.set(input, path);

    for (const [index, preset] of (parents ?? []).entries()) {
      visit(preset, `${path}.extends[${index}]`);
    }

    active.delete(input);
    applied.add(input);
    layers.push(layer);
  }

  visit(config, name);

  return layers;
}

/** Later restrictions explain a match first, while all inherited checks still apply. */
function mergeRules(base: Rules | undefined, local: Rules): Rules {
  if (!base) {
    return local;
  }

  return {
    ...base,
    ...local,
    imports: [...(local.imports ?? []), ...(base.imports ?? [])],
    globals: [...(local.globals ?? []), ...(base.globals ?? [])],
    privateEntries: [...(local.privateEntries ?? []), ...(base.privateEntries ?? [])],
    explicitMembers: [
      ...new Set([...(base.explicitMembers ?? []), ...(local.explicitMembers ?? [])]),
    ],
    registries: [...(base.registries ?? []), ...(local.registries ?? [])],
  };
}

function createRuleLookup(base: Rules | undefined, overrides: readonly RuleOverride[]) {
  const byFile = new Map<string, Rules | undefined>();

  return function rulesFor(file: string) {
    if (!overrides.length) {
      return base;
    }

    if (byFile.has(file)) {
      return byFile.get(file);
    }

    const matches = (pattern: string) => posix.matchesGlob(file, pattern);
    let rules = base;

    for (const override of overrides) {
      if (override.files.some(matches) && !override.excludeFiles?.some(matches)) {
        rules = mergeRules(rules, override.rules);
      }
    }

    byFile.set(file, rules);

    return rules;
  };
}

/** Resolve imported policies before reading the project. Each inspection owns its file lookup. */
function resolveConfig(layers: ReturnType<typeof orderedLayers>): Policy {
  let conventions: Conventions = {};
  let moduleChecks: ModuleConventions = {};
  let rules: Rules | undefined;
  const overrides: RuleOverride[] = [];
  const restrictions: NonNullable<Conventions["restrict"]>[] = [];

  for (const {
    rules: local,
    overrides: scoped,
    restrict,
    conventions: checks,
    ...layout
  } of layers) {
    conventions = { ...conventions, ...layout };
    moduleChecks = { ...moduleChecks, ...checks };

    if (local) {
      rules = mergeRules(rules, local);
    }

    if (scoped) {
      overrides.push(...scoped);
    }

    if (restrict) {
      restrictions.push(restrict);
    }
  }

  return {
    ...conventions,
    moduleChecks,
    rulesFor: createRuleLookup(rules, overrides),
    registries: rules?.registries,
    restrictions,
  };
}

/** Separate one inspection's inputs from its shareable policy before any filesystem work. */
export function resolveOptions(options: unknown) {
  const { root, files, scope, signal, ...config } = parseOptions(options);
  signal?.throwIfAborted();
  const layers = orderedLayers(config, "config");

  return {
    ...(root !== undefined ? { root } : {}),
    ...(files !== undefined ? { files } : {}),
    ...(scope !== undefined ? { scope } : {}),
    ...(signal !== undefined ? { signal } : {}),
    policy: resolveConfig(layers),
    // Discovery has already used rootWorkspace. Only owners and checks can depend on the files found.
    withInventory: (additions: Pick<Architecture, "owner" | "rules">) => {
      const layer = parseLayer(additions, "inventory");
      for (const key of Object.keys(layer)) {
        if (key !== "owner" && key !== "rules") {
          throw new Error(
            `Invalid inventory option "${key}". Only owner and rules can depend on the inventory.`,
          );
        }
      }

      return resolveConfig([...layers, layer]);
    },
  };
}
