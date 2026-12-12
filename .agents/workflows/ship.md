# ship

Commit and push the current work safely.

1. Run `git status` and `git diff --stat`. List the changed files in your reply.
2. Check the diff for secrets, `.env` files, API keys, tokens, private URLs, and large binaries. If any are present, stop and tell me.
3. Run the project's checks if they exist: lint, typecheck, tests, build. If a check fails, fix it or tell me why it can't be fixed now.
4. Stage changes in logical groups and make Conventional Commits (`type(scope): summary`). See `docs/05-git-workflow.md` for types and scopes.
5. Confirm you are on a feature branch, not `main` (unless the prompt says otherwise).
6. `git push -u origin <current-branch>`.
7. If GitHub CLI (`gh`) is installed and authenticated, open a pull request with a summary and acceptance-criteria checklist. Otherwise print the compare URL.
8. Do not merge. Report: branch name, commit list (`git log --oneline main..HEAD`), PR link, what you verified, and open questions.
