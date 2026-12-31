import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { makeChecker } from "../../test/consumer/fixture.ts";
import { makeProject } from "../../test/project/fixture.ts";
import { defineProject, inspectArchitecture } from "./project.public.ts";
import { defineRules } from "./rules.public.ts";

await describe("definition validation", async () => {
  await it("only accepts explicit projects or native policy objects, and retains the CLI failure contract", () => {
    using app = makeChecker();
    app.write("src/orders/start.ts", 'import "wire";');
    const imports = [
      'import { defineProject } from "./definitions/project.public.ts";',
      'import { defineRules } from "./definitions/rules.public.ts";',
      'import { defineWiring } from "./definitions/wiring.public.ts";',
      'import { files, imports } from "./definitions/selectors.public.ts";',
      'const reject = () => Promise.reject(new Error("Rejection escaped"));',
      'const policy = (fields) => defineProject({ rules: [defineRules("forbid-import", { "cart/no-wire": { target: "wire", message: "Use a port.", ...fields } })] });',
    ];

    for (const [source, reason] of [
      ["async () => ({})", /plain configuration object/],
      ["() => undefined", /plain configuration object/],
      ["defineProject(() => undefined)", /plain object for project/],
      [
        "defineProject(async () => { throw Error('must never run') })",
        /synchronous project factory/,
      ],
      ["defineProject(() => reject())", /plain object for project/],
      ["{...defineProject({}), rules: []}", /Combine rule groups/],
      [
        "defineProject({ coding: { maxParameters: reject(), unknown: reject() } })",
        /maxParameters/,
      ],
      ["defineProject({ rules: reject() })", /rules/],
      ["defineProject({ rules: [reject()] })", /rule group/],
      ["defineProject({ rules: [defineRules({ 'bad/name': reject() })] })", /bad\/name/],
      ["defineProject({ rules: new Map() })", /ordered list/],
      ["defineProject({ overrides: [] })", /overrides/],
      ['defineRules("forbid-typo", {})', /Unknown group kind/],
      ['policy({ kind: "keep-private" })', /cart\/no-wire.*group kind/],
      [
        'policy({ target: imports({ anyOf: [{ phase: "wrong" }] }) })',
        /phase.*runtime[\s\S]*anyOf\[0\]/,
      ],
      [
        'policy({ target: imports({ except: [{ resolution: "package" }] }) })',
        /resolution[\s\S]*except\[0\]/,
      ],
      ["policy({ target: imports({ except: [{ from: reject() }] }) })", /from/],
      ["policy({ target: imports({ except: [async () => true] }) })", /synchronous/],
      ["policy({ target: imports({ except: [reject] }) })", /cart\/no-wire.*target.*boolean/],
      ['policy({ target: imports({ anyOf: [() => "true"] }) })', /cart\/no-wire.*target.*boolean/],
      ["policy({ from: files({ except: [reject] }) })", /cart\/no-wire.*from.*boolean/],
      ["policy({ target: imports({ from: () => 1 }) })", /cart\/no-wire.*target.*boolean/],
      [
        "defineProject({ allowWiring: defineWiring([{from: reject(), to: 'src/orders/start.ts'}]) })",
        /from/,
      ],
      [
        "defineProject({ allowWiring: defineWiring([{to:'src/app.ts',resolution:'source'}]) })",
        /from/,
      ],
      ["{ allowWiring: [{from: reject(), to: 'src/orders/start.ts'}] }", /allowWiring/],
      [
        "defineProject({ rules: [{x:{kind:'forbid-import', from: files({except: [{under: reject()}]}), target:'x',message:'Fix'}}] })",
        /except/,
      ],
      [
        "defineProject({ rules: [{ 'cart/wire': { kind:'forbid-import', target: reject, message:'Inject the wire.' } }] })",
        /cart\/wire.*target.*callback/,
      ],
      [
        "defineProject({ rules: [{ 'cart/wire': { kind:'forbid-import', target:'wire', member:['send'], message:'Use a port.' } }] })",
        /cart\/wire.*member.*Unknown/,
      ],
    ] as const) {
      app.configure([...imports, `export default ${source};`].join("\n"));

      const result = app.check(["--json"], 2);

      assert.equal(result.stdout, "");
      assert.match(result.stderr, reason, source);
      assert.doesNotMatch(result.stderr, /Rejection escaped|must never run/);
    }
  });

  await it("rejects empty or malformed selectors without granting silent exceptions", () => {
    using app = makeChecker();
    app.write("src/app.ts", 'import "wire";');
    app.configure(
      [
        'import { imports } from "./definitions/selectors.public.ts";',
        "const invalid = [{}, { anyOf: [] }, { except: [{}] }, { packages: [] }, { targetPath: {} },",
        '  { targetPath: { only: [] } }, { targetPath: { under: "../private" } }, { packages: ["pkg/*"] },',
        '  { anyOf: [{ anyOf: [{ phase: "type" }] }] }, { specifierUnder: "pkg/" }, { package: "pkg" },',
        '  { from: undefined }, { builtin: false }, { relativeUnder: "." }, { specifier: "" }];',
        "for (const options of invalid) {",
        "  try { imports(options); } catch { continue; }",
        '  throw new Error("Accepted invalid options " + JSON.stringify(options));',
        "}",
        "export default {};",
      ].join("\n"),
    );

    assert.equal(JSON.parse(app.check(["--json"]).stdout).imports, 1);
  });

  await it("keeps the command and programmatic entry points on the same scan contract", () => {
    using app = makeProject({ "src/main.ts": "" });
    const project = defineProject({});
    const limited = { root: app.root, files: ["src/main.ts"] };
    const copied = { ...project, rules: [] };

    assert.throws(() => inspectArchitecture({}, limited), /files/);
    assert.throws(() => project.inspect(limited), /files/);
    assert.throws(() => inspectArchitecture(copied, { root: app.root }), /Combine rule groups/);
    assert.throws(() => copied.inspect({ root: app.root }), /Combine rule groups/);
    assert.equal(project.inspect({ root: app.root }).selected.length, 1);
  });

  await it("names errors thrown by a rule callback while retaining the original exception", () => {
    using app = makeProject({ "src/cart/item.ts": 'import "inventory";' });
    const reason = new Error("Cannot determine the catalog.");
    const rules = defineRules({
      "cart/no-import": {
        kind: "forbid-import",
        target() {
          throw reason;
        },
        message: "Use a catalog.",
      },
    });

    assert.throws(
      () => defineProject({ rules: [rules] }).inspect({ root: app.root }),
      (error) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /cart\/no-import.*target.*catalog/);
        assert.equal(error.cause, reason);

        return true;
      },
    );
  });
});
