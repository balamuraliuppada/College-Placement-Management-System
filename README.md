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

Set unique MongoDB passwords and a JWT_SECRET of at least 32 bytes through the deployment environment. Use a separate Compose project name to isolate the production volumes. The frontend binds to loopback for a local reverse proxy.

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

Production also requires `JWT_SECRET` of at least 32 bytes, supplied via the deployment environment. Development generates an ephemeral signing key when a key is absent. Development bearer tokens expire after 15 minutes, and a backend restart invalidates them.

Run the API smoke test against a separate Docker project and MongoDB volume.

```sh
docker compose -p placement-admin-test -f docker-compose.yml -f docker-compose.test.yml up -d --build --wait backend
docker compose -p placement-admin-test -f docker-compose.yml -f docker-compose.test.yml exec -T backend node tests/admin-smoke.js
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
