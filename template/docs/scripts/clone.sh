#!/bin/sh
# Copies a folder as cheaply as the file system allows: on the Mac an APFS clone
# (`cp -cR`), on Linux `cp -R --reflink=auto` (clone on btrfs/xfs, otherwise a normal copy).
# One place for both machines, so that briefs do not have to ask about the operating system.
# Typical use: put node_modules from the main folder into a fresh worktree,
# instead of installing again in the tree.
#
# Usage: docs/scripts/clone.sh <source> <target>
#   e.g. docs/scripts/clone.sh "$PROJECT/<source-dir>/node_modules" "<tree>/<source-dir>/node_modules"
#
# ADJUST: nothing needed; <source-dir> is the code subfolder of the project (default in the hooks: app).
if [ "$#" -ne 2 ]; then
  echo "Usage: clone.sh <source> <target>" >&2
  exit 2
fi
# Never copy a whole project folder.
# Reason: a run cloned the whole main folder including .env and several GB into a worktree.
if [ -e "$1/.git" ]; then
  echo "clone.sh: $1 is a git folder — what is meant is e.g. <tree>/<source-dir>/node_modules" >&2
  exit 2
fi
case "$(uname -s)" in
  Darwin) exec cp -cR "$1" "$2" ;;
  *) exec cp -R --reflink=auto "$1" "$2" ;;
esac
