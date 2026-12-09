// Builds the SSH core to WebAssembly: wasm/ssh.wasm, the matching
// wasm_exec.js of the Go distribution and wasm/build.json with the hashes of
// sources and results. Needs Go in exactly the version below; building and
// deploying the web client do not, because the results are committed.
//
//   node scripts/build.mjs            build and update wasm/
//   node scripts/build.mjs --verify   build again, compare bytes, govulncheck
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";

const GO_VERSION = "go1.27.5";
const GOVULNCHECK = "golang.org/x/vuln/cmd/govulncheck@v1.10.0";
const LDFLAGS = "-s -w -buildid=";

const root = join(import.meta.dirname, "..");
const goDir = join(root, "go");
const outDir = join(root, "wasm");
const verify = process.argv.includes("--verify");

function goBinary() {
  if (process.env.GO) return process.env.GO;
  const local = join(homedir(), ".local", "go", "bin", "go");
  return existsSync(local) ? local : "go";
}

const go = goBinary();
const env = {
  ...process.env,
  // Tools such as govulncheck call go themselves.
  PATH:
    go === "go"
      ? process.env.PATH
      : `${dirname(go)}${delimiter}${process.env.PATH ?? ""}`,
  GOOS: "js",
  GOARCH: "wasm",
  CGO_ENABLED: "0",
  GOTOOLCHAIN: "local",
  GOFLAGS: "-mod=readonly",
};

function run(args, extraEnv = env) {
  return execFileSync(go, args, {
    cwd: goDir,
    env: extraEnv,
    encoding: "utf8",
  });
}

const sha256 = (path) =>
  createHash("sha256").update(readFileSync(path)).digest("hex");

/** Files that go into the build: go.mod, go.sum and the non-test sources. */
function sourceFiles(dir = goDir) {
  return readdirSync(dir)
    .filter(
      (name) =>
        name === "go.mod" ||
        name === "go.sum" ||
        (name.endsWith(".go") && !name.endsWith("_test.go")),
    )
    .sort();
}

const version = run(["env", "GOVERSION"]).trim();
if (version !== GO_VERSION) {
  console.error(`error: needs ${GO_VERSION}, found ${version}`);
  process.exit(1);
}

const target = verify ? mkdtempSync(join(tmpdir(), "keeman-ssh-")) : outDir;
try {
  run([
    "build",
    "-trimpath",
    "-buildvcs=false",
    `-ldflags=${LDFLAGS}`,
    "-o",
    join(target, "ssh.wasm"),
    ".",
  ]);
  const goroot = run(["env", "GOROOT"]).trim();
  copyFileSync(
    join(goroot, "lib", "wasm", "wasm_exec.js"),
    join(target, "wasm_exec.js"),
  );
  for (const name of ["ssh.wasm", "wasm_exec.js"]) {
    chmodSync(join(target, name), 0o644);
  }

  const manifest = {
    go: GO_VERSION,
    build: `GOOS=js GOARCH=wasm go build -trimpath -buildvcs=false -ldflags="${LDFLAGS}"`,
    sources: Object.fromEntries(
      sourceFiles().map((name) => [name, sha256(join(goDir, name))]),
    ),
    outputs: {
      "ssh.wasm": sha256(join(target, "ssh.wasm")),
      "wasm_exec.js": sha256(join(target, "wasm_exec.js")),
    },
  };
  const text = `${JSON.stringify(manifest, null, 2)}\n`;

  if (!verify) {
    writeFileSync(join(outDir, "build.json"), text);
    console.log(`built wasm/ssh.wasm ${manifest.outputs["ssh.wasm"]}`);
  } else {
    const committed = readFileSync(join(outDir, "build.json"), "utf8");
    if (committed !== text) {
      console.error("error: wasm/build.json differs from a fresh build");
      process.exit(1);
    }
    for (const name of ["ssh.wasm", "wasm_exec.js"]) {
      if (sha256(join(outDir, name)) !== manifest.outputs[name]) {
        console.error(`error: wasm/${name} differs from a fresh build`);
        process.exit(1);
      }
    }
    run(["vet", "./..."]);
    run(["vet", "./..."], { ...env, GOOS: "", GOARCH: "" });
    run(["test", "-race", "-count=1", "./..."], {
      ...env,
      GOOS: "",
      GOARCH: "",
      CGO_ENABLED: "1",
    });
    // The tool runs natively and checks the js/wasm build.
    const native = { ...env, GOOS: "", GOARCH: "", GOBIN: target };
    run(["install", GOVULNCHECK], native);
    console.log(
      execFileSync(join(target, "govulncheck"), ["./..."], {
        cwd: goDir,
        env,
        encoding: "utf8",
      }).trim(),
    );
    console.log("verified: wasm/ matches a fresh build");
  }
} finally {
  if (verify) rmSync(target, { recursive: true, force: true });
}
