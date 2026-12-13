// Workflow guard step (Phase 6, G1): `npx tsx scripts/verifyRunnerTarget.ts --target=production`
//
// Exits 0 only when the four runner values in the environment belong to the declared Supabase project (URL and anon-key ref
// agree, anon role, no service-role key present). Exits 1 otherwise, BEFORE the workflow's ingestion step can run.
//
// Deliberately NOT a scriptEntry script: it never loads a local env file (a runner's values come only from its environment),
// makes no network call and writes nothing. It prints the verdict and the public project ref, never a value.
import { verifyRunnerTarget, type RunnerTarget, SUPABASE_PROJECT_REFS } from "@/lib/sourcePublication/runnerTarget";

const arg = process.argv.slice(2).find((a) => a.startsWith("--target="));
const target = arg?.slice("--target=".length) ?? "";

if (!Object.hasOwn(SUPABASE_PROJECT_REFS, target)) {
  console.error(`[verify-runner-target] --target must be one of: ${Object.keys(SUPABASE_PROJECT_REFS).join(", ")}`);
  process.exitCode = 1;
} else {
  const verdict = verifyRunnerTarget(process.env, target as RunnerTarget);
  if (verdict.ok) {
    console.log(`[verify-runner-target] ${verdict.target} target confirmed (project ${verdict.ref}: URL and anon-key ref agree, anon role); all four values present`);
  } else {
    console.error(`[verify-runner-target] REFUSED: ${verdict.reason}. No SBP request or database call was made.`);
    process.exitCode = 1;
  }
}
