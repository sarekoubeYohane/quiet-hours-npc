import '../tooling/verification/no-network.mjs';
import { spawnSync } from 'node:child_process';

// Preserve caller options and preload the same network boundary in all child
// processes, including the temporary-build runners' own Node test children.
const preload = new URL('../tooling/verification/no-network.mjs', import.meta.url).href;
const env = { ...process.env, NODE_OPTIONS: [process.env.NODE_OPTIONS, `--import=${JSON.stringify(preload)}`].filter(Boolean).join(' ') };
for (const args of [
  ['tests/run-activities.mjs'],
  ['tests/run-auth.mjs'],
  ['--test', 'tests/character-templates.test.mjs', 'tests/scene-templates.test.mjs', 'tests/character-drafts.test.mjs', 'tests/character-cards.test.mjs', 'tests/example-content.test.mjs', 'tests/example-content-ui.test.mjs', 'tests/built-in-scene-openings.test.mjs', 'tests/built-in-scene-rules.test.mjs', 'tests/built-in-scenes-ui.test.mjs', 'tests/model-settings.test.mjs', 'tests/world-saves-migration.test.mjs', 'tests/versioned-d100.test.mjs', 'tests/opening-wizard.test.mjs', 'tests/opening-authoring.test.mjs', 'tests/opening-ui.test.mjs', 'tests/ai-opening-arrangement.test.mjs', 'tests/account-origin-surfaces.test.mjs', 'tests/model-transport-boundary.test.mjs'],
  ['--test', 'tests/auth-workerd.test.mjs', 'tests/model-keys-workerd.test.mjs', 'tests/migration-gate.test.mjs', 'tooling/experiments/check-autonomous-demand-211.test.mjs'],
  // Source-pin counterexamples deliberately alter and restore local sources.
  // Finish every Worker/migration reader before this isolated test process.
  ['--test', 'tooling/experiments/pursuit-runner-228.test.mjs'],
]) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit', env });
  if (result.status !== 0) {
    process.exitCode = result.status ?? 1;
    break;
  }
}
