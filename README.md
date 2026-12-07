# College Placement Management System

The development stack includes the administrator, placement officer, student and recruiter portals. See [development progress](DEVELOPMENT_PROGRESS.md) for the current scope.

## Development

Start Docker Desktop in Linux container mode on Windows or start Docker Engine with the Compose plugin on Linux. Then run these commands from the repository root.

```sh
docker compose up -d --build
docker compose ps
docker compose logs -f
```

The placement portal is at http://localhost:5173. Bootstrap an administrator to manage college records and staff accounts. The API exposes http://localhost:5000/api/health for liveness and http://localhost:5000/api/ready for MongoDB readiness. The frontend proxies these endpoints under the same paths. MongoDB listens only on the private database network.

After dependency changes, rebuild and refresh the affected dependency volume without replacing database or resume volumes.

```sh
docker compose up -d --build
docker compose exec backend npm ci
docker compose exec frontend npm ci
docker compose restart backend frontend
```

Stop with `docker compose down`. The named database and resume volumes persist. MongoDB creates its dedicated application user only when initializing a fresh database volume. Changing an environment value alone does not rotate a password in an existing database.

## Production configuration

Set unique MongoDB passwords, a JWT_SECRET of at least 32 bytes, and PUBLIC_APP_ORIGIN to the HTTPS origin of your deployment. Use a separate Compose project name to isolate the production volumes. The frontend binds to loopback for a local reverse proxy.

```sh
docker compose -p placement-prod -f docker-compose.prod.yml up -d --build
```

The Nginx entry point is at http://localhost:8080. Future Kubernetes deployments will require persistent MongoDB storage and shared resume storage across backend replicas.

## Administrator API

The first administration release exposes bearer-token login and current-account lookup under `/api/v1/auth`. Administrators can list, filter, create and edit managed users, and create or update departments and academic batches under `/api/v1/admin`. Administrator accounts are provisioned through the backend container CLI. The managed-user endpoints cannot change administrator accounts.

Supply `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` in the host process environment and pass them to the bootstrap command. Use a password of at least 14 characters and at most 72 UTF-8 bytes. The command leaves existing credentials intact.

```sh
docker compose exec -e BOOTSTRAP_ADMIN_EMAIL -e BOOTSTRAP_ADMIN_PASSWORD backend node src/scripts/bootstrap-admin.js
```

Production also requires `JWT_SECRET` of at least 32 bytes, supplied via the deployment environment. Development generates an ephemeral signing key when a key is absent. Access tokens expire after 15 minutes. A persistent refresh session restores browser access after reload or backend restart.

Run the API smoke test against a separate Docker project and MongoDB volume.

```sh
docker compose -p placement-admin-test -f docker-compose.yml -f docker-compose.test.yml up -d --build --wait backend
docker compose -p placement-admin-test -f docker-compose.yml -f docker-compose.test.yml exec -T backend npm test
docker compose -p placement-admin-test -f docker-compose.yml -f docker-compose.test.yml stop
```

## Placement officer and recruiter APIs

Phase 3 adds company and drive records under `/api/v1/placement`. An administrator provisions placement officer and recruiter accounts through the administrator portal. Use either account's access token from `POST /api/v1/auth/login` in the Authorization bearer header.

- Placement officers create companies, assign active recruiter accounts, and archive or restore companies.
- Recruiters see their assigned companies and associated drives. They can create drafts for an assigned company and submit drafts for approval.
- Placement officers approve submitted drives, publish approved drives, and close or cancel drives. They can publish their own drafts directly.
- The API validates dates, academic references, and company availability when relevant. Salary is stored in INR LPA.

The browser sign-in serves all four roles, including recruiters with an assigned company. The isolated smoke test above exercises the recruiter-to-officer drive lifecycle.

### Placement officer portal

Create an active Placement Officer account in the administrator portal, sign out, and sign in with that account at http://localhost:5173. The officer can manage companies and drives, record and review academic profiles for existing student accounts, export filtered records, review drive eligibility, manage applications, schedule interviews, post announcements and print the overview.

Student accounts can upload a private PDF to `PUT /api/v1/files/me/resume` using multipart field `resume`. Students can download or remove their own file. Officers can download the file from the student list. Student applications can be submitted through `POST /api/v1/recruitment/drives/:id/apply` by an eligible authenticated student while applications are open. Students can also apply from their browser portal. Recruiters can review assigned-company applications in their browser portal.

The Reports view filters applications by department, batch, company, update dates and status and supports CSV export and printing. The overview counts distinct selected students. The selection rate uses active verified student profiles as the denominator and counts selections in that same population. Salary and company totals use selected applications. Monthly selections use the month an application reached its selected state. Final selections appear after the placement officer approves a recruiter recommendation. Students record their offer response in the student portal.

### Recruiter result review

An assigned recruiter can list company applications at `GET /api/v1/recruitment/applications`. After a student is shortlisted, the recruiter can submit `{ "decision": "SELECTED", "note": "Interview feedback" }` or a rejection to `POST /api/v1/recruitment/applications/:id/recommendation`. The placement officer reviews the recommendation in the Applications view and approves the result. Recruiters can review candidate resumes and record private interview feedback from the applicant view.

## Student portal

Visit http://localhost:5173 and select **Register as a student**, or sign in with a student account created by an administrator. Use **My profile** to select your department and batch, enter academic information, and upload a PDF resume. Departments and batches must already exist. A placement officer verifies the profile, and changes to academic information or skills require another review.

