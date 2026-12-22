# Changelog

## 0.3.0 — Security hardening and batch workflows

- Redacts equals-sign authorization values and folded sensitive header continuations.
- Detects sensitive JSON property names with collision-safe renaming; strict mode checks safe-integer numeric cards and explicitly named card fields.
- Directory batch CLI with automatic JSON/JSONL format selection, recursive option, exclusive output directories, bounded inputs and numbered outputs.
- Offline Studio multi-file review with confirmation per file and dependency-free ZIP export; export blocked if any file fails or is not explicitly reviewed.
- Counts-only batch manifests without original filenames, and 32 passing local regression tests, including ZIP structure and review workflow tests.


## 0.2.0 — Studio and developer workflows

- Standalone offline Studio with original/output panes, file import, demo, configurable detection, count summary, clipboard and download.
- Expanded provider-token, HTTP header, URL query, and credential-field coverage.
- Balanced and strict profiles; optional IPv4, selected IPv6, phone and Luhn-valid card patterns.
- JSON/JSONL processing and exact custom literals via validated local config.
- CLI check mode with counts-only reports and match-specific exit code; composite GitHub Action.
- Regression tests for structured input, config, check mode and bundled Studio behavior.

## 0.1.0 — Initial release

- Dependency-free JavaScript library and command-line utility.
- File/stdin input, exclusive file creation, standard redaction patterns, optional IPv4, and counts-only reports.
- Tests and multi-platform GitHub Actions workflow.
