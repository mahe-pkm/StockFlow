<?php
declare(strict_types=1);

// Store the real file at:
// domains/your-domain/stockflow-deploy/config.php
// It must be outside public_html and must never be committed.
return [
    'secret' => 'REPLACE_WITH_AT_LEAST_32_RANDOM_CHARACTERS',
    'repository' => 'mahe-pkm/StockFlow',
    'public_dir' => '/home/REPLACE/domains/REPLACE/public_html',
    'storage_dir' => '/home/REPLACE/domains/REPLACE/stockflow-deploy/storage',
    'max_backups' => 5,
];
