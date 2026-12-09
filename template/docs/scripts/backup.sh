#!/bin/bash
# Makes two copies of the project — an archive of the folder and a mirror of the repository.
#
# WHAT THE SCRIPT DOES (please read before the first run):
#   1. writes $TARGET/<project>-YYYY-MM-DD.tar.gz   (overwrites today's state,
#      older days stay)
#      EXCLUDED: .env (credentials), <source-dir>/certificates (private key of the
#      local https), node_modules and .next (restorable)
#   2. renews $MIRROR_LOCAL as a mirror of the repository (separate .git, if there
#      is one, otherwise the .git in the project folder)
#   3. deletes archives older than 30 days
#   4. copies archive and mirror to the external SSD if it is connected:
#      macOS $SSD_MAC, Windows/WSL $SSD_WIN via robocopy.exe
# It sends nothing outside, asks nothing and does not touch the working folder.
#
# WHAT IT DOES NOT DO: both copies are on the same disk as the original.
# That protects against deleted files and a damaged .git — not against a
# disk failure, theft or fire. For that you need a second medium.
#
# Usage from the project folder:  ./docs/scripts/backup.sh
#
# Reason: a backup is mandatory before agents may delete and overwrite — outside
# of git there is otherwise no way back.

# --- Configuration --------------------------------------------------------------------------
# ADJUST: target folder, optional separate .git, code subfolder, name and paths of the SSD.
TARGET="$HOME/git/backup"                # archives (same disk as the original)
REPO_SEPARATE="$HOME/git/project.git"    # only if the .git lives separately from the working folder
MIRROR_LOCAL="$HOME/git/project-backup.git"
APP=app                                  # code subfolder (certificates/ lives there)
SSD_MAC="/Volumes/Backup"                # macOS: mount point of the external SSD
SSD_WIN='S:\Project-Backup'              # Windows/WSL: drive and folder on the SSD
WSL_DISTRO_DEFAULT=Ubuntu-24.04          # WSL only: name of the distribution, if not set
# ---------------------------------------------------------------------------------------------

set -eu
cd "$(dirname "$0")/../.."
PROJECT="$(pwd)"
NAME="$(basename "$PROJECT")"
REPO="$REPO_SEPARATE"
# No separate .git: it is in the project folder.
[ -d "$REPO" ] || REPO="$PROJECT/.git"

mkdir -p "$TARGET"

ARCHIVE="$TARGET/$NAME-$(date +%Y-%m-%d).tar.gz"

# What does NOT belong in the archive:
#   .env, .env.*   credentials. The archive later travels to the external disk —
#                  a database or API key has no business there.
#                  The template .env.example stays in, it contains no secrets.
#   <source-dir>/certificates
#                  certificate and PRIVATE KEY of the local https. Like the
#                  credentials, it does not belong on disk and SSD; `next dev --experimental-https`
#                  creates it again at any time. ADJUST: other stack, other folder.
#   node_modules   hundreds of megabytes, restorable from package-lock.json
#   .next          build output, restorable
#   .git           if in the folder; already contained in the mirror (step 2)
tar -czf "$ARCHIVE" \
  --exclude='*/.env' --exclude='*/.env.[!e]*' \
  --exclude="*/$APP/certificates" \
  --exclude='*/node_modules' --exclude='*/.next' \
  --exclude="$NAME/.git" \
  -C "$(dirname "$PROJECT")" "$NAME"

if tar -tzf "$ARCHIVE" | grep -qE '/\.env$'; then
  echo "ABORT: the archive contains a .env. Check the exclude rule." >&2
  rm -f "$ARCHIVE"; exit 1
fi
if tar -tzf "$ARCHIVE" | grep -qE "/$APP/certificates/"; then
  echo "ABORT: the archive contains $APP/certificates. Check the exclude rule." >&2
  rm -f "$ARCHIVE"; exit 1
fi
echo "Archive: $ARCHIVE  ($(du -h "$ARCHIVE" | cut -f1), $(tar -tzf "$ARCHIVE" | wc -l | tr -d ' ') entries)"

if [ -d "$REPO" ]; then
  rm -rf -- "$MIRROR_LOCAL"
  git clone --quiet --mirror "$REPO" "$MIRROR_LOCAL"
  echo "Mirror:  $MIRROR_LOCAL  ($(git -C "$MIRROR_LOCAL" rev-list --count --all) commits)"
else
  echo "WARNING: $REPO not found — no mirror created."
fi

