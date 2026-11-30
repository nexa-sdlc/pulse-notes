# Contributing

- Use [conventional commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:` ...).
- Open pull requests against `main`.
- The required status is **`nexa/check`**, which runs `scripts/check.sh` (`pnpm check`). Run it locally first; for API,
  database or UI changes also run `pnpm check:full` (needs Docker).
- Keep `docs/` true: a change to behaviour, the API or the setup updates the docs in the same pull request.
- Database changes are new migrations (`pnpm db:generate`); never edit an existing one.
- Never commit secrets; this repo is public.

Conventions for people and agents: [NEXA.md](NEXA.md).
