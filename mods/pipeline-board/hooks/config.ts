// Project paths for the mods — the same file lives under hooks/config.ts in every mod that reads them (all but limit-band).
// ADJUST: set the values to your own project and copy the file into every mod
// (mods/README.md, section "Setup"). Paths are relative to the home directory ($HOME).
// The values also end up in the shell queries embedded in the mods; use only
// letters, digits, dot, hyphen, underscore and slash.

/** Main project directory (<code-dir>/<project>), relative to $HOME */
export const PROJECT_REL = 'code/project'

/** Code subdirectory inside the project (holds package.json and the check chain) */
export const APP = 'app'

/** Directory of the test slots (the same as SLOT_DIR in docs/scripts/test-slot.sh), relative to $HOME */
export const TEST_SLOT_REL = 'code/.test-slots'

/** Mailbox of the second machine (a worktree of the same repo, docs/mailbox.md), relative to $HOME */
export const MAILBOX_REL = 'code/project-post'

/** Port of the local dev server */
export const DEV_PORT = 3100

/** Value of waiting.kind in plan/tasks.json when a slice waits for the owner's decision */
export const WAITING_ON_ME = 'owner'

/** Folder name of the project (last part of PROJECT_REL); worktrees are named <folder-name>-wt-<short> */
export const PROJECT_NAME = PROJECT_REL.replace(/^.*\//, '')

/** Time zone for clock times shown by the mods (IANA name, e.g. 'America/New_York') */
// ADJUST: set to your own time zone.
export const TIME_ZONE = 'UTC'
