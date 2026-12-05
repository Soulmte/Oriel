/** Which shell "open terminal here" starts. */
export type TerminalShell = "powershell5" | "powershell7" | "cmd" | "cmd-admin";

const PWSH_KEY = "oriel:pref-powershell-version";

/** Major version chosen in Settings → 系统 → 终端: 5 (built in) or 7. */
export function readPowershellVersion(): "5" | "7" {
  try {
    return localStorage.getItem(PWSH_KEY) === "7" ? "7" : "5";
  } catch {
    return "5";
  }
}

export function writePowershellVersion(version: "5" | "7") {
  try {
    localStorage.setItem(PWSH_KEY, version);
  } catch {
    // Preferences are best effort.
  }
}

/** The PowerShell command the "PowerShell" entry should launch. */
export function powershellShell(): TerminalShell {
  return readPowershellVersion() === "7" ? "powershell7" : "powershell5";
}
