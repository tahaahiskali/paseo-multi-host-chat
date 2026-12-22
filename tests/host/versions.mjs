import { execFileSync } from "node:child_process";

const check = ["node", "--experimental-strip-types", "tests/host/check.mjs"];
const run = (command, args, env = process.env) =>
  execFileSync(command, args, { env, stdio: "inherit" });

if (process.env.GITHUB_ACTIONS === "true" || process.argv.includes("--matrix")) {
  for (const version of ["0.20.3", "0.21.1", "0.22.3"]) {
    console.log("Testing Paseo CLI", version);
    run("npm", ["exec", "--yes", "--package=@getpaseo/cli@" + version, "--", ...check], {
      ...process.env,
      EXPECTED_PASEO_VERSION: version,
    });
  }
} else {
  run(process.execPath, check.slice(1));
}
