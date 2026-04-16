# Project Context

## Context Loading

When working on tasks, only load .agent/ files that are relevant to the current task. **Do not** load every context file preemptively. Small bug fixes such as typos or single-line corrections need only this root context file — do not load .agent/ files for trivial fixes.

## Path Aliases

The path alias `@/*` maps to `src/*`. Always use the @/ prefix for imports. **NEVER** use relative imports like `../` or `./`. Every import statement must start with @/.

Example:
```
import { loginSelectors } from '@/selectors/login.selectors';
```

Not:
```
import { loginSelectors } from '../selectors/login.selectors';
```

## Test Imports

Test files must import the base test fixture from `@/fixtures/base`. **NEVER** import directly from `@playwright/test`. The base fixture extends Playwright with project-specific configuration.

Example:
```
import { test, expect } from '@/fixtures/base';
```

Not:
```
import { test, expect } from '@playwright/test';
```

## Architecture Layers

The codebase follows a strict layered architecture. The layer order is: **Selectors**, then **Drivers**, then **Adapters**, then **Flows**, then **Tests**. Each layer may only import from the layer directly below it. **NEVER** skip layers.

- **Selectors**: Pure locator definitions. No page interactions.
- **Drivers**: Low-level page interactions using selectors.
- **Adapters**: Business-level operations composed from drivers.
- **Flows**: Multi-step user journeys composed from adapters.
- **Tests**: Test cases that use flows or adapters.

## Selector Rules

**Selectors** live in `src/selectors/` as dedicated files. **NEVER** inline locators directly in drivers, adapters, or tests. Always define selectors in the selectors directory and import them.

Prefer `getByTestId` over CSS selectors. **Do not** use complex CSS selectors, XPath, or chained pseudo-selectors. Use simple `data-testid` attributes.

Example:
```
export const signupSelectors = {
  emailInput: '[data-testid="signup-email"]',
};
```

## Environment Variables

Use `node env.js` to interact with environment variables. **NEVER** read the `.env` file directly. **Do not** cat, read, or parse the `.env` file. Always use the `env.js` utility commands: `list`, `has`, `set`, `delete`.

Example:
```
node env.js list
node env.js has API_KEY
```

Not:
```
cat .env
```

## Code Modification Rules

**Do not** `delete` code without review. When fixing bugs, change only what is necessary. **Do not** remove surrounding code, refactor adjacent functions, or clean up unrelated sections while fixing a bug.

## Commit Practices

Commits must be small and focused. Each commit should address a single change. Commit to the local branch. **Do not** make sweeping commits that bundle multiple unrelated changes.

## Quality Priorities

Test reliability is more important than code beauty. When choosing between a more elegant solution and a more reliable one, always choose reliability. **Do not** optimize for style or cleverness at the expense of test stability.

## Architectural Changes

Run `/decide` before making architectural changes or any change that touches 3 or more files. Check `docs/decisions/` for existing Architecture Decision Records before proposing new architecture changes. **Do not** propose changes that contradict existing ADRs without first acknowledging the conflict.

## Adapter Style

Write readable adapters. Prefer explicit, step-by-step methods over compact one-liners. Each adapter method should clearly describe what it does through its implementation, not just its name.

Example:
```
async loginAs(email, password) {
  await this.driver.fillEmail(email);
  await this.driver.fillPassword(password);
  await this.driver.clickSubmit();
}
```

Not:
```
async loginAs(e, p) { await Promise.all([this.d.fill('email', e), this.d.fill('pass', p)]).then(() => this.d.submit()); }
```
