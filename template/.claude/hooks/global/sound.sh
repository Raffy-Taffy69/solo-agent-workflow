#!/bin/bash
# Plays a system sound (for the Stop, Notification and question hooks and the
# agent-alarm mod). Usage: sound.sh "<file name>"
#
# ADJUST: operating system. The template is for Windows with WSL: $1 = file name in
# C:\Windows\Media, e.g. "Windows Notify Messaging.wav". On macOS use instead:
#   afplay "/System/Library/Sounds/${1:-Ping}.aiff" >/dev/null 2>&1; exit 0
# On Linux with a desktop e.g. paplay or canberra-gtk-play.
cd /mnt/c 2>/dev/null || exit 0
powershell.exe -NoProfile -NonInteractive -Command "(New-Object Media.SoundPlayer 'C:\Windows\Media\\$1').PlaySync()" >/dev/null 2>&1
exit 0