Use **Opportunities** to search published drives, view eligibility reasons and apply. **Applications** shows the status history and scheduled rounds. Withdrawals are allowed while the application is awaiting review and its drive is still accepting applications. A withdrawn record remains in the history and prevents another application to the same drive.

**Offers** shows recruiter results approved by a placement officer. Accepting or declining an offer records a final response. When the college limits students to one accepted offer, the API also blocks further applications after acceptance. The calendar, announcements and notifications show information for the signed-in student. Password changes invalidate earlier access tokens.

## Recruiter portal

Create a Recruiter account from the administrator portal. A placement officer assigns that account to a company in the Companies view. Sign in at http://localhost:5173 to see the recruitment dashboard and assigned company profiles. Recruiters can edit company descriptions, industry, recruiting contact information, websites and logos. The placement office manages company assignment and archival.

Create and submit a drive draft from **Placement drives**. The placement officer approves and publishes it. In **Applicants**, search by name or roll number, filter by status, and use **View applicants** on a drive to scope the list to that opening. Review candidate profiles and download resumes from the corresponding application. Shortlist or reject at screening, schedule configured interview rounds, and record feedback after an interview starts.

Submit a final recommendation for a shortlisted candidate. The placement officer must approve it before a student sees a final result or an offer. Export approved selected candidates from the Applicants view, with the current drive filter applied when one is selected.

## Docker recovery on Windows

During the Phase 5 checkpoint, Docker Desktop stalled starting its WSL 2 engine and the frontend recorded an I/O error on its Windows bind mount. MongoDB also exceeded its probe deadline under load. Check `docker info` before diagnosing Compose. Once the Docker engine responds, recreate the application containers without discarding named volumes.

```sh
docker compose up -d --build --force-recreate --wait backend frontend
docker compose ps
```

If the Windows share still reports an I/O error, run the image-backed development configuration. Source changes require a rebuild while using this override.

```sh
docker compose -f docker-compose.yml -f docker-compose.image-dev.yml up -d --build --wait
```

## Synthetic fixtures

Set `DEMO_SEED_PASSWORD` in your shell to a development-only password of at least 14 characters and run:

```sh
docker compose exec -e DEMO_SEED_PASSWORD backend npm run seed
```

The development seed creates 100 students, 15 fictional companies, 20 drives, 120 applications, and related interviews, announcements, notifications and results. Sign in using `admin@placement-demo.example.test`, `officer@placement-demo.example.test`, `student@placement-demo.example.test`, or `recruiter@placement-demo.example.test` and the supplied password. The seed retains existing credentials and data when rerun. Development fixtures keep the dates from their first seed run and are visibly synthetic. Public placement information is at http://localhost:5173/ and the legacy /home URL.
Open /login to choose a role. The dedicated sign-in URLs are /login/admin, /login/officer, /login/student and /login/recruiter. Only student registration is public.

## Sessions and password recovery

The browser stores the refresh session in an HttpOnly SameSite cookie, marked Secure in production. The server stores only its digest, rotates it on refresh, and revokes the session on logout. Password changes invalidate existing sessions. Requests that use the refresh cookie require the portal request header and an allowed browser origin.

Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and `RESET_FROM` to deliver reset links through SMTP. Production requires HTTPS and never writes reset messages to a local outbox. In development without SMTP, reset links go to private JSON files in `/tmp/placement-reset-outbox` within the backend container. Read those files only for local test accounts. Reset links expire in 20 minutes and work once.

## Tooling decisions

- React Router handles shareable public and role entry points. The portals use standard React controls and Bootstrap's theme support. Chart.js and React Chart.js 2 render report charts alongside accessible tables.
- Native Fetch and FormData cover the Axios use cases for same-origin JSON and uploads. Bootstrap controls, text labels and accessible status regions cover the React Icons and React Toastify use cases.
- Backend regression tests use Node assertions and real HTTP against isolated MongoDB in place of Jest and Supertest. This exercises Docker networking, cookies, uploads and the real database directly. Vitest and React Testing Library cover selected browser components, and Playwright covers browser workflows.
- Run `npm run lint` in either application container. The OpenAPI 3 document is available at `/api/openapi.json`. Endpoint-level constraints are enforced by Zod.

The production Compose file serves Nginx on loopback. Place an HTTPS reverse proxy in front of it for browser sessions using Secure cookies.

### Browser and component tests

Run frontend component tests and linting with:

```sh
docker compose exec frontend npm test
docker compose exec frontend npm run lint
docker compose exec backend npm run lint
```

Use the following Compose file combination for an isolated browser run. Supply a development-only `DEMO_SEED_PASSWORD` in the shell before starting. Reusing a project also reuses its original seeded credentials.

```sh
docker compose -p placement-browser-test -f docker-compose.yml -f docker-compose.test.yml -f docker-compose.image-dev.yml -f docker-compose.browser.yml --profile browser up -d --build --wait backend frontend
docker compose -p placement-browser-test -f docker-compose.yml -f docker-compose.test.yml -f docker-compose.image-dev.yml -f docker-compose.browser.yml --profile browser exec -T -e DEMO_SEED_PASSWORD backend npm run seed
docker compose -p placement-browser-test -f docker-compose.yml -f docker-compose.test.yml -f docker-compose.image-dev.yml -f docker-compose.browser.yml --profile browser run --rm --build browser
docker compose -p placement-browser-test -f docker-compose.yml -f docker-compose.test.yml -f docker-compose.image-dev.yml -f docker-compose.browser.yml --profile browser stop
```

## DevOps review

See [the DevOps guide](docs/DEVOPS_GUIDE.md) for the GitHub-backed Jenkins jobs, isolated CI, email setup, local Minikube deployment, and Ansible playbooks.
