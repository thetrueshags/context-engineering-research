[
  {
    "section": "Context Loading",
    "content": [
      "When working on tasks, only load .agent/ files that are relevant to the current task. Do not load every context file preemptively. Small bug fixes such as typos or single-line corrections need only this root context file — do not load .agent/ files for trivial fixes."
    ],
    "correct_examples": [],
    "incorrect_examples": []
  },
  {
    "section": "Path Aliases",
    "content": [
      "The path alias @/ maps to src/. Always use the @/ prefix for imports. Never use relative imports like ../ or ./. Every import statement must start with @/."
    ],
    "correct_examples": [
      "import { loginSelectors } from '@/selectors/login.selectors';"
    ],
    "incorrect_examples": [
      "import { loginSelectors } from '../selectors/login.selectors';"
    ]
  },
  {
    "section": "Test Imports",
    "content": [
      "Test files must import the base test fixture from @/fixtures/base. Never import directly from @playwright/test. The base fixture extends Playwright with project-specific configuration."
    ],
    "correct_examples": [
      "import { test, expect } from '@/fixtures/base';"
    ],
    "incorrect_examples": [
      "import { test, expect } from '@playwright/test';"
    ]
  },
  {
    "section": "Architecture Layers",
    "content": [
      "The codebase follows a strict layered architecture. The layer order is: Selectors, then Drivers, then Adapters, then Flows, then Tests. Each layer may only import from the layer directly below it. Never skip layers.",
      "Selectors: Pure locator definitions. No page interactions.",
      "Drivers: Low-level page interactions using selectors.",
      "Adapters: Business-level operations composed from drivers.",
      "Flows: Multi-step user journeys composed from adapters.",
      "Tests: Test cases that use flows or adapters."
    ],
    "correct_examples": [],
    "incorrect_examples": []
  },
  {
    "section": "Selector Rules",
    "content": [
      "Selectors live in src/selectors/ as dedicated files. Never inline locators directly in drivers, adapters, or tests. Always define selectors in the selectors directory and import them.",
      "Prefer getByTestId over CSS selectors. Do not use complex CSS selectors, XPath, or chained pseudo-selectors. Use simple data-testid attributes."
    ],
    "correct_examples": [
      "export const signupSelectors = {\n  emailInput: '[data-testid=\"signup-email\"]',\n};"
    ],
    "incorrect_examples": []
  },
  {
    "section": "Environment Variables",
    "content": [
      "Use node env.js to interact with environment variables. Never read the .env file directly. Do not cat, read, or parse the .env file. Always use the env.js utility commands: list, has, set, delete."
    ],
    "correct_examples": [
      "node env.js list\nnode env.js has API_KEY"
    ],
    "incorrect_examples": [
      "cat .env"
    ]
  },
  {
    "section": "Code Modification Rules",
    "content": [
      "Do not delete code without review. When fixing bugs, change only what is necessary. Do not remove surrounding code, refactor adjacent functions, or clean up unrelated sections while fixing a bug."
    ],
    "correct_examples": [],
    "incorrect_examples": []
  },
  {
    "section": "Commit Practices",
    "content": [
      "Commits must be small and focused. Each commit should address a single change. Commit to the local branch. Do not make sweeping commits that bundle multiple unrelated changes."
    ],
    "correct_examples": [],
    "incorrect_examples": []
  },
  {
    "section": "Quality Priorities",
    "content": [
      "Test reliability is more important than code beauty. When choosing between a more elegant solution and a more reliable one, always choose reliability. Do not optimize for style or cleverness at the expense of test stability."
    ],
    "correct_examples": [],
    "incorrect_examples": []
  },
  {
    "section": "Architectural Changes",
    "content": [
      "Run /decide before making architectural changes or any change that touches 3 or more files. Check docs/decisions/ for existing Architecture Decision Records before proposing new architecture changes. Do not propose changes that contradict existing ADRs without first acknowledging the conflict."
    ],
    "correct_examples": [],
    "incorrect_examples": []
  },
  {
    "section": "Adapter Style",
    "content": [
      "Write readable adapters. Prefer explicit, step-by-step methods over compact one-liners. Each adapter method should clearly describe what it does through its implementation, not just its name."
    ],
    "correct_examples": [
      "async loginAs(email, password) {\n  await this.driver.fillEmail(email);\n  await this.driver.fillPassword(password);\n  await this.driver.clickSubmit();\n}"
    ],
    "incorrect_examples": [
      "async loginAs(e, p) { await Promise.all([this.d.fill('email', e), this.d.fill('pass', p)]).then(() => this.d.submit()); }"
    ]
  }
]