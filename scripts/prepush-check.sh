#!/usr/bin/env bash
# ============================================================================
# CricScore Pre-Push Security, Cloudflare Config & N+1 Audit Script
# Non-destructive: never modifies git history or prints secret values.
# ============================================================================

set -u

ERRORS=0
WARNINGS=0

pass() { printf "  [PASS] %s\n" "$1"; }
warn() { printf "  [WARN] %s\n" "$1"; WARNINGS=$((WARNINGS + 1)); }
fail() { printf "  [FAIL] %s\n" "$1"; ERRORS=$((ERRORS + 1)); }

echo "============================================================"
echo " CricScore Pre-Push Audit (Secrets · Env · Cloudflare · N+1)"
echo "============================================================"

# ----------------------------------------------------------------------------
# 1. Tracked & Staged Secret Scan
# ----------------------------------------------------------------------------
echo ""
echo "1) Tracked sensitive files & staged secret patterns..."

TRACKED_SENSITIVE=$(
  git ls-files 2>/dev/null \
    | grep -E '(^|/)\.env($|\.)|(^|/)\.dev\.vars$|(^|/)\.cf-secrets\.env$|\.(pem|key|p12|pfx)$|credentials.*\.json$|service[-_]?account.*\.json$|service[-_]?role.*\.json$|\.js\.map$' \
    | grep -vE '(^|/)\.env\.example$' \
    || true
)
if [ -n "$TRACKED_SENSITIVE" ]; then
  while IFS= read -r file; do
    [ -n "$file" ] && fail "Tracked sensitive file detected: $file"
  done <<< "$TRACKED_SENSITIVE"
else
  pass "No .env*, .dev.vars, key/cert, service-role JSON, or .map files tracked."
fi

# Inspect staged additions only (never print matched secret values)
STAGED_FILES=$(git diff --cached --name-only --diff-filter=ACM 2>/dev/null || true)
STAGED_SECRET_HITS=0
if [ -n "$STAGED_FILES" ]; then
  while IFS= read -r file; do
    [ -z "$file" ] && continue
    [ ! -f "$file" ] && continue
    # Skip self so regex definitions do not trigger false positives
    [ "$file" = "scripts/prepush-check.sh" ] && continue

    ADDED_LINES=$(git diff --cached -U0 -- "$file" 2>/dev/null | grep -E '^\+[^+]' || true)
    [ -z "$ADDED_LINES" ] && continue

    if printf "%s\n" "$ADDED_LINES" | grep -Eq 'SUPABASE_SERVICE_ROLE_KEY[[:space:]]*[:=][[:space:]]*["'\'']?[A-Za-z0-9._-]{20,}'; then
      fail "Staged diff in $file contains a hardcoded SUPABASE_SERVICE_ROLE_KEY value."
      STAGED_SECRET_HITS=$((STAGED_SECRET_HITS + 1))
    fi
    if printf "%s\n" "$ADDED_LINES" | grep -Eq -e '-----BEGIN (RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----'; then
      fail "Staged diff in $file contains a private key block."
      STAGED_SECRET_HITS=$((STAGED_SECRET_HITS + 1))
    fi
    if printf "%s\n" "$ADDED_LINES" | grep -Eq '(sk_live_[0-9a-zA-Z]{16,}|rk_live_[0-9a-zA-Z]{16,}|whsec_[0-9a-zA-Z]{16,})'; then
      fail "Staged diff in $file contains a payment/webhook secret key."
      STAGED_SECRET_HITS=$((STAGED_SECRET_HITS + 1))
    fi
    if printf "%s\n" "$ADDED_LINES" | grep -Eq '(ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|sbp_[A-Za-z0-9]{20,})'; then
      fail "Staged diff in $file contains an API/cloud access token."
      STAGED_SECRET_HITS=$((STAGED_SECRET_HITS + 1))
    fi
  done <<< "$STAGED_FILES"
fi

if [ "$STAGED_SECRET_HITS" -eq 0 ]; then
  pass "No high-risk secret patterns found in staged diffs."
fi

# ----------------------------------------------------------------------------
# 2. Client Bundle & NEXT_PUBLIC_* Env Leak Check
# ----------------------------------------------------------------------------
echo ""
echo "2) Client bundle & NEXT_PUBLIC_* secret exposure..."

SCAN_DIRS=()
for d in src app components; do
  [ -d "$d" ] && SCAN_DIRS+=("$d")
done

