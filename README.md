# College Placement Management System

The repository is at the Docker foundation stage. See [development progress](DEVELOPMENT_PROGRESS.md) for the current scope.

## Development

Start Docker Desktop in Linux container mode on Windows or start Docker Engine with the Compose plugin on Linux. Then run these commands from the repository root.

```sh
docker compose up -d --build
docker compose ps
docker compose logs -f
```

The React entry point is at http://localhost:5173. The API exposes http://localhost:5000/api/health for liveness and http://localhost:5000/api/ready for MongoDB readiness. The frontend proxies these endpoints under the same paths. MongoDB listens only on the private database network.

After dependency changes, rebuild and refresh the affected dependency volume without replacing database or resume volumes.

```sh
docker compose up -d --build
docker compose exec backend npm ci
docker compose exec frontend npm ci
docker compose restart backend frontend
```

Stop with `docker compose down`. The named database and resume volumes persist. MongoDB creates its dedicated application user only when initializing a fresh database volume. Changing an environment value alone does not rotate a password in an existing database.

## Production configuration

Set unique MongoDB passwords through the deployment environment. Use a separate Compose project name to isolate the production volumes. The frontend binds to loopback for a local reverse proxy.

```sh
docker compose -p placement-prod -f docker-compose.prod.yml up -d --build
```

The Nginx entry point is at http://localhost:8080. Future Kubernetes deployments will require persistent MongoDB storage and shared resume storage across backend replicas.
