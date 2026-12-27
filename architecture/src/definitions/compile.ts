import type {
  GlobalRule,
  ImportRule,
  PrivateEntryRule,
  RegistryRule,
} from "../engine/rules/contract.ts";
import type { Rule, RuleSet } from "./rules.public.ts";
import { handleInvalidPromise } from "../engine/config/validation.public.ts";
import { assertRecord } from "./contract.ts";

function identify<Definition extends Rule>(ruleId: string, definition: Definition) {
  const { kind: _kind, ...rule } = definition;

  return { ...rule, ruleId };
}

/** The engine owns field validation. Keep one reason per forbidden import, in caller order. */
export function compileRules(groups: readonly RuleSet[]) {
  const seen = new Set<string>();
  const imports: ImportRule[] = [];
  const globals: GlobalRule[] = [];
  const privateEntries: PrivateEntryRule[] = [];
  const registries: RegistryRule[] = [];

  if (!Array.isArray(groups)) {
    handleInvalidPromise(groups);
    throw new Error("Provide an ordered list of rule groups in rules.");
  }

  for (const group of groups) {
    assertRecord(group, "rule group");

    for (const [id, rule] of Object.entries<Rule>(group)) {
      if (!/^[a-z][a-z0-9-]*(?:\/[a-z][a-z0-9-]*)*$/.test(id)) {
        throw new Error(`Invalid rule id "${id}". Use a name such as "orders/no-storage".`);
      }

      if (seen.has(id)) {
        throw new Error(`Duplicate rule "${id}". Keep one definition per id.`);
      }

      seen.add(id);
      assertRecord(rule, `rules["${id}"]`);

      if ("ruleId" in rule) {
        throw new Error(`Use the key "${id}" as the rule id. Remove the ruleId field.`);
      }

      if (!rule.message) {
        throw new Error(`Explain how to fix "${id}" in its message.`);
      }

      switch (rule.kind) {
        case "forbid-import":
          imports.push(identify(id, rule));
          break;
        case "forbid-global":
          globals.push(identify(id, rule));
          break;
        case "keep-private":
          privateEntries.push(identify(id, rule));
          break;
        case "require-registration":
          registries.push(identify(id, rule));
          break;
        default:
          throw new Error(`Unknown kind for "${id}".`);
      }
    }
  }

  return { imports, globals, privateEntries, registries };
}
