#!/bin/zsh
# Redirects all database connections to a throwaway database and runs the command —
# DATABASE_URL, DIRECT_DATABASE_URL, ADMIN_DATABASE_URL to `<throwaway DB>`, plus
# SHADOW_DATABASE_URL to its own shadow database `<throwaway DB>_shd`.
# The only permitted way to read the .env by machine:
# it is only loaded into the environment, no value is shown, nothing is changed.
#
# Reason: test runs of several agents ran against the same dev database, emptied it for each
# other and made results useless; and agents read the .env to get at the connection
# data. That is why every run gets its own, fresh database.
#
# ADJUST: stack. The script depends on Postgres in a Docker container, Prisma (migrate deploy,
# shadow database), a .env with DATABASE_URL & co. and the npm scripts of the project
# (`db:queue`, `db:rollback`). Role and database names are in the block
# "Configuration" below; the roles are created by the project's db-init/01-roles.sql.
#
# Name of the throwaway DB: as the first argument `--db <name>` (also `--db=<name>`)
# or as before as the environment variable `THROWAWAY_DB=<name>` before the command. Both count the same; if
# both are given, the argument wins. Without a name the script aborts (exit code 2) and never touches
# the dev database. The argument goes before `--create`, `--psql` etc.
#
# Usage from the code subfolder (<source-dir>/) of a tree (short form: THROWAWAY_DB=<name> instead of --db <name> still works):
#   ../docs/scripts/throwaway-db.sh --db project_builder_a2_01 npm run check
#   ../docs/scripts/throwaway-db.sh --db project_builder_a2_01 --show   # only print database names
#   ../docs/scripts/throwaway-db.sh --db project_builder_a2_01 --create [npm run check]
#       creates the throwaway database anew, built like the dev database: a throwaway DB
#       of the same name is dropped first; owner as there, the
#       database-wide part of db-init/01-roles.sql (read from the file, not
#       copied), then `prisma migrate deploy` and `npm run db:queue`. If a
#       command follows, it then runs against the fresh database. In addition
#       it creates the empty shadow database `…_shd` anew; re-run --create once for an older throwaway DB without
#       shadow, otherwise Prisma's `migrate diff` ends with P1003.
#   ../docs/scripts/throwaway-db.sh --db project_builder_a2_01 --create --drop-after npm run check
#       like --create with a command, but afterwards drops everything --drop drops — also
#       on exit code ≠ 0, on Ctrl-C and on SIGTERM/SIGHUP, even in the middle of creating (also
#       during a `su_psql`); the exit code of the command is kept.
#       Not on SIGKILL: the test slot reports what is left. Without --drop-after the
#       throwaway DB stays until someone calls --drop. Reason: without this switch
#       hundreds of throwaway DBs piled up.
#   ../docs/scripts/throwaway-db.sh --list-old            (also --db <name> --list-old: only this stem)
#       shows all databases `project_…` except the dev database and its shadow,
#       grouped per stem (with `_shd`, `_rbp`, `_rt_rbp`): count, size, created,
#       open connections. A dry run: deletes nothing. Dropping is done per stem
#       with --db <stem> --drop, and only what no running run needs any more.
#   Before --create and before the command the start gate waits until memory is sufficient (further
#   below); exit code 75 means: 30 min too tight, nothing created, nothing started.
#   ../docs/scripts/throwaway-db.sh --db project_builder_a2_01 --drop
#       deletes the throwaway database at the end of a run, plus its probe DB `…_rbp` from
#       the rollback probe, if left behind, its shadow database `…_shd`,
#       the role `…_rbp` of the rollback probe and the remains of killed
#       test cases `…_rt_rbp`, `…_ww_rbp`, `…_wx_rbp`; open connections are
#       closed, as with --create. The same guard rules: name project_…, never the dev database,
#       no value from the .env is shown. Never read the .env itself.
#   ../docs/scripts/throwaway-db.sh --db project_builder_a2_01 --psql [--as <role>] [psql arguments …]
#       psql against the throwaway DB, SQL via -c or stdin. Role without --as: the
#       owner of the throwaway DB (for permission counter-checks); --as only a role from ROLES_AS
#       (configuration; for behaviour probes under RLS).
#   ../docs/scripts/throwaway-db.sh --db project_builder_a2_01 --dump [pg_dump arguments …]
#       pg_dump of the throwaway DB to stdout, e.g. `--dump -s` for the schema dump.
#   Both connect inside the container via the Unix socket (`trust` there): no password and
#   no address with credentials in command, output or error message. Target and role are set by
#   the script last, they win against anything the caller passes; connection options
#   (-d, -U, -h, -p, --), files in the container (-f, -o) and `\c` are rejected anyway,
#   so that a mistake fails loudly. A guard against mistakes, not a sandbox.
#   Known gap: the check does not recognise abbreviated long options
#   — `--psql --comm='\c project'` bypasses the `\c` rejection and switches to the
#   dev database. That only happens on purpose; always use the full spelling -c/--command.
set -e

