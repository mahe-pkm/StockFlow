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

    $parameters = [];
    if (is_string($schema['active_column'] ?? null) && $schema['active_column'] !== '') {
        $sql .= ' AND ' . quoted_identifier($schema['active_column']) . ' = :active_value';
        $parameters['active_value'] = $schema['active_value'] ?? 1;
    }
    $sql .= ' ORDER BY ' . $codeColumn;

    $statement = $pdo->prepare($sql);
    $statement->execute($parameters);

    $products = [];
    $seenCodes = [];
    while ($row = $statement->fetch()) {
        $code = trim((string) ($row['product_code'] ?? ''));
        $name = trim((string) ($row['product_name'] ?? ''));
        $rawPrice = $row['product_price'] ?? null;

        if ($code === '' || $name === '') {
            continue;
        }
        if (isset($seenCodes[$code])) {
            throw new RuntimeException(sprintf('Duplicate product code "%s" in branch "%s".', $code, $branch));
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

    send_json([
        'success' => true,
        'branch' => $branch,
        'branchLabel' => STOCKFLOW_BRANCHES[$branch],
        'productCount' => count($products),
        'updatedAt' => gmdate(DATE_ATOM),
        'products' => $products,
    ]);
} catch (InvalidArgumentException $error) {
    send_json(['success' => false, 'error' => 'Select a valid branch.'], 400);
} catch (Throwable $error) {
    fail_safely('Unable to load products for the selected branch.', $error, 503);
}
