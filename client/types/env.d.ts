/**
 * `process.env.X` is replaced at build time by babel-plugin-inline-dotenv
 * (see lib/env.ts). React Native has no Node typings, so declare just the
 * shape we read.
 */
declare const process: {
  env: Record<string, string | undefined>;
};