find "$TARGET" -name "$NAME-*.tar.gz" -mtime +30 -print -delete | sed 's/^/deleted: /'

# Second medium: the external SSD (macOS: APFS, encrypted). Only add, never delete on the
# SSD. dot_clean does no harm on APFS and stays for the case of an exFAT medium.
# Reason: after renaming the SSD the old path was skipped silently — that is why
# the script reports explicitly at the end whether the SSD was included.
SSD="$SSD_MAC"
if [ -d "$SSD" ]; then
  SZ="$SSD/Project-Backup"; mkdir -p "$SZ"
  cp "$ARCHIVE" "$SZ/"
  MIRROR="$SZ/project-$(date +%Y-%m-%d).git"
  [ -d "$MIRROR" ] || git clone --quiet --mirror "$REPO" "$MIRROR"
  git -C "$MIRROR" fetch --quiet --prune origin '+refs/*:refs/*' 2>/dev/null || true
  sync; dot_clean -m "$SZ"
  A1=$(shasum -a 256 "$ARCHIVE" | cut -d' ' -f1); A2=$(shasum -a 256 "$SZ/$(basename "$ARCHIVE")" | cut -d' ' -f1)
  N1=$(git -C "$REPO" rev-list --count --all); N2=$(git -C "$MIRROR" rev-list --count --all)
  if [ "$A1" = "$A2" ] && [ "$N1" = "$N2" ] && git -C "$MIRROR" fsck --no-progress >/dev/null 2>&1; then
    echo "SSD:     $SZ  (archive identical, $N2 commits, fsck good)"
  else
    echo "WARNING: copy on the SSD differs — archive $A1/$A2, commits $N1/$N2." >&2
  fi
elif [ -x /mnt/c/Windows/System32/Robocopy.exe ]; then
  # Windows/WSL2: USB SSD (e.g. NTFS + BitLocker To Go) as a drive.
  # robocopy instead of mounting under /mnt, because `mount -t drvfs` needs sudo with a password.
  # As on the Mac: earlier days stay. Only today's mirror is replaced (/MIR onto
  # its own folder), because the mirror above is cloned fresh every time.
  RC=/mnt/c/Windows/System32/Robocopy.exe
  PS=/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe
  SZ="$SSD_WIN"
  win() { printf '\\\\wsl.localhost\\%s%s' "${WSL_DISTRO_NAME:-$WSL_DISTRO_DEFAULT}" "$(printf '%s' "$1" | tr / '\\')"; }
  TODAY="project-$(date +%Y-%m-%d).git"
  R1=0; "$RC" "$(win "$TARGET")" "$SZ" "$(basename "$ARCHIVE")" /R:1 /W:5 /NP /NFL /NDL /NJH /NJS >/dev/null 2>&1 || R1=$?
  if [ "$R1" -ge 8 ]; then
    echo "NOTE: SSD $SZ not reachable (robocopy $R1) — plugged in and unlocked? Only the copies on this machine."
  else
    R2=0; "$RC" "$(win "$MIRROR_LOCAL")" "$SZ\\$TODAY" /MIR /R:1 /W:5 /NP /NFL /NDL /NJH /NJS >/dev/null 2>&1 || R2=$?
    A1=$(shasum -a 256 "$ARCHIVE" | cut -d' ' -f1)
    A2=$("$PS" -NoProfile -NonInteractive -Command "(Get-FileHash -Algorithm SHA256 -LiteralPath '$SZ\\$(basename "$ARCHIVE")').Hash" 2>/dev/null | tr -d '\r' | tr 'A-F' 'a-f')
    N1=$(find "$MIRROR_LOCAL" -type f | wc -l | tr -d ' ')
    N2=$("$PS" -NoProfile -NonInteractive -Command "(Get-ChildItem -Recurse -File -Force -LiteralPath '$SZ\\$TODAY').Count" 2>/dev/null | tr -d '\r')
    if [ "$R2" -lt 8 ] && [ "$A1" = "$A2" ] && [ "$N1" = "$N2" ]; then
      echo "SSD:     $SZ  (archive identical, mirror $TODAY with $N2 files)"
    else
      echo "WARNING: copy on the SSD differs — robocopy $R2, archive $A1/$A2, mirror files $N1/$N2." >&2
    fi
  fi
else
  echo "NOTE: SSD not connected — only the copies on this machine."
fi

echo
echo "Without SSD both copies are on the same disk as the original."
echo "Even with SSD: same place — only a place elsewhere helps against theft and fire."
