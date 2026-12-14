import { config } from "@remotion/eslint-config-flat";

export default [
  ...config,
  {
    // The CLI constructs timeline data outside React. Only compositions animate it.
    files: ["src/production/**/*.ts"],
    rules: { "@remotion/non-pure-animation": "off" },
  },
];
