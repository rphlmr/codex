#!/usr/bin/env bash

set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SOURCE="$REPO_DIR/AGENTS.md"
CODEX_DIR="${CODEX_HOME:-$HOME/.codex}"
TARGET="$CODEX_DIR/AGENTS.md"

if [[ ! -f "$SOURCE" ]]; then
  echo "Missing source file: $SOURCE" >&2
  exit 1
fi

copy_if_changed() {
  local source="$1"
  local target="$2"

  if [[ -f "$target" ]] && cmp -s "$source" "$target"; then
    echo "Already up to date: $target"
    return
  fi

  cp "$source" "$target"

  echo "Updated: $target"
}

mkdir -p "$CODEX_DIR"

for directory in output-styles guides; do
  source_dir="$REPO_DIR/$directory"
  target_dir="$CODEX_DIR/$directory"

  if [[ ! -d "$source_dir" ]]; then
    continue
  fi

  mkdir -p "$target_dir"

  for source in "$source_dir"/*.md; do
    [[ -f "$source" ]] || continue

    copy_if_changed "$source" "$target_dir/$(basename "$source")"
  done
done

# Profiles sharing a target also share its optional, machine-local instructions.
target_dir="$CODEX_DIR"
if [[ -L "$TARGET" ]]; then
  resolved_target="$(realpath "$TARGET")"
  target_dir="$(dirname "$resolved_target")"
fi

local_file="$target_dir/AGENTS.local.md"
if [[ -s "$local_file" ]]; then
  combined="$(mktemp "${TMPDIR:-/tmp}/codex-instructions.XXXXXXXX")"
  trap 'rm -f "$combined"' EXIT
  cat "$SOURCE" > "$combined"
  printf '\n' >> "$combined"
  cat "$local_file" >> "$combined"
  copy_if_changed "$combined" "$TARGET"
else
  copy_if_changed "$SOURCE" "$TARGET"
fi

# Remove unchanged copies of the rules now maintained by coding-preferences.
for name in architecture code-style file-naming react react-router typescript; do
  source="$REPO_DIR/skills/coding-preferences/references/$name.md"
  target="$CODEX_DIR/rules/$name.md"

  if [[ -f "$source" && -f "$target" ]]; then
    if cmp -s "$source" "$target"; then
      rm -f "$target"
      echo "Removed migrated rule: $target"
    else
      echo "Preserved modified legacy rule: $target"
    fi
  fi
done
