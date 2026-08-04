document.addEventListener('DOMContentLoaded', () => {
    // --- UI References ---
    const scanInput = document.getElementById('scanInput');
    const addBtn = document.getElementById('addBtn');
    const exportBtn = document.getElementById('exportBtn');
    const clearBtn = document.getElementById('clearBtn');
    const scanList = document.getElementById('scanList');
    const totalItemsSpan = document.getElementById('totalItems');
    const uniqueCodesSpan = document.getElementById('uniqueCodes');
    const lastScannedCodeSpan = document.getElementById('lastScannedCode');
    const lastScannedNameP = document.getElementById('lastScannedName');

    const startCameraBtn = document.getElementById('startCameraBtn');
    const stopCameraBtn = document.getElementById('stopCameraBtn');
    const cameraSelect = document.getElementById('cameraSelect');
    const cameraControls = document.getElementById('cameraControls');
    const readerDiv = document.getElementById('reader');

    // Toggles
    const vibrationToggleBtn = document.getElementById('vibrationToggleBtn');
    const toggleDebugBtn = document.getElementById('toggleDebugBtn');
    const soundToggleBtn = document.getElementById('soundToggleBtn');

    // --- State ---
    let scannedData = {};
    let html5QrCode = null;
    let isScanning = false;
    let vibrationEnabled = true;

    // --- Audio Assets ---
    const beepAudio = new Audio('beep.wav');
    const errorAudio = new Audio('error.wav');
    let audioUnlocked = false;
    let soundEnabled = true;

    // --- Initialization ---

    // Load data from LocalStorage
    if (localStorage.getItem('stockData')) {
        try {
            const rawData = JSON.parse(localStorage.getItem('stockData'));
            scannedData = {};
            // Migration check: ensure structure is { count, price }
            Object.keys(rawData).forEach(code => {
                const value = rawData[code];
                if (typeof value === 'number') {
                    scannedData[code] = { count: value, price: 0 };
                } else {
                    scannedData[code] = value;
                }
            });
            updateUI();
        } catch (e) {
            console.error("Error loading data", e);
            scannedData = {};
        }
    }

    // Check master list
    if (typeof productMasterList === 'undefined') {
        console.warn("Product Master List not loaded!");
        lastScannedNameP.textContent = "Warning: Product Database Missing";
        lastScannedNameP.style.color = "red";
    }

    // --- Audio Functions ---

    // Call this on a direct user interaction to unlock AudioContext if needed (browser policy)
    function initAudio() {
        if (!audioUnlocked) {
            debugLog("Attempting audio unlock...");

            // Try to play and immediately pause both to unlock
            const unlockPromise = Promise.all([
                beepAudio.play().then(() => {
                    beepAudio.pause();
                    beepAudio.currentTime = 0;
                }).catch(e => { /* Ignore auto-play errors during unlock */ }),
                errorAudio.play().then(() => {
                    errorAudio.pause();
                    errorAudio.currentTime = 0;
                }).catch(e => { /* Ignore auto-play errors during unlock */ })
            ]);

            unlockPromise.then(() => {
                audioUnlocked = true;
                debugLog("Audio Unlocked!");
            }).catch(e => {
                debugLog("Unlock failed (will retry): " + e.message);
                // Don't set true here, let it retry next click
            });
        }
    }

    function playBeep() {
        if (!soundEnabled) {
            debugLog("Sound disabled by user");
            return;
        }
        if (!audioUnlocked) initAudio();

        beepAudio.currentTime = 0;
        beepAudio.play()
            .then(() => debugLog("Beep played"))
            .catch(e => debugLog("Beep error: " + e.message));
    }

    function playErrorSound() {
        if (!soundEnabled) return;
        if (!audioUnlocked) initAudio();

        errorAudio.currentTime = 0;
        errorAudio.play()
            .then(() => debugLog("Error sound played"))
            .catch(e => debugLog("Error sound error: " + e.message));
    }

    function triggerVibration(pattern) {
        if (vibrationEnabled && navigator.vibrate) {
            try { navigator.vibrate(pattern); } catch (e) { }
        }
    }

    // --- Toggle Logic ---

    // Vibration
    if (vibrationToggleBtn) {
        vibrationToggleBtn.addEventListener('click', () => {
            vibrationEnabled = !vibrationEnabled;
            updateVibrationButton();
        });
    }

    function updateVibrationButton() {
        if (!vibrationToggleBtn) return;
        if (vibrationEnabled) {
            vibrationToggleBtn.textContent = "📳 Vibrate: ON";
            vibrationToggleBtn.classList.remove('danger-btn');
            vibrationToggleBtn.classList.add('secondary-btn');
        } else {
            vibrationToggleBtn.textContent = "📴 Vibrate: OFF";
            vibrationToggleBtn.classList.remove('secondary-btn');
            vibrationToggleBtn.classList.add('danger-btn');
        }
    }
    updateVibrationButton();

    // Sound
    if (soundToggleBtn) {
        soundToggleBtn.addEventListener('click', () => {
            debugLog("Sound Toggle Clicked");
            initAudio(); // Try to unlock on toggle
            soundEnabled = !soundEnabled;
            updateSoundButton();
        });
    }

    function updateSoundButton() {
        if (!soundToggleBtn) return;
        if (soundEnabled) {
            soundToggleBtn.textContent = "🔊 Sound: ON";
            soundToggleBtn.classList.remove('danger-btn');
            soundToggleBtn.classList.add('secondary-btn');
        } else {
            soundToggleBtn.textContent = "🔕 Sound: OFF";
            soundToggleBtn.classList.remove('secondary-btn');
            soundToggleBtn.classList.add('danger-btn');
        }
    }
    updateSoundButton();

    // Debug
    if (toggleDebugBtn) {
        toggleDebugBtn.addEventListener('click', () => {
            const container = document.getElementById('debugContainer');
            if (container) {
                if (container.style.display === 'none' || !container.style.display) {
                    container.style.display = 'block';
                } else {
                    container.style.display = 'none';
                }
            }
        });
    }

    // --- Dark Mode ---
    const themeBtn = document.getElementById('themeToggleBtn');
    if (themeBtn) {
        // Load Preference
        if (localStorage.getItem('darkMode') === 'true') {
            document.body.classList.add('dark-mode');
            themeBtn.textContent = '☀️';
        }

        themeBtn.addEventListener('click', () => {
            document.body.classList.toggle('dark-mode');
            const isDark = document.body.classList.contains('dark-mode');
            themeBtn.textContent = isDark ? '☀️' : '🌙';
            localStorage.setItem('darkMode', isDark);
        });
    }

    // Backup Unlock & Mobile Auto-Unlock
    // Try to unlock audio on ANY first interaction
    const unlockEvents = ['click', 'touchstart', 'keydown', 'mousedown'];
    const unlockHandler = () => {
        initAudio();
        // Remove listeners after first attempt to avoid overhead
        unlockEvents.forEach(e => document.body.removeEventListener(e, unlockHandler));
    };
    unlockEvents.forEach(e => document.body.addEventListener(e, unlockHandler));

    debugLog("App Initialized v1.0.17-dev");

    // --- Core Logic ---

    function handleScan(code) {
        code = code.trim();
        if (!code) return;

        // --- VALIDATION CHECK ---
        const productEntry = typeof productMasterList !== 'undefined' ? productMasterList[code] : undefined;

        if (!productEntry) {
            // Visual Error (Red Flash)
            const container = document.querySelector('.container');
            container.classList.remove('flash-success');
            container.classList.remove('flash-error');
            void container.offsetWidth; // Trigger reflow
            container.classList.add('flash-error');

            // Audio & Haptic Error
            playErrorSound();
            triggerVibration(500); // Long vibration

            // Update Text to Show Error
            lastScannedCodeSpan.textContent = code;
            lastScannedNameP.textContent = "❌ PRODUCT NOT FOUND";
            lastScannedNameP.style.color = "red";

            return; // STOP execution
        }

        const productName = productEntry.name;
        const masterPrice = Number(productEntry.price) || 0;

        // --- SUCCESS LOGIC ---
        playBeep();
        triggerVibration(200); // Short vibration

        // Logic
        if (scannedData[code]) {
            scannedData[code].count++;
        } else {
            // Initialize with Master Price
            scannedData[code] = { count: 1, price: masterPrice };
        }

        saveData();
        updateUI();

        // Visuals
        lastScannedCodeSpan.textContent = code;
        lastScannedNameP.textContent = productName;
        lastScannedNameP.style.color = "";

        const container = document.querySelector('.container');
        container.classList.remove('flash-error');
        container.classList.remove('flash-success');
        void container.offsetWidth;
        container.classList.add('flash-success');
    }

    function saveData() {
        localStorage.setItem('stockData', JSON.stringify(scannedData));
    }

    function updateUI() {
        scanList.innerHTML = '';
        let totalCount = 0;
        let uniqueCount = 0;
        const codes = Object.keys(scannedData).sort();

        codes.forEach(code => {
            const item = scannedData[code];
            // Safety Check
            if (typeof item !== 'object' || item === null) return;

            const count = Number(item.count) || 0;
            const price = Number(item.price) || 0;
            const name = getProductName(code);

            totalCount += count;
            uniqueCount++;

            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${code}</td>
                <td>${name}</td>
                <td>
                    <input type="number" class="price-input" 
                           value="${price}" 
                           readonly
                           style="background:#f0f0f0; border:none; color:#555;"
                           data-code="${code}"
                           inputmode="numeric">
                </td>
                <td><strong>${count}</strong></td>
                <td><button class="delete-btn" data-code="${code}">❌</button></td>
            `;
            scanList.appendChild(tr);
        });

        totalItemsSpan.textContent = totalCount;
        uniqueCodesSpan.textContent = uniqueCount;

        // Listeners for dynamic elements
        document.querySelectorAll('.delete-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const code = e.target.getAttribute('data-code');
                removeItem(code);
            });
        });

        // Read-only inputs don't need change listeners, but keeping for future reference if needed
    }

    window.removeItem = function (code) {
        if (confirm(`Remove ${code}?`)) {
            delete scannedData[code];
            saveData();
            updateUI();
        }
    };

    function getProductName(code) {
        if (typeof productMasterList !== 'undefined' && productMasterList[code]) {
            return productMasterList[code].name;
        }
        return "Unknown Product";
    }

    // --- Camera Logic ---
    const formats = [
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

    startCameraBtn.addEventListener('click', () => {
        initAudio(); // Ensure audio is ready
        startCamera();
    });

    stopCameraBtn.addEventListener('click', stopCamera);

    cameraSelect.addEventListener('change', () => {
        if (isScanning) {
            stopCamera().then(() => {
                startCamera(cameraSelect.value);
            });
        }
    });

    function startCamera(cameraId = null) {
        if (isScanning) return;

        if (!html5QrCode) {
            html5QrCode = new Html5Qrcode("reader");
        }

        Html5Qrcode.getCameras().then(devices => {
            if (devices && devices.length) {
                // Populate select if empty
                if (cameraSelect.options.length === 0) {
                    devices.forEach(device => {
                        const option = document.createElement("option");
                        option.value = device.id;
                        option.text = device.label || `Camera ${cameraSelect.options.length + 1}`;
                        cameraSelect.appendChild(option);
                    });
                }

                // Default to back camera if not specified
                let targetId = cameraId;
                if (!targetId) {
                    const backCam = devices.find(d =>
                        d.label.toLowerCase().includes('back') ||
                        d.label.toLowerCase().includes('rear') ||
                        d.label.toLowerCase().includes('environment')
                    );
                    targetId = backCam ? backCam.id : devices[0].id;
                    cameraSelect.value = targetId;
                }

                readerDiv.style.display = 'block';
                cameraControls.style.display = 'flex';
                startCameraBtn.style.display = 'none';

                html5QrCode.start(
                    targetId,
                    {
                        fps: 10,
                        qrbox: { width: 250, height: 250 },
                        formatsToSupport: formats,
                        aspectRatio: 1.0
                    },
                    (decodedText, decodedResult) => {
                        onScanSuccess(decodedText, decodedResult);
                    },
                    (errorMessage) => {
                        // ignore failures
                    }
                ).then(() => {
                    isScanning = true;
                }).catch(err => {
                    console.error("Camera start error", err);
                    alert("Could not start camera: " + err);
                    stopCamera();
                });

            } else {
                alert("No cameras found on this device.");
            }
        }).catch(err => {
            console.error("Camera permission error", err);
            alert("Error accessing camera. Ensure you are on HTTPS or Localhost.");
        });
    }

    function stopCamera() {
        if (html5QrCode && isScanning) {
            return html5QrCode.stop().then(() => {
                readerDiv.style.display = 'none';
                cameraControls.style.display = 'none';
                startCameraBtn.style.display = 'flex';
                isScanning = false;
            }).catch(err => {
                console.error("Stop failed", err);
            });
        }
        return Promise.resolve();
    }

    function onScanSuccess(decodedText, decodedResult) {
        handleScan(decodedText);
        // Pause briefly to avoid duplicate scans
        if (html5QrCode) {
            html5QrCode.pause(true);
            setTimeout(() => {
                if (isScanning) html5QrCode.resume();
            }, 1000); // 1s pause
        }
    }

    // --- Inputs & Exports ---
    // --- Inputs & Exports ---
    // --- Inputs & Exports ---
    // Strict Mode: Only scan on Enter or Add Button
    // Removed 'input' event listener to prevent partial scans causing 'random' product adds.

    scanInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            handleScan(scanInput.value);
            scanInput.value = '';
        }
    });

    addBtn.addEventListener('click', () => {
        handleScan(scanInput.value);
        scanInput.value = '';
        scanInput.focus();
    });

    clearBtn.addEventListener('click', () => {
        if (confirm("Clear ALL data?")) {
            scannedData = {};
            saveData();
            updateUI();
        }
    });

    exportBtn.addEventListener('click', exportData);

    function exportData() {
        if (Object.keys(scannedData).length === 0) {
            alert("No data to export!");
            return;
        }

        const dataRows = [];
        Object.keys(scannedData).forEach(code => {
            const item = scannedData[code];
            dataRows.push({
                "Code": code,
                "Product Name": getProductName(code),
                "Count": item.count,
                "Unit Price": item.price,
                "Total Value": item.count * item.price
            });
        });

        const date = new Date();
        const timestamp = date.toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const filename = `Stock_Scan_Report_${timestamp}`;

        if (typeof XLSX !== 'undefined') {
            const ws = XLSX.utils.json_to_sheet(dataRows);
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, "Stock Scan");
            XLSX.writeFile(wb, `${filename}.xlsx`);
        } else {
            exportToCSV(dataRows, `${filename}.csv`);
        }
    }

    function exportToCSV(data, filename) {
        const headers = ["Code", "Product Name", "Count", "Unit Price", "Total Value"];
        let csvContent = "data:text/csv;charset=utf-8," + headers.join(",") + "\n";
        data.forEach(row => {
            const name = `"${row["Product Name"].replace(/"/g, '""')}"`;
            csvContent += `${row["Code"]},${name},${row["Count"]},${row["Unit Price"]},${row["Total Value"]}\n`;
        });
        const encodedUri = encodeURI(csvContent);
        const link = document.createElement("a");
        link.setAttribute("href", encodedUri);
        link.setAttribute("download", filename);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }

    // --- System / Helper ---

    const resetAppBtn = document.getElementById('resetAppBtn');
    if (resetAppBtn) {
        resetAppBtn.addEventListener('click', () => {
            if (!confirm("Reset App? This will clear all data and update the version.")) return;

            // Clear Data
            localStorage.removeItem('stockData');

            // Clear Service Workers
            if ('serviceWorker' in navigator) {
                navigator.serviceWorker.getRegistrations().then(function (registrations) {
                    for (let registration of registrations) {
                        registration.unregister();
                        debugLog("SW Unregistered");
                    }
                });
            }

            // Reload with cache busting
            window.location.reload(true);
        });
    }

    function debugLog(msg) {
        const container = document.getElementById('debugContainer');
        const content = document.getElementById('debugLog');
        if (container && content && (container.style.display === 'block')) {
            const time = new Date().toLocaleTimeString();
            content.innerHTML = `[${time}] ${msg}<br>` + content.innerHTML;
        }
        console.log(msg);
    }

    const closeDebugBtn = document.getElementById('closeDebugBtn');
    if (closeDebugBtn) {
        closeDebugBtn.addEventListener('click', () => {
            document.getElementById('debugContainer').style.display = 'none';
        });
    }

    // Initial focus check (Desktop)
    if (!/iPhone|iPad|iPod|Android/i.test(navigator.userAgent)) {
        if (scanInput) scanInput.focus();
    }
});
