# DevOps review guide

Run the commands from the existing repository in Ubuntu or a WSL2 Ubuntu shell. The Jenkins configuration uses Docker and Compose v2.24.4 or newer, Bash, Git, and curl. Kubectl and Minikube are only needed for deployment. Under WSL2, enable Docker Desktop integration for your Ubuntu distribution and verify `docker info` from that distribution.

## Jenkins installation and GitHub configuration

The following setup is for Ubuntu 24.04 with systemd. In WSL2, check `systemctl is-system-running`. If systemd is disabled, set `systemd=true` under `[boot]` in `/etc/wsl.conf`, then restart WSL from Windows before continuing. [Official Jenkins Linux installation](https://www.jenkins.io/doc/book/installing/linux/)

```bash
sudo apt update
sudo apt install fontconfig openjdk-21-jre git curl ca-certificates
sudo install -d -m 0755 /etc/apt/keyrings
sudo curl -fsS https://pkg.jenkins.io/debian-stable/jenkins.io-2026.key -o /etc/apt/keyrings/jenkins-keyring.asc
printf '%s\n' 'deb [signed-by=/etc/apt/keyrings/jenkins-keyring.asc] https://pkg.jenkins.io/debian-stable binary/' | sudo tee /etc/apt/sources.list.d/jenkins.list
sudo apt update
sudo apt install jenkins
sudo systemctl edit jenkins
```

Use this service override to keep Jenkins on loopback and avoid the application's production port.

```ini
[Service]
Environment="JENKINS_PORT=8081"
Environment="JENKINS_LISTEN_ADDRESS=127.0.0.1"
```

```bash
sudo systemctl enable --now jenkins
sudo systemctl restart jenkins
sudo systemctl status jenkins --no-pager
sudo cat /var/lib/jenkins/secrets/initialAdminPassword
```

1. Open `http://localhost:8081`, unlock Jenkins, and create the administrator account. Under **Manage Jenkins → Plugins**, install **Pipeline**, **Git**, **GitHub**, **Timestamper**, and **Email Extension**. Under **Manage Jenkins → System**, set the Jenkins URL to the URL your reviewers can reach.
2. Configure a Linux agent with the label `docker-linux`. For a local review using the built-in node, add the label under **Manage Jenkins → Nodes → Built-In Node → Configure** and set one executor. Keep Docker access limited to trusted jobs. With a group-managed Docker socket, run the commands below for that built-in node. On a separate agent, validate access as its own service account.
3. Use `https://github.com/balamuraliuppada/College-Placement-Management-System.git` as the repository URL and `*/main` as the branch. For a private repository, add the Git credential under **Manage Jenkins → Credentials** and select it in the job. Jenkins Git checkout uses the configured credential without storing it in the repository. Run jobs manually with **Build Now** or **Build with Parameters**.

```bash
sudo usermod -aG docker jenkins
sudo systemctl restart jenkins
sudo -u jenkins -H docker info
sudo -u jenkins -H docker compose version
```

### Freestyle job

Create **New Item → Freestyle project**. Restrict execution to `docker-linux`. Under **Source Code Management → Git**, enter the repository URL, branch, and optional credential above. Add **Build Steps → Execute shell** and paste:

```sh
bash scripts/ci.sh all
```

This runs lint, frontend and backend tests, the frontend build, and image builds. To poll GitHub from a local Jenkins controller, enable **Poll SCM** with a schedule such as `H/5 * * * *`. Kubernetes is disabled by default. Add the optional Boolean parameter `DEPLOY_MINIKUBE` and String parameter `MINIKUBE_PROFILE` only after the agent's profile is configured.

### Declarative CI/CD job

Create **New Item → Pipeline**, select **Pipeline script from SCM**, select **Git**, and enter the same repository and branch. Set **Script Path** to `Jenkinsfile`. The first run registers the build parameters. Subsequent runs accept:

- `DEPLOY_MINIKUBE=false` for CI only. Turn it on once Minikube, Kubectl, and the application Secret are available to the agent.
- `MINIKUBE_PROFILE=minikube` or the actual profile name.
- `EMAIL_RECIPIENTS` as the comma-separated delivery list.

A failed command stops later stages. CI uses a unique Compose project per Jenkins build with isolated MongoDB and resume volumes, image-backed source, and no published application ports. Cleanup stops the build's backend and MongoDB and retains their named volumes. Browser tests remain outside this job. Production images are tagged locally per build and loaded into Minikube only when deployment is enabled.

### Email Extension and SMTP

Under **Manage Jenkins → Credentials**, add a **Username with password** credential for the mail provider. Use a provider-generated SMTP password when required. Under **Manage Jenkins → System → Extended E-mail Notification**, set the SMTP host, port, and credential. Enable TLS for a STARTTLS endpoint or SSL for an implicit-TLS endpoint, using the provider's settings. Set the sender through the Jenkins administrator email or the plugin's From setting as appropriate. Save, set `EMAIL_RECIPIENTS` on the Pipeline job, and run a build to verify delivery. [Email Extension setup and triggers](https://plugins.jenkins.io/email-ext/)

For Freestyle, use **Post-build Actions → Editable Email Notification**, set **Project Recipient List**, and add the **Success** and **Failure - Any** triggers. Use the following subject and body for success. Replace `SUCCESS` with `FAILURE` for the failure trigger.

```text
Subject: College Placement Management System #$BUILD_NUMBER SUCCESS
Body:
Project: College Placement Management System
Build number: $BUILD_NUMBER
Status: SUCCESS
Build URL: $BUILD_URL
```

## Minikube

Install the Minikube and Kubectl CLIs if absent. Run these commands as the user who owns the Minikube profile. To enable Jenkins deployment, confirm that the agent user has access to the same profile, Kubeconfig, and Docker engine used to build the images. [Minikube startup](https://minikube.sigs.k8s.io/docs/start/)

```bash
export MINIKUBE_PROFILE=minikube
minikube -p "$MINIKUBE_PROFILE" start --driver=docker
kubectl --context "$MINIKUBE_PROFILE" apply -f kubernetes/namespace.yaml
```

Create the namespace Secret once. The inputs go to standard input instead of a command-line argument or a tracked file. The Secret template is a reference. If a database already exists on its PVC, retain the passwords used to initialize it.

```bash
read -rsp 'MongoDB root password: ' mongo_root; printf '\n'
read -rsp 'MongoDB app password: ' mongo_app; printf '\n'
jwt_secret=$(openssl rand -hex 32)
if [[ -n "$mongo_root" && -n "$mongo_app" && "$mongo_root" != "$mongo_app" && -n "$jwt_secret" ]]; then
  printf 'MONGO_ROOT_PASSWORD=%s\nMONGO_APP_PASSWORD=%s\nJWT_SECRET=%s\n' "$mongo_root" "$mongo_app" "$jwt_secret" |
    kubectl --context "$MINIKUBE_PROFILE" -n college-placement create secret generic placement-secrets --from-env-file=/dev/stdin
else
  printf 'Use two distinct, non-empty passwords.\n' >&2
fi
unset mongo_root mongo_app jwt_secret
```

Build the production targets once or reuse existing images tagged as shown.

```bash
docker build --target production -t placement-backend:local backend
docker build --target production -t placement-frontend:local frontend
bash scripts/kubernetes.sh deploy placement-backend:local placement-frontend:local
bash scripts/kubernetes.sh verify
kubectl --context "$MINIKUBE_PROFILE" -n college-placement get pods,svc,pvc
kubectl --context "$MINIKUBE_PROFILE" -n college-placement port-forward service/frontend 8080:8080
```

In a second shell, use `curl -fsS http://localhost:8080/api/ready` or open `http://localhost:8080/home` for the public demo. The production backend requires HTTPS for browser login. If Caddy is available locally, keep the port-forward running and start a loopback HTTPS proxy:

```bash
cat >/tmp/placement.Caddyfile <<'EOF'
https://localhost:8443 {
    tls internal
    reverse_proxy 127.0.0.1:8080
}
EOF
caddy run --config /tmp/placement.Caddyfile --adapter caddyfile
```

Open `https://localhost:8443` after trusting Caddy's local CA in the browser's operating system. For WSL2 with a Windows browser, import the local CA certificate into the Windows trust store. The ConfigMap defaults to this HTTPS origin. For another HTTPS origin, update `PUBLIC_APP_ORIGIN` in `kubernetes/configmap.yaml` before deploying. If only the origin changes, restart the backend deployment after applying the ConfigMap.

To provision an administrator with the existing application script:

```bash
read -rp 'Administrator email: ' admin_email
read -rsp 'Administrator password: ' admin_password; printf '\n'
printf '%s\n%s\n' "$admin_email" "$admin_password" |
  kubectl --context "$MINIKUBE_PROFILE" -n college-placement exec -i deployment/backend -- sh -c '
    IFS= read -r BOOTSTRAP_ADMIN_EMAIL
    IFS= read -r BOOTSTRAP_ADMIN_PASSWORD
    export BOOTSTRAP_ADMIN_EMAIL BOOTSTRAP_ADMIN_PASSWORD
    node src/scripts/bootstrap-admin.js
  '
unset admin_email admin_password
```

### Scale, update, and roll back

```bash
kubectl --context "$MINIKUBE_PROFILE" -n college-placement scale deployment/frontend --replicas=3
kubectl --context "$MINIKUBE_PROFILE" -n college-placement rollout status deployment/frontend

docker build --target production -t placement-frontend:review-v2 frontend
minikube -p "$MINIKUBE_PROFILE" image load placement-frontend:review-v2 --overwrite=true
kubectl --context "$MINIKUBE_PROFILE" -n college-placement set image deployment/frontend frontend=placement-frontend:review-v2
bash scripts/kubernetes.sh verify

kubectl --context "$MINIKUBE_PROFILE" -n college-placement rollout history deployment/frontend
kubectl --context "$MINIKUBE_PROFILE" -n college-placement rollout undo deployment/frontend
bash scripts/kubernetes.sh verify
```

Keep the previous image in Minikube for rollback. Backend uses a single replica and a Recreate rollout because resumes use one ReadWriteOnce claim. An update may briefly interrupt API traffic. MongoDB initializes its application user only when its StatefulSet data claim is empty. Kubernetes claims are separate from existing Compose volumes.

## Ansible

Run from Ubuntu or WSL2. If Ansible is absent, install it manually, for example with `sudo apt update && sudo apt install ansible`. The included inventory targets localhost. For a remote Ubuntu host, provide its inventory entry and a checkout of the repository at `placement_repo`.

```bash
cd ansible
ansible-inventory --graph
ansible-playbook setup.yml --syntax-check
ansible-playbook deploy.yml --syntax-check
ansible-playbook deploy-kubernetes.yml --syntax-check
ansible-playbook setup.yml
ansible-playbook deploy.yml
```

Setup validates an existing Docker installation by default. On native Ubuntu with the Docker packages available in APT, installation is opt-in with `ansible-playbook setup.yml -e placement_install_docker=true --ask-become-pass`. For WSL2 with Docker Desktop, keep the default and enable distro integration from Docker Desktop.

For a production Compose deployment, supply the required secrets and HTTPS origin to the controller process through your secure environment, then run:

```bash
ansible-playbook deploy.yml -e placement_compose_mode=production -e placement_compose_project=placement-prod
```

Use `-e placement_rebuild=true` to explicitly rebuild from changed source. The playbook checks readiness through the frontend proxy. For Kubernetes, first create the namespace Secret and build the local images as above, then run:

```bash
ansible-playbook deploy-kubernetes.yml -e placement_minikube_profile=minikube
```

Variables for paths, projects, health URL, profiles, image tags, and timeouts are in `ansible/group_vars/all.yml`.
