const path = require("node:path")
const { runTests } = require("@vscode/test-electron")

async function main() {
  const extensionDevelopmentPath = path.resolve(__dirname, "..")
  const extensionTestsPath = path.resolve(__dirname, "suite.js")
  const workspacePath = path.resolve(__dirname, "..", "..", "..", ".scratch", "demo-workspace")
  const scratchProfile = path.resolve(__dirname, "..", "..", "..", ".scratch", "vscode-test-profile")

  try {
    await runTests({
      vscodeExecutablePath: "C:\\Program Files\\Microsoft VS Code\\Code.exe",
      extensionDevelopmentPath,
      extensionTestsPath,
      launchArgs: [workspacePath, "--disable-extensions", `--user-data-dir=${path.join(scratchProfile, "user-data")}`, `--extensions-dir=${path.join(scratchProfile, "extensions")}`]
    })
  } catch (err) {
    console.error("Failed to run tests", err)
    process.exit(1)
  }
}

main()
