import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts", "src/cli.ts"],
  format: "esm",
  platform: "node",
  target: "node22",
  fixedExtension: false,
  dts: true,
  deps: {
    neverBundle: ["@run-slicer/vf", "adm-zip", "commander", "tree-sitter", "tree-sitter-java"],
  },
});
