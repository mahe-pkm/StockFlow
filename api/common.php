<?php
declare(strict_types=1);

const STOCKFLOW_BRANCHES = [
    'coimbatore' => 'Coimbatore',
    'tiruppur' => 'Tiruppur',
    'coimbatore_mens' => 'Coimbatore Mens',
    'chennai' => 'Chennai',
    'erode' => 'Erode',
    'pollachi' => 'Pollachi',
    'palakkad' => 'Palakkad',
];

function send_json(array $payload, int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, max-age=0');
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: no-referrer');

    echo json_encode(
        $payload,
        JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE
    );
    exit;
}

function require_get_request(): void
{
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
        header('Allow: GET');
        send_json(['success' => false, 'error' => 'Method not allowed.'], 405);
    }
}

function request_id(): string
{
    try {
        return bin2hex(random_bytes(8));
    } catch (Throwable $error) {
        return str_replace('.', '', uniqid('', true));
    }
}

function fail_safely(string $publicMessage, Throwable $error, int $status = 500): void
{
    $id = request_id();
    error_log(sprintf('[StockFlow:%s] %s', $id, $error->getMessage()));
    send_json([
        'success' => false,
        'error' => $publicMessage,
        'requestId' => $id,
    ], $status);
}

function database_config_path(): string
{
    $environmentPath = getenv('STOCKFLOW_DB_CONFIG');
    if (is_string($environmentPath) && trim($environmentPath) !== '') {
        return trim($environmentPath);
    }

    // With public_html/api/common.php, this resolves beside public_html rather
    // than inside the publicly served directory.
    return dirname(__DIR__, 2) . DIRECTORY_SEPARATOR
        . 'stockflow-private' . DIRECTORY_SEPARATOR . 'database.php';
}

function load_database_config(): array
{
    $path = database_config_path();
    if (!is_file($path) || !is_readable($path)) {
        throw new RuntimeException('Private database configuration is missing or unreadable.');
    }

    $config = require $path;
    if (!is_array($config)) {
        throw new RuntimeException('Private database configuration must return an array.');
    }

    return $config;
}

function branch_config(array $config, string $branch): array
{
    if (!array_key_exists($branch, STOCKFLOW_BRANCHES)) {
        throw new InvalidArgumentException('Unknown branch.');
    }

    $branchConfig = $config[$branch] ?? null;
    if (!is_array($branchConfig)) {
        throw new RuntimeException(sprintf('Configuration is missing for branch "%s".', $branch));
    }

    foreach (['host', 'db', 'user', 'pass'] as $requiredKey) {
        if (!array_key_exists($requiredKey, $branchConfig)) {
            throw new RuntimeException(sprintf('Branch "%s" is missing "%s".', $branch, $requiredKey));
        }
    }

    return $branchConfig;
}

function product_schema(array $config, array $branchConfig): array
{
    $defaults = is_array($config['_schema'] ?? null) ? $config['_schema'] : [];
    $overrides = is_array($branchConfig['schema'] ?? null) ? $branchConfig['schema'] : [];
    $schema = array_merge($defaults, $overrides);

    $driver = strtolower(trim((string) ($schema['driver'] ?? 'ultimatepos')));
    if ($driver === 'ultimatepos') {
        return ['driver' => 'ultimatepos'];
    }
    if ($driver !== 'custom') {
        throw new RuntimeException('Product schema contains an unsupported driver.');
    }

    foreach (['table', 'code_column', 'name_column', 'price_column'] as $requiredKey) {
        if (!is_string($schema[$requiredKey] ?? null) || trim($schema[$requiredKey]) === '') {
            throw new RuntimeException(sprintf('Product schema is missing "%s".', $requiredKey));
        }
    }

    foreach (['table', 'code_column', 'name_column', 'price_column', 'active_column'] as $key) {
        if (!isset($schema[$key]) || $schema[$key] === '') {
            continue;
        }
        if (!preg_match('/^[A-Za-z_][A-Za-z0-9_$]*$/', (string) $schema[$key])) {
            throw new RuntimeException(sprintf('Product schema contains an invalid identifier for "%s".', $key));
        }
    }

    $schema['driver'] = 'custom';
    return $schema;
}

function quoted_identifier(string $identifier): string
{
    if (!preg_match('/^[A-Za-z_][A-Za-z0-9_$]*$/', $identifier)) {
        throw new InvalidArgumentException('Unsafe SQL identifier.');
    }
    return '`' . $identifier . '`';
}

function database_connection(array $branchConfig): PDO
{
    $host = (string) $branchConfig['host'];
    $database = (string) $branchConfig['db'];
    $port = (int) ($branchConfig['port'] ?? 3306);

    $dsn = sprintf(
        'mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4',
        $host,
        $port,
        $database
    );

    return new PDO($dsn, (string) $branchConfig['user'], (string) $branchConfig['pass'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
        PDO::ATTR_TIMEOUT => (int) ($branchConfig['timeout'] ?? 8),
    ]);
}
