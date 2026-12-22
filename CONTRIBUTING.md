# Contributing

Thank you for helping make bug-report sharing safer. File an issue with a clear explanation and a synthetic example before working on large changes. Small fixes can start with a pull request.

1. Fork the repository and create a branch.
2. Make a focused change with understandable code.
3. Add tests using invented data; never include real credentials or private logs.
4. Run `node --test` from the repository root.
5. Describe the change, edge cases, and potential false positives in your pull request.

New patterns should preserve useful surrounding context when practical. Test positive and negative examples and consider whether redacting a pattern may make troubleshooting harder. Prefer built-in Node.js functionality over dependencies, unless there is a clear benefit.

Please be respectful, stick to technical discussion, and do not disclose others' personal information.
