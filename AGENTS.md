# FairShare repository instructions

- Before editing, verify `git rev-parse --show-toplevel`, HEAD and `git status --short`. Work only in the user-approved checkout; never fall back to another repository. Preserve unrelated changes.
- Do not create backup copies, exported ZIPs, logs or generated reports inside tracked source. Use an OS temporary directory. Never commit secrets, local environment files or build artifacts.
- Use existing components, localization and Neo Blue light/dark designs. Check references before creating or replacing modules; avoid duplicate implementations.
- Preserve financial V2 feature gates, SQL history, security policies, standalone migration tools and Edge Function entry points. Static unused reports are not authorization to delete them.
- Run `npm run check:quality` for repository hygiene and `npm run check:ci` for release guards, tests and build. Do not weaken rules, skip tests or raise baselines to conceal regressions. Review baseline changes explicitly; reduce baselines when debt is removed.
- Do not commit, push, deploy, execute production SQL or activate feature flags without user approval. Report changed files and actual verification results; distinguish environment failures.
- Keep project checkpoint updates in the existing Living Project State, not in new tracked handoff reports.
