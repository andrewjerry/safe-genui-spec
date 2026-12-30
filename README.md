# safe-genui-spec

Schema- and JSONata-constrained generative UI sandbox preventing XSS and arbitrary markup from LLM outputs.

**Target format:** TypeScript / React npm package

## Planned Capabilities

- Allowlisted component catalog validated via Ajv JSON Schema Draft 2020-12
- Zero raw HTML, CSS injection, or event-handler props exposed to the model
- Sandboxed JSONata data bindings with bounded tree depth and node limits
- Structured validation errors designed for model self-correction

## Status

Repository scaffolded. Code extraction, test suites, and initial `v0.1.0` release are in progress.

## License

Licensed under the [Apache License 2.0](LICENSE). Copyright 2026 Andrew Jerry.
