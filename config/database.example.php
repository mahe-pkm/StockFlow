<?php
declare(strict_types=1);

// Copy this file to ../stockflow-private/database.php, outside public_html.
// Replace every placeholder and rotate any credentials that were previously shared.
return [
    '_schema' => [
        // The supplied branch databases use UltimatePOS. This reads product
        // barcodes/SKUs and selling prices from variations joined to products.
        'driver' => 'ultimatepos',

        // For another database layout, set driver to custom and configure:
        /*
        'table' => 'REPLACE_PRODUCT_TABLE',
        'code_column' => 'REPLACE_PRODUCT_CODE_COLUMN',
        'name_column' => 'REPLACE_PRODUCT_NAME_COLUMN',
        'price_column' => 'REPLACE_SELLING_PRICE_COLUMN',
        // Optional filtering:
        // 'active_column' => 'is_active',
        // 'active_value' => 1,
        */
    ],

    'coimbatore' => [
        'host' => 'localhost',
        'db' => 'REPLACE_DATABASE',
        'user' => 'REPLACE_READ_ONLY_USER',
        'pass' => 'REPLACE_PASSWORD',
    ],
    'tiruppur' => [
        'host' => 'localhost',
        'db' => 'REPLACE_DATABASE',
        'user' => 'REPLACE_READ_ONLY_USER',
        'pass' => 'REPLACE_PASSWORD',
    ],
    'coimbatore_mens' => [
        'host' => 'localhost',
        'db' => 'REPLACE_DATABASE',
        'user' => 'REPLACE_READ_ONLY_USER',
        'pass' => 'REPLACE_PASSWORD',
    ],
    'chennai' => [
        'host' => 'localhost',
        'db' => 'REPLACE_DATABASE',
        'user' => 'REPLACE_READ_ONLY_USER',
        'pass' => 'REPLACE_PASSWORD',
    ],
    'erode' => [
        'host' => 'localhost',
        'db' => 'REPLACE_DATABASE',
        'user' => 'REPLACE_READ_ONLY_USER',
        'pass' => 'REPLACE_PASSWORD',
    ],
    'pollachi' => [
        'host' => 'localhost',
        'db' => 'REPLACE_DATABASE',
        'user' => 'REPLACE_READ_ONLY_USER',
        'pass' => 'REPLACE_PASSWORD',
    ],
    'palakkad' => [
        'host' => 'localhost',
        'db' => 'REPLACE_DATABASE',
        'user' => 'REPLACE_READ_ONLY_USER',
        'pass' => 'REPLACE_PASSWORD',
    ],
];
