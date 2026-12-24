# BhMS on a Linux VPS

Rehearse on a disposable volume first. The local Linux and HTTPS drills ran on x86-64. Docker Engine, ARM hardware, off-site storage and Oracle networking still need verification. Keep the service private until those checks pass.

## Provision the host

Use an updated Ubuntu LTS VM on Ampere ARM64 or x86-64 with local SSD-backed storage. Restrict SSH to your administrative network, use keys, and allow only 80 and 443 for the public site when ready. Apply matching IPv6 rules if enabled. Preserve OCI's existing host networking rules. Never open 3003 in the OCI security group. Use current Docker Engine (28 or newer), Compose v2 or newer, and host Caddy. See [Docker's localhost binding warning](https://docs.docker.com/engine/network/port-publishing/). Treat Docker group membership as privileged.

Use a dedicated project directory at `/opt/bhms`. Copy source and lockfiles only. Keep secrets, private data, work directories, build output and legacy code off the release path. Native multi-stage builds use the host architecture. Allow several GB of RAM and disk for compiling or build a matching image on a separate trusted machine. The service itself is limited to two CPUs, 1 GiB RAM and 96 tasks. Monitor RAM and disk use with the real photo library.

```bash
cd /opt/bhms
umask 077
cp -n deploy/.env.example .env
chmod 600 .env
# Edit .env before continuing.
docker compose config --quiet
docker compose build
```

Set `QM_DOMAIN` to the lowercase DNS hostname without scheme or path. Set `QM_IMAGE` to a unique local tag per release, for example `bhms:rust-001`. Keep a record of the prior image, project files and data volume. Never publish the environment or unredacted Compose output.

Use an unused volume for first setup. The default name is `bhms-rust-v1`. Set `QM_DATA_VOLUME` explicitly for each rehearsal and release. The separate backup volume is project-scoped. Keep the project name stable. Use one service process per database. Avoid network filesystems. Both mounts must be writable only by UID/GID 1000. A fresh Docker volume normally inherits the image directory's ownership. Check it before copying any data.

The service binds 127.0.0.1:3003 on the host and listens on 0.0.0.0 inside its isolated bridge. The expected direct peer in the container is the configured gateway 172.29.73.1. Check for subnet conflicts. If changing the bridge, change the subnet, gateway and `QM_PROXY_IP` together. Only trust the observed single proxy address. Do not add other containers to this network. Host-local processes must be trusted. Missing or wrong Host, proxy peer, forwarded protocol or client address will reject API traffic.

## First production installation

Start version 1.0 with an empty data volume. The binary creates the schema and records the SQLx checksums. Generate a random setup token with a password manager or `openssl rand -hex 32` and put it in `.env`. Start privately, configure HTTPS as below, and supply the token at first setup. Remove it afterward and recreate the service using `docker compose up -d --force-recreate`. Repeat setup must fail. Create members from **Data & backup**.

## Rehearse restore and upgrade

Keep ingress closed and use a separate project directory with a unique empty `QM_DATA_VOLUME`. Stop any other instance using the same port or subnet. Disable scheduled jobs for the drill. Use the image that produced the backup. Leave the setup token empty. Place a trusted standalone snapshot at `/secure/recovered/snapshot.sqlite` on the host, readable by UID 1000. A copy of an open database may be missing WAL transactions. The restore command rejects files with WAL, journal or shared memory sidecars.

```bash
docker compose run --rm --no-deps -v /secure/recovered:/incoming:ro bhms restore /incoming/snapshot.sqlite
docker compose run --rm --no-deps bhms migrate
```

Restore requires an empty data directory. It checks schema history, integrity and foreign keys, revokes all sessions, rotates cache generations and clears sync history before publishing the copy. Keep the source snapshot unchanged. A failed restore can leave temporary files. Investigate and retry with another empty volume.

For an upgrade rehearsal, select the new image after restore and run the second command again. Normal startup refuses pending upgrades. The explicit migration command creates a verified backup before applying pending SQLx changes in one transaction. A failed transaction leaves the prior schema intact. Unknown or changed migration history stops the operation. Repeat the command to verify it succeeds with nothing left to apply. Check readiness, rejection of old cookies, a new sign-in, account roles, quantities, photos, linked records and a fresh export before admitting users.

## Large portable backups

The web restore limit is 25 MiB for the entire request. For a larger **version 3** JSON export, confirm the intended existing username independently. The file does not establish account ownership. Check free space for the database, a full backup and WAL growth. Stop the service, restrict file access to the operator and container user and substitute the intended username below.

```bash
docker compose run --rm --no-deps -v /secure/import:/incoming:ro bhms restore-json USERNAME /incoming/account.json --replace
```

This operation takes a checked SQLite backup, validates records in batches, replaces just that account in one transaction and revokes its sessions. On failure inspect the error before restarting. Verify the account after a new sign-in. Keep full SQLite backups for recovery of users and credentials.

## Start and verify TLS

```bash
docker compose up -d --no-build --wait --wait-timeout 120
docker compose ps
curl -fsS http://127.0.0.1:3003/healthz
curl -fsS http://127.0.0.1:3003/readyz
```

Check that only loopback publishes 3003. Set DNS to the VPS and verify A and any AAAA records. Back up /etc/caddy/Caddyfile. Merge [the example site block](Caddyfile.example) with the real hostname and preserve other sites. Validate the combined configuration before reload. Caddy forwards a single IP and HTTPS protocol. See [Caddy proxy headers](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy).

```bash
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
curl -fsS https://minis.example.com/api/auth/status
```

Alternatively, **only for a new site**, prepare a validated top-level `import /etc/caddy/sites-enabled/*.caddy` in an already running Caddy installation. Run `sudo bash deploy/activate-hostname.sh minis.example.com` using the actual hostname. It checks readiness, refuses to replace an existing snippet, validates the combined config and removes the new snippet on reload or public HTTPS failure. Check other sites and logs before granting access. The helper has only been syntax checked.

Verify TLS, setup closure, Secure cookies, two separate accounts, overlapping edits, persistence after restart, mobile PWA updates, image and spreadsheet import, JSON export and restore, and an actual off-server recovery drill. Check logs for proxy rejection rather than disabling trust checks. Keep OCI ingress limited while staging.

## Backups and disaster recovery

Manual backups use `docker compose exec -T bhms bhms backup`. The executable uses [SQLite VACUUM INTO](https://sqlite.org/lang_vacuum.html), checks integrity and foreign keys, flushes the new file and publishes it under a unique filename. A failed backup exits nonzero. Ignore partial files. Investigate failures before pruning anything. The migration and manual namespaces are never pruned automatically.

The supplied host timer runs daily at 03:15 UTC with up to five minutes of jitter and catches missed runs. After successful verification it retains the latest scheduled copy on each of the newest 28 backup days. Install from the project directory.

```bash
sudo install -m 0644 deploy/bhms-backup.{service,timer} /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl start bhms-backup.service
sudo journalctl -u bhms-backup.service -n 30
sudo systemctl enable --now bhms-backup.timer
systemctl list-timers bhms-backup.timer
```

Set alerts on failed systemd units, backup age over 25 hours and low disk space. A local second volume alone cannot survive VPS loss. Install current restic on the host, initialize a dedicated encrypted repository outside the VPS and store recovery credentials independently. Configure root-only `/etc/bhms-backup.env` with `RESTIC_REPOSITORY`, `RESTIC_PASSWORD_FILE` and any provider-specific credentials. Use a scoped destination and immutable retention where available. Leave these credentials outside the app container. The [restic command input mode](https://restic.readthedocs.io/en/stable/040_backup.html) fails if the source command fails. The job tags snapshots `bhms` and keeps 28 daily and eight weekly remote snapshots. Verify remote access with a manual service run and periodic `restic check`.

To recover, block writes and stop the service. Keep the current volume and take a final backup if possible. In a protected operator shell with the restic environment loaded, choose a known-good snapshot with `restic snapshots --tag bhms`, then use `restic restore SNAPSHOT_ID --target /secure/recovered`. Verify the resulting SQLite file and follow **Rehearse restore and upgrade** on a new volume. Confirm pre-restore cookies fail, sign in again and compare the recovered data. Target a day or less of loss. Measure actual recovery time during a drill.

## Password recovery, updates and rollback

Run `docker compose exec bhms bhms recover --list`, then `docker compose exec bhms bhms recover USERNAME`. The latter prompts twice with hidden input. For automation, pipe a secret from a trusted source to `docker compose exec -T bhms bhms recover USERNAME --password-stdin`. The command operates on an existing administrator only. It enables the account and revokes all of its sessions. Protect the host and backup credentials accordingly.

1. Record the running image tag, configuration and data volume. Block traffic, suspend scheduled backups, stop the service and take a final standalone snapshot with `docker compose run --rm --no-deps bhms backup`. Protect a separate copy and verify it in a restore rehearsal.
2. Keep the original volume offline. Restore the snapshot into an empty volume with the prior release. Select the new image, run `migrate`, then start and verify as above.
3. To roll back, block traffic and stop the new service. Preserve its database for reconciliation. Select the prior image and configuration with **another empty data volume**. Run `restore` on the verified pre-upgrade snapshot. This invalidates old cookies and cached revisions even when rolling back. Directly reattaching an old volume could revive sessions.
4. Reapply account disables, deletions and credential changes made since the snapshot. Verify the restored data, failed old cookies, readiness and fresh authentication before reopening. Reconcile later edits separately. Resume and test the backup schedule. Keep all recovery copies until verification is complete.

## Native alternative

Build the frontend and Rust release, install `dist/` and the executable in /opt/bhms, create a dedicated bhms system user and a mode-0700 /var/backups/bhms owned by that user. Use [the service example](bhms.service) and root-only /etc/bhms.env with PUBLIC_ORIGIN and the initial SETUP_TOKEN. The native example trusts 127.0.0.1. Adapt the timer to call the executable as that user with the same directories. Keep only one deployment running.
