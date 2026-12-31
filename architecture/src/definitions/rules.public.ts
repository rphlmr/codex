import { z } from "zod";

import type {
  GlobalRule,
  ImportRule,
  PrivateEntryRule,
  RegistryRule,
} from "../engine/rules/contract.ts";
import { handleInvalidPromise, parseDefinition } from "../engine/config/validation.public.ts";
import { DirectoriesSchema, assertRecord } from "./contract.ts";
import { files } from "./selectors.public.ts";

type Named<Kind extends string, Check extends { readonly message?: unknown }> = Omit<
  Check,
  "ruleId"
> & {
  readonly kind: Kind;
  readonly message: NonNullable<Check["message"]>;
};

/** Use a selector for file conventions or a synchronous predicate for a domain decision. */
export type Rule =
  | Named<"forbid-import", ImportRule>
  | Named<"forbid-global", GlobalRule>
  | Named<"keep-private", PrivateEntryRule>
  | Named<"require-registration", RegistryRule>;

/** Keys identify rules in diagnostics, tests and errors. Keep groups in declaration order. */
export type RuleSet = Readonly<Record<string, Rule>>;

type Group<Name extends string, Definition> = Readonly<Record<Name, Definition>>;
type OfKind<Kind extends Rule["kind"]> = Extract<Rule, { kind: Kind }>;

// Infer each tag independently, even while a neighboring entry is still being edited.
type Mixed<Kinds extends Readonly<Record<string, string>>> = {
  readonly [Id in keyof Kinds]: { readonly kind: Kinds[Id] } & Extract<Rule, { kind: Kinds[Id] }>;
};
// A widened union cannot guarantee that each entry supplies the fields of the runtime kind.
type Fields<Kind extends Rule["kind"]> = {
  [Tag in Rule["kind"]]: [Kind] extends [Tag]
    ? Omit<OfKind<Tag>, "kind"> & { readonly kind?: never }
    : never;
}[Rule["kind"]];

const kinds: readonly Rule["kind"][] = [
  "forbid-import",
  "forbid-global",
  "keep-private",
  "require-registration",
];

/**
 * Define a local rule group. Its keys are available to testRule and in the CLI.
 * @example defineRules({ "cart/no-fs": { kind: "forbid-import", target: "node:fs", message: "Inject storage." } })
 */
export function defineRules<const Kinds extends Readonly<Record<string, string>>>(
  rules: Mixed<Kinds>,
): Mixed<Kinds>;
/** Accept an explicitly named or already widened rule group. */
export function defineRules<const Name extends string>(rules: Group<Name, Rule>): Group<Name, Rule>;
/** Give a group one shared kind. Each entry keeps its own scope, phase and advice. */
export function defineRules<const Kind extends Rule["kind"], const Name extends string>(
  kind: Kind,
  rules: Group<Name, Fields<NoInfer<Kind>>>,
): Group<Name, OfKind<Kind>>;
export function defineRules(...args: [RuleSet] | [Rule["kind"], Group<string, object>]) {
  if (args.length === 1) {
    assertRecord(args[0], "rules");

    return args[0];
  }

  const [kind, rules] = args;

  if (!kinds.includes(kind)) {
    handleInvalidPromise(kind);
    throw new Error(`Unknown group kind. Choose one of ${kinds.join(", ")}.`);
  }

  assertRecord(rules, "rules");

  return Object.fromEntries(
    Object.entries(rules).map(([id, fields]) => {
      assertRecord(fields, `rules["${id}"]`);

      if ("kind" in fields) {
        throw new Error(
          `Rule "${id}" already has the group kind "${kind}". Remove its kind field.`,
        );
      }

      return [id, { ...fields, kind }];
    }),
  );
}

const ScopeSchema = z.strictObject({
  under: DirectoriesSchema,
  phase: z.enum(["runtime", "type"]).exactOptional(),
});

type Restriction = Omit<Fields<"forbid-import">, "from" | "phase"> & {
  readonly from?: never;
  readonly phase?: never;
  readonly except?: NonNullable<Parameters<typeof files>[0]["except"]>;
};

/** Share one directory scope and phase. Each exception belongs to its own restriction. */
export function restrictImports<const Name extends string>(
  scope: z.input<typeof ScopeSchema>,
  rules: Group<Name, Restriction>,
): Group<Name, OfKind<"forbid-import">> {
  const { under, phase } = parseDefinition(ScopeSchema, scope);
  assertRecord(rules, "rules");

  const entries = Object.entries<Restriction>(rules).map(([id, rule]) => {
    assertRecord(rule, `rules["${id}"]`);
    if ("from" in rule || "phase" in rule || "kind" in rule) {
      throw new Error(
        `Rule "${id}" inherits from, phase and kind. Use except to narrow its scope.`,
      );
    }

    const { except, ...rest } = rule;
    const from = files({ under, ...(except !== undefined ? { except } : {}) });

    return [id, { ...rest, from, ...(phase ? { phase } : {}) }] as const;
  });

  return defineRules("forbid-import", Object.fromEntries(entries));
}
