<?php
declare(strict_types=1);

const MAX_REQUEST_BYTES = 4096;
const MAX_ARCHIVE_BYTES = 52428800; // 50 MB
const MAX_EXTRACTED_BYTES = 104857600; // 100 MB
const MAX_ARCHIVE_ENTRIES = 10000;
const ALLOWED_CLOCK_SKEW = 300;

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, max-age=0');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');

function respond(array $payload, int $status = 200): void
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function request_id(): string
{
    try {
        return bin2hex(random_bytes(8));
    } catch (Throwable $error) {
        return str_replace('.', '', uniqid('', true));
    }
}

function fail_publicly(string $message, Throwable $error, int $status = 500): void
{
    $id = request_id();
    error_log(sprintf('[StockFlow deploy:%s] %s', $id, $error->getMessage()));
    respond(['success' => false, 'error' => $message, 'requestId' => $id], $status);
}

function remove_tree(string $directory): void
{
    if (!is_dir($directory)) {
        return;
    }
    $iterator = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($directory, FilesystemIterator::SKIP_DOTS),
        RecursiveIteratorIterator::CHILD_FIRST
    );
    foreach ($iterator as $item) {
        if ($item->isDir() && !$item->isLink()) {
            @rmdir($item->getPathname());
        } else {
            @unlink($item->getPathname());
        }
    }
    @rmdir($directory);
}

function ensure_directory(string $directory): void
{
    if (!is_dir($directory) && !mkdir($directory, 0750, true) && !is_dir($directory)) {
        throw new RuntimeException(sprintf('Unable to create directory: %s', $directory));
    }
}

function safe_relative_path(string $path): string
{
    $normalized = str_replace('\\', '/', trim($path));
    $normalized = ltrim($normalized, '/');
    if ($normalized === '' || strpos($normalized, "\0") !== false) {
        throw new RuntimeException('An empty or invalid release path was found.');
    }
    foreach (explode('/', $normalized) as $segment) {
        if ($segment === '' || $segment === '.' || $segment === '..') {
            throw new RuntimeException('An unsafe release path was found.');
        }
    }
    return $normalized;
}

function path_inside(string $root, string $relativePath): string
{
    $relativePath = safe_relative_path($relativePath);
    return rtrim($root, DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR
        . str_replace('/', DIRECTORY_SEPARATOR, $relativePath);
}

function should_deploy(string $relativePath): bool
{
    $relativePath = str_replace('\\', '/', $relativePath);
    $first = explode('/', $relativePath, 2)[0];
    $basename = basename($relativePath);
    if (in_array($first, ['.git', '.github', 'config', 'private', 'stockflow-private'], true)) {
        return false;
    }
    return !in_array($relativePath, ['.gitignore', 'README.md'], true)
        && substr($basename, 0, 5) !== '.env.'
        && $basename !== '.env';
}

function collect_release_files(string $releaseRoot): array
{
    $files = [];
    $iterator = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($releaseRoot, FilesystemIterator::SKIP_DOTS)
    );
    foreach ($iterator as $item) {
        if (!$item->isFile() || $item->isLink()) {
            continue;
        }
        $relative = substr($item->getPathname(), strlen(rtrim($releaseRoot, DIRECTORY_SEPARATOR)) + 1);
        $relative = safe_relative_path(str_replace(DIRECTORY_SEPARATOR, '/', $relative));
        if (should_deploy($relative)) {
            $files[$relative] = $item->getPathname();
        }
    }
    ksort($files);
    return $files;
}

function create_backup(string $publicDirectory, string $backupFile): void
{
    $zip = new ZipArchive();
    if ($zip->open($backupFile, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
        throw new RuntimeException('Unable to create the public_html backup.');
    }
    try {
        $iterator = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($publicDirectory, FilesystemIterator::SKIP_DOTS),
            RecursiveIteratorIterator::LEAVES_ONLY
        );
        foreach ($iterator as $item) {
            if (!$item->isFile() || $item->isLink()) {
                continue;
            }
            $relative = substr($item->getPathname(), strlen(rtrim($publicDirectory, DIRECTORY_SEPARATOR)) + 1);
            $relative = safe_relative_path(str_replace(DIRECTORY_SEPARATOR, '/', $relative));
            if (!$zip->addFile($item->getPathname(), $relative)) {
                throw new RuntimeException(sprintf('Unable to back up %s.', $relative));
            }
        }
    } finally {
        $zip->close();
    }
}

