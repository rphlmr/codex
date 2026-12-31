# First feature

Start with the user's smallest complete journey. Identify what the caller
asks for, who decides, what changes, and how the caller sees the result.
For a small converter, a function, a CLI entry and one input/output check
may be the entire design.

1. Look for an existing example, framework owner and verification command.
   In an established repo, extend the closest working path. Keep unrelated
   migrations separate.
2. Build one working path through the real entry point. Keep the decision
   with the feature and let the host translate inputs and results. Add a
   port only when a dependency needs substitution or isolation.
3. For coordinated workflows use [workflow ownership](application.md).
   For multiple interfaces use [host composition](hosts.md).
4. Exercise success and the nearest meaningful refusal through the same
   entry. Assert the observed result and the effect prevented. Keep the
   proof in the project's normal check command.
5. Read the resulting feature as the next contributor. Can another caller
   reuse the decision without copying a guard or reaching into private
   code? Remove temporary workarounds that would become examples.

## New JavaScript and TypeScript projects

Use Node 24.24+ and the project's package manager. The generated Bretelles
config uses ESM. For a fresh project created with `npm init -y`, run
`npm pkg set type=module` before setup. Preserve existing module formats.
With npm, run the following once. For React, append `--react` to the same
init command.

```sh
npm install --save-dev --save-exact bretelles@0.3.0
npx --no-install bretelles init --headless
```

Start with `src/features/<name>/<operation>.public.ts` and a real caller
outside the feature. Set `under` to the actual feature roots. The starter
enables `headlessFeatures()` and `workflows()`. Keep a screen in its host
and expose the same operation to other hosts when needed. Use
`npx --no-install bretelles presets <name>` for options and examples.

Run `bretelles check --discover` and use `--explain` on the caller and entry.
Verify that each has the intended owner. Put `bretelles check` in the
normal check alongside native lint and product tests. Commit the config,
manifest and lockfile. CI must work without any global Codex files.

Prove the normal command passes with the public call. Temporarily import
a private helper from the caller, expect `private_import`, restore the
public call and rerun. In React, also try a forbidden effect. Keep discovery
outside the blocking command. In an existing project, compare the current
and proposed policies on real callers and negative fixtures before switching.
