<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->

# v0 previews: which app to run

This repo is a monorepo, and one v0 project exists per app. When you are working in v0, find the row for the current v0 project name and follow it. Do not ask the user which app to run, and never run `turbo run dev` (that starts every app).

| v0 project     | Run this only                      | Open preview at |
| -------------- | ---------------------------------- | --------------- |
| brand-wadzzo   | `pnpm --filter @wadzzo/brand dev`  | `/pins`         |
| market-wadzzo  | `pnpm --filter @wadzzo/market dev` | `/`             |
| ar-wadzzo      | `pnpm --filter @wadzzo/ar dev`     | `/map`          |
| brand-clinton  | `pnpm --filter @wadzzo/brand dev`  | `/pins`         |
| ar-clinton     | `pnpm --filter @wadzzo/ar dev`     | `/map`          |

The Clinton County projects (brand-clinton, ar-clinton) run the same apps as Wadzzo. The Clinton branding comes from `PLATFORM_SLUG=clintoncounty`, which the v0 project already provides. Do not set or change it, and never create a separate Clinton copy of the code (a platform is configuration, see `docs/PLATFORMS.md`).

If the project name is not in the table, or the environment variable `V0_APP` is set (`brand`, `market` or `ar`), use `V0_APP` to pick the row.

Rules for every chat:

1. At the start, `git pull origin main`, then start the one app above and open its preview page. Restart that same app after pulling new commits.
2. Only edit files under that app's folder (`apps/<app>`) and the shared `packages/*` it imports. Do not touch other apps.
3. Sign-in works in the preview pane with email and wallet only. Google and Apple sign-in do not work on v0 preview hosts.
4. The user is not a developer. Explain changes in plain language, and commit and push to `main` only when they ask you to.
