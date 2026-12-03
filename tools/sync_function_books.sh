#!/bin/sh
# The assistant edge function reuses the app's reference parser; keep its copy in step with src/books.ts.
set -e
cd "$(dirname "$0")/.."
{ echo '// Copied from src/books.ts by tools/sync_function_books.sh — edit the original, then re-run.'
  sed 's#^import structure from "./data/structure.json";#import structure from "./structure.json" with { type: "json" };#' src/books.ts; } > supabase/functions/assistant/books.ts
cp src/data/structure.json supabase/functions/assistant/structure.json
