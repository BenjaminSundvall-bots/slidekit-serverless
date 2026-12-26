#!/bin/sh
# A pair of libraries to compare the browser backend (app/server/) with the Python one (app/backend/), and the
# Python server on them: tests/server/ref.sh <port> <folder> [<library to copy>]
# Makes <folder>/ref-lib (served by Python at 127.0.0.1:<port>) and <folder>/js-lib (for tests/server/diff.mjs),
# both copies of the tool's examples (or of the given library). Prints the server's process id; stop it with kill.
set -e
port=$1; dir=$2; here=$(cd "$(dirname "$0")/../.." && pwd); from=${3:-$here}
rm -rf "$dir"; mkdir -p "$dir/ref-lib" "$dir/js-lib" "$dir/ref-config" "$dir/ref-data" "$dir/js-config" "$dir/js-data"
for lib in ref-lib js-lib; do cp -rp "$from/slides" "$from/presentations" "$dir/$lib/"; for f in library.json references.bib fonts themes layouts; do [ -e "$from/$f" ] && [ "$from" != "$here" ] && cp -rp "$from/$f" "$dir/$lib/"; done; done
# (PATH is emptied so that Python finds no git and no fc-list, as the browser has neither.)
py=$(command -v python3)
nohup /usr/bin/env PATH=/nonexistent SLIDE_DECK_CONFIG_DIR="$dir/ref-config" SLIDE_DECK_DATA_DIR="$dir/ref-data" "$py" -B "$here/app/backend/serve.py" --library "$dir/ref-lib" --port "$port" --no-open > "$dir/server.log" 2>&1 &
echo $! > "$dir/server.pid"; /bin/sleep 2; echo "python server $(cat "$dir/server.pid") on $port, libraries in $dir"
