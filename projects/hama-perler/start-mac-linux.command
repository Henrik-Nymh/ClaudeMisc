#!/bin/sh
# Starts the Hama bead tool on this computer. Double-click on macOS, or run ./start-mac-linux.command.
cd "$(dirname "$0")" || exit 1
exec python3 server.py "$@"
