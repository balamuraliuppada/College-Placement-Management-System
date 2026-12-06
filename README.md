# College Placement Management System

The development stack includes the administrator portal. See [development progress](DEVELOPMENT_PROGRESS.md) for the current scope.

## Development

Start Docker Desktop in Linux container mode on Windows or start Docker Engine with the Compose plugin on Linux. Then run these commands from the repository root.

```sh
docker compose up -d --build
docker compose ps
docker compose logs -f
```

The administrator portal is at http://localhost:5173. Bootstrap an administrator before signing in. The API exposes http://localhost:5000/api/health for liveness and http://localhost:5000/api/ready for MongoDB readiness. The frontend proxies these endpoints under the same paths. MongoDB listens only on the private database network.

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
