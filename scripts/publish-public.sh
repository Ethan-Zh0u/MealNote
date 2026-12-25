#!/usr/bin/env bash
set -euo pipefail

# Syncs README.md, LICENSE, and web/ from a committed MealNote revision to
# PredictionEngine/Ethan/MealNote on the main branch of FitTwin_Ressearch.

PUBLIC_REPO_URL="${PUBLIC_REPO_URL:-https://github.com/Nitto793/FitTwin_Ressearch.git}"
PUBLIC_BRANCH="${PUBLIC_BRANCH:-main}"
PUBLIC_BASE_BRANCH="${PUBLIC_BASE_BRANCH:-main}"
TARGET_SUBDIR="PredictionEngine/Ethan/MealNote"

DRY_RUN=0
ALLOW_DIRTY=0
COMMIT_REF="HEAD"

usage() {
  cat <<'EOF'
Usage: ./scripts/publish-public.sh [commit-ref] [--dry-run] [--allow-dirty]

Options:
  commit-ref     Private repo commit, tag, or branch to publish (default: HEAD).
  --dry-run      Run build, test, and diff checks without pushing.
  --allow-dirty  Allow publishing HEAD even if README.md, LICENSE, or web/ has uncommitted edits.
  -h, --help     Show this help message.

Environment overrides:
  PUBLIC_REPO_URL     Default: https://github.com/Nitto793/FitTwin_Ressearch.git
  PUBLIC_BRANCH       Default: main
  PUBLIC_BASE_BRANCH  Default: main
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    --allow-dirty)
      ALLOW_DIRTY=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    -*)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
    *)
      COMMIT_REF="$1"
      shift
      ;;
  esac
done

REPO_ROOT="$(git rev-parse --show-toplevel)"
cd "$REPO_ROOT"

if [[ "$COMMIT_REF" == "HEAD" && "$ALLOW_DIRTY" -eq 0 ]]; then
  if [[ -n "$(git status --porcelain -- README.md LICENSE web)" ]]; then
    echo "Refusing to publish HEAD with uncommitted changes under README.md, LICENSE, or web/." >&2
    echo "Commit your changes first, pass an explicit commit SHA, or pass --allow-dirty." >&2
    exit 1
  fi
fi

SOURCE_SHA="$(git rev-parse --verify "${COMMIT_REF}^{commit}")"
SOURCE_SHORT="$(git rev-parse --short=12 "$SOURCE_SHA")"

TMP_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/mealnote-publish.XXXXXX")"
trap 'rm -rf "$TMP_ROOT"' EXIT

STAGE_DIR="$TMP_ROOT/stage"
VERIFY_DIR="$TMP_ROOT/verify"
PUBLIC_CLONE="$TMP_ROOT/public"
mkdir -p "$STAGE_DIR" "$VERIFY_DIR"

echo "[1/6] Exporting README.md, LICENSE, and web/ from $SOURCE_SHORT ($SOURCE_SHA)..."
git archive "$SOURCE_SHA" -- README.md LICENSE web | tar -x -C "$STAGE_DIR"

echo "[2/6] Running hygiene checks on exported files..."
# This reviewed D1 migration contains only the journal's CREATE statements.
# Keep data dumps and unreviewed migrations out of the public repository.
BASELINE="$STAGE_DIR/web/worker/migrations/0001_initial.sql"
if [[ -f "$BASELINE" ]]; then
  EXPECTED_SHA256=7a1e7f29a6455c5432d6e30d8611d9e25b84669a2b1bdc59522e12d030e63e07
  if [[ "$(shasum -a 256 "$BASELINE" | awk '{print $1}')" != "$EXPECTED_SHA256" ]]; then
    echo "Unexpected D1 baseline contents. Review the migration before publishing." >&2
    exit 1
  fi
fi
for required in \
  "README.md" \
  "LICENSE" \
  "web/package.json" \
  "web/package-lock.json" \
  "web/.env.example" \
  "web/src/assets/grip.png" \
  "web/src/assets/plate.png"; do
  if [[ ! -f "$STAGE_DIR/$required" ]]; then
    echo "Missing required file in export: $required" >&2
    exit 1
  fi
done

FORBIDDEN="$(find "$STAGE_DIR" \
  \( -name '.env' \
     -o -name '.env.local' \
     -o -name '.env.production' \
     -o -name 'AGENTS.md' \
     -o -name 'WORK_LOG.md' \
     -o -name 'reminders.json' \
     -o \( -name '*.sql' ! -path "$BASELINE" \) \
     -o -name '*.dump' \
     -o -name '*.bak' \
     -o -name '.DS_Store' \
     -o -path '*/node_modules*' \
     -o -path '*/dist*' \
     -o -path '*/data/*' \))"
