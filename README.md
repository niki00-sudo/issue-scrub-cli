# IssueScrub

**Local-first log redaction for developers, support teams, and open-source maintainers.**

IssueScrub detects common sensitive patterns in diagnostic logs and structured records, replacing matches with readable markers. It includes a CLI, a JavaScript library, a standalone offline Studio, directory batch workflows, and a GitHub Actions check. No dependencies or remote processing are required.

> **Important:** IssueScrub is a best-effort redaction utility, not a complete security boundary. It can miss sensitive data and can remove legitimate information. Always review the entire output before sharing. Rotate or revoke any leaked credentials.

## Quick start: offline Studio

1. Download or clone this repository.
2. Open `studio/index.html` in a current desktop browser. No server, package installation, or internet connection is required.
3. Paste or load a UTF-8 log file, select a detection profile and input format, then click **Redact logs**.
4. Review the output and match breakdown before copying or downloading it.

Studio stores the input in page memory only, has no remote assets or network calls, and limits input to 1 MiB. Clipboard and downloads are browser-controlled; if clipboard access is unavailable, select and copy the output manually. Use the CLI for larger files. The page is generated from the same engine used by the CLI.

### Studio batch workspace

1. Choose **Select files** in the batch workspace, or drop multiple supported files on the original-input pane.
2. Choose detection settings and **Redact batch**. JSON and JSON Lines are recognized by extension; other supported files are treated as text.
3. Click **Review** for each successful file, inspect the entire original and redacted output, then explicitly mark it **Reviewed**.
4. Click **Export ZIP** when every selected file has processed successfully and been reviewed. The archive includes numbered sanitized files and `batch-report.json` with counts only; it does not include the input files or their original names.

Studio batch limits: up to 25 files, 1 MiB per file, 8 MiB input total, and 32 MiB export. Failed files block archive export. If settings change, review confirmations are cleared and the batch must be processed again. All processing remains in browser memory. Clear the workspace after use.

## Quick start: CLI

Requires Node.js 18+ (a currently supported LTS version is recommended). Run from the repository root:

```sh
node bin/issue-scrub.js examples/demo.txt --report
node bin/issue-scrub.js examples/demo.txt --profile strict --output scrubbed.txt --report
node bin/issue-scrub.js examples/records.jsonl --format jsonl --profile strict --report
node bin/issue-scrub.js examples/clean.txt --check
node bin/issue-scrub.js --batch examples --output-dir scrubbed-batch --profile strict
```

The CLI can be installed locally with `npm install -g .`, after which the command is `issue-scrub`. The package is not assumed to be published to a public registry.

### Command reference

| Option | Behavior |
| --- | --- |
| `[file]` or `-` | Reads UTF-8 text from a file or stdin. |
| `-o`, `--output <file>` | Writes a new file; never overwrites an existing file. |
| `--report` | Counts-only JSON report on stderr. |
| `--check` | Suppresses content output and reports counts; fails if matches are found. |
| `--batch <directory>` | Scans supported files in a directory; determines JSON/JSONL format by extension unless overridden. |
| `--output-dir <new-directory>` | Exclusive batch output directory, outside the input directory. |
| `--recursive` | Includes subdirectories in batch mode (skips hidden entries and symbolic links). |
| `--profile balanced\|strict` | Balanced defaults to credentials, headers and common path/email patterns; strict adds optional personal/network patterns. |
| `--format text\|json\|jsonl` | Selects plain-text, JSON, or JSON Lines processing. |
| `--config <file>` | Uses a local JSON config; explicit CLI flags take precedence. |
| `--ip` | Includes supported IP patterns. |
| `--help`, `--version` | Show command information. |

Exit codes: `0` success (or no matches in check mode), `1` invalid input or execution error, `2` at least one supported match found in check mode. Check mode never emits original content or scrubbed text and cannot be combined with `--output`. Both file and stdin inputs are limited to 16 MiB. Invalid UTF-8 or binary input is rejected.

### CLI batch processing

```sh
node bin/issue-scrub.js --batch examples --output-dir sanitized-results --profile strict
node bin/issue-scrub.js --batch examples --recursive --check
```

Batch processing supports `.txt`, `.log`, `.json`, `.jsonl`, `.ndjson`, `.csv`, `.md`, `.xml`, `.yaml`, and `.yml`; only JSON and JSONL have dedicated structured parsing. Other formats are treated as text, not parsed schemas. The input directory is never modified. The output parent must exist, the output directory must be new, and it must be outside the input directory. Numbered sanitized output files and `batch-report.json` contain no original filenames. The report also goes to stderr. No input paths or values are printed. Check mode writes nothing and exits `2` on matches or `1` on processing failures; `--output-dir` is not allowed with check mode. If a normal batch contains a failed file, successful output files and a failure-count report remain, and the exit code is `1`. Review each output before sharing.

