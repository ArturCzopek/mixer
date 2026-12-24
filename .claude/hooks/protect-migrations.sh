#!/bin/bash
# Refuses to edit a database migration that is already on origin/main: production has applied it, so a change needs a new migration.
file=$(python3 -c 'import json,sys; print(json.load(sys.stdin).get("tool_input", {}).get("file_path", ""))')
[[ $file == *db/migrations/* ]] || exit 0
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
relative=$(realpath -m --relative-to=. "$file")
if git cat-file -e "origin/main:$relative" 2>/dev/null; then
  echo "$relative is already on main. Write a new migration instead of changing it." >&2
  exit 2
fi
