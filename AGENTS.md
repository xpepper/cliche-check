# AGENTS.md

How to work in this repo.

## Workflow

- Make changes on a branch off `main` and land them through a pull request. Do not push directly to `main`.
- Keep commits focused and use Conventional Commits.

## Verification

Run the test suite and dogfood the checker on the repo docs before committing:

```bash
node --test tests/check-cliches.test.mjs
node scripts/check-cliches.mjs SKILL.md README.md AGENTS.md
```

## Navigation

- Overview, CLI options, and vendored-pattern refresh: [README.md](README.md)
- Agent skill instructions: [SKILL.md](SKILL.md)
