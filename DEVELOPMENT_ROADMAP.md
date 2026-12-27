# LoveLedger Development Roadmap

## Current status

- Current phase: Phase 1 — project audit and architecture planning
- Current module: Day 1 — audit, folder structure, and development environment
- Product target: LoveLedger — Remember Her. Understand Her. Make Every Moment Count.
- Audit date: 2026-12-19
- Implementation status: Core modules 2–13 implemented locally; QA and deployment preparation complete, no live deployment claimed
- Initial commit: `217d82e` (`docs: add LoveLedger audit and development roadmap`)
- Modules 2–3 implementation: complete and pushed on `feat/auth-onboarding-dashboard`
- Modules 4–12: implemented and tested in feature branches
- Module 13 implementation: complete locally; commit pending
- Modules 14–16: preparation complete locally; live deployment and signed Android release remain external steps
- Render/PostgreSQL security foundation: schema, migration command, Render blueprint, rate limiting, same-origin protection, account export/deletion, verification/reset routes, and security tests added; runtime data adapter migration remains the next staging task

## Phase 1 audit

### Existing structure

The project currently contains only three files:

```text
index.html   Single-page markup for the virtual slap and apology experience
style.css    Responsive pink-themed presentation and animations
script.js    Client-side slap counter, apology preview/copy, and share links
```

There is no package manifest, frontend framework, backend service, database schema, migration system, test suite, environment file, README, or deployment configuration. The workspace did not contain writable standard `.git` metadata, so a separate local Git metadata directory was initialized at `.git-metadata/.git`; commands must currently use `--git-dir=.git-metadata/.git --work-tree=.` until the workspace supports a normal checkout.

### Reusable work

- The visual language is a useful starting point: pastel gradients, rounded cards, typography pairing, restrained floating decoration, and responsive mobile rules.
- The virtual slap interaction can become the core of the Apology Department. Its animation is CSS-based and does not imply real-world violence.
- The apology preview and clipboard fallback provide a small reusable interaction pattern.
- WhatsApp and email links demonstrate the intended sharing channels, but their recipients must become user-configurable and server-safe.

### Current behavior

- The slap counter exists only in JavaScript memory and resets on reload.
- Slap animation and rotating messages are functional in a browser.
- Apology preview and copy are functional when text is entered.
- WhatsApp/email links are prepared client-side when clicked.
- No user identity, persistence, authorization, server validation, reminders, notifications, or uploads exist.

### Findings requiring migration

- `script.js` hardcodes `Anjali` in the generated letter.
- `index.html` and `script.js` hardcode a WhatsApp number and email recipient.
- The current page title and copy are branded as “Slap The Drama,” not LoveLedger.
- All state is ephemeral; the slap counter, apology history, and profile data are not stored.
- External Google Fonts are loaded directly from CSS, which should be made optional or self-hosted for production resilience.
- There are no accessibility, security, privacy, or input-length guarantees beyond a small name limit.
- Share links can expose relationship content to an external service; sharing must be explicit and use the signed-in user's configured recipient data.

## Target architecture

Use a small monorepo that stays affordable and runnable on an ordinary laptop:

```text
loveledger/
  apps/
    web/          React + TypeScript + Vite frontend
    api/          FastAPI backend, SQLAlchemy, Pydantic
  packages/
    contracts/    Shared API types/schema documentation
  infra/
    docker-compose.yml  Local PostgreSQL and optional worker services
  tests/
  .env.example
  README.md
  DEVELOPMENT_ROADMAP.md
```

Recommended production foundations:

- React, TypeScript, Vite, Tailwind CSS, Framer Motion, and Lucide React.
- FastAPI, SQLAlchemy 2, Alembic, PostgreSQL, and Pydantic validation.
- Argon2id password hashing, short-lived access tokens, rotated refresh tokens, and HTTP-only secure cookies where deployment permits.
- A background worker/scheduler abstraction for reminders; start with an affordable local/hosted worker and keep provider adapters replaceable.
- Object storage abstraction for private media; local storage is for development only.
- Server-side AI provider adapter with retrieval from authorized structured records; no API keys in the browser.
- Capacitor only after the stable web product is live, consistent with the workflow instructions.