Limits: 500 eligible files, 16 MiB per file, 128 MiB total input, 256 MiB sanitized output, 10,000 visited entries and 16 nested directory levels. Hidden entries and symlinks are skipped. Use stable local input directories; do not allow untrusted processes to change them during a scan.

### Example configuration

```json
{
  "profile": "strict",
  "format": "text",
  "redactIp": true,
  "redactPhone": false,
  "redactCards": true,
  "customLiterals": ["fictional-private-project", "demo-internal-host"]
}
```

```sh
node bin/issue-scrub.js examples/demo.txt --config examples/rules.example.json
```

Use only exact custom literals (3–128 characters, maximum 50; case-sensitive). No custom executable regular expressions are accepted. Treat a real configuration file as sensitive, because it may contain private literals; never commit it. Use independent configuration files for different workflows.

## Use as a JavaScript library

```js
import { scrub } from './src/scrub.js';

const result = scrub('Email: developer@example.test', {
  profile: 'strict',
  customLiterals: ['fictional-internal-name']
});
console.log(result.text); // Email: [REDACTED:EMAIL]
console.log(result.counts); // { email: 1 }
```

`validateOptions(options)` validates and normalizes rule configuration. No API sends network requests or modifies the input file.

## GitHub Actions

A composite action is included and tested as a local workflow step. After publishing this repository and creating a release tag, other workflows can reference that repository/tag; until then use a local action in a checkout:

```yaml
steps:
  - uses: actions/checkout@v4
  - uses: actions/setup-node@v4
    with:
      node-version: 24
  - uses: ./
    with:
      file: examples/clean.txt
      profile: balanced
      format: text
```

The action invokes check mode. It prints category counts only and fails the step when it detects a match. It must not be treated as an exhaustive security scanner or used as justification for posting real private logs to a workflow. Prefer synthetic fixtures and private pre-publication tooling. Do not upload raw input as a workflow artifact.

## Detection coverage

| Category | Balanced | Strict |
| --- | --- | --- |
| Common provider token patterns, JWTs, PEM private-key blocks | Yes | Yes |
| Sensitive HTTP headers (including equals-sign and folded forms) and credential assignments | Yes | Yes |
| URL userinfo and named URL query secrets | Yes | Yes |
| Email addresses and local path usernames | Yes | Yes |
| Common IPv4 and pure IPv6 formats | Optional | Enabled |
| International/labeled phone patterns | Optional | Enabled |
| Luhn-valid possible payment-card numbers, safe-integer JSON card candidates, and named JSON card fields | Optional | Enabled |
| User-supplied exact literals | If configured | If configured |

## Known limitations

- Pattern-based detection is necessarily incomplete: encoded, split, obfuscated, or novel secrets; uncommon identifiers; names and physical addresses; some IP and phone formats; and secrets in unexpected contexts can remain.
- Text mode is not a general-purpose parser. A sensitive header may consume the remainder of a line and whitespace-prefixed continuation lines to avoid partial disclosure. This can remove unrelated indented diagnostics. Use structured mode when the input is valid JSON or JSONL.
- Structured mode parses and reserializes records, so whitespace changes and duplicate keys may collapse. JavaScript JSON number precision applies; sensitive values may change type to redaction strings. Detected sensitive values inside property names are masked and collision-suffixed as needed, which changes affected schemas. Named card-number fields are masked in strict mode, and safe integers are checked with Luhn; arbitrary large, rounded numeric fields may still be missed.
- Strict profiles can mistake version strings, identifiers, or unrelated digit groups for sensitive data. Luhn matching does not prove that a number is a real payment card.
- Input is loaded into memory within documented limits. This is not a service for arbitrary untrusted documents, encrypted/binary files, adversarial concurrent filesystem changes, or large production datasets.
- Output is not proof of anonymization, regulatory compliance, or security. It requires human review; a zero-count report does not certify safety.

## Development

```sh
node scripts/build-studio.js
node --test
```

The generated `studio/index.html` is committed so it works offline. Tests cover the engine, CLI, and bundled Studio behavior in a simulated DOM; CI is configured for Windows, macOS, Linux and Node.js 20, 22, and 24. See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## Roadmap

- Configurable allowlists and precise reviewable per-match controls (batch review currently works per file).
- Broader structured format support, detection quality measurement, and defenses against adversarial inputs.
- Editor integrations and packaged desktop distribution after real-world validation.

MIT licensed. Independent project, unaffiliated with GitHub or Anthropic.
