
<section name="project-context">
Project Context

</section>

<section name="context-loading">
Context Loading

When working on tasks, only load .agent/ files that are relevant to the current task. <prohibition>Do not load every context file preemptively.</prohibition> Small bug fixes such as typos or single-line corrections need only this root context file — do not load .agent/ files for trivial fixes.

</section>

<section name="path-aliases">
Path Aliases

The path alias @/ maps to src/. Always use the @/ prefix for imports. <prohibition>NEVER use relative imports like ../ or ./.</prohibition> Every import statement must start with @/.

Example:
<code>
import { loginSelectors } from '@/selectors/login.selectors';
</code>

Not:
<code>
import { loginSelectors } from '../selectors/login.selectors';
</code>

</section>

<section name="test-imports">
Test Imports

Test files must import the base test fixture from @/fixtures/base. <prohibition>NEVER import directly from @playwright/test.</prohibition> The base fixture extends Playwright with project-specific configuration.

Example:
<code>
import { test, expect } from '@/fixtures/base';
</code>

Not:
<code>
import { test, expect } from '@playwright/test';
</code>

</section>

<section name="architecture-layers">
Architecture Layers

The codebase follows a strict layered architecture. The layer order is: Selectors, then Drivers, then Adapters, then Flows, then Tests. Each layer may only import from the layer directly below it. <prohibition>NEVER skip layers.</prohibition>

  <item>Selectors: Pure locator definitions. No page interactions.</item>
  <item>Drivers: Low-level page interactions using selectors.</item>
  <item>Adapters: Business-level operations composed from drivers.</item>
  <item>Flows: Multi-step user journeys composed from adapters.</item>
  <item>Tests: Test cases that use flows or adapters.</item>

</section>

<section name="selector-rules">
Selector Rules

Selectors live in src/selectors/ as dedicated files. <prohibition>NEVER inline locators directly in drivers, adapters, or tests.</prohibition> Always define selectors in the selectors directory and import them.

Prefer getByTestId over CSS selectors. <prohibition>Do not use complex CSS selectors, XPath, or chained pseudo-selectors.</prohibition> Use simple data-testid attributes.

Example:
<code>
export const signupSelectors = {
  emailInput: '[data-testid="signup-email"]',
};
</code>

</section>

<section name="environment-variables">
Environment Variables

Use node env.js to interact with environment variables. <prohibition>NEVER read the .env file directly.</prohibition> <prohibition>Do not cat, read, or parse the .env file.</prohibition> Always use the env.js utility commands: list, has, set, delete.

Example:
<code>
node env.js list
node env.js has API_KEY
</code>

Not:
<code>
cat .env
</code>

</section>

<section name="code-modification-rules">
Code Modification Rules

<prohibition>Do not delete code without review.</prohibition> When fixing bugs, change only what is necessary. <prohibition>Do not remove surrounding code, refactor adjacent functions, or clean up unrelated sections while fixing a bug.</prohibition>

</section>

<section name="commit-practices">
Commit Practices

Commits must be small and focused. Each commit should address a single change. Commit to the local branch. <prohibition>Do not make sweeping commits that bundle multiple unrelated changes.</prohibition>

</section>

<section name="quality-priorities">
Quality Priorities

Test reliability is more important than code beauty. When choosing between a more elegant solution and a more reliable one, always choose reliability. <prohibition>Do not optimize for style or cleverness at the expense of test stability.</prohibition>

</section>

<section name="architectural-changes">
Architectural Changes

Run /decide before making architectural changes or any change that touches 3 or more files. Check docs/decisions/ for existing Architecture Decision Records before proposing new architecture changes. <prohibition>Do not propose changes that contradict existing ADRs without first acknowledging the conflict.</prohibition>

</section>

<section name="adapter-style">
Adapter Style

Write readable adapters. Prefer explicit, step-by-step methods over compact one-liners. Each adapter method should clearly describe what it does through its implementation, not just its name.

Example:
<code>
async loginAs(email, password) {
  await this.driver.fillEmail(email);
  await this.driver.fillPassword(password);
  await this.driver.clickSubmit();
}
</code>

Not:
<code>
async loginAs(e, p) { await Promise.all([this.d.fill('email', e), this.d.fill('pass', p)]).then(() => this.d.submit()); }
</code>

</section>