<?php
declare(strict_types=1);

require_once __DIR__ . '/common.php';

require_get_request();

$branches = [];
foreach (STOCKFLOW_BRANCHES as $id => $label) {
    $branches[] = ['id' => $id, 'label' => $label];
}

send_json([
    'success' => true,
    'branches' => $branches,
]);
