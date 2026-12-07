#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

export SMTP_HOST='' PUBLIC_APP_ORIGIN=http://localhost:5173

build_id=${BUILD_TAG:-manual-$$}
fingerprint=$(printf '%s' "$build_id" | sha256sum | cut -c1-16)
project="placement-ci-$fingerprint"
tag="ci-$fingerprint"
compose=(docker compose -p "$project" -f docker-compose.yml -f docker-compose.test.yml -f docker-compose.image-dev.yml)

lint() {
  "${compose[@]}" up -d --build --wait --wait-timeout 180 backend
  "${compose[@]}" exec -T backend npm run lint
  "${compose[@]}" run --rm --no-deps --build frontend npm run lint
}

tests() {
  "${compose[@]}" exec -T backend npm test
  "${compose[@]}" run --rm --no-deps frontend npm test
}

build() {
  "${compose[@]}" run --rm --no-deps frontend npm run build
}

images() {
  docker build --target production -t "placement-backend:$tag" backend
  docker build --target production -t "placement-frontend:$tag" frontend
}

case "${1:-}" in
  lint) lint ;;
  test) tests ;;
  build) build ;;
  images) images ;;
  deploy) bash scripts/kubernetes.sh deploy "placement-backend:$tag" "placement-frontend:$tag" ;;
  stop) "${compose[@]}" stop backend mongodb ;;
  all)
    trap '"${compose[@]}" stop backend mongodb' EXIT
    lint
    tests
    build
    images
    if [[ ${DEPLOY_MINIKUBE:-false} == true ]]; then
      bash scripts/kubernetes.sh deploy "placement-backend:$tag" "placement-frontend:$tag"
      bash scripts/kubernetes.sh verify
    fi
    ;;
  *) printf 'Usage: %s {lint|test|build|images|deploy|stop|all}\n' "$0" >&2; exit 2 ;;
esac
