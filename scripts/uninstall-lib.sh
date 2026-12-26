# uninstall-lib.sh: the confirm-and-delete logic every project's ./uninstall sources.
# Written once in the `project` plugin (ailab marketplace); /project:init copies it into each
# repository as scripts/uninstall-lib.sh, so a project works without the plugin installed.
# lib-version: 1
#
# It reads .project.toml at the repository root, shows the data the project made, asks, and
# only then deletes that data and everything ./install added. It never touches a path that is
# not listed there, nor one outside the repository and $HOME. Requires python3 3.11+ (tomllib).
#
# Exit codes: 0 done (or nothing to do), 1 bad manifest or a failed removal, 2 usage error,
# 3 the person declined (nothing was removed).

# Prints the manifest as tab-separated lines, after checking every entry:
#   name<TAB><project name>
#   <data|installed><TAB><absolute path><TAB><dir|file|link><TAB><true|false>
# Returns 1 with a reason on stderr when any entry is unsafe or the file is malformed.
project_manifest_entries() {
  python3 - "$1" <<'PY'
import os, sys

try:
    import tomllib
except ImportError:
    sys.exit("uninstall: needs python3 3.11 or newer (tomllib)")

root = os.path.realpath(sys.argv[1])
home = os.path.realpath(os.path.expanduser("~"))
manifest = os.path.join(root, ".project.toml")

def fail(reason):
    sys.exit(f"uninstall: .project.toml: {reason}")

try:
    with open(manifest, "rb") as f:
        data = tomllib.load(f)
except FileNotFoundError:
    fail("missing")
except tomllib.TOMLDecodeError as e:
    fail(f"does not parse ({e})")

name = str((data.get("project") or {}).get("name") or "").strip()
if not name:
    fail("[project] needs a name")

# Folders other things share; a manifest may list something inside them, never them as a whole.
shared = {home, root, os.path.join(root, ".git")} | {
    os.path.join(home, p) for p in (".cache", ".config", ".local", ".local/share", ".local/state",
                                    ".local/bin", "Documents", "Downloads", "Desktop", "projects")}

def inside(path, base):
    return path != base and path.startswith(base.rstrip("/") + "/")

# Printed only once every entry has passed, so a refusal never leaves a partial listing.
lines = [f"name\t{name}"]
for section in ("data", "installed"):
    entries = data.get(section, [])
    if not isinstance(entries, list):
        fail(f"[{section}] must be [[{section}]] entries")
    for entry in entries:
        raw = str((entry or {}).get("path") or "")
        kind = str(entry.get("kind") or "dir")
        irreplaceable = entry.get("irreplaceable", False)
        if not raw:
            fail(f"a [[{section}]] entry has no path")
        if any(c in raw for c in "*?[]{}$`"):
            fail(f"{raw}: paths are literal, no globs or variables")
        if kind not in ("dir", "file", "link"):
            fail(f"{raw}: kind must be dir, file or link")
        if not isinstance(irreplaceable, bool):
            fail(f"{raw}: irreplaceable must be true or false")
        if raw.startswith("~/"):
            path = os.path.normpath(os.path.join(home, raw[2:]))
        elif raw == "~" or os.path.isabs(raw):
            fail(f"{raw}: use a path relative to the repository or under ~/")
        else:
            path = os.path.normpath(os.path.join(root, raw))
        if path in shared:
            fail(f"{raw}: a shared folder as a whole is never removed")
        if not (inside(path, root) or inside(path, home)):
            fail(f"{raw}: outside the repository and the home folder")
        if inside(path, os.path.join(root, ".git")):
            fail(f"{raw}: inside .git")
        # A symlinked parent could lead anywhere: the folder holding the entry must resolve
        # inside the repository or the home folder too. The entry itself, if a link, is removed
        # as a link and never followed.
        parent = os.path.realpath(os.path.dirname(path))
        if not (parent == root or inside(parent, root) or parent == home or inside(parent, home)):
            fail(f"{raw}: its folder leads outside the repository and the home folder")
        lines.append(f"{section}\t{path}\t{kind}\t{'true' if irreplaceable else 'false'}")
print("\n".join(lines))
PY
}