if [[ -n "$FORBIDDEN" ]]; then
  echo "Forbidden files detected in export:" >&2
  echo "$FORBIDDEN" >&2
  exit 1
fi

echo "[3/6] Verifying clean npm ci, npm run build, and npm test..."
cp -R "$STAGE_DIR/." "$VERIFY_DIR/"
(
  cd "$VERIFY_DIR/web"
  npm ci
  npm run build
  npm test
)

echo "[4/6] Cloning public repository $PUBLIC_REPO_URL..."
git clone --no-checkout "$PUBLIC_REPO_URL" "$PUBLIC_CLONE"

if git -C "$PUBLIC_CLONE" show-ref --verify --quiet "refs/remotes/origin/$PUBLIC_BRANCH"; then
  echo "Updating existing remote branch origin/$PUBLIC_BRANCH..."
  git -C "$PUBLIC_CLONE" checkout -B "$PUBLIC_BRANCH" "origin/$PUBLIC_BRANCH"
else
  echo "Creating new branch $PUBLIC_BRANCH from origin/$PUBLIC_BASE_BRANCH..."
  git -C "$PUBLIC_CLONE" checkout -b "$PUBLIC_BRANCH" "origin/$PUBLIC_BASE_BRANCH"
fi

TARGET_DIR="$PUBLIC_CLONE/$TARGET_SUBDIR"
mkdir -p "$TARGET_DIR"
rm -rf "$TARGET_DIR/web"
cp "$STAGE_DIR/README.md" "$TARGET_DIR/README.md"
cp "$STAGE_DIR/LICENSE" "$TARGET_DIR/LICENSE"
cp -R "$STAGE_DIR/web" "$TARGET_DIR/web"

git -C "$PUBLIC_CLONE" add -A -- "$TARGET_SUBDIR/README.md" "$TARGET_SUBDIR/LICENSE" "$TARGET_SUBDIR/web"

UNEXPECTED="$(git -C "$PUBLIC_CLONE" diff --cached --name-only | grep -Ev "^${TARGET_SUBDIR}/(README\.md|LICENSE|web/)" || true)"
if [[ -n "$UNEXPECTED" ]]; then
  echo "Unexpected staged paths detected:" >&2
  echo "$UNEXPECTED" >&2
  exit 1
fi

if git -C "$PUBLIC_CLONE" diff --cached --quiet; then
  echo "Public branch $PUBLIC_BRANCH already matches MealNote@$SOURCE_SHORT. Nothing to push."
  exit 0
fi

echo "[5/6] Committing synced files to $PUBLIC_BRANCH..."
COMMIT_MSG="release(mealnote): sync MealNote from MealNote@${SOURCE_SHORT}

Source-Commit: ${SOURCE_SHA}"

git -C "$PUBLIC_CLONE" commit -m "$COMMIT_MSG"
PUBLIC_SHA="$(git -C "$PUBLIC_CLONE" rev-parse HEAD)"

echo "[6/6] Comparing file digests between private export and public tree..."
(
  cd "$STAGE_DIR"
  find ./README.md ./LICENSE ./web -type f | sort | xargs shasum -a 256
) > "$TMP_ROOT/stage.sha256"
(
  cd "$TARGET_DIR"
  find ./README.md ./LICENSE ./web -type f | sort | xargs shasum -a 256
) > "$TMP_ROOT/public.sha256"
diff -u "$TMP_ROOT/stage.sha256" "$TMP_ROOT/public.sha256"

if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "Dry run complete. Staged commit $PUBLIC_SHA was NOT pushed."
  git -C "$PUBLIC_CLONE" show --stat --oneline -1
  exit 0
fi

git -C "$PUBLIC_CLONE" push origin "$PUBLIC_BRANCH"

REMOTE_SHA="$(git -C "$PUBLIC_CLONE" ls-remote origin "refs/heads/$PUBLIC_BRANCH" | awk '{print $1}')"
if [[ "$REMOTE_SHA" != "$PUBLIC_SHA" ]]; then
  echo "Remote SHA mismatch: expected $PUBLIC_SHA, got $REMOTE_SHA" >&2
  exit 1
fi

echo "Published successfully."
echo "Private source SHA : $SOURCE_SHA"
echo "Public release SHA : $PUBLIC_SHA"
echo "Public branch      : $PUBLIC_BRANCH ($PUBLIC_REPO_URL)"
