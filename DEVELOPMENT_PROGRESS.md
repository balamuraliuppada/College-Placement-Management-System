# Development progress

## Plan

1. Foundation — Docker, MongoDB, API, schemas, authentication and React.
2. Administration — user management, academic records, settings and audit history.
3. Placement Office — student verification, drives, company records and reports.
4. Student — profiles, resumes, eligibility, applications and offers.
5. Recruiter — company-scoped applicants, interviews and proposed results.
6. Integration — notifications, analytics, seed data and connected placement workflow.
7. Interface — responsive layouts, accessibility, dashboard design and theme support.
8. Verification — isolated tests, production builds, persistence and documentation.

## Initial infrastructure milestone

Foundation is in progress. The first slice defines the development stack, MongoDB initialization, API probes and React entry point. Schemas, authentication and isolated tests are pending. Production Compose is configured.

Docker CLI and Compose were available, and Docker Desktop's Linux engine responded after startup.

## Verified foundation checkpoint

- Docker Desktop Linux engine 29.6.1 and Docker Compose 5.3.0.
- Development Compose build and startup completed. MongoDB, backend and frontend all reported healthy.
- Direct API liveness, direct MongoDB readiness and proxied MongoDB readiness returned successful JSON responses.
- Vite production asset build passed inside the frontend container.
- Production frontend and backend Docker images built successfully. Running production containers and restart persistence still need verification.
- Backend and frontend lockfile generation reported zero npm vulnerabilities after compatible dependency updates. JavaScript syntax checks passed for the API and Vite configuration.

The initial checkpoint established the infrastructure for the administration work below.

## Phase 2 — Administration API checkpoint

- Added MongoDB models and unique indexes for users, departments and academic batches.
- Added rate-limited bcrypt/JWT login, current-account lookup, active-account checks and administrator authorization. The CLI provisions administrator accounts and the managed-user API protects them from edits and deactivation.
- Added user creation, editing, activation and deactivation, plus search, filters and pagination. Added department and academic batch create, list and update endpoints, including department archival and batch status.
- Verified in Docker using an isolated, real MongoDB instance. The smoke test covered invalid credentials, role boundaries, blocked administrator escalation and deactivation, disabled-account token rejection, filtering, duplicate users and departments, department archival and batch validation.
- The development stack passed its Compose health checks after installing the new dependencies. The isolated test containers were stopped and their test data retained.
- The next administration checkpoint below covers the administrator frontend and remaining work. Foundation work still includes student registration, refresh-token sessions and full authentication test coverage.

## Phase 2 administration portal checkpoint

- Added a browser sign-in screen and administrator views for the dashboard, users, departments, academic batches, profile, college settings and audit history.
- Added MongoDB-backed account and academic record totals, activity history, settings and managed-account password reset. A reset revokes prior access tokens for the managed account.
- Extended the isolated Docker API smoke test to cover those additions. Browser interaction still needs end-to-end verification.
- Audit records are separate MongoDB writes following successful mutations. Transactional audit guarantees are pending.
- Company verification, placement analytics and verification counts depend on the company, drive, student verification and results modules, which are pending. The policy settings are persisted and will be consumed by the eligibility workflow.
- Browser sessions use short-lived in-memory access tokens. Refresh-token session restoration, user-facing forgotten passwords, and student registration remain pending.

## Phase 3 company and drive checkpoint

- Added persistent company and placement drive records, company archival, recruiter assignment, search and status filtering.
- Added scoped recruiter access and the draft, submission, approval, publication, closure and cancellation rules. Academic and company references are validated before applicable operations.
- Administration and placement API smoke tests passed in Docker against the isolated MongoDB project. Tests covered recruiter isolation, invalid references and dates, approval permissions, publication, closure and archive restrictions.
- The next checkpoint below adds the officer interface and linked placement workflow.

## Phase 3 officer portal and workflow

- Added the browser portal, academic record review, filtered CSV export, eligibility previews, and protected PDF resume download. Students can upload, replace and remove PDF resumes through the authenticated API. PDF checks cover MIME type, signature and size.
- Added student application submission with a unique database constraint, officer shortlisting, round-based interview scheduling and an interview calendar.
- Added company-scoped recruiter recommendations. Officer approval is required before a final selection updates the dashboard. Persistent notifications cover academic verification, application decisions and interview schedules.
- Added an overview with company and department data, distinct selected students, salary statistics, monthly selections, activity history and printing. Added officer announcement creation.
- Added an application report with department, batch, company, date and status filters, plus CSV and print views. The wider multi-role report suite, student and recruiter browser flows, student offer responses, and Playwright browser verification are pending. Audit and notification writes follow the main mutation on standalone MongoDB.
- Final verification passed in Docker against isolated MongoDB for administration, placement, officer workflow, private resumes, notifications, recruiter visibility, and report filtering and CSV. The portal Vite build passed, and all three development services reported healthy.

## Phase 4 student portal