function restore_backup(string $publicDirectory, string $backupFile, array $managedFiles): void
{
    foreach ($managedFiles as $relative) {
        $target = path_inside($publicDirectory, $relative);
        if (is_file($target) || is_link($target)) {
            @unlink($target);
        }
    }

    $zip = new ZipArchive();
    if ($zip->open($backupFile) !== true) {
        throw new RuntimeException('Rollback could not open the backup archive.');
    }
    try {
        if (!$zip->extractTo($publicDirectory)) {
            throw new RuntimeException('Rollback could not restore the backup archive.');
        }
    } finally {
        $zip->close();
    }
}

function download_archive(string $repository, string $sha, string $destination): void
{
    $output = fopen($destination, 'wb');
    if ($output === false) {
        throw new RuntimeException('Unable to create the temporary archive.');
    }

    $curl = curl_init(sprintf(
        'https://api.github.com/repos/%s/zipball/%s',
        $repository,
        $sha
    ));
    if ($curl === false) {
        fclose($output);
        throw new RuntimeException('Unable to initialize the GitHub download.');
    }

    curl_setopt_array($curl, [
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_MAXREDIRS => 5,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_TIMEOUT => 120,
        CURLOPT_USERAGENT => 'StockFlow-Hostinger-Deploy/1.0',
        CURLOPT_HTTPHEADER => [
            'Accept: application/vnd.github+json',
            'X-GitHub-Api-Version: 2022-11-28',
        ],
        CURLOPT_FILE => $output,
        CURLOPT_NOPROGRESS => false,
        CURLOPT_XFERINFOFUNCTION => static function ($resource, float $total, float $current): int {
            return $current > MAX_ARCHIVE_BYTES ? 1 : 0;
        },
    ]);

    try {
        $result = curl_exec($curl);
        $status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
        if ($result !== true || $status !== 200) {
            throw new RuntimeException(sprintf('GitHub archive download failed with HTTP %d.', $status));
        }
    } finally {
        curl_close($curl);
        fclose($output);
    }

    $archiveSize = is_file($destination) ? (int) filesize($destination) : 0;
    if ($archiveSize <= 0 || $archiveSize > MAX_ARCHIVE_BYTES) {
        throw new RuntimeException('The downloaded GitHub archive has an invalid size.');
    }
}

function extract_archive(string $archiveFile, string $destination): string
{
    $zip = new ZipArchive();
    if ($zip->open($archiveFile) !== true) {
        throw new RuntimeException('The downloaded file is not a valid ZIP archive.');
    }

    $rootDirectory = null;
    $totalBytes = 0;
    try {
        if ($zip->numFiles < 1 || $zip->numFiles > MAX_ARCHIVE_ENTRIES) {
            throw new RuntimeException('The ZIP archive contains an invalid number of entries.');
        }
        for ($index = 0; $index < $zip->numFiles; $index++) {
            $entry = $zip->statIndex($index);
            if (!is_array($entry) || !isset($entry['name'])) {
                throw new RuntimeException('The ZIP archive contains an unreadable entry.');
            }
            $name = str_replace('\\', '/', (string) $entry['name']);
            if ($name === '' || $name[0] === '/' || strpos($name, "\0") !== false) {
                throw new RuntimeException('The ZIP archive contains an unsafe path.');
            }
            $parts = explode('/', rtrim($name, '/'));
            foreach ($parts as $part) {
                if ($part === '' || $part === '.' || $part === '..') {
                    throw new RuntimeException('The ZIP archive contains path traversal.');
                }
            }
            $rootDirectory = $rootDirectory ?? $parts[0];
            if ($parts[0] !== $rootDirectory) {
                throw new RuntimeException('The ZIP archive does not have one release root.');
            }
            $totalBytes += (int) ($entry['size'] ?? 0);
            if ($totalBytes > MAX_EXTRACTED_BYTES) {
                throw new RuntimeException('The extracted release would be too large.');
            }
        }
        if (!$zip->extractTo($destination)) {
            throw new RuntimeException('Unable to extract the GitHub release.');
        }
    } finally {
        $zip->close();
    }

    if (!is_string($rootDirectory) || $rootDirectory === '') {
        throw new RuntimeException('The GitHub release root is missing.');
    }
    return path_inside($destination, $rootDirectory);
}

function read_json_file(string $path, array $fallback = []): array
{
    if (!is_file($path)) {
        return $fallback;
    }
    $decoded = json_decode((string) file_get_contents($path), true);
    return is_array($decoded) ? $decoded : $fallback;
}

function write_json_file(string $path, array $data): void
{
    $temporary = $path . '.tmp-' . bin2hex(random_bytes(4));
    $encoded = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    if (!is_string($encoded) || file_put_contents($temporary, $encoded . PHP_EOL, LOCK_EX) === false) {
        throw new RuntimeException('Unable to write deployment state.');
    }
    if (!rename($temporary, $path)) {
        @unlink($temporary);
        throw new RuntimeException('Unable to activate deployment state.');
    }
}

