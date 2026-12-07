#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

profile=${MINIKUBE_PROFILE:-minikube}
kube=(kubectl --context "$profile" --namespace college-placement)
timeout=${ROLLOUT_TIMEOUT:-240s}

case "${1:-}" in
  deploy)
    [[ $# == 3 ]] || { printf 'Supply backend and frontend image tags.\n' >&2; exit 2; }
    backend_image=$2
    frontend_image=$3
    "${kube[@]}" apply -f kubernetes/namespace.yaml
    "${kube[@]}" get secret placement-secrets -o name
    minikube -p "$profile" image load "$backend_image" --overwrite=true
    minikube -p "$profile" image load "$frontend_image" --overwrite=true
    "${kube[@]}" apply -f kubernetes/configmap.yaml -f kubernetes/storage.yaml -f kubernetes/services.yaml -f kubernetes/mongodb.yaml
    "${kube[@]}" rollout status statefulset/mongodb --timeout="$timeout"
    kubectl set image --local -f kubernetes/backend.yaml backend="$backend_image" resume-permissions="$backend_image" -o yaml | "${kube[@]}" apply -f -
    "${kube[@]}" rollout status deployment/backend --timeout="$timeout"
    kubectl set image --local -f kubernetes/frontend.yaml frontend="$frontend_image" -o yaml | "${kube[@]}" apply -f -
    ;;
  verify)
    "${kube[@]}" rollout status statefulset/mongodb --timeout="$timeout"
    "${kube[@]}" rollout status deployment/backend --timeout="$timeout"
    "${kube[@]}" rollout status deployment/frontend --timeout="$timeout"

    log=$(mktemp)
    "${kube[@]}" port-forward --address 127.0.0.1 service/frontend :8080 >"$log" 2>&1 &
    forward_pid=$!
    trap 'kill "$forward_pid" 2>/dev/null || true; wait "$forward_pid" 2>/dev/null || true; rm -f -- "$log"' EXIT
    for _ in {1..30}; do
      port=$(sed -nE 's/^Forwarding from 127\.0\.0\.1:([0-9]+) ->.*/\1/p' "$log" | head -n 1)
      if [[ -n $port ]] && curl --fail --silent --show-error --max-time 5 "http://127.0.0.1:$port/api/ready"; then
        printf '\nFrontend proxy and MongoDB readiness verified.\n'
        exit 0
      fi
      kill -0 "$forward_pid" 2>/dev/null || break
      sleep 1
    done
    cat "$log" >&2
    exit 1
    ;;
  *) printf 'Usage: %s deploy BACKEND_IMAGE FRONTEND_IMAGE | verify\n' "$0" >&2; exit 2 ;;
esac
