#!/bin/sh
# Prints the git facts /xnd:project-commit plans from, injected before the model sees the skill.
# Read-only: every command below only reads the repository.
# Must always exit 0: a failing injected command aborts the whole skill.

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1
then
    echo "Not inside a git working tree."
    exit 0
fi

Branch="$(git symbolic-ref --quiet --short HEAD 2>/dev/null)"
Upstream="$(git rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>/dev/null)"

Operation="none"
for Marker in MERGE_HEAD CHERRY_PICK_HEAD REVERT_HEAD BISECT_LOG rebase-merge rebase-apply
do
    if [ -e "$(git rev-parse --git-path "$Marker")" ]
    then
        Operation="$Marker"
    fi
done

echo "## Repository"
echo "root: $(git rev-parse --show-toplevel)"
echo "branch: ${Branch:-DETACHED HEAD}"
if [ -n "$Upstream" ]
then
    echo "upstream: $Upstream (ahead $(git rev-list --count '@{u}..HEAD' 2>/dev/null), behind $(git rev-list --count 'HEAD..@{u}' 2>/dev/null), as of the last fetch)"
else
    echo "upstream: none"
fi
echo "operation in progress: $Operation"

echo
echo "## Remotes"
git remote -v 2>/dev/null | grep '(push)' || echo "none"

Status="$(git -c core.quotePath=false status --porcelain=v1 --untracked-files=all 2>/dev/null)"
Count="$(printf '%s\n' "$Status" | grep -c . )"

echo
echo "## Status: $Count entries (an overview; take paths from \`git status --porcelain=v1 -z --untracked-files=all\`)"
echo "by code (XY: X the index, Y the working tree, ?? untracked):"
printf '%s\n' "$Status" | grep . | cut -c1-2 | sort | uniq -c | sort -rn
echo "by top-level folder:"
printf '%s\n' "$Status" | grep . | sed 's/^...//; s/.* -> //; s/^"//' | cut -d/ -f1 | sort | uniq -c | sort -rn | head -n 25

echo
echo "## Size (renames counted apart: a pure rename adds no lines)"
echo "staged renames: $(printf '%s\n' "$Status" | grep -c '^R')"
echo "staged:   $(git diff --cached -M --shortstat 2>/dev/null)"
echo "unstaged: $(git diff --shortstat 2>/dev/null)"

echo
echo "## Recent commits"
git log -15 --format='%h %s' 2>/dev/null || echo "none yet"

exit 0
