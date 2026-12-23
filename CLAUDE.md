@AGENTS.md

## Claude Code

- **Checking.** Run the tests for what you changed, once. Run the full suite once at the end. Don't benchmark, compare old and new, or re-run passing tests unless asked. For a bug that is hard to reproduce, or a risky change (moving user data, native player, release files), check as much as you need to.
- **Scope.** Do what was asked. List other work worth doing at the end and leave it alone. When the request is open ("find what is worth improving"), pick, do it, and say what was picked.
- **Rounds.** Screens the owner will look at get a second round: take the screenshots, have a fresh agent that did not build it criticise them, fix, stop after two. Small fixes stop when their test passes.
- **Independent thinking.** Don't just trust or obey other agents. A finding is a claim until its code path or a run shows it.
- **Updates.** Say the plan in a sentence or two before starting, then a short line when a major part starts, the plan changes or something slow is launched.
- **Pictures from the owner** are the specification. Read every label in them; say what in them does not match the code or each other.
- **Unclear requests.** Do everything that does not depend on the answer first; ask in one short list, each question with the default that will be used if there is no reply.