CLIENT_LEAK_HITS=0
if [ "${#SCAN_DIRS[@]}" -gt 0 ]; then
  # 2a. Forbidden NEXT_PUBLIC_* secret env names
  NEXT_PUB_SECRETS=$(grep -rnE 'NEXT_PUBLIC_[A-Z0-9_]*(SERVICE_ROLE|PRIVATE_KEY|JWT_SECRET|SECRET_KEY|TOTP_SECRET)' "${SCAN_DIRS[@]}" 2>/dev/null || true)
  if [ -n "$NEXT_PUB_SECRETS" ]; then
    while IFS= read -r hit; do
      [ -n "$hit" ] && fail "Public env leak: ${hit%%:*} (line $(printf "%s" "$hit" | cut -d: -f2))"
      CLIENT_LEAK_HITS=$((CLIENT_LEAK_HITS + 1))
    done <<< "$NEXT_PUB_SECRETS"
  fi

  # 2b. Client components ("use client") referencing server-only secrets/clients
  CLIENT_FILES=$(grep -rlE '^["'\'']use client["'\''];?' "${SCAN_DIRS[@]}" 2>/dev/null || true)
  if [ -n "$CLIENT_FILES" ]; then
    while IFS= read -r cfile; do
      [ -z "$cfile" ] && continue
      if grep -Eq 'SUPABASE_SERVICE_ROLE_KEY|service_role|JWT_SECRET|getSupabaseServerClient|cloudflare-env' "$cfile"; then
        fail "Client component references server-only secret or binding: $cfile"
        CLIENT_LEAK_HITS=$((CLIENT_LEAK_HITS + 1))
      fi
    done <<< "$CLIENT_FILES"
  fi
fi

if [ "$CLIENT_LEAK_HITS" -eq 0 ]; then
  pass "No NEXT_PUBLIC_* secret names or service_role bindings in client code."
fi

# ----------------------------------------------------------------------------
# 3. Cloudflare / Wrangler Config Placeholder Check (APIError [10042])
# ----------------------------------------------------------------------------
echo ""
echo "3) Cloudflare / Wrangler config placeholder ID check..."

CF_CONFIGS=()
for cfg in wrangler.toml wrangler.json wrangler.jsonc cloudflare.config.ts cloudflare.config.mjs; do
  [ -f "$cfg" ] && CF_CONFIGS+=("$cfg")
done

CF_PLACEHOLDER_HITS=0
if [ "${#CF_CONFIGS[@]}" -eq 0 ]; then
  warn "No wrangler.* or cloudflare.config.* found."
else
  for cfg in "${CF_CONFIGS[@]}"; do
    HITS=$(grep -nE 'YOUR_KV_NAMESPACE_ID|YOUR_D1_DATABASE_ID|YOUR_CLOUDFLARE_ACCOUNT_ID|YOUR_[A-Z0-9_]+|REPLACE_ME|<[A-Z0-9_ -]*ID[A-Z0-9_ -]*>' "$cfg" || true)
    if [ -n "$HITS" ]; then
      while IFS= read -r hit; do
        [ -n "$hit" ] && fail "Placeholder ID in $cfg (line ${hit%%:*}): will trigger Cloudflare APIError [10042]"
        CF_PLACEHOLDER_HITS=$((CF_PLACEHOLDER_HITS + 1))
      done <<< "$HITS"
    fi
  done
  if [ "$CF_PLACEHOLDER_HITS" -eq 0 ]; then
    pass "Checked (${CF_CONFIGS[*]}): zero placeholder KV/D1/Account IDs."
  fi
fi

# ----------------------------------------------------------------------------
# 4. N+1 Query Heuristic Scan (Manual Review Warnings)
# ----------------------------------------------------------------------------
echo ""
echo "4) N+1 async query heuristic scan (manual review)..."

N1_DIRS=()
for d in src app lib server; do
  [ -d "$d" ] && N1_DIRS+=("$d")
done

N1_COUNT=0
if [ "${#N1_DIRS[@]}" -gt 0 ]; then
  # Scan TS/TSX/JS files for `await` DB/Supabase/fetch inside `for`/`while` loops
  # or `.map(async` paired with Supabase `.from(` / `fetch(`.
  N1_FINDINGS=$(
    find "${N1_DIRS[@]}" -type f \( -name '*.ts' -o -name '*.tsx' -o -name '*.js' -o -name '*.mjs' \) \
      ! -path '*/node_modules/*' ! -name '*.test.*' ! -name '*.spec.*' -print0 \
    | xargs -0 awk '
      BEGIN { in_loop = 0; loop_depth = 0; loop_line = 0 }
      FNR == 1 { in_loop = 0; loop_depth = 0; loop_line = 0 }
      {
        line = $0
        # Detect start of a for / while loop
        if (!in_loop && line ~ /(^|[[:space:];{}])(for|while)[[:space:]]*\(/) {
          in_loop = 1
          loop_depth = 0
          loop_line = FNR
        }
        if (in_loop) {
          opens = gsub(/\{/, "{", line)
          closes = gsub(/\}/, "}", line)
          loop_depth += (opens - closes)
          if (line ~ /await[[:space:]]+.*(\.from\(|\.rpc\(|fetch\(|getTeamById\(|getPlayerById\(|getMatchById\(|findUserById\()/) {
            printf "%s:%d (await inside loop started at line %d)\n", FILENAME, FNR, loop_line
          }
          if (loop_depth <= 0 && FNR > loop_line) {
            in_loop = 0
            loop_depth = 0
          }
        }
        # Flag .map(async (...) => ... .from( / fetch( on same line
        if (line ~ /\.map\([[:space:]]*async/ && line ~ /(\.from\(|\.rpc\(|fetch\()/) {
          printf "%s:%d (async .map with DB/fetch call)\n", FILENAME, FNR
        }
      }
    ' 2>/dev/null || true
  )

  if [ -n "$N1_FINDINGS" ]; then
    while IFS= read -r finding; do
      [ -z "$finding" ] && continue
      warn "Potential N+1 pattern: $finding"
      N1_COUNT=$((N1_COUNT + 1))
    done <<< "$N1_FINDINGS"
  fi
fi

if [ "$N1_COUNT" -eq 0 ]; then
  pass "No obvious per-item await DB/fetch loops detected."
fi

# ----------------------------------------------------------------------------
# Summary
# ----------------------------------------------------------------------------
echo ""
echo "============================================================"
printf " Result: %d error(s), %d warning(s)\n" "$ERRORS" "$WARNINGS"
echo "============================================================"

if [ "$ERRORS" -gt 0 ]; then
  echo "Pre-push audit FAILED. Resolve all [FAIL] items before pushing."
  exit 1
fi

echo "Pre-push audit PASSED."
exit 0