function prune_backups(string $backupDirectory, int $maximum): void
{
    $backups = glob($backupDirectory . DIRECTORY_SEPARATOR . 'public-html-*.zip') ?: [];
    usort($backups, static fn(string $left, string $right): int => filemtime($right) <=> filemtime($left));
    foreach (array_slice($backups, max(1, $maximum)) as $backup) {
        @unlink($backup);
    }
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    respond(['success' => false, 'error' => 'Not found.'], 404);
}

try {
    foreach (['curl', 'zip'] as $extension) {
        if (!extension_loaded($extension)) {
            throw new RuntimeException(sprintf('Required PHP extension is missing: %s.', $extension));
        }
    }

    $documentRoot = realpath((string) ($_SERVER['DOCUMENT_ROOT'] ?? ''));
    if (!is_string($documentRoot) || $documentRoot === '' || basename($documentRoot) !== 'public_html') {
        throw new RuntimeException('The web document root must be a public_html directory.');
    }
    $configPath = dirname($documentRoot) . DIRECTORY_SEPARATOR
        . 'stockflow-deploy' . DIRECTORY_SEPARATOR . 'config.php';
    if (!is_file($configPath) || !is_readable($configPath)) {
        throw new RuntimeException('The private deployment configuration is missing.');
    }
    $config = require $configPath;
    if (!is_array($config)) {
        throw new RuntimeException('The private deployment configuration is invalid.');
    }

    $secret = (string) ($config['secret'] ?? '');
    $repository = (string) ($config['repository'] ?? '');
    $publicDirectory = realpath((string) ($config['public_dir'] ?? $documentRoot));
    $storageDirectory = (string) ($config['storage_dir'] ?? dirname($documentRoot) . '/stockflow-deploy/storage');
    $maxBackups = max(1, min(20, (int) ($config['max_backups'] ?? 5)));
    if (strlen($secret) < 32 || !preg_match('/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/', $repository)) {
        throw new RuntimeException('The private deployment configuration is incomplete.');
    }
    if (!is_string($publicDirectory) || $publicDirectory !== $documentRoot) {
        throw new RuntimeException('The configured deployment path must match this public_html.');
    }

    $contentLength = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
    if ($contentLength <= 0 || $contentLength > MAX_REQUEST_BYTES) {
        respond(['success' => false, 'error' => 'Invalid request.'], 400);
    }
    $rawBody = (string) file_get_contents('php://input');
    $timestamp = (string) ($_SERVER['HTTP_X_STOCKFLOW_TIMESTAMP'] ?? '');
    $signature = (string) ($_SERVER['HTTP_X_STOCKFLOW_SIGNATURE'] ?? '');
    if (!ctype_digit($timestamp) || abs(time() - (int) $timestamp) > ALLOWED_CLOCK_SKEW) {
        respond(['success' => false, 'error' => 'Expired request.'], 401);
    }
    $expected = hash_hmac('sha256', $timestamp . '.' . $rawBody, $secret);
    if (!preg_match('/^sha256=([a-f0-9]{64})$/', $signature, $signatureMatch)
        || !hash_equals($expected, $signatureMatch[1])) {
        respond(['success' => false, 'error' => 'Unauthorized.'], 401);
    }

    $payload = json_decode($rawBody, true);
    $sha = is_array($payload) ? (string) ($payload['sha'] ?? '') : '';
    $delivery = is_array($payload) ? (string) ($payload['delivery'] ?? '') : '';
    if (!is_array($payload)
        || ($payload['repository'] ?? '') !== $repository
        || ($payload['ref'] ?? '') !== 'refs/heads/main'
        || !preg_match('/^[a-f0-9]{40}$/', $sha)
        || !preg_match('/^[0-9]+:[0-9]+$/', $delivery)) {
        respond(['success' => false, 'error' => 'Invalid deployment payload.'], 400);
    }

    ensure_directory($storageDirectory);
    if (strpos(realpath($storageDirectory) ?: $storageDirectory, $documentRoot . DIRECTORY_SEPARATOR) === 0) {
        throw new RuntimeException('Deployment storage must be outside public_html.');
    }
    $temporaryRoot = $storageDirectory . DIRECTORY_SEPARATOR . 'tmp';
    $backupDirectory = $storageDirectory . DIRECTORY_SEPARATOR . 'backups';
    ensure_directory($temporaryRoot);
    ensure_directory($backupDirectory);

    $lockHandle = fopen($storageDirectory . DIRECTORY_SEPARATOR . 'deploy.lock', 'c');
    if ($lockHandle === false || !flock($lockHandle, LOCK_EX | LOCK_NB)) {
        respond(['success' => false, 'error' => 'Another deployment is running.'], 409);
    }

    $stateFile = $storageDirectory . DIRECTORY_SEPARATOR . 'state.json';
    $state = read_json_file($stateFile, ['deliveries' => []]);
    $deliveries = is_array($state['deliveries'] ?? null) ? $state['deliveries'] : [];
    if (in_array($delivery, $deliveries, true)) {
        respond(['success' => false, 'error' => 'This deployment was already processed.'], 409);
    }

    $deploymentId = gmdate('Ymd-His') . '-' . substr($sha, 0, 12);
    $workingDirectory = $temporaryRoot . DIRECTORY_SEPARATOR . $deploymentId;
    ensure_directory($workingDirectory);
    $archiveFile = $workingDirectory . DIRECTORY_SEPARATOR . 'release.zip';
    $extractedDirectory = $workingDirectory . DIRECTORY_SEPARATOR . 'release';
    ensure_directory($extractedDirectory);

    $backupFile = $backupDirectory . DIRECTORY_SEPARATOR . 'public-html-' . $deploymentId . '.zip';
    $manifestFile = $storageDirectory . DIRECTORY_SEPARATOR . 'manifest.json';
    $oldManifestExists = is_file($manifestFile);
    $oldManifest = read_json_file($manifestFile, ['files' => []]);
    $oldFiles = array_values(array_filter(
        is_array($oldManifest['files'] ?? null) ? $oldManifest['files'] : [],
        'is_string'
    ));
    $newFiles = [];
    $backupCreated = false;
    $manifestUpdated = false;

    try {
        download_archive($repository, $sha, $archiveFile);
        $releaseRoot = extract_archive($archiveFile, $extractedDirectory);
        foreach (['index.html', 'script.js', 'sw.js', 'api/products.php', 'deploy/deploy.php'] as $required) {
            if (!is_file(path_inside($releaseRoot, $required))) {
                throw new RuntimeException(sprintf('Release validation failed: %s is missing.', $required));
            }
        }

        $releaseFiles = collect_release_files($releaseRoot);
        $newFiles = array_keys($releaseFiles);
        create_backup($publicDirectory, $backupFile);
        $backupCreated = true;

        foreach ($releaseFiles as $relative => $source) {
            $destination = path_inside($publicDirectory, $relative);
            ensure_directory(dirname($destination));
            $temporaryDestination = $destination . '.stockflow-new-' . substr($sha, 0, 8);
            if (!copy($source, $temporaryDestination) || !rename($temporaryDestination, $destination)) {
                @unlink($temporaryDestination);
                throw new RuntimeException(sprintf('Unable to deploy %s.', $relative));
            }
        }

        $obsoleteFiles = array_diff(array_unique(array_merge($oldFiles, ['products.js'])), $newFiles);
        foreach ($obsoleteFiles as $relative) {
            $target = path_inside($publicDirectory, $relative);
            if (is_file($target) || is_link($target)) {
                @unlink($target);
            }
        }

        write_json_file($manifestFile, [
            'repository' => $repository,
            'sha' => $sha,
            'deployedAt' => gmdate(DATE_ATOM),
            'files' => $newFiles,
        ]);
        $manifestUpdated = true;
        $deliveries[] = $delivery;
        write_json_file($stateFile, [
            'deliveries' => array_slice(array_values(array_unique($deliveries)), -25),
            'lastSha' => $sha,
            'updatedAt' => gmdate(DATE_ATOM),
        ]);
        prune_backups($backupDirectory, $maxBackups);
    } catch (Throwable $deploymentError) {
        if ($backupCreated) {
            restore_backup(
                $publicDirectory,
                $backupFile,
                array_values(array_unique(array_merge($oldFiles, $newFiles)))
            );
        }
        if ($manifestUpdated) {
            if ($oldManifestExists) {
                write_json_file($manifestFile, $oldManifest);
            } else {
                @unlink($manifestFile);
            }
        }
        throw $deploymentError;
    } finally {
        remove_tree($workingDirectory);
        flock($lockHandle, LOCK_UN);
        fclose($lockHandle);
    }

    respond([
        'success' => true,
        'repository' => $repository,
        'sha' => $sha,
        'filesDeployed' => count($newFiles),
        'backup' => basename($backupFile),
    ]);
} catch (Throwable $error) {
    fail_publicly('Deployment failed safely. The previous version was preserved or restored.', $error, 500);
}
