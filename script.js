document.addEventListener('DOMContentLoaded', () => {
    'use strict';

    const APP_VERSION = '2.1.0';
    const KNOWN_BRANCHES = [
        { id: 'coimbatore', label: 'Coimbatore' },
        { id: 'tiruppur', label: 'Tiruppur' },
        { id: 'coimbatore_mens', label: 'Coimbatore Mens' },
        { id: 'chennai', label: 'Chennai' },
        { id: 'erode', label: 'Erode' },
        { id: 'pollachi', label: 'Pollachi' },
        { id: 'palakkad', label: 'Palakkad' }
    ];
    const STORAGE = {
        selectedBranch: 'stockflow:selectedBranch',
        stockPrefix: 'stockflow:stock:',
        productsPrefix: 'stockflow:products:',
        legacyHandled: 'stockflow:legacyHandled'
    };

    const scanInput = document.getElementById('scanInput');
    const qty = document.getElementById('quantity');
    const lock = document.getElementById('qtyLock');
    const group = document.getElementById('qtyGroup');
    const locked = () => lock.getAttribute('aria-pressed') === 'true';
    function setLock(on) {
        lock.setAttribute('aria-pressed', String(on));
        lock.querySelector('span').textContent = on ? 'Locked' : 'Lock Qty';
    }
    function resetQuantity() {
        setLock(false);
        qty.value = '1';
        qty.setCustomValidity('');
        scanInput.value = '';
    }
    function readQuantity() {
        const n = Number(qty.value);
        if (/^[0-9]+$/.test(qty.value) && Number.isSafeInteger(n) && n > 0) return n;
        qty.setCustomValidity('Enter a positive whole number.');
        qty.reportValidity();
        qty.select();
        return null;
    }
    qty.addEventListener('input', () => qty.setCustomValidity(''));
    qty.addEventListener('focus', () => qty.select());
    for (const [id, step] of [['qtyDown', -1], ['qtyUp', 1]]) {
        document.getElementById(id).addEventListener('click', () => {
            const n = readQuantity();
            if (!n) return;
            qty.value = String(Math.min(Number.MAX_SAFE_INTEGER, Math.max(1, n + step)));
            scanInput.focus();
        });
    }
    lock.addEventListener('click', () => {
        if (!locked() && !readQuantity()) return;
        setLock(!locked());
        scanInput.focus();
    });
    const addBtn = document.getElementById('addBtn');
    const exportBtn = document.getElementById('exportBtn');
    const clearBtn = document.getElementById('clearBtn');
    const scanList = document.getElementById('scanList');
    const totalItemsSpan = document.getElementById('totalItems');
    const uniqueCodesSpan = document.getElementById('uniqueCodes');
    const lastScannedCodeSpan = document.getElementById('lastScannedCode');
    const lastScannedNameP = document.getElementById('lastScannedName');
    const branchSelect = document.getElementById('branchSelect');
    const refreshProductsBtn = document.getElementById('refreshProductsBtn');
    const productStatus = document.getElementById('productStatus');

    const startCameraBtn = document.getElementById('startCameraBtn');
    const stopCameraBtn = document.getElementById('stopCameraBtn');
    const cameraSelect = document.getElementById('cameraSelect');
    const cameraControls = document.getElementById('cameraControls');
    const readerDiv = document.getElementById('reader');

    const vibrationToggleBtn = document.getElementById('vibrationToggleBtn');
    const toggleDebugBtn = document.getElementById('toggleDebugBtn');
    const soundToggleBtn = document.getElementById('soundToggleBtn');
    const themeBtn = document.getElementById('themeToggleBtn');
    const resetAppBtn = document.getElementById('resetAppBtn');
    const closeDebugBtn = document.getElementById('closeDebugBtn');

    let selectedBranch = '';
    let scannedData = Object.create(null);
    let productMasterList = Object.create(null);
    let productsReady = false;
    let productRequestSequence = 0;

    let html5QrCode = null;
    let isScanning = false;
    let cameraStarting = false;
    let cameraOperationSequence = 0;
    let vibrationEnabled = true;
    let soundEnabled = true;

    const beepAudio = new Audio('beep.wav');
    const errorAudio = new Audio('error.wav');
    let audioUnlocked = false;

    function hasOwn(object, key) {
        return Object.prototype.hasOwnProperty.call(object, key);
    }

    function branchIsKnown(branch) {
        return KNOWN_BRANCHES.some(item => item.id === branch);
    }

    function branchLabel(branch = selectedBranch) {
        const option = Array.from(branchSelect.options).find(item => item.value === branch);
        if (option) return option.textContent;
        const known = KNOWN_BRANCHES.find(item => item.id === branch);
        return known ? known.label : branch;
    }

    function stockStorageKey(branch) {
        return `${STORAGE.stockPrefix}${branch}`;
    }

    function productStorageKey(branch) {
        return `${STORAGE.productsPrefix}${branch}`;
    }

    function setProductStatus(message, type = 'info') {
        productStatus.textContent = message;
        productStatus.className = `product-status status-${type}`;
    }

    function setProductsReady(ready) {
        productsReady = ready;
        scanInput.disabled = !ready;
        group.disabled = lock.disabled = addBtn.disabled = !ready;
        startCameraBtn.disabled = !ready || typeof Html5Qrcode === 'undefined';
        refreshProductsBtn.disabled = !selectedBranch;

        if (ready && !/iPhone|iPad|iPod|Android/i.test(navigator.userAgent)) {
            scanInput.focus();
        }
    }

    function populateBranches(branches) {
        const current = branchSelect.value || selectedBranch;
        branchSelect.replaceChildren();

        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = 'Choose a branch...';
        branchSelect.appendChild(placeholder);

        branches.forEach(branch => {
            if (!branch || !branchIsKnown(String(branch.id))) return;
            const option = document.createElement('option');
            option.value = String(branch.id);
            option.textContent = String(branch.label || branch.id);
            branchSelect.appendChild(option);
        });

        if (current && branchIsKnown(current)) branchSelect.value = current;
    }

    async function refreshBranchOptions() {
        try {
            const response = await fetch('api/branches.php', {
                headers: { Accept: 'application/json' },
                cache: 'no-store'
            });
            const payload = await response.json();
            if (!response.ok || !payload.success || !Array.isArray(payload.branches)) return;
            populateBranches(payload.branches);
        } catch (error) {
            debugLog(`Branch API unavailable: ${error.message}`);
        }
    }

    function normalizeCatalog(products) {
        const catalog = Object.create(null);
        if (!Array.isArray(products)) throw new Error('The product response is invalid.');

        products.forEach(product => {
            const code = String(product.code ?? '').trim();
            const name = String(product.name ?? '').trim();
            const price = Number(product.price);
            if (!code || !name || !Number.isFinite(price) || price < 0) return;
            if (hasOwn(catalog, code)) throw new Error(`Duplicate product code: ${code}`);
            catalog[code] = { name, price };
        });

        return catalog;
    }

    function loadCachedProducts(branch) {
        try {
            const raw = localStorage.getItem(productStorageKey(branch));
            if (!raw) return null;
            const cached = JSON.parse(raw);
            const catalog = normalizeCatalog(cached.products);
            if (Object.keys(catalog).length === 0) return null;
            return {
                catalog,
                savedAt: cached.savedAt || null
            };
        } catch (error) {
            debugLog(`Cached product data is invalid: ${error.message}`);
            localStorage.removeItem(productStorageKey(branch));
            return null;
        }
    }

    function saveCachedProducts(branch, products) {
        try {
            localStorage.setItem(productStorageKey(branch), JSON.stringify({
                savedAt: new Date().toISOString(),
                products
            }));
        } catch (error) {
            debugLog(`Unable to cache products: ${error.message}`);
        }
    }

    function reconcileScannedPrices() {
        let changed = false;
        Object.keys(scannedData).forEach(code => {
            if (!hasOwn(productMasterList, code)) return;
            const currentPrice = Number(productMasterList[code].price) || 0;
            if (scannedData[code].price !== currentPrice) {
                scannedData[code].price = currentPrice;
                changed = true;
            }
        });
        if (changed) saveData();
    }

    async function fetchProducts(branch, requestSequence) {
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 15000);
        try {
            const response = await fetch(`api/products.php?branch=${encodeURIComponent(branch)}`, {
                headers: { Accept: 'application/json' },
                cache: 'no-store',
                signal: controller.signal
            });
            const payload = await response.json().catch(() => ({}));
            if (!response.ok || !payload.success || !Array.isArray(payload.products)) {
                throw new Error(payload.error || `Product API returned HTTP ${response.status}.`);
            }
            if (requestSequence !== productRequestSequence || branch !== selectedBranch) return;

            const catalog = normalizeCatalog(payload.products);
            if (Object.keys(catalog).length === 0) {
                throw new Error('No valid products were returned for this branch.');
            }

            productMasterList = catalog;
            saveCachedProducts(branch, payload.products);
            reconcileScannedPrices();
            updateUI();
            setProductsReady(true);
            const productCount = Object.keys(catalog).length;
            setProductStatus(
                `${productCount} ${productCount === 1 ? 'product' : 'products'} loaded from ${branchLabel(branch)}.`,
                'success'
            );
        } finally {
            window.clearTimeout(timeout);
        }
    }

    async function loadProductsForBranch(branch) {
        const requestSequence = ++productRequestSequence;
        const cached = loadCachedProducts(branch);
        productMasterList = cached ? cached.catalog : Object.create(null);

        if (cached) {
            setProductsReady(true);
            const cachedDate = cached.savedAt ? new Date(cached.savedAt).toLocaleString() : 'an earlier session';
            setProductStatus(
                `${Object.keys(cached.catalog).length} cached products available; checking SQL for updates (saved ${cachedDate}).`,
                'warning'
            );
            reconcileScannedPrices();
            updateUI();
        } else {
            setProductsReady(false);
            setProductStatus(`Loading products for ${branchLabel(branch)}...`, 'loading');
        }

        try {
            await fetchProducts(branch, requestSequence);
        } catch (error) {
            if (requestSequence !== productRequestSequence || branch !== selectedBranch) return;
            if (cached) {
                setProductsReady(true);
                setProductStatus(
                    `SQL is unavailable. Using ${Object.keys(cached.catalog).length} cached products.`,
                    'warning'
                );
            } else {
                productMasterList = Object.create(null);
                setProductsReady(false);
                const message = error.name === 'AbortError'
                    ? 'Product loading timed out. Try again.'
                    : error.message;
                setProductStatus(message, 'error');
            }
            debugLog(`Product load failed: ${error.message}`);
        }
    }

    function readScannedData(branch) {
        const normalized = Object.create(null);
        try {
            const raw = localStorage.getItem(stockStorageKey(branch));
            if (!raw) return normalized;
            const stored = JSON.parse(raw);
            Object.keys(stored).forEach(code => {
                const value = stored[code];
                const count = typeof value === 'number' ? value : Number(value?.count);
                const price = typeof value === 'number' ? 0 : Number(value?.price);
                if (!Number.isFinite(count) || count <= 0) return;
                normalized[code] = {
                    count: Math.floor(count),
                    price: Number.isFinite(price) && price >= 0 ? price : 0
                };
            });
        } catch (error) {
            debugLog(`Unable to load saved counts: ${error.message}`);
        }
        return normalized;
    }

    function migrateLegacyData(branch) {
        if (localStorage.getItem(STORAGE.legacyHandled) || localStorage.getItem(stockStorageKey(branch))) return;
        const legacy = localStorage.getItem('stockData');
        if (!legacy) return;

        const shouldImport = confirm(
            `StockFlow found scan data from the old version. Import it into ${branchLabel(branch)}?`
        );
        localStorage.setItem(STORAGE.legacyHandled, 'true');
        if (!shouldImport) return;

        localStorage.setItem(stockStorageKey(branch), legacy);
        localStorage.removeItem('stockData');
    }

    async function selectBranch(branch, userInitiated = true) {
        if (!branchIsKnown(branch)) {
            resetQuantity();
            selectedBranch = '';
            scannedData = Object.create(null);
            productMasterList = Object.create(null);
            localStorage.removeItem(STORAGE.selectedBranch);
            setProductsReady(false);
            refreshProductsBtn.disabled = true;
            setProductStatus('Select a branch to load products.', 'info');
            updateUI();
            return;
        }

        if (userInitiated && selectedBranch && selectedBranch !== branch && Object.keys(scannedData).length > 0) {
            const confirmed = confirm(
                `Switch to ${branchLabel(branch)}? Counts for ${branchLabel(selectedBranch)} are saved separately.`
            );
            if (!confirmed) {
                branchSelect.value = selectedBranch;
                return;
            }
        }

        productRequestSequence++;
        await stopCamera();
        resetQuantity();
        selectedBranch = branch;
        branchSelect.value = branch;
        localStorage.setItem(STORAGE.selectedBranch, branch);
        refreshProductsBtn.disabled = false;
        migrateLegacyData(branch);
        scannedData = readScannedData(branch);
        lastScannedCodeSpan.textContent = '-';
        lastScannedNameP.textContent = `Ready for ${branchLabel(branch)}`;
        lastScannedNameP.style.color = '';
        updateUI();
        await loadProductsForBranch(branch);
    }

    function saveData() {
        if (!selectedBranch) return;
        try {
            localStorage.setItem(stockStorageKey(selectedBranch), JSON.stringify(scannedData));
        } catch (error) {
            setProductStatus('Counts could not be saved in this browser.', 'error');
            debugLog(`Unable to save counts: ${error.message}`);
        }
    }

    function getProductName(code) {
        return hasOwn(productMasterList, code) ? productMasterList[code].name : 'Unknown Product';
    }

    function appendCell(row, value) {
        const cell = document.createElement('td');
        cell.textContent = String(value);
        row.appendChild(cell);
        return cell;
    }

    function updateUI() {
        scanList.replaceChildren();
        let totalCount = 0;
        const codes = Object.keys(scannedData).sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));

        codes.forEach(code => {
            const item = scannedData[code];
            if (!item || typeof item !== 'object') return;
            const count = Number(item.count) || 0;
            const price = Number(item.price) || 0;
            totalCount += count;

            const row = document.createElement('tr');
            appendCell(row, code);
            appendCell(row, getProductName(code));

            const priceCell = document.createElement('td');
            const priceInput = document.createElement('input');
            priceInput.type = 'number';
            priceInput.className = 'price-input';
            priceInput.value = String(price);
            priceInput.readOnly = true;
            priceInput.inputMode = 'decimal';
            priceInput.setAttribute('aria-label', `Unit price for ${code}`);
            priceCell.appendChild(priceInput);
            row.appendChild(priceCell);

            const countCell = appendCell(row, count);
            const strong = document.createElement('strong');
            strong.textContent = countCell.textContent;
            countCell.replaceChildren(strong);

            const actionCell = document.createElement('td');
            const deleteButton = document.createElement('button');
            deleteButton.type = 'button';
            deleteButton.className = 'delete-btn';
            deleteButton.textContent = '❌';
            deleteButton.setAttribute('aria-label', `Remove ${code}`);
            deleteButton.addEventListener('click', () => removeItem(code));
            actionCell.appendChild(deleteButton);
            row.appendChild(actionCell);

            scanList.appendChild(row);
        });

        totalItemsSpan.textContent = String(totalCount);
        uniqueCodesSpan.textContent = String(codes.length);
        exportBtn.disabled = codes.length === 0;
        clearBtn.disabled = codes.length === 0;
    }

    function removeItem(code) {
        if (!confirm(`Remove ${code} from ${branchLabel()}?`)) return;
        delete scannedData[code];
        saveData();
        updateUI();
    }

    function handleScan(rawCode) {
        const code = String(rawCode ?? '').trim();
        if (!code || !productsReady || !selectedBranch) return;
        const amount = readQuantity();
        if (!amount) return;
        if (!Number.isSafeInteger((scannedData[code]?.count || 0) + amount)) {
            qty.setCustomValidity('Quantity exceeds the maximum count.');
            qty.reportValidity();
            return;
        }

        const productEntry = hasOwn(productMasterList, code) ? productMasterList[code] : null;
        const container = document.querySelector('.container');
        container.classList.remove('flash-success', 'flash-error');
        void container.offsetWidth;

        if (!productEntry) {
            container.classList.add('flash-error');
            playErrorSound();
            triggerVibration(500);
            lastScannedCodeSpan.textContent = code;
            lastScannedNameP.textContent = '❌ PRODUCT NOT FOUND IN SELECTED BRANCH';
            lastScannedNameP.style.color = 'red';
            return;
        }

        playBeep();
        triggerVibration(200);
        if (hasOwn(scannedData, code)) {
            scannedData[code].count += amount;
            scannedData[code].price = productEntry.price;
        } else {
            scannedData[code] = { count: amount, price: productEntry.price };
        }

        saveData();
        updateUI();
        lastScannedCodeSpan.textContent = code;
        lastScannedNameP.textContent = productEntry.name + ' · +' + amount;
        if (!locked()) qty.value = '1';
        lastScannedNameP.style.color = '';
        container.classList.add('flash-success');
    }

    function initAudio() {
        if (audioUnlocked) return;
        Promise.all([
            beepAudio.play().then(() => {
                beepAudio.pause();
                beepAudio.currentTime = 0;
            }).catch(() => undefined),
            errorAudio.play().then(() => {
                errorAudio.pause();
                errorAudio.currentTime = 0;
            }).catch(() => undefined)
        ]).then(() => {
            audioUnlocked = true;
            debugLog('Audio unlocked.');
        });
    }

    function playAudio(audio, label) {
        if (!soundEnabled) return;
        if (!audioUnlocked) initAudio();
        audio.currentTime = 0;
        audio.play().catch(error => debugLog(`${label} audio error: ${error.message}`));
    }

    function playBeep() {
        playAudio(beepAudio, 'Success');
    }

    function playErrorSound() {
        playAudio(errorAudio, 'Error');
    }

    function triggerVibration(pattern) {
        if (!vibrationEnabled || !navigator.vibrate) return;
        try {
            navigator.vibrate(pattern);
        } catch (error) {
            debugLog(`Vibration error: ${error.message}`);
        }
    }

    function restoreCameraUI() {
        readerDiv.style.display = 'none';
        cameraControls.style.display = 'none';
        startCameraBtn.style.display = 'flex';
        startCameraBtn.disabled = !productsReady || typeof Html5Qrcode === 'undefined';
        isScanning = false;
        cameraStarting = false;
    }

    function supportedBarcodeFormats() {
        if (typeof Html5QrcodeSupportedFormats === 'undefined') return [];
        return [
            Html5QrcodeSupportedFormats.QR_CODE,
            Html5QrcodeSupportedFormats.DATA_MATRIX,
            Html5QrcodeSupportedFormats.PDF_417,
            Html5QrcodeSupportedFormats.AZTEC,
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.UPC_A,
            Html5QrcodeSupportedFormats.UPC_E,
            Html5QrcodeSupportedFormats.ITF
        ];
    }

    async function startCamera(cameraId = null) {
        if (!productsReady || isScanning || cameraStarting) return;
        if (typeof Html5Qrcode === 'undefined') {
            alert('The camera scanner library is unavailable.');
            return;
        }

        const operationSequence = ++cameraOperationSequence;
        const branchAtStart = selectedBranch;
        cameraStarting = true;
        startCameraBtn.disabled = true;
        readerDiv.style.display = 'block';
        cameraControls.style.display = 'flex';
        startCameraBtn.style.display = 'none';

        try {
            if (!html5QrCode) {
                const formats = supportedBarcodeFormats();
                html5QrCode = formats.length > 0
                    ? new Html5Qrcode('reader', { formatsToSupport: formats })
                    : new Html5Qrcode('reader');
            }

            const devices = await Html5Qrcode.getCameras();
            if (operationSequence !== cameraOperationSequence || branchAtStart !== selectedBranch) return;
            if (!devices || devices.length === 0) throw new Error('No cameras found on this device.');

            cameraSelect.replaceChildren();
            devices.forEach((device, index) => {
                const option = document.createElement('option');
                option.value = device.id;
                option.textContent = device.label || `Camera ${index + 1}`;
                cameraSelect.appendChild(option);
            });

            let targetId = cameraId;
            if (!targetId || !devices.some(device => device.id === targetId)) {
                const backCamera = devices.find(device => /back|rear|environment/i.test(device.label));
                targetId = backCamera ? backCamera.id : devices[0].id;
            }
            cameraSelect.value = targetId;

            await html5QrCode.start(
                targetId,
                { fps: 10, qrbox: { width: 250, height: 250 }, aspectRatio: 1 },
                onScanSuccess,
                () => undefined
            );
            isScanning = true;
            cameraStarting = false;
            if (operationSequence !== cameraOperationSequence || branchAtStart !== selectedBranch) {
                await stopCamera();
            }
        } catch (error) {
            if (operationSequence !== cameraOperationSequence) return;
            restoreCameraUI();
            debugLog(`Camera start error: ${error.message || error}`);
            alert(`Could not start camera. ${error.message || error}`);
        }
    }

    async function stopCamera() {
        cameraOperationSequence++;
        try {
            if (html5QrCode && isScanning) await html5QrCode.stop();
        } catch (error) {
            debugLog(`Camera stop error: ${error.message || error}`);
        } finally {
            restoreCameraUI();
        }
    }

    function onScanSuccess(decodedText) {
        handleScan(decodedText);
        if (!html5QrCode || !isScanning) return;
        try {
            html5QrCode.pause(true);
            window.setTimeout(() => {
                if (isScanning) {
                    try {
                        html5QrCode.resume();
                    } catch (error) {
                        debugLog(`Camera resume error: ${error.message || error}`);
                    }
                }
            }, 1000);
        } catch (error) {
            debugLog(`Camera pause error: ${error.message || error}`);
        }
    }

    function exportData() {
        const codes = Object.keys(scannedData);
        if (codes.length === 0 || !selectedBranch) {
            alert('No data to export.');
            return;
        }

        const dataRows = codes.map(code => {
            const item = scannedData[code];
            return {
                Branch: branchLabel(),
                Code: code,
                'Product Name': getProductName(code),
                Count: item.count,
                'Unit Price': item.price,
                'Total Value': item.count * item.price
            };
        });

        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const filename = `Stock_Scan_${selectedBranch}_${timestamp}`;
        if (typeof XLSX !== 'undefined') {
            const worksheet = XLSX.utils.json_to_sheet(dataRows);
            const workbook = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(workbook, worksheet, 'Stock Scan');
            XLSX.writeFile(workbook, `${filename}.xlsx`);
        } else {
            exportToCSV(dataRows, `${filename}.csv`);
        }
    }

    function csvCell(value) {
        let text = String(value ?? '');
        if (/^[=+\-@]/.test(text)) text = `'${text}`;
        return `"${text.replace(/"/g, '""')}"`;
    }

    function exportToCSV(data, filename) {
        const headers = ['Branch', 'Code', 'Product Name', 'Count', 'Unit Price', 'Total Value'];
        const lines = [headers.map(csvCell).join(',')];
        data.forEach(row => lines.push(headers.map(header => csvCell(row[header])).join(',')));
        const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
    }

    function debugLog(message) {
        const container = document.getElementById('debugContainer');
        const content = document.getElementById('debugLog');
        if (container && content && container.style.display === 'block') {
            const line = document.createElement('div');
            line.textContent = `[${new Date().toLocaleTimeString()}] ${message}`;
            content.prepend(line);
        }
        console.log(message);
    }

    branchSelect.addEventListener('change', () => selectBranch(branchSelect.value));
    refreshProductsBtn.addEventListener('click', () => {
        if (selectedBranch) loadProductsForBranch(selectedBranch);
    });
    function submitCode() {
        if (!scanInput.value.trim()) return scanInput.focus();
        handleScan(scanInput.value);
        if (!qty.validity.valid) return;
        scanInput.value = '';
        scanInput.focus();
    }
    for (const field of [scanInput, qty]) {
        field.addEventListener('keydown', event => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            submitCode();
        });
    }
    addBtn.addEventListener('click', submitCode);
    clearBtn.addEventListener('click', () => {
        if (!selectedBranch || !confirm(`Clear ALL counts for ${branchLabel()}?`)) return;
        resetQuantity();
        scannedData = Object.create(null);
        saveData();
        updateUI();
    });
    exportBtn.addEventListener('click', exportData);

    startCameraBtn.addEventListener('click', () => {
        initAudio();
        startCamera();
    });
    stopCameraBtn.addEventListener('click', stopCamera);
    cameraSelect.addEventListener('change', async () => {
        if (!isScanning) return;
        const cameraId = cameraSelect.value;
        await stopCamera();
        await startCamera(cameraId);
    });
    document.addEventListener('visibilitychange', () => {
        if (document.hidden && isScanning) stopCamera();
    });

    vibrationToggleBtn.addEventListener('click', () => {
        vibrationEnabled = !vibrationEnabled;
        vibrationToggleBtn.textContent = vibrationEnabled ? '📳 Vibrate: ON' : '📴 Vibrate: OFF';
        vibrationToggleBtn.className = vibrationEnabled ? 'secondary-btn' : 'danger-btn';
    });
    soundToggleBtn.addEventListener('click', () => {
        initAudio();
        soundEnabled = !soundEnabled;
        soundToggleBtn.textContent = soundEnabled ? '🔊 Sound: ON' : '🔕 Sound: OFF';
        soundToggleBtn.className = soundEnabled ? 'secondary-btn' : 'danger-btn';
    });

    if (localStorage.getItem('darkMode') === 'true') {
        document.body.classList.add('dark-mode');
        themeBtn.textContent = '☀️';
    }
    themeBtn.addEventListener('click', () => {
        document.body.classList.toggle('dark-mode');
        const darkMode = document.body.classList.contains('dark-mode');
        themeBtn.textContent = darkMode ? '☀️' : '🌙';
        localStorage.setItem('darkMode', String(darkMode));
    });

    const unlockEvents = ['click', 'touchstart', 'keydown', 'mousedown'];
    const unlockHandler = () => {
        initAudio();
        unlockEvents.forEach(eventName => document.body.removeEventListener(eventName, unlockHandler));
    };
    unlockEvents.forEach(eventName => document.body.addEventListener(eventName, unlockHandler));

    toggleDebugBtn.addEventListener('click', () => {
        const container = document.getElementById('debugContainer');
        container.style.display = container.style.display === 'block' ? 'none' : 'block';
    });
    closeDebugBtn.addEventListener('click', () => {
        document.getElementById('debugContainer').style.display = 'none';
    });

    resetAppBtn.addEventListener('click', async () => {
        if (!confirm('Reset StockFlow? This clears all branch counts and cached products on this device.')) return;

        Object.keys(localStorage).forEach(key => {
            if (key === 'stockData' || key === 'darkMode' || key.startsWith('stockflow:')) {
                localStorage.removeItem(key);
            }
        });
        if ('serviceWorker' in navigator) {
            const registrations = await navigator.serviceWorker.getRegistrations();
            await Promise.all(registrations.map(registration => registration.unregister()));
        }
        if ('caches' in window) {
            const cacheNames = await caches.keys();
            await Promise.all(cacheNames.map(cacheName => caches.delete(cacheName)));
        }
        window.location.reload();
    });

    populateBranches(KNOWN_BRANCHES);
    setProductsReady(false);
    updateUI();
    refreshBranchOptions();

    const savedBranch = localStorage.getItem(STORAGE.selectedBranch);
    if (savedBranch && branchIsKnown(savedBranch)) {
        selectBranch(savedBranch, false);
    }
    debugLog(`StockFlow initialized v${APP_VERSION}.`);
});
