# StockFlow

StockFlow is a branch-aware stock-taking PWA. Users select a branch, load that branch's products from MySQL through a same-origin PHP API, scan product codes, and export a branch-labelled Excel report.

## Requirements

- PHP 8.0 or newer with `pdo_mysql`
- MySQL/MariaDB access from the PHP host
- HTTPS in production (required for camera access and service workers)
- A read-only database user for each branch

## Private database configuration

Database credentials must not be placed inside this repository or `public_html`.

1. Copy `config/database.example.php` to a directory beside `public_html`:

   ```text
   account-home/
   ├── public_html/              # This repository
   └── stockflow-private/
       └── database.php          # Credentials; never commit
   ```

2. Keep `_schema.driver` set to `ultimatepos` for the supplied branch databases.
   The API reads barcodes/SKUs and tax-inclusive selling prices from `variations`
   joined to `products`. For a different schema, use the documented `custom`
   mapping in `config/database.example.php`.
3. Add the newly rotated, preferably read-only credentials for all branches.

If the private file must live elsewhere, set `STOCKFLOW_DB_CONFIG` to its absolute path in the PHP environment.

All branch databases can share `_schema`. If one branch uses a custom schema, add a `schema` array inside that branch; its values override `_schema`:

```php
'erode' => [
    'host' => 'localhost',
    'db' => 'REPLACE_DATABASE',
    'user' => 'REPLACE_READ_ONLY_USER',
    'pass' => 'REPLACE_PASSWORD',
    'schema' => [
        'driver' => 'custom',
        'table' => 'different_product_table',
        'code_column' => 'item_code',
        'name_column' => 'item_name',
        'price_column' => 'selling_price',
    ],
],
```

Optional active-product filtering is configured with `active_column` and `active_value`. Table and column identifiers are validated and cannot come from browser input.

## API

- `GET api/branches.php` returns the public branch IDs and labels.
- `GET api/products.php?branch=coimbatore` returns normalized product codes, names, and prices.

The product endpoint accepts only the seven built-in branch IDs. SQL exceptions and credentials are logged server-side with a request ID and are not returned to the browser.

## Browser storage and offline behavior

- Counts use `stockflow:stock:<branch>` and cannot mix between branches.
- The latest successful catalog uses `stockflow:products:<branch>`.
- The API is always network-first. If SQL is unavailable, the UI clearly identifies that it is using the last cached catalog.
- Static assets are cached by the service worker. Old StockFlow caches are removed during activation.

## Deployment checks

Before deployment:

1. Rotate every credential that has previously been shared or exposed.
2. Confirm the table and column mapping with `SHOW CREATE TABLE <product_table>`.
3. Verify that each database user can only `SELECT` the required product columns.
4. Protect the application with the organization's normal authentication or hosting access control if product data is not public.
5. Test every branch, product-code format, offline fallback, branch switch, reset, and Excel export.

## Automatic Hostinger deployment

`.github/workflows/deploy-hostinger.yml` validates and deploys the application after every push to `main`. Pull-request and feature-branch commits do not deploy production. A manual run is also available through **Actions → Validate and deploy to Hostinger → Run workflow**.

The deployment uses a signed HTTPS request to `deploy/deploy.php`; SSH is not required. The receiver downloads the exact commit ZIP from GitHub, validates and stages it, backs up the current `public_html` outside the web root, deploys only public application files, and restores the backup if deployment fails.

Create a GitHub environment named `production`, then add these environment secrets:

| Secret | Value |
| --- | --- |
| `HOSTINGER_DEPLOY_URL` | HTTPS URL such as `https://example.com/deploy/deploy.php` |
| `HOSTINGER_DEPLOY_SECRET` | The same random secret used in the private Hostinger deployment configuration |

### One-time Hostinger bootstrap

1. Generate a secret containing at least 32 random characters. On Hostinger PHP CLI, this command produces a suitable value:

   ```bash
   php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"
   ```

2. Copy `config/deploy.example.php` to `stockflow-deploy/config.php` beside `public_html`. Set its secret, repository, exact `public_html` path, and storage path.
3. Upload `deploy/deploy.php` once to `public_html/deploy/deploy.php` using Hostinger File Manager.
4. Put the endpoint URL and the same secret into the GitHub `production` environment secrets listed above.
5. Run the workflow manually once. Future pushes to `main` deploy automatically.

The endpoint accepts only signed POST requests for `mahe-pkm/StockFlow` and `refs/heads/main`. Signatures expire after five minutes and workflow delivery IDs cannot be replayed. GET requests return 404. ZIP paths and sizes are checked before extraction, and concurrent deployments are prevented with a server-side lock.

Backups, deployment state, temporary ZIP files, and the deployment secret remain in `stockflow-deploy` outside `public_html`. By default the five most recent backups are retained. GitHub configuration, documentation, local configuration templates, and private files are excluded from each release.

The live private configuration remains at `stockflow-private/database.php`, beside `public_html`. The deployment workflow never uploads or modifies it.