# --- Configuration --------------------------------------------------------------------------
# ADJUST: prefix of all throwaway DBs (and of the dev DB), Docker container of the database,
# roles that `--psql --as` accepts (must be created in db-init/01-roles.sql), time zone of the
# "created" column of --list-old.
DB_PREFIX=project
CONTAINER=${CONTAINER:-project-db}
ROLES_AS=(project_app project_admin project_owner)
TIME_ZONE=UTC
# ---------------------------------------------------------------------------------------------

# Name from the argument (wins) or from THROWAWAY_DB.
TARGET=${THROWAWAY_DB:-}
if [[ "$1" == "--db" ]]; then
  if [[ $# -lt 2 || -z "$2" ]]; then
    print -u2 -- "--db needs a name, e.g. --db project_builder_a2_01 — aborted"
    exit 2
  fi
  TARGET=$2
  shift 2
elif [[ "$1" == --db=* ]]; then
  TARGET=${1#--db=}
  shift
fi
# `--list-old` is the only mode that needs no name; with a name it only shows that stem.
LIST_ONLY=""
[[ "${1:-}" == "--list-old" ]] && LIST_ONLY=1
if [[ -z "$TARGET" && -z "$LIST_ONLY" ]]; then
  print -u2 "Name of the throwaway database missing — give it as the first argument, e.g. --db project_builder_a2_01 (or THROWAWAY_DB=project_builder_a2_01 before the command)"
  exit 2
fi
if [[ -n "$LIST_ONLY" && $# -ne 1 ]]; then
  print -u2 -- "--list-old takes no further command — aborted"
  exit 2
fi
if [[ -n "$TARGET" && ! "$TARGET" =~ "^${DB_PREFIX}_[a-z0-9_]+\$" ]]; then
  print -u2 "Throwaway DB name (--db or THROWAWAY_DB) must start with ${DB_PREFIX}_ and may only contain a–z, 0–9 and _: $TARGET"
  exit 2
fi
# The rollback probe creates `${TARGET}_rbp`, `--drop` drops it along. So that this never hits the
# throwaway DB of another run: no name ending in `_rbp`, and at most 59 characters, so that
# Postgres does not silently truncate `${TARGET}_rbp` to 63.
if [[ "$TARGET" == *_rbp ]]; then
  print -u2 "Throwaway DB name (--db or THROWAWAY_DB) must not end in _rbp (the suffix belongs to the probe DB): $TARGET"
  exit 2
fi
# The same for the shadow database `${TARGET}_shd`: a name ending in `_shd` would be the shadow
# of another run. `_shd` is as long as `_rbp`, the limit of 59 characters applies to both.
if [[ "$TARGET" == *_shd ]]; then
  print -u2 "Throwaway DB name (--db or THROWAWAY_DB) must not end in _shd (the suffix belongs to the shadow database): $TARGET"
  exit 2
fi
# And for `_rt`: `--drop` also clears `${TARGET}_rt_rbp` from the test case of the rollback probe
# (tests/rollback-probe.test.ts). If a run were called `<other>_rt`, its probe DB would be exactly
# this test-case remainder of the other one, and one would drop the other's.
if [[ "$TARGET" == *_rt ]]; then
  print -u2 "Throwaway DB name (--db or THROWAWAY_DB) must not end in _rt (the suffix belongs to the test case of the rollback probe): $TARGET"
  exit 2
fi
# And for `_ww`/`_wx`: `--drop` also clears `${TARGET}_ww_rbp` and `${TARGET}_wx_rbp`,
# the probe roles of the test case tests/throwaway-db.test.ts. If a run were called
# `<other>_ww`, the role of its rollback probe would be exactly this remainder of the other one. No run
# therefore creates a DB ending in `_ww`/`_wx`. Only `--drop` takes the name: that way the test case clears
# its probe roles, and it only drops names of this stem.
if [[ ( "$TARGET" == *_ww || "$TARGET" == *_wx ) && "${1:-}" != "--drop" ]]; then
  print -u2 "Throwaway DB name (--db or THROWAWAY_DB) must not end in _ww or _wx (the suffixes belong to the test case tests/throwaway-db.test.ts, only --drop takes them): $TARGET"
  exit 2
fi
if (( ${#TARGET} > 59 )); then
  print -u2 "Throwaway DB name (--db or THROWAWAY_DB) has ${#TARGET} characters, 59 are allowed (with _rbp at most 63): $TARGET"
  exit 2
fi
if [[ ! -f ./.env ]]; then
  print -u2 "No .env in the current folder — call from the code subfolder (with .env)"
  exit 2
fi

set -a; source ./.env; set +a

dbname() { print -r -- "$1" | sed -E 's#.*/([A-Za-z0-9_]+)(\?.*)?$#\1#'; }
redirect() { print -r -- "$1" | sed -E "s#/[A-Za-z0-9_]+(\?|\$)#/${2:-$TARGET}\1#"; }

su_psql() {
  local su=${POSTGRES_USER:?POSTGRES_USER missing in .env}
  docker exec -i "$CONTAINER" psql -v ON_ERROR_STOP=1 -q -U "$su" "$@"
}

# Guard: the dev database itself is never a throwaway target.
DEV_DB=$(dbname "$DATABASE_URL")

# **--list-old**: read only. Excluded are the dev database, its shadow
# and POSTGRES_DB; the names go in as psql variables, never into the SQL text. "created" is
# the modification time of PG_VERSION in the folder of the database — the file is written when
# the database is created and never again (pg_stat_file, superuser only). With --db only this stem
# is measured (that is how the test slot asks after every run). A DB that a neighbouring run is dropping
# right now does not abort the query (`missing_ok`). No value of the .env appears.
if [[ -n "$LIST_ONLY" ]]; then
  su_psql -d postgres -P footer=off \
    -v dev="$DEV_DB" \
    -v shd="$(dbname "${SHADOW_DATABASE_URL:-}")" \
    -v pgdb="${POSTGRES_DB:-}" \
    -v prefix="${DB_PREFIX}\\_%" \
    -v tz="$TIME_ZONE" \
    -v stem="$TARGET" <<'SQL'
with d as (
  select datname,
         regexp_replace(datname, '(_rt_rbp|_rbp|_shd)$', '') as stem,
         pg_database_size(oid) as bytes,
         (pg_stat_file('base/' || oid || '/PG_VERSION', true)).modification as created
    from pg_database
   where datname like :'prefix'
     and datname not in (:'dev', :'shd', :'pgdb')
     and (:'stem' = '' or regexp_replace(datname, '(_rt_rbp|_rbp|_shd)$', '') = :'stem')
), g as (
  select stem,
         count(*) as dbs,
         round(sum(bytes) / 1048576.0) as mb,
         min(created) as since,
         (select count(*) from pg_stat_activity a
           where a.datname in (select datname from d d2 where d2.stem = d.stem)) as connections
    from d
   group by stem
)
select stem, dbs, mb, to_char(since at time zone :'tz', 'YYYY-MM-DD HH24:MI') as created, connections
  from (select g.*, 0 as ord from g
        union all
        select '(total)', coalesce(sum(dbs), 0), coalesce(sum(mb), 0), null, coalesce(sum(connections), 0), 1
          from g) x
 order by ord, since, stem;
SQL
  print "Only shown, nothing deleted. Drop per stem when connections is 0 and no run needs it any more:"
  print "  ../docs/scripts/throwaway-db.sh --db <stem> --drop"
  exit 0
fi
if [[ "$TARGET" == "$DEV_DB" || "$TARGET" == "${POSTGRES_DB:-}" ]]; then
  print -u2 "Throwaway DB name (--db or THROWAWAY_DB) is the dev database — aborted"
  exit 2
fi
# **The shadow database**: Prisma empties it on `migrate dev` and on
# `migrate diff --from-migrations` (`npm run db:rollback` when generating a rollback) and
# plays all migrations into it. Reason: it used to stay untouched here, and every such run
# through this script emptied the same shadow of the `.env`. Now every throwaway DB gets its own,
# `<throwaway DB>_shd`, on the same server and with the same role as in the `.env` (if the shadow
# is missing there: the role of DIRECT_DATABASE_URL). The shadow of the `.env` is never a target;
# `tests/check-target.ts` blocks every vitest run whose shadow still points to it.
SHADOW=${TARGET}_shd
if [[ -n "${SHADOW_DATABASE_URL:-}" ]]; then
  DEV_SHADOW=$(dbname "$SHADOW_DATABASE_URL")
  if [[ "$TARGET" == "$DEV_SHADOW" || "$SHADOW" == "$DEV_SHADOW" ]]; then
    print -u2 "Throwaway DB name (--db or THROWAWAY_DB) is (with _shd) the shadow database of the dev database — aborted"
    exit 2
  fi
fi

export DATABASE_URL=$(redirect "$DATABASE_URL")
export DIRECT_DATABASE_URL=$(redirect "$DIRECT_DATABASE_URL")
export ADMIN_DATABASE_URL=$(redirect "$ADMIN_DATABASE_URL")
export SHADOW_DATABASE_URL=$(redirect "${SHADOW_DATABASE_URL:-$DIRECT_DATABASE_URL}" "$SHADOW")
export POSTGRES_DB=$TARGET
# The command behind it (vitest, check-wide.sh) also reads THROWAWAY_DB; with --db it is not set otherwise.
export THROWAWAY_DB=$TARGET

if [[ "$1" == "--show" ]]; then
  for v in DATABASE_URL DIRECT_DATABASE_URL ADMIN_DATABASE_URL SHADOW_DATABASE_URL; do
    print -r -- "$v -> $(dbname "${(P)v}")"
  done
  print "POSTGRES_DB -> $POSTGRES_DB"
  exit 0
fi

# **Output on the way of the cleanup trap**: if a write fails
# (dead pipe after Ctrl-C with `| tee`, or `| true`), stdout and stderr go nowhere from then on.
# On the Mac every following `$(su_psql …)` otherwise died with 141 and dropping quit silently; on
# both systems `docker` otherwise inherited the dead pipe. For stderr `tell -u3`: fd 3 is the
# original stderr, fd 2 only takes the error message of print itself. Under `set -e`
# no output aborts (`||`). Consequence: with `| head -1` without `2>&1` the warning on stderr
# is lost afterwards too.
tell() { print "$@" 3>&2 2>/dev/null || exec >/dev/null 2>&1; }

# **Output between trap and command**: there PIPE is ignored,
# not trapped (see the trap under `--create`). If writing fails, the script ends here
# in the normal flow with 141 — as before via the handler — and the cleanup trap runs. stdout and
# stderr go nowhere before that, so that neither the trap nor its children write to the dead pipe.
early() { print "$@" 3>&2 2>/dev/null || { exec >/dev/null 2>&1; exit 141; }; }

# **Dropping** — one rule for `--drop` and `--create --drop-after`: only
# the fixed names of this run, never a pattern. An error ends with 1 (under `set -e` loud as
# before). Every `su_psql` with `</dev/null`: `docker exec -i` would otherwise read the caller's input.
# The two `drop`s with `>/dev/null`: if the reader is dead before a `tell`
# failed (Ctrl-C with `| tee`: tee only dies after the heading), `docker` would otherwise inherit
# the dead pipe, and dropping broke off after the first DB. Errors stay on stderr.
drop_all() {
  local DB ROLE_RBP EXISTS
  # With it go its shadow database (`<throwaway DB>_shd`) and the probe DB of the
  # rollback probe (`<throwaway DB>_rbp`), if a
  # killed run left them behind — otherwise the probe clears them itself.
  # **Plus the remains of the test cases**, if a killed run no longer reached their
  # `afterAll`: `${TARGET}_rt_rbp` from tests/rollback-probe.test.ts (database and
  # LOGIN role, member of project_owner), `${TARGET}_ww_rbp`/`${TARGET}_wx_rbp` from
  # tests/throwaway-db.test.ts (roles only). A name over 63 characters cannot have come about
  # (Postgres would have truncated it, the probe aborts before) and is skipped, so that the
  # comparison never hits a truncated foreign name.
  local TEST_REMAINS=("${TARGET}_rt_rbp" "${TARGET}_ww_rbp" "${TARGET}_wx_rbp")
  for DB in "$TARGET" "$SHADOW" "${TARGET}_rbp" "${TARGET}_rt_rbp"; do
    if (( ${#DB} > 63 )); then
      continue
    fi
    EXISTS=$(su_psql -d postgres -tA -c "select count(*) from pg_database where datname = '$DB'" </dev/null) || return 1
    if [[ "$EXISTS" == "0" ]]; then
      tell "Throwaway DB $DB does not exist — nothing to do."
      continue
    fi
    su_psql -d postgres -c "drop database \"$DB\" with (force)" </dev/null >/dev/null || return 1
    tell "Throwaway DB $DB dropped."
  done
  # **The role of the rollback probe** (`<throwaway DB>_rbp`, member of the owner role):
  # the probe drops it itself at the end, a killed run left
  # it behind. Only after the databases — as long as something in them belongs to it, it could not
  # be deleted. If it still owns something in another database, `drop role` aborts loudly.
  for ROLE_RBP in "${TARGET}_rbp" "${TEST_REMAINS[@]}"; do
    if (( ${#ROLE_RBP} > 63 )); then
      continue
    fi
    EXISTS=$(su_psql -d postgres -tA -c "select count(*) from pg_roles where rolname = '$ROLE_RBP'" </dev/null) || return 1
    if [[ "$EXISTS" == "0" ]]; then
      # A line only for the own probe role; the test-case remains are normally missing.
      if [[ "$ROLE_RBP" == "${TARGET}_rbp" ]]; then
        tell "Role $ROLE_RBP does not exist — nothing to do."
      fi
      continue
    fi
    su_psql -d postgres -c "drop role \"$ROLE_RBP\"" </dev/null >/dev/null || return 1
    tell "Role $ROLE_RBP removed."
  done
}

if [[ "$1" == "--drop" ]]; then
  if [[ $# -ne 1 ]]; then
    print -u2 -- "--drop takes no further command — aborted"
    exit 2
  fi
  drop_all
  exit 0
fi

if [[ "$1" == "--psql" || "$1" == "--dump" ]]; then
  MODE=$1
  shift
  ROLE=""
  if [[ "$MODE" == "--psql" && "${1:-}" == "--as" ]]; then
    # Fixed list; the value is never echoed back (it could accidentally be a password).
    if [[ -n "${2:-}" ]] && (( ${ROLES_AS[(Ie)${2:-}]} )); then
      ROLE=$2
    else
      print -r -u2 -- "--as only takes ${(j:, :)ROLES_AS} — aborted"
      exit 2
    fi
    shift 2
  fi
  # Report only the kind of error, never the argument: -d could carry an address with a password.
  connection() {
    print -r -u2 -- "$MODE: target and role are set by the script (throwaway DB $TARGET) — call without -d, -U, -h, -p and --"
    exit 2
  }
  file_opt() {
    print -r -u2 -- "$MODE: files would be inside the container — give SQL via stdin, redirect output from stdout"
    exit 2
  }
  as_misplaced() {
    print -r -u2 -- "$MODE: --as goes directly after --psql (and only there) — aborted"
    exit 2
  }
  LEAVE='\\(c|connect)([[:space:]]|$)'
  # SQL from -c: `\c`/`\connect` would leave the throwaway DB.
  check_sql() {
    if print -r -- "$1" | grep -Eq "$LEAVE"; then
      print -r -u2 -- '--psql: \c or \connect leaves the throwaway DB — aborted'
      exit 2
    fi
  }

  HAS_COMMAND=""
  if [[ "$MODE" == "--dump" ]]; then
    for a in "$@"; do
      case "$a" in
        -- | -d* | --dbname* | -U* | --username* | -h* | --host* | -p* | --port*) connection ;;
        -f* | --file* | -o* | --output*) file_opt ;;
        --as) as_misplaced ;;
      esac
    done
  else
    # Read psql arguments the way psql does (getopt "c:d:f:F:h:L:o:p:P:R:T:U:v:"): values after an
    # option are skipped, so that SQL like `-c '-d'` is no false alarm; the value
    # after -c/--command is checked for `\c` instead.
    i=1
    while ((i <= $#)); do
      a=${argv[i]}
      case "$a" in
        --) connection ;;
        --command=*)
          HAS_COMMAND=1
          check_sql "${a#--command=}"
          ;;
        --command)
          HAS_COMMAND=1
          ((i += 1))
          check_sql "${argv[i]:-}"
          ;;
        --dbname* | --username* | --host* | --port*) connection ;;
        --file* | --output* | --log-file*) file_opt ;;
        --as) as_misplaced ;;
        --set | --variable | --pset | --field-separator | --record-separator | --table-attr) ((i += 1)) ;;
        --*) ;;
        -?*)
          rest=${a#-}
          while [[ -n "$rest" ]]; do
            z=${rest[1]}
            rest=${rest[2,-1]}
            case "$z" in
              c)
                HAS_COMMAND=1
                if [[ -z "$rest" ]]; then
                  ((i += 1))
                  rest=${argv[i]:-}
                fi
                check_sql "$rest"
                rest=""
                ;;
              d | U | h | p) connection ;;
              f | o | L) file_opt ;;
              F | P | R | T | v)
                if [[ -z "$rest" ]]; then ((i += 1)); fi
                rest=""
                ;;
            esac
          done
          ;;
      esac
      ((i += 1))
    done
  fi

  # Default role: the owner of the throwaway DB (as with --create that of the dev DB).
  # `</dev/null`: `docker exec -i` would otherwise consume the SQL from stdin for this query.
  OWNER=$(su_psql -d postgres -tA -c "select pg_get_userbyid(datdba) from pg_database where datname = '$TARGET'" </dev/null)
  if [[ -z "$OWNER" ]]; then
    print -r -u2 -- "Throwaway DB $TARGET does not exist — create it with --create first"
    exit 2
  fi
  ROLE=${ROLE:-$OWNER}

  if [[ "$MODE" == "--dump" ]]; then
    # pg_dump lets the free argument (the database) win against -d; an additional free
    # argument of the caller gives "too many command-line arguments" instead of a foreign target.
    exec docker exec -i "$CONTAINER" pg_dump "$@" -U "$ROLE" -- "$TARGET"
  fi

  # psql sorts free arguments behind the options; with -d and -U last they have no effect.
  # With -c psql reads no stdin — then neither does the script: an open, never closed
  # input would otherwise make `cat` wait forever.
  if [[ -n "$HAS_COMMAND" ]]; then
    exec docker exec -i "$CONTAINER" psql -X -v ON_ERROR_STOP=1 "$@" -d "$TARGET" -U "$ROLE" </dev/null
  fi
  if [[ -t 0 ]]; then
    exec docker exec -i "$CONTAINER" psql -X -v ON_ERROR_STOP=1 "$@" -d "$TARGET" -U "$ROLE"
  fi
  # SQL from stdin is read completely beforehand and checked like -c.
  INPUT=$(cat)
  check_sql "$INPUT"
  print -r -- "$INPUT" | docker exec -i "$CONTAINER" psql -X -v ON_ERROR_STOP=1 "$@" -d "$TARGET" -U "$ROLE"
  exit $?
fi

# **Start gate**: `--create` and the command (vitest, check) only when memory
# allows it — pressure at most 2, at least 25 % free (`start-gate.sh`, the threshold lives
# only there). Otherwise it waits up to 30 min and ends with 75, without anything being created or
# started. Once per call, so with `--create <command>` before creating. The light
# modes above (--show, --list-old, --drop, --psql, --dump) run unbraked.
# `--drop-after` only goes directly after `--create` and only with a command — checked before
# the start gate, so that a mistake does not only show up after waiting.
AFTER=""
if [[ "$1" == "--drop-after" ]]; then
  print -u2 -- "--drop-after goes directly after --create: --create --drop-after <command> — aborted"
  exit 2
fi
if [[ "$1" == "--create" && "${2:-}" == "--drop-after" ]]; then
  if (( $# < 3 )); then
    print -u2 -- "--create --drop-after needs a command (without a command there would be nothing to do) — aborted"
    exit 2
  fi
  AFTER=1
  set -- --create "${@:3}"
fi

"${0:A:h}/start-gate.sh" --wait || exit $?

# Cleanup after `--create --drop-after`: as a trap for EXIT, so that it also applies after
# an error (set -e), and in the traps for Ctrl-C, SIGTERM and SIGHUP themselves
# (`signal_end`). These clean up before ending with 130/143/129, instead of relying
# on EXIT: if the script is inside a function at the signal (`su_psql` while creating),
# in zsh 5.9 an `exit` from the trap ends without the EXIT trap — throwaway DB and shadow would stay
# behind. `CLEANED_UP` records that cleanup is done: if the signal came at the top of the script, the
# EXIT trap still runs after `exit` and then does nothing more. A signal to this script alone
# lets the running command finish; zsh runs the trap only afterwards — the DB is never
# dropped under a live command. Further signals during cleanup are
# ignored, the exit code of the run is kept. No trap helps against SIGKILL: that is reported by
# `test-slot.sh` after the run.
# **SIGPIPE**: if the output runs through a pipe (`| tee log`, `| tail -40`),
# Ctrl-C to the group also ends the reader. The first `print` of the trap would then have ended the
# script before anything was dropped. That is why PIPE is ignored too, and no output of the
# trap may abort it under `set -e` (`tell`). The children (`docker`) inherit the ignore;
# the command is not affected any more, it has already finished by then.
CLEANED_UP=""
cleanup_after() {
  local rc=${1:-$?}
  trap '' INT TERM HUP PIPE
  if [[ -n "$CLEANED_UP" ]]; then
    return $rc
  fi
  CLEANED_UP=1
  tell "Dropping after the run (--drop-after, exit code $rc):"
  if ! drop_all; then
    tell -u3 "Throwaway DB $TARGET could not be dropped completely — by hand: ../docs/scripts/throwaway-db.sh --db $TARGET --drop"
  fi
  return $rc
}
# The trap for INT, TERM and HUP: first ignore, then clean up, then end.
signal_end() {
  trap '' INT TERM HUP PIPE
  cleanup_after "$1"
  exit "$1"
}

if [[ "$1" == "--create" ]]; then
  shift
  # Owner as for the dev database (there the superuser from db-init, not
  # project_owner): a migration that fails on permissions there should fail here too.
  OWNER=$(su_psql -d postgres -tA -c "select pg_get_userbyid(datdba) from pg_database where datname = '$DEV_DB'")
  if [[ -z "$OWNER" ]]; then
    print -u2 "Dev database $DEV_DB not found — aborted"
    exit 2
  fi
  # The trap is set before the first create: even an abort in the middle of `migrate deploy` cleans up.
  # PIPE: if nobody reads the output any more, the script ends at the next
  # write via the trap instead of silently — but **ignored, no handler**. A handler ran on the
  # Mac in the middle of writing while stdio held its lock; the first `$(su_psql …)` of the trap
  # inherited the held lock and waited forever, the parent process waited for this child (on the Mac
  # proven with `sample`). Ignored, the write fails with an error, `early`
  # then ends the script in the normal flow. `docker`, `npx` and `npm` inherit the ignore up to
  # the command: they fail on the dead pipe with an error instead of SIGPIPE, `set -e`
  # leads into the trap. Directly before the command there is a handler again, which the command does not inherit.
  if [[ -n "$AFTER" ]]; then
    trap 'signal_end 130' INT
    trap 'signal_end 143' TERM
    trap 'signal_end 129' HUP
    trap '' PIPE
    trap 'cleanup_after' EXIT
  fi
  su_psql -d postgres -c "drop database if exists \"$TARGET\" with (force)"
  su_psql -d postgres -c "create database \"$TARGET\" owner \"$OWNER\""

  # The database-wide part of db-init: everything except the roles (they apply to the whole cluster and
  # already exist) and the psql variables from the container's environment (passwords). db-init
  # names the database via :"database" — here the throwaway DB.
  INIT=db-init/01-roles.sql
  PART=$(grep -Ev '^[[:space:]]*\\set[[:space:]]' "$INIT" | grep -Eiv '^[[:space:]]*create[[:space:]]+role[[:space:]]')
  if print -r -- "$PART" | grep -Ev '^[[:space:]]*--' | grep -Eiq '(create|alter|drop)[[:space:]]+role|\\set'; then
    print -u2 "$INIT contains a role or variable line that this step does not know — aborted"
    exit 2
  fi
  print -r -- "$PART" | su_psql -d "$TARGET" -v database="$TARGET"
  early "Throwaway DB $TARGET created (owner $OWNER, db-init applied)."

  # **Its shadow database**, empty. Prisma does not create it itself (measured:
  # `migrate diff --from-migrations` ends with P1003 "does not exist"), it only empties
  # it. The owner is the role from SHADOW_DATABASE_URL (according to `.env.example`
  # project_owner), so that Prisma may empty it. Only the role name is read, never the password.
  SHADOW_ROLE=$(print -r -- "$SHADOW_DATABASE_URL" | sed -nE 's#^[a-z]+://([a-z_][a-z0-9_]*)[:@].*#\1#p')
  if [[ -z "$SHADOW_ROLE" ]]; then
    print -u2 "SHADOW_DATABASE_URL (or DIRECT_DATABASE_URL) names no readable role — shadow database not created, aborted"
    exit 2
  fi
  su_psql -d postgres -c "drop database if exists \"$SHADOW\" with (force)"
  su_psql -d postgres -c "create database \"$SHADOW\" owner \"$SHADOW_ROLE\""
  early "Shadow database $SHADOW created."

  npx prisma migrate deploy
  npm run db:queue
  if [[ $# -eq 0 ]]; then
    exit 0
  fi
fi
# With --drop-after no `exec`: the script still has to clean up after the command.
# The handler for PIPE only comes back here: an ignored PIPE would be inherited by the command, a
# handler falls back to the default when the command starts. The script itself writes nothing
# until the command ends, and the trap ignores PIPE first.
if [[ -n "$AFTER" ]]; then
  RC=0
  trap 'exit 141' PIPE
  "$@" || RC=$?
  exit $RC
fi
exec "$@"
