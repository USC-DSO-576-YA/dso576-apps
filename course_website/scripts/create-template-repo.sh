#!/usr/bin/env bash
# Create the public `dso576-01-onboarding` template repo from onboarding-template/
# and mark it as a GitHub Template repository. Run once. Requires the `gh` CLI,
# logged in as an account that can create repos under $GITHUB_REPO_OWNER.
#
# Usage:  ./scripts/create-template-repo.sh [repo-name]
set -euo pipefail

OWNER="${GITHUB_REPO_OWNER:-pengshi-usc}"
REPO="${1:-dso576-01-onboarding}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$HERE/onboarding-template"

[ -d "$SRC" ] || { echo "Template source not found: $SRC" >&2; exit 1; }

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cp -a "$SRC/." "$tmp/"
cd "$tmp"

git init -q -b main
git add -A
git -c user.name="DSO-576" -c user.email="noreply@usc.edu" commit -qm "Initial onboarding template"

gh repo create "$OWNER/$REPO" --public --source=. --push \
  --description "DSO-576 Unit 1 onboarding template: clone + uv sync, then 1-onboarding/ setup checks."

# Mark it as a GitHub Template repository (so /generate works for student repos).
gh api --method PATCH "repos/$OWNER/$REPO" -F is_template=true >/dev/null

echo "Done: https://github.com/$OWNER/$REPO  (template = on)"
echo "Set GITHUB_TEMPLATE_REPO=$OWNER/$REPO in the setup site's Vercel project."
