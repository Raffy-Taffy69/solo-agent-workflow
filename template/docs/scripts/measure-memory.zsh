# Memory measurements for test-slot.sh and start-gate.sh — loaded with `source`, not
# started. One place for both systems (macOS and Linux/WSL), so that both scripts measure the
# same thing.
#
# ADJUST: operating system. Darwin = macOS (sysctl kern.memorystatus_*), Linux = Linux/WSL
# (/proc/meminfo, /proc/pressure/memory). Re-measure the PSI limits below on your own machine
# (PSI_LEVEL2, PSI_LEVEL4).
#
# Result always in the Mac units, so that the threshold in start-gate.sh --assess stays the
# only one:
#   measure_pressure    1 normal, 2 warning, 4 critical
#   measure_free        free memory in percent (integer)
#   measure_swap        swapped-out memory, readable (e.g. 1.2G)
#
# Darwin: sysctl, unchanged. Linux: /proc/meminfo (MemAvailable/MemTotal, SwapTotal-SwapFree)
# and /proc/pressure/memory (PSI, line "some", avg10 = percent of the last 10 s in which
# at least one process waited for memory).
#
# Linux limits are starting values and should be re-measured on your own machine:
#   PSI some avg10 <  10  → level 1 (normal)
#   PSI some avg10 >= 10  → level 2 (warning: the kernel waits noticeably for memory)
#   PSI some avg10 >= 40  → level 4 (critical: memory gets tight up to the OOM killer)
# If /proc/pressure/memory is missing (older kernel without PSI), level 1 applies; measure_note says so.
#
# Test redirections (set only in the test mode of the calling script, otherwise deleted by it):
#   PROJECT_PROC_MEMINFO, PROJECT_PROC_PRESSURE  replacement files for the /proc sources
#   PROJECT_SYSTEM_FAKE                       "Linux" or "Darwin" instead of uname -s

MEASURE_SYSTEM=${PROJECT_SYSTEM_FAKE:-$(uname -s 2>/dev/null)}
PSI_LEVEL2=10
PSI_LEVEL4=40

meminfo_file() { print -r -- "${PROJECT_PROC_MEMINFO:-/proc/meminfo}"; }
pressure_file() { print -r -- "${PROJECT_PROC_PRESSURE:-/proc/pressure/memory}"; }

measure_pressure() {
  if [[ "$MEASURE_SYSTEM" == Linux ]]; then
    local file=$(pressure_file) avg
    if [[ ! -r "$file" ]]; then
      print -r -- 1
      return 0
    fi
    avg=$(sed -n 's/^some .*avg10=\([0-9.]*\).*/\1/p' "$file" | head -1)
    if [[ "$avg" != <->(|.<->) ]]; then
      print -r -- ""   # unreadable → the gate waits instead of starting blindly
      return 0
    fi
    if (( avg >= PSI_LEVEL4 )); then print -r -- 4
    elif (( avg >= PSI_LEVEL2 )); then print -r -- 2
    else print -r -- 1; fi
  else
    sysctl -n kern.memorystatus_vm_pressure_level 2>/dev/null
  fi
}

measure_free() {
  if [[ "$MEASURE_SYSTEM" == Linux ]]; then
    awk '/^MemTotal:/ { t = $2 } /^MemAvailable:/ { a = $2 } END { if (t > 0 && a != "") printf "%d", a * 100 / t }' "$(meminfo_file)" 2>/dev/null
  else
    sysctl -n kern.memorystatus_level 2>/dev/null
  fi
}

measure_swap() {
  if [[ "$MEASURE_SYSTEM" == Linux ]]; then
    LC_ALL=C awk '/^SwapTotal:/ { t = $2 } /^SwapFree:/ { f = $2 } END { u = (t - f) / 1048576; printf "%.1fG", u }' "$(meminfo_file)" 2>/dev/null
  else
    sysctl -n vm.swapusage 2>/dev/null | sed -E 's/.*used = ([^ ]+).*/\1/'
  fi
}

# Note when a measurement source is missing (empty if everything is there). For appending to messages.
measure_note() {
  [[ "$MEASURE_SYSTEM" == Linux && ! -r "$(pressure_file)" ]] &&
    print -r -- "Note: $(pressure_file) is missing (kernel without PSI) — memory pressure counts as 1, only the free share decides"
  return 0
}
