<?php
declare(strict_types=1);

require_once __DIR__ . '/common.php';

require_get_request();

$branch = strtolower(trim((string) ($_GET['branch'] ?? '')));
if ($branch === '' || !array_key_exists($branch, STOCKFLOW_BRANCHES)) {
    send_json(['success' => false, 'error' => 'Select a valid branch.'], 400);
}

try {
    $config = load_database_config();
    $branchConfig = branch_config($config, $branch);
    $schema = product_schema($config, $branchConfig);
    $pdo = database_connection($branchConfig);

    $parameters = [];
    if (($schema['driver'] ?? '') === 'ultimatepos') {
        $sql = <<<'SQL'
SELECT
    COALESCE(NULLIF(TRIM(v.sub_sku), ''), NULLIF(TRIM(p.sku), '')) AS product_code,
    TRIM(CONCAT(
        p.name,
        IF(COALESCE(p.is_inactive, 0) = 1, ' Inactive', ''),
        IF(COALESCE(p.not_for_selling, 0) = 1, ' Not for selling', '')
    )) AS product_name,
    COALESCE(v.sell_price_inc_tax, v.default_sell_price, 0) AS product_price
FROM variations v
INNER JOIN products p ON p.id = v.product_id
WHERE COALESCE(NULLIF(TRIM(v.sub_sku), ''), NULLIF(TRIM(p.sku), '')) IS NOT NULL
  AND v.deleted_at IS NULL
ORDER BY
    product_code,
    COALESCE(p.is_inactive, 0) ASC,
    COALESCE(p.not_for_selling, 0) ASC,
    COALESCE(p.updated_at, p.created_at) DESC,
    p.id DESC,
    v.id DESC
SQL;
    } else {
        $table = quoted_identifier((string) $schema['table']);
        $codeColumn = quoted_identifier((string) $schema['code_column']);
        $nameColumn = quoted_identifier((string) $schema['name_column']);
        $priceColumn = quoted_identifier((string) $schema['price_column']);

        $sql = sprintf(
            'SELECT %s AS product_code, %s AS product_name, %s AS product_price FROM %s WHERE %s IS NOT NULL',
            $codeColumn,
            $nameColumn,
            $priceColumn,
            $table,
            $codeColumn
        );

        if (is_string($schema['active_column'] ?? null) && $schema['active_column'] !== '') {
            $sql .= ' AND ' . quoted_identifier($schema['active_column']) . ' = :active_value';
            $parameters['active_value'] = $schema['active_value'] ?? 1;
        }
        $sql .= ' ORDER BY ' . $codeColumn;
    }

    $statement = $pdo->prepare($sql);
    $statement->execute($parameters);

    $products = [];
    $seenCodes = [];
    $duplicateCodeCount = 0;
    while ($row = $statement->fetch()) {
        $code = trim((string) ($row['product_code'] ?? ''));
        $name = trim((string) ($row['product_name'] ?? ''));
        $rawPrice = $row['product_price'] ?? null;

        if ($code === '' || $name === '') {
            continue;
        }
        if (isset($seenCodes[$code])) {
            $duplicateCodeCount++;
            continue;
        }
        if (!is_numeric($rawPrice)) {
            throw new RuntimeException(sprintf('Non-numeric price for product "%s" in branch "%s".', $code, $branch));
        }

        $price = (float) $rawPrice;
        if ($price < 0) {
            throw new RuntimeException(sprintf('Negative price for product "%s" in branch "%s".', $code, $branch));
        }

        $seenCodes[$code] = true;
        $products[] = [
            'code' => $code,
            'name' => $name,
            'price' => $price,
        ];
    }

    if ($duplicateCodeCount > 0) {
        error_log(sprintf(
            '[StockFlow] Branch "%s" skipped %d duplicate product-code row(s).',
            $branch,
            $duplicateCodeCount
        ));
    }

    send_json([
        'success' => true,
        'branch' => $branch,
        'branchLabel' => STOCKFLOW_BRANCHES[$branch],
        'productCount' => count($products),
        'duplicateCodeCount' => $duplicateCodeCount,
        'updatedAt' => gmdate(DATE_ATOM),
        'products' => $products,
    ]);
} catch (InvalidArgumentException $error) {
    send_json(['success' => false, 'error' => 'Select a valid branch.'], 400);
} catch (Throwable $error) {
    fail_safely('Unable to load products for the selected branch.', $error, 503);
}