- Added public student-only registration and student browser sign-in, plus a database-backed overview and account settings.
- Added academic profiles, contact and portfolio details, photographs, private PDF resume management and renewed verification after academic or skill changes.
- Added searchable and filterable published opportunities, server-side eligibility reasons, application history and withdrawal, interview calendar, role-specific announcements, notifications and approved offer responses. MongoDB prevents duplicate applications and enforces one exclusive acceptance under the single-offer policy.
- Extended Docker integration coverage for registration, cross-account isolation, verification changes, eligibility, withdrawal, offer policy and password changes. Existing Phase 3 tests continue to cover private PDF storage and notification permissions.
- The app still uses short-lived access tokens held in memory. Browser session restoration, forgotten passwords and Playwright browser coverage remain pending.
- The final Docker regression suite passed against isolated MongoDB, including the one-offer limit and decline flow. The student frontend built successfully, and the development proxy returned a successful database readiness check.

## Phase 5 recruiter portal

- Added recruiter browser sign-in, a company-scoped dashboard, company branding and contact editing, draft drive forms, submission for approval and progress tracking.
- Added applicant search and status filtering, scoped candidate profile and PDF resume access, screening, interview scheduling, private feedback and round completion, and selected-candidate CSV export.
- Existing recruiter result recommendations feed the placement officer approval workflow. Recruiters can see pending and approved decisions. Students see completion dates and schedules, while feedback remains private.
- Extended Docker regression coverage for company scoping, applicant and resume isolation, screening, interviews, private feedback, result approval and exports. Browser end-to-end verification and the full cross-role integration milestone remain pending.
- Verification encountered Docker Desktop startup timeouts. The isolated MongoDB health check repeatedly exceeded its previous 5-second timeout, and Docker did not complete a clean engine restart. The test override now allows up to 30 seconds per MongoDB probe. Node syntax checks and Git whitespace checks passed. The final Docker regression run and Vite production build still need confirmation.

## Integrated application and authentication checkpoint

- Rechecked the Phase 5 code in Docker. The full four-role API workflow and original frontend production asset build passed. All three development containers reported healthy after rebuilding. Historical logs showed a frontend bind-mount I/O failure and MongoDB probe overruns.
- Added a mount-free development override, restart policies, and longer MongoDB startup probe allowances. Database and resume volumes retain their original names.
- Expanded report breakdowns, notification delivery, and public placement information. An isolated twice-run seed yielded 100 student accounts and profiles, 15 fictional companies, 20 placement drives and 120 applications. The same counts and a private PDF's bytes survived container recreation.
- Added rotating refresh cookies, browser session restoration, logout revocation, origin and request-header checks, password recovery with SMTP or a development-only outbox, and one-time reset tokens. Isolated auth and role API regression tests passed.
- Added React Router, Chart.js with its React wrapper, OpenAPI, ESLint, Vitest with React Testing Library, and Playwright configuration. Kept Fetch, accessible Bootstrap controls and Node HTTP integration tests for the equivalent request, UI feedback and test functions. Added a shared Bootstrap-backed dark theme.
- The standard development stack was restored after refreshing the dependency volumes. MongoDB, the backend and the frontend all reported healthy, and the public overview responded through Vite.
- The production Compose smoke passed with isolated volumes. All three production services were healthy. Verified Nginx readiness, direct navigation to a portal URL, OpenAPI, admin login, and the Secure refresh-cookie flag. A live SMTP service and external TLS proxy were outside this test.
- All five frontend component tests passed, including guarded routes, missing pages, login errors, registration navigation, theme persistence and server-driven application eligibility.
- The final backend suite passed after adding account reactivation checks. Existing sessions and reset links are invalidated when account security details change. The latest Vite production asset build passed, and both production images built successfully.
- Known limitations: real SMTP delivery and a public TLS proxy require deployment credentials and configuration. Audit entries and notification delivery still follow the main database mutation, so a failure after the primary write can require reconciliation. Individual browser controls beyond the covered scenarios need an exhaustive accessibility and interaction audit.
- The first Playwright run against Vite passed the recruiter case and timed out on the three other roles. Server logs showed that login could exceed the original five-second assertion timeout. The test now awaits the login response and runs against prebuilt Nginx assets with longer deadlines.

## DevOps review configuration

- Added a GitHub-backed Jenkins Declarative pipeline and Freestyle setup guide, Compose-isolated CI, local production image builds, configurable Email Extension notifications, and opt-in Minikube deployment.
- Added Kubernetes workloads, services, health probes, authenticated MongoDB storage, a private resume claim and a Secret template. Backend replicas are fixed at one with Recreate rollouts.
- Added Ubuntu and WSL2 Ansible setup, Compose deployment, and Minikube deployment playbooks with health verification.
- Lightweight validation passed for Bash syntax, the CI and production Compose configurations, local Kubernetes manifest rendering and image substitution, and all four Ansible YAML files. Jenkins, SMTP delivery, Minikube rollouts, and Ansible playbook execution remain manual verification steps.
- No app files were changed. No application builds, full regression or browser tests, deployments, or volume deletion were performed for this configuration milestone.