For the current implementation environment, Python was unavailable, so the product uses a dependency-light Node.js HTTP server. PostgreSQL schema and migration tooling are now included for Render, but the request handlers still use the local JSON adapter until the runtime persistence adapter is switched over and verified against a managed database.

## Ordered implementation plan

Each day/module is a separate feature branch. The module must be implemented, tested, documented, and reviewed before the next module begins.

| Order | Module | Main deliverables | Exit criteria |
| --- | --- | --- | --- |
| 1 | Audit and foundation | Monorepo structure, local development, `.env.example`, database baseline, security conventions | App starts locally; docs and checks pass |
| 2 | Authentication | Registration, login, logout, session cookie, protected API, password validation | **Complete locally** — PBKDF2 hashing, hashed sessions, duplicate-email and authorization tests pass |
| 3 | Onboarding/dashboard | Relationship profile, girlfriend details, personalized dashboard, days-together calculation | **Complete locally** — profile persistence and personalized dashboard tests pass |
| 4 | Her Diary | Categorized CRUD entries, search/filtering, private/shared flags, dates and reminders, responsive dashboard UI | **Complete locally** — authenticated CRUD, search, validation, deletion, and ownership tests pass |
| 5 | Family, memories, dates | Important-date CRUD, annual-event flag, family-event type, relationship memories, responsive timeline/datebook UI | **Complete locally** — validation, persistence, deletion, and ownership tests pass |
| 6 | Calendar/reminders | Reminder CRUD, date validation, ordered reminder list, extensible event types | **Complete locally** — authenticated reminder persistence and deletion tests pass |
| 7 | Wishlist/gifts | Product CRUD, category, priority, estimated price, notes, status model, surprise mode | **Complete locally** — validation, persistence, deletion, and surprise-mode tests pass |
| 8 | Apology Department | Virtual slap counter, apology history, accountable text, action commitment, follow-up date | **Complete locally** — virtual-only counter and apology persistence tests pass |
| 9 | Cards/gifting studio | Card categories, personalized drafts, share text preview, saved card records | **Complete locally** — card validation and persistence tests pass |
| 10 | Her Handbook AI | Structured diary retrieval, fact-aware answers, unknown-fact fallback, history clearing | **Complete locally** — retrieval and authorization tests pass; provider adapter remains a future production integration |
| 11 | Long-distance mode | Opt-in settings, timezone field, reunion countdown data, bucket-list-ready settings | **Complete locally** — settings persistence and ownership tests pass |
| 12 | Optional cycle tracker | Explicit consent, private records, consent gate, deletion, no AI/shared exposure | **Complete locally** — disabled-by-default, consent, record, and deletion tests pass |
| 13 | Themes/wallpapers | Persisted theme preferences, accent customization hook, responsive theme panel | **Complete locally** — theme ownership and validation tests pass |
| 14 | Integration/security QA | Full automated suite, syntax checks, auth boundaries, health check, production checklist | **Complete locally** — 7 automated tests pass; manual responsive and penetration testing remain recommended |
| 15 | Web deployment | Dockerfile, environment example, health check, deployment runbook, backup guidance | **Prepared locally** — no live deployment claimed |
| 16 | Android follow-up | Capacitor configuration, application ID, Android preparation guide | **Prepared locally** — no signed AAB or Play Store publication claimed |

## Non-negotiable product rules

- Never hardcode personal names, phone numbers, email recipients, credentials, or API keys.
- Every private record is scoped by authenticated user ID in backend queries.
- Health data is opt-in, private, separately protected, and deletable.
- AI distinguishes saved facts from suggestions and says when information is unknown.
- The slap feature remains explicitly virtual and accountability-focused.
- No feature is marked complete until its frontend, backend, persistence, authorization, responsive behavior, and relevant tests are verified.

## Day 1 blockers and next action

Local version control is available through `.git-metadata/.git`, with `origin` set to `https://github.com/Anjali-7777/Angry_GirlFriend.git`. The empty remote was initialized with the documented project snapshot on `main` at commit `217d82e`. The next session should create the first feature branch only after inspecting this baseline.

Next implementation step after repository access is available: create the foundation branch and scaffold the web/API/local PostgreSQL structure, preserving the current three-file experience until the Apology Department migration.

