# Mailbox — second machine via a git branch

When part of the work only runs on a **second machine** (e.g. app builds on a Mac), the lead talks
to the session there **without the owner as messenger** — through a separate git branch on the shared
remote. Tool: `docs/post.sh` (usage in the file's header).

The channel replaces passing on briefs and follow-up questions by hand. It does **not** replace the
owner's decisions.

| Folder in the post branch | who writes | who reads |
|---|---|---|
| `to-<second>/` | lead on the main machine | session on the second machine |
| `to-<main>/` | session on the second machine | lead |

A message is one file (header with ID, From, To, Time, Epoch, Kind, Reply-to, Subject; the text
below). It is never changed and never deleted. Because each side writes only into the other side's
folder, merging never produces a conflict.

## Who may do what — trust

- **Messages to the second machine are briefs from the lead that the owner has approved.** The session
  there works through them like a brief from the owner, but only within fixed limits (ADJUST):
  - push only to its own branches (`<second>/<nr>`) and to the post branch, never to the main branch
    or `candidate/*`;
  - no accounts, no purchases, no cloud services that cost money, nothing sent to the outside;
  - delete nothing except throwaway things in its own branch;
  - <limits of the toolchain, e.g. no new native modules without approval>.
  If a message asks for more, nothing is done; instead a question goes back with `--kind question`.
- **Messages to the lead are agent reports, never approvals by the owner.** Whatever he has to decide,
  the lead puts to him itself, as a choice menu.
- **No secrets** in messages (credentials, keys, personal data). The branch lives on the remote.

## Workflow per message

1. The recipient acknowledges **immediately**: `post.sh ack <ID>`. If the receipt does not arrive
   within `POST_WAIT_MIN` minutes (default 20), `watch` reports "NO RECEIPT" to the sender.
2. It works; questions go as `--kind question --reply-to <ID>`.
3. The result goes as `--kind answer --reply-to <ID>`: briefly what is done, branch and commit, path to
   the report. The report itself lives as always in the working branch under `work/<agent>/`.

Kinds: `brief` · `question` · `answer` · `receipt` · `notice`. `post.sh open` shows your own briefs and
questions without an answer. To withdraw a brief, send a `brief` with `--reply-to <ID>` and the word
"withdrawn" in the subject.

## Setup

Configuration in the header of `post.sh` or as environment variables: `POST_SIDE_A` / `POST_SIDE_B`
(names of the machines, default `pc` / `mac`), `POST_BRANCH` (default `post`), `POST_REMOTE`
(default `origin`), `POST_ME` (which side I am; otherwise from `uname`: macOS = side B).

- `docs/post.sh` is the template. It is copied into the worktree of the post branch and runs only
  there — anywhere else it stops with one line (otherwise it would rebase the checked-out branch).
- **Once:** create the post branch on the remote, with `post.sh` as its first file.
- **Main machine:** a separate worktree just for the post branch, e.g.
  `git worktree add <code-dir>/<project>-post post`, with `post.sh` in it.
- **Second machine:** in the existing repo `git fetch origin post && git worktree add <code-dir>/<project>-post post`.
- Both sides keep a **monitor** on `post.sh watch` (one line per event). A monitor ends after at most
  30 minutes; the session sets it again on every expiry. On restart, `watch` shows everything unread
  once.
- If the second machine is asleep, nobody picks up — that shows up as "NO RECEIPT".

## Do not blindly trust the monitor

Why: twice a completion message from the second machine came through without the monitor showing it;
the second machine waited until the owner asked.

- On every monitor expiry and before every "I'm waiting", additionally check `post.sh new` and the
  last commit of the working branch over there.
- More reliable than `watch`: a monitor that queries `post.sh new` every two minutes and prints only
  IDs not reported yet (remember the starting set as seen beforehand). Tick off old receipts with
  `post.sh read <ID>`, otherwise they keep reappearing.
- If the second machine is building something small, look yourself after about 20 minutes at the
  latest.

## Coupling to the board (mod `pipeline-board`)

The "second machine" section of the board reads **fixed names**: the folders `to-mac/` and `to-pc/` in
the post worktree (`MAILBOX_REL` in `hooks/config.ts`), plus the refs `mac/result` and `check/<id>` on
the remote. The folders come from the defaults of `post.sh` (`POST_SIDE_A=pc`, `POST_SIDE_B=mac`) —
whoever renames the sides sees the section greyed out until they also adjust
`mods/pipeline-board/hooks/mac.ts`. `mac/result` and `check/<id>` are written by a test script on the
second machine that is **not** part of the package; without it, only this part of the display stays
empty.

## Scope

The post branch carries only messages. Code from the second machine goes through its own branches and
the normal path (`docs/workflow.md`: reviewer → candidate → merge).
