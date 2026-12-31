import { defineProject } from "./definitions/project.public.ts";

// Start with DECISIONS.md. Run --discover and test the choices you make here.
export default defineProject({
  // The starter treats folders under src/ as features. contract.ts and *.public.ts are public.
  // For your own conventions, copy the layout from examples/layout.ts and test it with testLayout.
  // To keep all starter conventions and add one more feature directory, use
  // layout: { extend: { featuresIn: ["app/areas"] } },

  // Named re-exports and computed loads fail by default. See examples/conventions.ts
  // for specific permissions that keep every import boundary in force.

  // Approve each private service import from startup code individually.
  allowWiring: [
    // { from: "src/composition/main.ts", to: "src/catalog/service.ts" },
  ],

  coding: {
    // Enable kebabCasePaths to cover directories and compound filenames too.
    // kebabCasePaths: true,
    noLintDisable: true,
    maxParameters: 2,
  },

  // Add rule groups in priority order. See AUTHORING.md and examples/orders.ts.
  rules: [],
});
