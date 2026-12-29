# CLAUDE.md

## Tests

`lake` and `lean` must be on `PATH`; elan installs them in `~/.elan/bin`.

```sh
node --test test/
node --test --test-name-pattern='<part of a test name>' test/
```

## Changing the skill

Do not make `check.mjs` trust anything in a design directory, because agents wrote it. If you change what it accepts, update the rules in `references/proving.md` to match.

After changing a file in `assets/project/`, replace its copy in every existing design, or `check` fails on them.
