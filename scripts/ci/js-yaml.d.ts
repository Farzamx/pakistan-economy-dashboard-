// Minimal typing for js-yaml (present via @eslint/eslintrc; used only by scripts/ci/workflowFailurePropagation.test.ts to read the
// workflow files). Declared locally so no new dependency or lockfile change is needed.
declare module "js-yaml" {
  export function load(input: string): unknown;
  const jsYaml: { load: typeof load };
  export default jsYaml;
}
