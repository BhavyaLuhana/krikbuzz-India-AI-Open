# PostgreSQL continuity through 31 January 2027

Keep the existing web service URL. The database move below is a plan. No account, export or migration has been performed.

## Decide before expiry

Check the actual expiry date in Render. [Free Render PostgreSQL](https://render.com/docs/free) expires after 30 days. A database created 23 December would expire around 22 January. Target 15 January or at least a week before the actual expiry, whichever is earlier. A free web service can still sleep after 15 idle minutes.

[Aiven Free PostgreSQL](https://aiven.io/docs/products/postgresql/concepts/pg-free-tier) offers 1 GB disk, 20 connections, no card requirement and no fixed expiry. Verify its assigned location, available storage and network latency before switching. Inactive databases can be powered off. Check notices, perform regular real app tests and monitor disk usage. No free plan guarantees uptime. At one delivery every 2.5 seconds, continuous operation adds 34,560 rows a day. Estimate growth from two measured database sizes and delivery counts, including indexes, and leave room for maintenance. Never truncate match history to make a restore fit.

## Rehearse on an empty target

1. Create a free PostgreSQL service and use it promptly. Select a compatible PostgreSQL major version at least as new as the source if available. Download its project CA. Use a private directory outside Git on D for the CA and encrypted-at-rest backups.
2. Install PostgreSQL client tools compatible with both servers. Use the Render external host from a local machine. Use the target host, port, database and username from Aiven. Supply passwords at the interactive prompts. Never put either URL, the dump or passwords in source control.
3. In PowerShell fill the placeholders and export the five application tables. [Render backup guidance](https://render.com/docs/postgresql-backups). The archive contains private data and password hashes.

```powershell
$source = 'host=RENDER_EXTERNAL_HOST port=5432 dbname=SOURCE_DB user=SOURCE_USER sslmode=verify-full sslrootcert=system'
$target = 'host=AIVEN_HOST port=AIVEN_PORT dbname=TARGET_DB user=TARGET_USER sslmode=verify-full sslrootcert=D:/private/ca.pem'
$archive = 'D:/private/krikbuzz-' + (Get-Date -Format yyyyMMdd-HHmmss) + '.dump'
psql -X -W -v ON_ERROR_STOP=1 -d $source -f scripts/check-continuity.sql
if ($LASTEXITCODE) { throw 'Source check failed' }
pg_dump -W -Fc --no-owner --no-acl -t public.users -t public.matches -t public.balls -t public.predictions -t public.chats -f $archive -d $source
if ($LASTEXITCODE) { throw 'Export failed' }
pg_restore -W --exit-on-error --single-transaction --no-owner --no-acl -d $target $archive
if ($LASTEXITCODE) { throw 'Restore failed. Keep the original service unchanged.' }
psql -X -W -v ON_ERROR_STOP=1 -d $target -f scripts/check-continuity.sql
if ($LASTEXITCODE) { throw 'Target check failed' }
```

Use a recent libpq with system CA support or supply a trusted CA bundle path for Render. Do not disable TLS verification. Use a new empty database for the final restore, separate from rehearsal.

## Cut over once

1. Schedule a brief maintenance window before expiry. Suspend the web service and stop any other writers before the final source report and export. Re-run the steps above on the final empty target. Compare table counts, pending work, match state and last sequence. For demo, deliveries and last_seq must equal seq when nonempty. Require zero invalid sequences and score_matches true. Physical sizes can differ. Stop on a mismatch.
2. In Render Environment add a [secret file](https://render.com/docs/configure-environment-variables) called aiven-ca.pem with the downloaded CA content. Set DATABASE_URL to the Aiven URI with the query parameters sslmode=verify-full and sslrootcert=/etc/secrets/aiven-ca.pem. Replace any existing sslmode parameter. See [Aiven TLS](https://aiven.io/docs/products/postgresql/howto/list-code-samples). Keep JWT, seed passwords and Gemini settings unchanged. Keep the old URL securely for rollback.
3. Resume and deploy with the existing migration and seed commands. Confirm both logins, advancing match sequence, replay, chat and predictions. Run the 50-client test again from the public URL. Health alone does not check PostgreSQL. Verify storage and connection usage, including during deploy overlap.
4. If verification fails before any new writes, revert the URL and resume the original service. If the new simulator or users have written to the target, freeze writes and reconcile those changes first. Keep the source and private backup until the migration is verified.
