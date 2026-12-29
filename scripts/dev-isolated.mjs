import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { assertIsolated, loadIsolatedEnv } from "./isolated-env.mjs";

const root = process.cwd();
const result = assertIsolated(root);
if (!result.ok) {
  process.exit(1);
}

const { sources } = loadIsolatedEnv(root);
const childEnv = { ...process.env };
for (const source of sources) {
  for (const key of source.env.keys()) {
    if (!result.isolated.has(key)) childEnv[key] = "";
  }
}
for (const [key, value] of result.isolated.entries()) {
  childEnv[key] = value;
}
childEnv.EMAIL_PROVIDER = result.isolated.get("EMAIL_PROVIDER") || "mock";
childEnv.EMAIL_DISABLED = "1";
childEnv.JOBBER_GRAPHQL_MOCK =
  result.isolated.get("JOBBER_GRAPHQL_MOCK") || "1";
childEnv.NODE_ENV = "development";

const nextBin = resolve(root, "node_modules/next/dist/bin/next");
const child = spawn(process.execPath, [nextBin, "dev"], {
  cwd: root,
  env: childEnv,
  stdio: "inherit",
});
child.on("exit", (code) => process.exit(code ?? 1));
