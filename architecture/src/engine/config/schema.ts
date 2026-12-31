import { z } from "zod";

import type { ImportContext } from "../model/contract.ts";
import { dynamicImportKinds, publicTypeAliasPolicies } from "../model/contract.ts";
import { isSource } from "../ownership/contract.ts";
import {
  handleInvalidFields,
  handleInvalidPromise,
  isRecord,
  isSynchronous,
  readField,
} from "./validation.public.ts";

const PlainObjectSchema = z.custom<Record<string, unknown>>(
  isRecord,
  "Expected a plain configuration object.",
);

const OptionsSchema = PlainObjectSchema.pipe(
  z.looseObject({
    root: z.string().min(1).exactOptional(),
    files: z.array(z.string().min(1)).exactOptional(),
    scope: z.array(z.string()).exactOptional(),
    signal: z.instanceof(AbortSignal).exactOptional(),
  }),
);

const TextSchema = z
  .string()
  .min(1)
  .refine((value) => value === value.trim(), "Remove leading or trailing whitespace.");
const NamesSchema = z.array(TextSchema).min(1);
const RelativePathSchema = TextSchema.refine(
  (path) =>
    !/^(?:[A-Za-z]:|[!#])|[\\\0\r\n]/.test(path) &&
    path.split("/").every((part) => part && part !== "." && part !== ".."),
  "Use a project-relative path with forward slashes. Use excludeFiles for exclusions.",
);
const DirectorySchema = TextSchema.refine(
  (path) =>
    RelativePathSchema.safeParse(
      path
        .replaceAll("\\", "/")
        .replace(/^(\.\/)+/, "")
        .replace(/\/+$/, ""),
    ).success && !/[*?]/.test(path),
  "Use a project-relative directory without wildcards.",
);
const DirectoriesSchema = z.union([
  z.array(DirectorySchema),
  z.strictObject({ only: z.array(DirectorySchema) }),
]);
const SourceFileSchema = RelativePathSchema.refine(
  (path) => !/[*?]/.test(path) && isSource(path),
  "Use the exact resolved source file, including its extension.",
);
const WiringPairsSchema = z.array(z.strictObject({ from: SourceFileSchema, to: SourceFileSchema }));

const CallbackSchema = z.custom<(...args: unknown[]) => unknown>(
  isSynchronous,
  "Expected a synchronous function.",
);

function callback<Output>(name: string, schema: z.ZodType<Output>) {
  return CallbackSchema.transform((fn) => (...args: unknown[]) => {
    const value = fn(...args);
    const result = schema.safeParse(value);

    if (!result.success) {
      handleInvalidPromise(value);
      throw new Error(
        `Invalid return value for callback '${name}'. ${z.prettifyError(result.error)}`,
        {
          cause: result.error,
        },
      );
    }

    return result.data;
  });
}

const WiringSchema = z
  .union([WiringPairsSchema, callback("allowWiring", z.boolean())], {
    error: "Use an array of exact { from, to } source paths or a synchronous predicate.",
  })
  .transform((permission) => {
    if (typeof permission === "function") {
      return permission;
    }

    return ({ from, to }: ImportContext) =>
      to !== null && permission.some((pair) => pair.from === from.file && pair.to === to.file);
  });

const FromSchema = callback("from", z.boolean());
const ReexportSchema = z.strictObject({
  entry: z.union([SourceFileSchema, callback("conventions.allowReexports.entry", z.boolean())], {
    error: "Use an exact entry file or a synchronous file selector.",
  }),
  from: SourceFileSchema,
  members: z
    .array(
      TextSchema.refine(
        (name) => name !== "*" && name !== "default",
        "List only named exports. Wildcards and default exports cannot be granted.",
      ),
    )
    .min(1),
});
const DynamicReviewsSchema = z
  .array(
    z.strictObject({
      file: SourceFileSchema,
      kind: z.enum(dynamicImportKinds),
      reason: TextSchema,
    }),
  )
  .superRefine((reviews, context) => {
    const seen = new Set<string>();
    for (const [index, { file, kind }] of reviews.entries()) {
      const key = `${kind}:${file}`;
      if (seen.has(key)) {
        context.addIssue({
          code: "custom",
          path: [index],
          message: `Declare only one review for ${kind}() in ${file}.`,
        });
      }

      seen.add(key);
    }
  });
const ModuleConventionsSchema = z.strictObject({
  publicTypeAliases: z.enum(publicTypeAliasPolicies).exactOptional(),
  allowReexports: z.array(ReexportSchema).exactOptional(),
  reviewDynamicImports: DynamicReviewsSchema.exactOptional(),
});

const ImportMatchSchema = z.strictObject({
  ruleId: TextSchema.exactOptional(),
  from: FromSchema.exactOptional(),
  target: z.union([TextSchema, callback("target", z.boolean())], {
    error: "Use a module name, a project path or a synchronous predicate.",
  }),
  members: NamesSchema.exactOptional(),
});
const MessageSchema = z.union([TextSchema, callback("message", TextSchema)], {
  error: "Use a message or a synchronous function that returns one.",
});

// Wrap the validated callbacks once, so a failed scan points back to the exact definition.
function identifyCallbacks<Rule extends { ruleId?: string }>(rule: Rule): Rule {
  const { ruleId } = rule;

  if (!ruleId) {
    return rule;
  }

  const identified = { ...rule };

  for (const [field, check] of Object.entries<unknown>(rule)) {
    if (!isSynchronous(check)) {
      continue;
    }

    Object.defineProperty(identified, field, {
      value: (...args: unknown[]) => {
        try {
          return check(...args);
        } catch (cause) {
          const reason = cause instanceof Error ? cause.message : String(cause);
          throw new Error(`Rule "${ruleId}" failed in ${field}. ${reason}`, { cause });
        }
      },
    });
  }

  return identified;
}

const FileRulesSchema = z.strictObject({
  kebabCase: z
    .union([z.boolean(), z.literal("strict"), callback("kebabCase", z.boolean())], {
      error: 'Use a boolean, "strict" or a synchronous source predicate.',
    })
    .exactOptional(),
  noLintDisable: z.boolean().exactOptional(),
  maxParameters: z
    .union([z.literal(false), z.int().nonnegative()], {
      error: "Use a non-negative integer or false.",
    })
    .exactOptional(),
  reviewInterface: callback("reviewInterface", z.boolean()).exactOptional(),
  explicitMembers: NamesSchema.exactOptional(),
  privateEntries: z
    .array(
      z
        .strictObject({
          ruleId: TextSchema.exactOptional(),
          from: FromSchema,
          message: TextSchema,
        })
        .transform(identifyCallbacks),
    )
    .exactOptional(),
  globals: z
    .array(
      z
        .strictObject({
          ruleId: TextSchema.exactOptional(),
          from: FromSchema.exactOptional(),
          names: z.union([NamesSchema, callback("names", z.boolean())], {
            error: "Use a nonempty array of names or a synchronous predicate.",
          }),
          message: MessageSchema.exactOptional(),
        })
        .transform(identifyCallbacks),
    )
    .exactOptional(),
  imports: z
    .array(
      ImportMatchSchema.extend({
        phase: z.enum(["runtime", "type"]).exactOptional(),
        message: MessageSchema,
      }).transform(identifyCallbacks),
    )
    .exactOptional(),
});
const RulesSchema = FileRulesSchema.extend({
  registries: z
    .array(
      ImportMatchSchema.extend({
        registry: SourceFileSchema,
        when: z.literal("registry-exists").exactOptional(),
        message: TextSchema.exactOptional(),
      }).transform(identifyCallbacks),
    )
    .exactOptional(),
});
const OverrideSchema = z.strictObject({
  files: z.array(RelativePathSchema).min(1),
  excludeFiles: z.array(RelativePathSchema).exactOptional(),
  rules: PlainObjectSchema.pipe(FileRulesSchema),
});

// Validate one layer at a time so object identity and circular imports survive until traversal.
const LayerSchema = PlainObjectSchema.pipe(
  z.strictObject({
    extends: z.array(z.unknown()).exactOptional(),
    rootWorkspace: z.enum(["package", "container"]).exactOptional(),
    featuresIn: DirectoriesSchema.exactOptional(),
    isPublicFile: callback("isPublicFile", z.boolean()).exactOptional(),
    conventions: PlainObjectSchema.pipe(ModuleConventionsSchema).exactOptional(),
    publicTypeAliases: z.enum(publicTypeAliasPolicies).exactOptional(),
    owner: callback("owner", z.string().nullable()).exactOptional(),
    wireServicesIn: DirectoriesSchema.exactOptional(),
    isTool: callback("isTool", z.boolean()).exactOptional(),
    allowWiring: WiringSchema.exactOptional(),
    restrict: callback("restrict", TextSchema.nullable()).exactOptional(),
    rules: PlainObjectSchema.pipe(RulesSchema).exactOptional(),
    overrides: z.array(OverrideSchema).exactOptional(),
  }),
);

/** Only the caller supplies the project inventory and reporting scope. */
export function parseOptions(input: unknown) {
  const result = OptionsSchema.safeParse(input);

  if (!result.success) {
    handleInvalidFields(input, result.error);
    throw new Error(`Invalid project options. ${z.prettifyError(result.error)}`, {
      cause: result.error,
    });
  }

  return result.data;
}

/** Validate a single policy, including fields a more specific policy might replace. */
export function parseLayer(input: unknown, path: string) {
  const result = LayerSchema.safeParse(input);

  if (!result.success) {
    handleInvalidFields(input, result.error);
    const messages = result.error.issues.map((issue) => {
      const label = issue.path.includes("rules") ? "rules" : "config";
      const field = z.core.toDotPath(issue.path);
      const [group, collection, index] = issue.path;
      const id =
        group === "rules" && typeof collection === "string" && typeof index === "number"
          ? readField(input, [group, collection, index, "ruleId"])
          : undefined;
      const location =
        typeof id === "string"
          ? `${path}.rules["${id}"]${issue.path.length > 3 ? `.${z.core.toDotPath(issue.path.slice(3))}` : ""}`
          : field
            ? `${path}.${field}`
            : path;

      if (issue.code === "unrecognized_keys") {
        return issue.keys
          .map((key) => `Invalid ${label} at ${location}.${key}. Unknown option.`)
          .join("\n");
      }

      return `Invalid ${label} at ${location}. ${issue.message}`;
    });

    throw new Error(messages.join("\n"), { cause: result.error });
  }

  const { publicTypeAliases, ...layer } = result.data;
  if (publicTypeAliases !== undefined && layer.conventions !== undefined) {
    throw new Error(`Move ${path}.publicTypeAliases into ${path}.conventions.publicTypeAliases.`);
  }

  return publicTypeAliases === undefined ? layer : { ...layer, conventions: { publicTypeAliases } };
}