# Shows a path with ~ for the home folder.
project_pretty() {
  case "$1" in
    "$HOME"/*) printf '~/%s' "${1#"$HOME"/}" ;;
    *) printf '%s' "$1" ;;
  esac
}

# project_uninstall <repository root> [--dry-run | --help]
project_uninstall() {
  local root="$1"
  shift
  local dry=0
  case "${1:-}" in
    "") ;;
    --dry-run) dry=1 ;;
    -h|--help)
      echo "usage: ./uninstall [--dry-run]"
      echo "  shows the data this project made, asks, then removes it and everything ./install"
      echo "  added, as listed in .project.toml; --dry-run only shows what would go"
      return 0 ;;
    *) echo "uninstall: unknown option '$1' (try --help)" >&2; return 2 ;;
  esac
  [ $# -le 1 ] || { echo "uninstall: too many arguments (try --help)" >&2; return 2; }

  local listing
  listing="$(project_manifest_entries "$root")" || return 1

  local name="" section path kind irreplaceable
  local -a data=() data_irr=() installed=() installed_kind=() data_kind=()
  while IFS=$'\t' read -r section path kind irreplaceable; do
    case "$section" in
      name) name="$path" ;;
      data)
        if [ -e "$path" ] || [ -L "$path" ]; then
          data+=("$path"); data_kind+=("$kind"); data_irr+=("$irreplaceable")
        fi ;;
      installed)
        if [ -e "$path" ] || [ -L "$path" ]; then
          installed+=("$path"); installed_kind+=("$kind")
        fi ;;
    esac
  done <<<"$listing"

  if [ ${#data[@]} -eq 0 ] && [ ${#installed[@]} -eq 0 ]; then
    echo "uninstall: nothing of $name to remove"
    return 0
  fi

  local i size any_irreplaceable=0
  if [ ${#data[@]} -gt 0 ]; then
    echo "Data $name made:"
    for i in "${!data[@]}"; do
      size="$(du -sh "${data[$i]}" 2>/dev/null | cut -f1)"
      if [ "${data_irr[$i]}" = true ]; then
        any_irreplaceable=1
        printf '  %s  %s  (irreplaceable)\n' "$(project_pretty "${data[$i]}")" "${size:-?}"
      else
        printf '  %s  %s\n' "$(project_pretty "${data[$i]}")" "${size:-?}"
      fi
    done
  fi
  if [ ${#installed[@]} -gt 0 ]; then
    echo "Installed by ./install:"
    for i in "${!installed[@]}"; do
      printf '  %s\n' "$(project_pretty "${installed[$i]}")"
    done
  fi

  if [ "$dry" -eq 1 ]; then
    return 0
  fi

  local answer=""
  if [ ${#data[@]} -gt 0 ]; then
    read -r -p "Delete this data and remove what ./install added? [y/N] " answer || answer=""
  else
    read -r -p "Remove what ./install added? [y/N] " answer || answer=""
  fi
  case "$answer" in
    y|Y|yes|YES|Yes) ;;
    *) echo "uninstall: kept everything; nothing was removed"; return 3 ;;
  esac
  if [ "$any_irreplaceable" -eq 1 ]; then
    local typed=""
    read -r -p "Some of it cannot be recreated. Type the project name ($name) to delete it: " typed || typed=""
    if [ "$typed" != "$name" ]; then
      echo "uninstall: name did not match; nothing was removed"
      return 3
    fi
  fi

  # Length guards: bash 3.2 (macOS) treats an empty array as unbound under `set -u`.
  local failed=0
  if [ ${#data[@]} -gt 0 ]; then
    for i in "${!data[@]}"; do
      project_remove "${data[$i]}" "${data_kind[$i]}" || failed=1
    done
  fi
  if [ ${#installed[@]} -gt 0 ]; then
    for i in "${!installed[@]}"; do
      project_remove "${installed[$i]}" "${installed_kind[$i]}" || failed=1
    done
  fi
  if [ "$failed" -eq 1 ]; then
    echo "uninstall: some entries could not be removed (see above)" >&2
    return 1
  fi
  echo "uninstall: done; the repository itself is untouched (delete the folder to finish)"
}

# Removes one listed entry: a link is removed as a link (never followed), a folder with its
# contents, a file as a file.
project_remove() {
  local path="$1" kind="$2"
  if [ -L "$path" ] || [ "$kind" = link ]; then
    rm -f -- "$path" || { echo "uninstall: could not remove $(project_pretty "$path")" >&2; return 1; }
  else
    rm -rf -- "$path" || { echo "uninstall: could not remove $(project_pretty "$path")" >&2; return 1; }
  fi
  echo "removed $(project_pretty "$path")"
}
