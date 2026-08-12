const esbuild = require("esbuild")

const watch = process.argv.includes("--watch")

const extensionConfig = {
  entryPoints: ["src/extension.ts"],
  bundle: true,
  outfile: "dist/extension.js",
  platform: "node",
  format: "cjs",
  target: "node20",
  sourcemap: true,
  // vscode is only resolvable inside the real extension host at runtime.
  // better-sqlite3 ships a native .node binary — bundling breaks its own
  // path resolution, so it has to stay a real node_modules dependency.
  external: ["vscode", "better-sqlite3"]
}

const webviewConfigs = ["chat", "memory"].map((name) => ({
  entryPoints: [`webview-ui/${name}.ts`],
  bundle: true,
  outfile: `media/${name}.js`,
  platform: "browser",
  format: "iife",
  target: "es2022",
  sourcemap: true
}))

async function run() {
  const contexts = await Promise.all([extensionConfig, ...webviewConfigs].map((cfg) => esbuild.context(cfg)))
  if (watch) {
    await Promise.all(contexts.map((ctx) => ctx.watch()))
    console.log("esbuild watching...")
  } else {
    await Promise.all(contexts.map((ctx) => ctx.rebuild()))
    await Promise.all(contexts.map((ctx) => ctx.dispose()))
    console.log("esbuild build complete")
  }
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
