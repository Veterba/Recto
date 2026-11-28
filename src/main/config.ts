/**
 * Every `RECTO_*` environment variable the app reads, and nothing reads them
 * anywhere else in src. All are for development and tests; a packaged app run
 * normally sets none of them.
 *
 *   RECTO_ALLOW_REAL_VAULT=1      A dev build opens the vault it is pointed at,
 *                                 not a copy, and shares the installed app's
 *                                 state (see dev-guard.ts). The e2e test and the
 *                                 snapshot script set it: they run on a temp copy.
 *   RECTO_MODEL_DIR=<dir>         Where the EmbeddingGemma model lives. Defaults
 *                                 to `<userData>/models`; a dev build sets it to
 *                                 the installed app's folder so the model is
 *                                 downloaded once.
 *   RECTO_TOPICS_ANY_POWER=1      Run the topics backfill on battery and while
 *                                 the user is active. A test seam.
 *   RECTO_WRITE_LOG=1             Log every note write to the console, with the
 *                                 caller's stack.
 *   RECTO_BOTS_MOCK=1             Bots answer from a fixed stand-in instead of
 *                                 Ollama, and always report the model ready.
 *                                 The snapshot script sets it.
 *   RECTO_CALENDAR_FAKE=<YYYY-MM-DD>
 *                                 The calendar reads and writes an in-memory
 *                                 stand-in with a few events around that day,
 *                                 never the Mac's calendars. Tests and the
 *                                 snapshot script set it. Ignored by a packaged app.
 *   RECTO_OBSIDIAN_CONFIG=<obsidian.json>
 *                                 Obsidian's vault list is read from this file,
 *                                 not this Mac's. The snapshot script sets it, so
 *                                 a run never lists or counts the user's own
 *                                 vaults. Ignored by a packaged app.
 *   RECTO_EVAL_JOB=<job.json>     Open no window: run the bot evals described
 *                                 in the job on its (scratch) vault, write the
 *                                 results, quit. `npm run bots:eval` sets it.
 *   RECTO_ANTHROPIC_BASE, RECTO_OPENAI_BASE, RECTO_SIWC_AUTH_BASE=<url>
 *                                 A provider's address, for tests against a
 *                                 local stand-in. Ignored by a packaged app.
 *
 * Read by the tests and scripts only, not by the app:
 *
 *   RECTO_E2E=1                   Run test/e2e (`npm run test:e2e` sets it).
 *   RECTO_MODEL_DIR=<dir>         Also runs test/main/topics/topics-vault.test.ts
 *                                 against the live model.
 *   RECTO_RECORD_FIXTURE=1        Re-record that test's embedding fixture.
 */

import * as electron from 'electron'

/**
 * A provider's address from the environment - development and tests only. A
 * packaged app always talks to the provider itself: an address set in the
 * environment would be sent the person's key and every question.
 */
export const providerBase = (name: 'RECTO_ANTHROPIC_BASE' | 'RECTO_OPENAI_BASE' | 'RECTO_SIWC_AUTH_BASE'): string | undefined =>
  (electron as { app?: { isPackaged?: boolean } }).app?.isPackaged === true ? undefined : process.env[name] || undefined

export const allowRealVault = (): boolean => process.env['RECTO_ALLOW_REAL_VAULT'] === '1'

export const anyPower = process.env['RECTO_TOPICS_ANY_POWER'] === '1'

export const writeLog = process.env['RECTO_WRITE_LOG'] === '1'

export const botsMock = (): boolean => process.env['RECTO_BOTS_MOCK'] === '1'

export const evalJob = (): string | undefined => process.env['RECTO_EVAL_JOB']

/** The day the stand-in calendar is built around, when one is asked for (never in a packaged app). */
export const calendarFake = (): string | undefined =>
  (electron as { app?: { isPackaged?: boolean } }).app?.isPackaged === true ? undefined : process.env['RECTO_CALENDAR_FAKE'] || undefined

export const modelDir = (): string | undefined => process.env['RECTO_MODEL_DIR']

/**
 * Point the model folder at `dir` unless the environment already chose one.
 * Kept in the environment, not a variable, so the worker processes inherit it.
 */
export function defaultModelDir(dir: string): void {
  process.env['RECTO_MODEL_DIR'] ??= dir
}

export const obsidianConfig = (): string | undefined =>
  (electron as { app?: { isPackaged?: boolean } }).app?.isPackaged === true ? undefined : process.env['RECTO_OBSIDIAN_CONFIG'] || undefined
