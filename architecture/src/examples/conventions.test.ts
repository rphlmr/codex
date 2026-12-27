import { testProject } from "../definitions/testing.public.ts";
import project from "./conventions.ts";

const palette = { "src/paint/palette.ts": "export function mix() {} export function reset() {}" };
const preview = "src/paint/preview.ts";
const brush = "src/paint/brush.public.ts";

testProject(project, {
  name: "the tools publish mix and only the preview loads a generated theme",
  valid: [
    {
      ...palette,
      [brush]: 'export { mix } from "./palette.js";',
      "src/paint/pen.public.ts":
        'import { mix, reset } from "./palette.js"; reset(); export { mix };',
      [preview]: 'import("./palette.js");',
    },
  ],
  review: [
    {
      files: { [preview]: "export const preview = (theme: string) => import(theme);" },
      at: [{ file: preview, line: 1, code: "dynamic_import" }],
    },
  ],
  invalid: [
    {
      files: { ...palette, [brush]: 'export { mix, reset } from "./palette.js";' },
      at: [{ file: brush, line: 1, code: "public_forward" }],
    },
    {
      files: { ...palette, "src/shop/buy.ts": 'import "../paint/palette.js";' },
      at: [{ file: "src/shop/buy.ts", line: 1, code: "private_import" }],
    },
    {
      files: { [preview]: "import(first);\nimport(second);" },
      at: [
        { file: preview, line: 1, code: "dynamic_import" },
        { file: preview, line: 2, code: "dynamic_import" },
      ],
    },
  ],
});
