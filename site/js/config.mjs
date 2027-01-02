/** @import { RunResult } from "./types.d.ts" */
/** What the server stamps in: the release version and the recorded end-to-end runs.
 *  @type {{ version: string, results: Record<string, RunResult> }} */
export const config = { version: "dev", results: {} };
