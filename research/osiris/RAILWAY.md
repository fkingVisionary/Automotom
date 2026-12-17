# Private Railway research viewer

Use one isolated metered worker with explicit budget authorization. Service
resource limits do not set a spend cap. No shared volume or API keys.

## Phone access

Set EAE_VIEWER=approval, PORT=8080 and route the Railway-generated HTTPS
domain to 8080. Keep port 4357 on loopback. Do not add TCP proxies.
Until a browser is approved, only the pairing screen is accessible. The
browser stores a random bearer cookie marked Secure, HttpOnly and SameSite=Lax.
Only its public fingerprint is displayed. Never share cookies or use an
ID supplied by a third party. To approve a device the owner must provide the
ID shown on the intended browser over a trusted channel. Set the service
variable EAE_APPROVED_DEVICES to the approved comma-separated IDs and redeploy
the pinned revision. Remove IDs and redeploy to revoke. Deleting the cookie
or its 30-day browser expiry requires pairing again. For emergency shutdown
remove the domain. Service logs report readiness without individual quotes.

## Service settings

- Use the GitHub source fkingVisionary/Automotom, branch
  research/osiris-observations, root /research/osiris and Dockerfile path
  Railway.Dockerfile relative to that root. Use the image command without
  a start override. Disable automatic deployments and use a single replica.
- Attach a dedicated persistent volume at /data. The process checks the
  Railway branch, mount and domain variables, drops root privileges, then
  starts start.mjs. The default dashboard listens only on 127.0.0.1:4357.
  Do not configure a public HTTP health check. Observer output is suppressed
  in Railway logs. Worker exits are reported by name and code.
- Keep an eye on volume usage and resource limits. The collector retains
  historical data. Startup requires 64 MiB of free space. This is not a
  retention policy or spending cap. Never import local observations into Git.

From the linked Railway project and environment, with a registered SSH key,
create an SSH alias for the private service (substitute its actual name).

    railway ssh config --service eae-research --alias eae-research
    ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:4357:127.0.0.1:4357 eae-research

Open http://127.0.0.1:4357 on the device running the tunnel. Stop any local
collector occupying this port first. The exact loopback host and port are
required. Closing the tunnel stops access, not collection or resource use.
To stop collection, stop the private service and preserve the volume.

For a read-only status check inside the service run

    node /app/dashboard.mjs /data/.eae-observations/study.sqlite --brief

The output is private. Verify increasing sample times across polls and check
data survives a restart. Local tests use node railway.test.mjs. The local
launcher and snapshot export still work without a Railway account.
