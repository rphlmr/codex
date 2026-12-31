import { defineProject } from "../definitions/project.public.ts";
import { files } from "../definitions/selectors.public.ts";

export default defineProject({
  conventions: {
    allowReexports: [
      {
        entry: files({ only: ["src/paint/pen.public.ts", "src/paint/brush.public.ts"] }),
        from: "src/paint/palette.ts",
        members: ["mix"],
      },
    ],
    reviewDynamicImports: [
      {
        file: "src/paint/preview.ts",
        kind: "import",
        reason: "Check that preview loads a theme from the current build directory.",
      },
    ],
  },
});
