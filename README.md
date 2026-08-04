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

2. Add the real table and column names to `_schema`.
3. Add the newly rotated, preferably read-only credentials for all branches.

If the private file must live elsewhere, set `STOCKFLOW_DB_CONFIG` to its absolute path in the PHP environment.

All branch databases can share `_schema`. If one branch differs, add a `schema` array inside that branch; its values override `_schema`:

```php
'erode' => [
    'host' => 'localhost',
    'db' => 'REPLACE_DATABASE',
    'user' => 'REPLACE_READ_ONLY_USER',
    'pass' => 'REPLACE_PASSWORD',
    'schema' => [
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

The deployment uses `rsync` over SSH and requires a Hostinger plan with SSH access enabled. Shared and Cloud hosting normally use port `65002`; confirm the exact command in **hPanel → Advanced → SSH Access**.

Create a GitHub environment named `production`, then add these environment secrets:

| Secret | Value |
| --- | --- |
| `HOSTINGER_SSH_HOST` | Hostname or IP shown in Hostinger SSH Access |
| `HOSTINGER_SSH_PORT` | SSH port, commonly `65002` for shared/cloud hosting |
| `HOSTINGER_SSH_USER` | Hostinger SSH username |
| `HOSTINGER_SSH_PRIVATE_KEY` | Private key dedicated to GitHub deployment |
| `HOSTINGER_KNOWN_HOSTS` | Trusted `known_hosts` line for the Hostinger SSH endpoint |
| `HOSTINGER_DEPLOY_PATH` | Absolute site path ending in `/public_html` |

The workflow verifies that the destination exists and is writable before uploading. It intentionally does not use `rsync --delete`, so unrelated server files and the private database configuration cannot be deleted by a repository commit. Development files, GitHub configuration, documentation, and credential templates are excluded from `public_html`.

The live private configuration remains at `stockflow-private/database.php`, beside `public_html`. The deployment workflow never uploads or modifies it.
