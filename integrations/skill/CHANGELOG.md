# Skill changes

## 1.2.9

- Updated packaged Skill files: `module.json`, `slothvault-mcp/SKILL.md`, `slothvault-mcp/references/article-workflow.md`, `slothvault-mcp/references/document-objects.md`, `slothvault-mcp/references/native-workflows.md`, `slothvault-mcp/references/project-documentation.md`, `slothvault-mcp/references/project-materials.md`, `slothvault-mcp/references/technical-writing.md`.

## 1.2.8

- Reformat the Skill entry and its reference guides.

## 1.2.7

- Require MCP 6 Document v1 objects for all body writes; document conversion, validation, native chart blocks and v3/v4
  publication integrity.
- Check native document bundles and article JSON offline without counting chart options as prose.

## 1.2.6

- Discover and validate Markdown charts, counters, motion and layout extensions through MCP 5.2; ship generated presets,
  schemas and limits.
- Keep original managed image URLs and let the reader request protected thumbnails; fall back to supported Markdown on
  older servers.
- Exclude directive markers and configuration fences from prose quality checks.

## 1.2.5

- Expand compound statements and control flow in the project documentation checker for readability, preserving
  validation rules, findings, and CLI behavior.

## 1.2.4

- Add a selected-project documentation workflow: inspect the checkout, match a source baseline, clone prior documents
  for a new version, and stop at a validated draft.
- Use MCP 5.1 paged outlines and bounded reads/writes with stable keys, revision conflicts, incomplete-sync recovery,
  and final baseline confirmation.
- Support explicitly authorized draft-source copies without publishing or renaming historical versions.
- Ship read-only project inspection and whole-documentation checks for titles, real links, exact-version changelog
  entries and duplicate prose; preserve the existing article checker.
- Prefer compact user-task tutorials and one changelog; keep instance IDs, source audit records and generic boilerplate
  out of reader content.

## 1.2.3

- Document compact Manifest v3 credentials for published project versions and direct wallet signing to the website flow.
- Freeze published version numbers, category names, and note titles alongside bodies and document structure; retain
  project-name, description, and weight edits.

## 1.2.2

- Add single-note tag list/add/rename/remove guidance with exact inputs and complete resulting tag lists.
- Prefer atomic one-tag tools for local changes; preserve whole-list replacement only when explicitly requested.
- Document draft-only tag writes, clone preservation, idempotent add/remove, rename conflicts and read-back after
  uncertain writes.

## 1.2.1

- Separate independent article body images/downloads (`ArticleImage` / `ArticleAttachment`) from project note
  images/downloads (`NoteImage` / `NoteAttachment`).
- Require all material uploads to succeed before composing or saving bodies; use returned `filePath` values for website
  links and `resourceUri` only for MCP reads.
- Stop body writes on upload failure, inspect uncertain results before retrying, and reuse successful assets without
  guessed paths or placeholder links.

## 1.2.0

- Limit supported connections to Codex and Claude Code native MCP; distinguish connection recovery from uncertain-write
  verification without replaying workflows.
- Route article operations and technical writing to focused references while preserving project, attachment, and
  recovery capabilities.
- Use MCP 5 metadata-only article lists and on-demand details; document live edits, withdrawal state, and
  uncertain-write recovery.
- Ship an optional Python 3.10+ standard-library Markdown checker with line-located findings and explicit manual-review
  limits.
- Keep native MCP connection independent of Python and preserve existing installation and invocation policy.

## 1.1.0

- Use the host's discovered native SlothVault MCP tools and current schemas for administrator workflows.
- Obtain one-time Codex and Claude Code connection configurations from the administrator website; no dedicated Client is
  required.
- Preserve draft reuse, published-body freezing, attachment reuse, publication checks, and read-back before retrying
  uncertain writes.
- Document host-dependent binary Resource handling and the authorized website download alternative.

## 1.0.0

- Published the SlothVault MCP Skill as an independent, manually installable package.
- Kept agent installation and update handling in SlothTool.
