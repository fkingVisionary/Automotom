# Reference models

Disposable, executable models used to verify designs before they are implemented. They are not part
of the workspace, are not imported by any package, and are not production code. Each has its own
`package.json`, lockfile and scripts, and the root gate does not run them (the root ESLint
configuration ignores this directory). Delete a model's directory to remove it.

- `p0-013/`: the P0-013 governance rules and the PostgreSQL protocol of its section 12.9.
