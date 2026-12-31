# Changelog

## [3.0.0](https://github.com/rphlmr/codex/compare/v2.1.0...v3.0.0) (2026-12-31)


### ⚠ BREAKING CHANGES

* **architecture:** Remove the embedded architecture checker and its copy command.

### Features

* **architecture:** use Bretelles as the only architecture checker ([#24](https://github.com/rphlmr/codex/issues/24)) ([972e585](https://github.com/rphlmr/codex/commit/972e585091ffc6506fa76f47de5a55940aca92b4))

## [2.1.0](https://github.com/rphlmr/codex/compare/v2.0.2...v2.1.0) (2026-12-31)


### Features

* add a portable benchmark with synthetic tasks and blind paired reviews ([1b5b9f5](https://github.com/rphlmr/codex/commit/1b5b9f5cb2cc7fc971555476d0fddaab7dcc58f3))
* add bilingual Raycast collaboration snippets ([eb983c8](https://github.com/rphlmr/codex/commit/eb983c83c93c03d3ffb54438834c89aaed4ca5c0))
* **architecture:** add a copyable checker for project boundaries ([15533ad](https://github.com/rphlmr/codex/commit/15533add797e393a8effc02be5f4258dfcde567b))
* benchmark Sol Medium and Astra Light on isolated TypeScript tasks ([4976581](https://github.com/rphlmr/codex/commit/4976581860a990fcb8f5759917a971aef2d90e41))
* define global language preferences ([f229580](https://github.com/rphlmr/codex/commit/f2295801a28f16d151ea9f57f9744e2365c5489d))
* guide new JS and TS projects with Bretelles headless feature presets ([#23](https://github.com/rphlmr/codex/issues/23)) ([f51f700](https://github.com/rphlmr/codex/commit/f51f7000beeb1d5f1e7f2c28237b6057dd0b54e2))
* make personal guidance opt-in ([2d0bbf3](https://github.com/rphlmr/codex/commit/2d0bbf3b7ea935073e1d763e941d9a33068f6c57))
* replay Drizzle Run changes across three Codex profiles and export results for X ([ff8ed05](https://github.com/rphlmr/codex/commit/ff8ed05e6604678e486178accf7a4e06ed462643))


### Bug Fixes

* accept equivalent handoff closure wording ([fba0e7a](https://github.com/rphlmr/codex/commit/fba0e7ad7fddc1cbb8e3917d6f3f123a6168cf18))
* allow one scoped reviewer in architecture eval ([5c4b4a6](https://github.com/rphlmr/codex/commit/5c4b4a6b531e617382822df6390ed2cb4bfb88e0))
* **architecture:** enforce formatting, type-aware lint and strict path naming ([f392cc7](https://github.com/rphlmr/codex/commit/f392cc7ff9de0c75fe043151f4b5dfc704fb9a81))
* **architecture:** keep strict details separate from per-binding advice ([ec059b8](https://github.com/rphlmr/codex/commit/ec059b819f92d2439595a085636919aec03f7a1a))
* **architecture:** preserve loader edges, local export identity and per-rule advice ([55e5668](https://github.com/rphlmr/codex/commit/55e5668071811fd0a1d9596fe4c39b691cc35177))
* **architecture:** recognize ambient Node loaders and include member advice in JSON ([2317937](https://github.com/rphlmr/codex/commit/2317937f439d36175075bfb910183659fb54b0db))
* **architecture:** track each forbidden binding and resolve loaders and interface signatures ([a76de30](https://github.com/rphlmr/codex/commit/a76de30f3bd6e5229563ad1a3246e9b3dc977b07))
* bound reviews and preserve settled decisions ([628b951](https://github.com/rphlmr/codex/commit/628b95176cdbf0aa3c13501f429fc1b80a07227f))
* grade review summaries and replay saved evals ([a4ab08e](https://github.com/rphlmr/codex/commit/a4ab08eb9addac8fbce714169a8c754b41953be4))
* ground DevRel voice in approved writing ([aa22d45](https://github.com/rphlmr/codex/commit/aa22d45e7e0a189ced2e4222b5d242dc6750157e))
* keep DevRel setup pages focused ([aadcdd8](https://github.com/rphlmr/codex/commit/aadcdd8bbddc88dfe0f0ee7d1a3dfcfedff2d83a))
* use native workspace permissions with automatic approvals ([ac0ebdf](https://github.com/rphlmr/codex/commit/ac0ebdfd082b5c91ca0fe3ddfe3b36da0fbbe4c2))


### Performance Improvements

* **architecture:** batch import resolution and reuse package export lookups ([bea59fa](https://github.com/rphlmr/codex/commit/bea59fa294d32c71651944c1204cc71c6e17feea))

## [2.0.2](https://github.com/rphlmr/codex/compare/v2.0.1...v2.0.2) (2026-10-27)


### Bug Fixes

* preserve native file-change reporting for manual edits ([aeac545](https://github.com/rphlmr/codex/commit/aeac545b2a08fab04d55b5a899c824c1b04dde1f))

## [2.0.1](https://github.com/rphlmr/codex/compare/v2.0.0...v2.0.1) (2026-10-26)


### Bug Fixes

* make review reports easier to act on ([616e503](https://github.com/rphlmr/codex/commit/616e50321435167d66b7ea383075fbc53a9af4aa))

## [2.0.0](https://github.com/rphlmr/codex/compare/v1.9.0...v2.0.0) (2026-10-26)


### ⚠ BREAKING CHANGES

* retire the custom implementation, architecture, and verification agents and workflow skills. Use native Codex workflows and the shared skill replacements instead.

### Features

* add native macOS Codex usage menu bar app ([a1a002d](https://github.com/rphlmr/codex/commit/a1a002d309d3d8bc5a0a9f402ba8399c124a929a))
* **agents:** use gpt-6 sol and luna for subagents ([9d8fc63](https://github.com/rphlmr/codex/commit/9d8fc63266bab17178daab73fc8ff27983da486f))
* align Codex skills with native workflows ([a2d1110](https://github.com/rphlmr/codex/commit/a2d11102c6354ed0e9d26aef7f314ba01ebf3631))


### Bug Fixes

* **instructions:** avoid loading global guidance twice in this repository ([9d8fc63](https://github.com/rphlmr/codex/commit/9d8fc63266bab17178daab73fc8ff27983da486f))

## [1.9.0](https://github.com/rphlmr/codex/compare/v1.8.0...v1.9.0) (2026-09-09)


### Features

* **agents:** add code spacing and readability rules ([219bb03](https://github.com/rphlmr/codex/commit/219bb03871a63b22d41767be57c5b16acf3ff264))

## [1.8.0](https://github.com/rphlmr/codex/compare/v1.7.0...v1.8.0) (2026-09-05)


### Features

* **codex:** adopt GPT-6 Astra guidance ([cd3aaf0](https://github.com/rphlmr/codex/commit/cd3aaf06d56f4a2aaa3c8a8d0d8356ed8661194b))


### Bug Fixes

* **config:** narrow environment file deny patterns ([60a4ae2](https://github.com/rphlmr/codex/commit/60a4ae24ec138908e52570efcf7a85ffedf14694))

## [1.7.0](https://github.com/rphlmr/codex/compare/v1.6.2...v1.7.0) (2026-08-20)


### Features

* **future-architect:** add canonical progressive-disclosure reviews ([8b112cb](https://github.com/rphlmr/codex/commit/8b112cb3333443606c87bea522ce8cbf53c9fd83))
* **sol-verifier:** add traceable canonical verification reports ([8b112cb](https://github.com/rphlmr/codex/commit/8b112cb3333443606c87bea522ce8cbf53c9fd83))

## [1.6.2](https://github.com/rphlmr/codex/compare/v1.6.1...v1.6.2) (2026-08-19)


### Bug Fixes

* **config:** remove unsupported env test read override ([5d8e4c0](https://github.com/rphlmr/codex/commit/5d8e4c022e64165334ed119acf846d61afe37848))

## [1.6.1](https://github.com/rphlmr/codex/compare/v1.6.0...v1.6.1) (2026-08-19)


### Bug Fixes

* **config:** allow reading test environment files ([061d379](https://github.com/rphlmr/codex/commit/061d379694d86ba92b112940ce6bfb5f185a6cab))
* **config:** stop overriding the system temporary directory ([061d379](https://github.com/rphlmr/codex/commit/061d379694d86ba92b112940ce6bfb5f185a6cab))

## [1.6.0](https://github.com/rphlmr/codex/compare/v1.5.0...v1.6.0) (2026-08-19)


### Features

* **config:** allow local binding in workspace-safe network permissions ([453c9bf](https://github.com/rphlmr/codex/commit/453c9bf6fbc444abb22cdd5b4693ca65342cce1e))

## [1.5.0](https://github.com/rphlmr/codex/compare/v1.4.0...v1.5.0) (2026-08-19)


### Features

* **workflows:** route contract-heavy plans to Sol ([d673908](https://github.com/rphlmr/codex/commit/d6739081f6ee4e0318eb3f4d18280f22e5a243a6))


### Bug Fixes

* **verification:** sanitize legacy package-manager proxy variables ([d673908](https://github.com/rphlmr/codex/commit/d6739081f6ee4e0318eb3f4d18280f22e5a243a6))

## [1.4.0](https://github.com/rphlmr/codex/compare/v1.3.0...v1.4.0) (2026-08-19)


### Features

* **config:** add consent-first configuration updater ([ce39858](https://github.com/rphlmr/codex/commit/ce3985896cf4dc8fea57ab6462c398fd98a341d2))


### Bug Fixes

* **agents:** isolate specialized agent workflows ([a02a407](https://github.com/rphlmr/codex/commit/a02a407bcad5f0b245da08e84e3689157bbd03f3))

## [1.3.0](https://github.com/rphlmr/codex/compare/v1.2.1...v1.3.0) (2026-08-18)


### Features

* **skills:** add plan finalization and session handoff workflows ([b618ffa](https://github.com/rphlmr/codex/commit/b618ffaef4ed7be78070f80cc6bbf4fa3a0cd358))


### Bug Fixes

* **agents:** enforce explicit validation and public API boundaries ([b618ffa](https://github.com/rphlmr/codex/commit/b618ffaef4ed7be78070f80cc6bbf4fa3a0cd358))
* **commit-message:** identify breaking staged changes ([b618ffa](https://github.com/rphlmr/codex/commit/b618ffaef4ed7be78070f80cc6bbf4fa3a0cd358))
* **pr-changelog:** disclose inferred comparison targets ([b618ffa](https://github.com/rphlmr/codex/commit/b618ffaef4ed7be78070f80cc6bbf4fa3a0cd358))
* **skills:** require explicit workflow invocation ([b618ffa](https://github.com/rphlmr/codex/commit/b618ffaef4ed7be78070f80cc6bbf4fa3a0cd358))

## [1.2.1](https://github.com/rphlmr/codex/compare/v1.2.0...v1.2.1) (2026-08-18)


### Bug Fixes

* **agents:** sanitize legacy no-proxy package manager settings ([a0aed96](https://github.com/rphlmr/codex/commit/a0aed9628da5d77e72b6b8fa001b2b3eb69e0dea))
* **architecture:** present concise independent review summaries ([a0aed96](https://github.com/rphlmr/codex/commit/a0aed9628da5d77e72b6b8fa001b2b3eb69e0dea))
* **verification:** preserve findings in concise result digests ([a0aed96](https://github.com/rphlmr/codex/commit/a0aed9628da5d77e72b6b8fa001b2b3eb69e0dea))

## [1.2.0](https://github.com/rphlmr/codex/compare/v1.1.0...v1.2.0) (2026-08-17)


### Features

* **agents:** enforce authoritative sol implementation briefs ([ae4cd69](https://github.com/rphlmr/codex/commit/ae4cd69b243bf7e9df36159b53d0b7280dc4ebbc))
* **planning:** define executable plan contracts ([4c18a58](https://github.com/rphlmr/codex/commit/4c18a58f6ba3b84318390a37df1de1562b23e1a9))


### Bug Fixes

* **implement-plan:** preserve only explicitly approved validation ([4c18a58](https://github.com/rphlmr/codex/commit/4c18a58f6ba3b84318390a37df1de1562b23e1a9))
* **implement-plan:** reject incomplete approved plans ([4c18a58](https://github.com/rphlmr/codex/commit/4c18a58f6ba3b84318390a37df1de1562b23e1a9))

## [1.1.0](https://github.com/rphlmr/codex/compare/v1.0.0...v1.1.0) (2026-08-17)


### Features

* **docs:** document runtime download domains ([6e8884d](https://github.com/rphlmr/codex/commit/6e8884d20c948ef2cccde3551d4b47a03390ff23))

## 1.0.0 (2026-08-17)


### ⚠ BREAKING CHANGES

* **agents:** remove the Luna fast and Terra implementer agents and the implement-plan-fast skill; use the standard implement-plan workflow instead

### Features

* **agents:** strengthen specialized agent workflows ([0944d13](https://github.com/rphlmr/codex/commit/0944d13db695cdb04d9dddc4277d0b17b372d197))
* **release:** automate versioning and releases ([0944d13](https://github.com/rphlmr/codex/commit/0944d13db695cdb04d9dddc4277d0b17b372d197))
* **skills:** enforce delegated workflow contracts ([0944d13](https://github.com/rphlmr/codex/commit/0944d13db695cdb04d9dddc4277d0b17b372d197))


### Bug Fixes

* **sync:** make the agent sync script executable ([0944d13](https://github.com/rphlmr/codex/commit/0944d13db695cdb04d9dddc4277d0b17b372d197))


### Code Refactoring

* **agents:** consolidate implementation workflows ([0944d13](https://github.com/rphlmr/codex/commit/0944d13db695cdb04d9dddc4277d0b17b372d197))

## Changelog

Release Please generates this file from Conventional Commits merged into `main`.
