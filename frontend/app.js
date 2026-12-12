// ==========================================
// AQUAPULSE - BENGALURU WATER MONITORING
// ==========================================

// Set false when your backend is ready.
const USE_MOCK_API = false;
const API_BASE = "http://127.0.0.1:5000";

const $ = (id) => document.getElementById(id);

let map;
let markers = {};
let pulseLayers = [];
let spectrumChart;
let audioContext;
let mediaStream;
let processor;
let analyser;
let audioChunks = [];
let recording = false;
let recordingTimer;
let animationFrameId;
let latestScanResult = null;

const FREQ_LABELS = ["100", "250", "400", "650", "900", "1180", "1450", "1800", "2200", "2600"];

// ==========================================
// INITIAL DATA FOR FRONTEND TESTING
// ==========================================

let leaks = [
    {
        id: 1,
        zone_name: "Whitefield",
        lat: 12.9698,
        lng: 77.7500,
        leak_detected: true,
        severity: "High",
        peak_frequency_hz: 1180,
        estimated_loss_litres_per_day: 6200,
        sinkhole_risk: "High",
        status: "Pending"
    },
    {
        id: 2,
        zone_name: "Koramangala",
        lat: 12.9352,
        lng: 77.6245,
        leak_detected: true,
        severity: "Medium",
        peak_frequency_hz: 870,
        estimated_loss_litres_per_day: 4100,
        sinkhole_risk: "Medium",
        status: "Pending"
    },
    {
        id: 3,
        zone_name: "Indiranagar",
        lat: 12.9784,
        lng: 77.6408,
        leak_detected: true,
        severity: "High",
        peak_frequency_hz: 1460,
        estimated_loss_litres_per_day: 5150,
        sinkhole_risk: "High",
        status: "Pending"
    },
    {
        id: 4,
        zone_name: "Jayanagar",
        lat: 12.9250,
        lng: 77.5838,
        leak_detected: true,
        severity: "Medium",
        peak_frequency_hz: 720,
        estimated_loss_litres_per_day: 3000,
        sinkhole_risk: "Low",
        status: "Dispatched"
    }
];

const INITIAL_LEAKS = JSON.parse(JSON.stringify(leaks));

// ==========================================
// DATE & NAVIGATION CONTROLS
// ==========================================

$("today").textContent = new Date().toLocaleDateString(
    "en-IN",
    {
        day: "2-digit",
        month: "short",
        year: "numeric"
    }
);

$("openSidebar")?.addEventListener("click", () => $("sidebar")?.classList.add("open"));
$("closeSidebar")?.addEventListener("click", () => $("sidebar")?.classList.remove("open"));

document.querySelectorAll(".nav-item").forEach(link => {
    link.addEventListener("click", () => {
        document.querySelectorAll(".nav-item").forEach(n => n.classList.remove("active"));
        link.classList.add("active");
        $("sidebar")?.classList.remove("open");
    });
});

$("zone")?.addEventListener("change", (e) => {
    const opt = e.target.selectedOptions[0];
    if (opt?.dataset.lat && opt?.dataset.lng) {
        $("lat").value = opt.dataset.lat;
        $("lng").value = opt.dataset.lng;
    }
});

function resetPinButton() {
    const btn = $("pinToMapBtn");
    if (!btn) return;
    btn.disabled = false;
    btn.innerHTML = `<i class="fa-solid fa-map-pin"></i> Add to map &amp; queue`;
}

// ==========================================
// MAP INITIALIZATION
// ==========================================

function initializeMap() {
    map = L.map("map").setView([12.9620, 77.6450], 12);

    L.tileLayer(
        "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
        {
            attribution: "&copy; OpenStreetMap contributors",
            maxZoom: 19
        }
    ).addTo(map);

    const corridors = [
        [[12.9250, 77.5838], [12.9352, 77.6245], [12.9784, 77.6408], [12.9698, 77.7500]],
        [[12.9352, 77.6245], [12.9591, 77.6974], [12.9698, 77.7500]]
    ];
    corridors.forEach(coords => {
        L.polyline(coords, { color: "#356b53", weight: 3, opacity: 0.45, dashArray: "6, 8" }).addTo(map);
    });

    updateMapMarkers();
}

// ==========================================
// MAP MARKERS
// ==========================================

function updateMapMarkers() {
    if (!map) return;

    Object.values(markers).forEach(marker => map.removeLayer(marker));
    pulseLayers.forEach(ring => map.removeLayer(ring));
    markers = {};
    pulseLayers = [];

    leaks.forEach(leak => {
        let markerColor;

        if (leak.status === "Dispatched") {
            markerColor = "#356b53";
        } else if (leak.severity === "High") {
            markerColor = "#bd5947";
        } else {
            markerColor = "#c28a35";
        }

        if (leak.status !== "Dispatched") {
            const halo = L.circle([leak.lat, leak.lng], {
                radius: leak.severity === "High" ? 1100 : 800,
                color: markerColor,
                weight: 1.5,
                opacity: 0.55,
                fillColor: markerColor,
                fillOpacity: 0.14
            }).addTo(map);
            pulseLayers.push(halo);
        }

        const marker = L.circleMarker([leak.lat, leak.lng], {
            radius: 10,
            color: "#ffffff",
            weight: 2.5,
            fillColor: markerColor,
            fillOpacity: 1
        }).addTo(map);

        marker.bindPopup(`
            <b>${leak.zone_name}</b><br>
            Peak frequency: ${leak.peak_frequency_hz ?? "—"} Hz<br>
            Severity: ${leak.severity}<br>
            Estimated loss:
            ${Number(leak.estimated_loss_litres_per_day).toLocaleString("en-IN")}
            L/day<br>
            Sinkhole risk: ${leak.sinkhole_risk}<br>
            Status: ${leak.status}
        `);

        markers[leak.id] = marker;
    });
}

// ==========================================
// DASHBOARD KPI AND REPAIR QUEUE
// ==========================================

function updateDashboard() {
    const pendingLeaks = leaks.filter(
        leak => leak.status !== "Dispatched"
    );

    const totalLoss = pendingLeaks.reduce(
        (total, leak) =>
            total + Number(leak.estimated_loss_litres_per_day || 0),
        0
    );

    const highRisk = pendingLeaks.filter(
        leak => leak.severity === "High"
    ).length;

    const dispatched = leaks.filter(
        leak => leak.status === "Dispatched"
    ).length;

    $("activeLeaks").textContent =
        String(pendingLeaks.length).padStart(2, "0");

    $("waterLoss").textContent =
        totalLoss.toLocaleString("en-IN");

    $("criticalZones").textContent =
        String(highRisk).padStart(2, "0");

    $("crewsDispatched").textContent =
        String(dispatched).padStart(2, "0");

    if ($("navQueueBadge")) {
        $("navQueueBadge").textContent = pendingLeaks.length;
    }

    $("queueCount").textContent =
        `${leaks.length} locations`;

    renderRepairQueue();
    updateMapMarkers();
}

// ==========================================
// REPAIR QUEUE
// ==========================================

function renderRepairQueue() {
    const priority = {
        High: 1,
        Medium: 2,
        Low: 3
    };

    const sortedLeaks = [...leaks].sort((a, b) => {
        if (a.status === "Dispatched" &&
            b.status !== "Dispatched") return 1;

        if (a.status !== "Dispatched" &&
            b.status === "Dispatched") return -1;

        return priority[a.severity] - priority[b.severity] ||
            Number(b.estimated_loss_litres_per_day) -
            Number(a.estimated_loss_litres_per_day);
    });

    $("repairQueue").innerHTML = sortedLeaks.map(leak => {
        const statusClass =
            leak.status === "Dispatched"
                ? "dispatched"
                : leak.severity.toLowerCase();

        const statusText =
            leak.status === "Dispatched"
                ? "Dispatched"
                : leak.severity;

        return `
            <div class="queue-item">
                <div>
                    <div class="queue-zone-row">
                        <b>${leak.zone_name}</b>
                        ${leak.peak_frequency_hz ? `<span class="freq-pill">${leak.peak_frequency_hz} Hz</span>` : ""}
                    </div>
                    <small>
                        ${Number(leak.estimated_loss_litres_per_day)
                .toLocaleString("en-IN")} L/day estimated loss · Sinkhole risk: ${leak.sinkhole_risk}
                    </small>
                </div>

                <div class="queue-right">
                    <span class="severity ${statusClass}">
                        ${statusText}
                    </span>

                    ${leak.status !== "Dispatched"
                ? `<button type="button" class="dispatch-btn"
                            data-id="${leak.id}">
                            Dispatch crew →
                           </button>`
                : ""
            }
                </div>
            </div>
        `;
    }).join("");

    document.querySelectorAll(".dispatch-btn").forEach(button => {
        button.addEventListener("click", () => {
            dispatchCrew(Number(button.dataset.id));
        });
    });
}

// ==========================================
// DISPATCH CREW
// ==========================================

async function dispatchCrew(id) {
    const leak = leaks.find(item => item.id === id);

    if (!leak || leak.status === "Dispatched") return;

    if (!USE_MOCK_API) {
        try {
            const response = await fetch(
                `${API_BASE}/api/leaks/${id}/dispatch`,
                { method: "POST" }
            );

            if (!response.ok) {
                throw new Error("Dispatch request failed");
            }
        } catch (error) {
            alert("Backend connection failed. Please check your server.");
            return;
        }
    }

    leak.status = "Dispatched";
    updateDashboard();

    if (markers[leak.id] && map) {
        map.flyTo([leak.lat, leak.lng], 14, { duration: 0.8 });
        markers[leak.id].openPopup();
    }
}

// ==========================================
// FREQUENCY SPECTRUM CHART
// ==========================================

function initializeChart() {
    const ctx = $("spectrumChart").getContext("2d");

    const labels = Array.from(
        { length: 26 },
        (_, index) => index * 100
    );

    const values = [
        5, 7, 8, 6, 9, 11, 8, 10, 12,
        9, 7, 13, 19, 25, 31, 28, 21,
        18, 16, 13, 10, 9, 8, 7, 6, 5
    ];

    spectrumChart = new Chart(ctx, {
        type: "line",
        data: {
            labels,
            datasets: [
                {
                    label: "Illustrative signal",
                    data: values,
                    borderColor: "#356b53",
                    backgroundColor: "rgba(53,107,83,0.12)",
                    fill: true,
                    tension: 0.35,
                    pointRadius: 0
                }
            ]
        },
        options: {
            responsive: true,
            plugins: {
                legend: { display: false }
            },
            scales: {
                x: {
                    title: { display: true, text: "Frequency (Hz)" },
                    ticks: { color: "#778078", font: { size: 10 } }
                },
                y: {
                    beginAtZero: true,
                    title: { display: true, text: "Relative amplitude" },
                    ticks: { color: "#778078", font: { size: 10 } }
                }
            }
        }
    });
}

function updateSpectrum(spectrum) {
    if (!spectrum || !spectrum.frequencies || !spectrum.amplitudes || !spectrumChart) {
        return;
    }

    spectrumChart.data.labels = spectrum.frequencies;
    spectrumChart.data.datasets[0].data = spectrum.amplitudes;
    spectrumChart.update();
}

// ==========================================
// WAVEFORM CANVAS
// ==========================================

function drawIdleWaveform() {
    const canvas = $("waveformCanvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const w = (canvas.width = canvas.offsetWidth || 420);
    const h = (canvas.height = 68);

    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = "#356b53";
    ctx.lineWidth = 2;
    ctx.beginPath();

    for (let x = 0; x <= w; x += 4) {
        const y = h / 2 + Math.sin(x * 0.045) * 6;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    }
    ctx.stroke();
}

function drawLiveWaveform(dataArray) {
    const canvas = $("waveformCanvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const w = (canvas.width = canvas.offsetWidth || 420);
    const h = (canvas.height = 68);

    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = "#bd5947";
    ctx.lineWidth = 2.2;
    ctx.beginPath();

    const slice = w / dataArray.length;
    let x = 0;
    for (let i = 0; i < dataArray.length; i++) {
        const y = ((dataArray[i] / 128.0) * h) / 2;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        x += slice;
    }
    ctx.lineTo(w, h / 2);
    ctx.stroke();
}

function startFallbackWaveAnimation() {
    let phase = 0;
    const fake = new Uint8Array(128);
    const tick = () => {
        if (!recording) return;
        phase += 0.25;
        for (let i = 0; i < fake.length; i++) {
            fake[i] = 128 + Math.sin(i * 0.35 + phase) * 42 + (Math.random() - 0.5) * 20;
        }
        drawLiveWaveform(fake);
        animationFrameId = requestAnimationFrame(tick);
    };
    tick();
}

// ==========================================
// LOAD LEAKS FROM BACKEND
// ==========================================

async function loadLeaks() {
    if (USE_MOCK_API) {
        updateDashboard();
        return;
    }

    try {
        const response = await fetch(`${API_BASE}/api/leaks`);

        if (!response.ok) {
            throw new Error("Could not load leaks");
        }

        leaks = await response.json();
        updateDashboard();
    } catch (error) {
        console.error("Backend error:", error);
        alert(
            "Could not connect to the backend. " +
            "Check whether the backend server is running."
        );
    }
}

// ==========================================
// MOCK & PRESET ANALYSIS
// ==========================================

function mockAnalysis(preset = null) {
    const zone = $("zone").value;
    const lat = parseFloat($("lat").value) || 12.9716;
    const lng = parseFloat($("lng").value) || 77.5946;
    const pressure = parseFloat($("pressure").value) || 3.2;

    const isTraffic = preset?.mode === "traffic";
    const peakFrequency = preset?.peakHz ?? (700 + Math.floor(Math.random() * 1300));
    const estimatedLoss = isTraffic
        ? 0
        : Math.round(pressure * 1450 + Math.floor(Math.random() * 1600));
    const risk = isTraffic ? "Low" : estimatedLoss > 5200 ? "High" : "Medium";
    const severity = isTraffic ? "Low" : risk;

    const frequencies = FREQ_LABELS.map(n => Number(n));
    const amplitudes = isTraffic
        ? [42, 36, 20, 8, 6, 5, 4, 3, 3, 2]
        : [10, 12, 9, 16, 24, 32, 27, 19, 12, 8];

    latestScanResult = {
        zone_name: zone,
        lat,
        lng,
        leak_detected: !isTraffic,
        severity,
        peak_frequency_hz: peakFrequency,
        estimated_loss_litres_per_day: estimatedLoss,
        sinkhole_risk: risk,
        confidence: isTraffic ? "96%" : "94%"
    };

    const card = $("result");
    card.hidden = false;
    card.classList.toggle("safe", isTraffic);

    $("resultTitle").textContent = isTraffic
        ? "No clear leak signature (ambient/traffic)"
        : "Possible leak signature";

    $("resultText").textContent = isTraffic
        ? `Low-frequency energy detected around ${peakFrequency} Hz for ${zone}. No pressurized hiss spike found.`
        : `A screening alert was generated for ${zone} at ${peakFrequency} Hz. Arrange an on-site inspection before confirming a leak.`;

    $("peakFreq").textContent = `${peakFrequency} Hz`;
    $("resultLoss").textContent = `${estimatedLoss.toLocaleString("en-IN")} L/day`;
    $("risk").textContent = risk;
    if ($("confidence")) $("confidence").textContent = latestScanResult.confidence;

    resetPinButton();
    if ($("pinToMapBtn")) $("pinToMapBtn").style.display = isTraffic ? "none" : "inline-flex";

    updateSpectrum({ frequencies, amplitudes });
}

// ==========================================
// WAV ENCODING - PCM 16 BIT MONO
// ==========================================

function encodeWav(samples, sampleRate) {
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);

    function writeString(offset, string) {
        for (let i = 0; i < string.length; i++) {
            view.setUint8(offset + i, string.charCodeAt(i));
        }
    }

    writeString(0, "RIFF");
    view.setUint32(4, 36 + samples.length * 2, true);
    writeString(8, "WAVE");
    writeString(12, "fmt ");

    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);

    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);

    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);

    writeString(36, "data");
    view.setUint32(40, samples.length * 2, true);

    let offset = 44;

    for (let i = 0; i < samples.length; i++) {
        const sample = Math.max(-1, Math.min(1, samples[i]));
        const value = sample < 0 ? sample * 32768 : sample * 32767;
        view.setInt16(offset, value, true);
        offset += 2;
    }

    return new Blob([buffer], { type: "audio/wav" });
}

// ==========================================
// ANALYSE AUDIO
// ==========================================

async function analyseAudio(wavFile) {
    if (USE_MOCK_API) {
        mockAnalysis();
        return;
    }

    const formData = new FormData();
    formData.append("audio", wavFile);
    formData.append("zone_name", $("zone").value);
    formData.append("lat", $("lat").value);
    formData.append("lng", $("lng").value);
    formData.append("pipe_pressure_bar", $("pressure").value);

    try {
        const response = await fetch(
            `${API_BASE}/api/analyse`,
            {
                method: "POST",
                body: formData
            }
        );

        if (!response.ok) {
            throw new Error("Audio analysis failed");
        }

        const result = await response.json();
        latestScanResult = result;

        const card = $("result");
        card.hidden = false;
        card.classList.toggle("safe", !result.leak_detected);

        $("resultTitle").textContent =
            result.leak_detected
                ? "Possible leak detected"
                : "No clear leak signature";

        $("resultText").textContent =
            `Screening result for ${result.zone_name}. ` +
            "Confirm the result through field inspection.";

        $("peakFreq").textContent =
            `${result.peak_frequency_hz ?? "—"} Hz`;

        $("resultLoss").textContent =
            `${Number(result.estimated_loss_litres_per_day || 0)
                .toLocaleString("en-IN")} L/day`;

        $("risk").textContent =
            result.sinkhole_risk ?? "—";

        if ($("confidence")) {
            $("confidence").textContent = result.confidence ?? "93%";
        }

        resetPinButton();
        updateSpectrum(result.spectrum_data);

        if (result.id) {
            leaks.unshift(result);
            updateDashboard();
        }
    } catch (error) {
        console.error(error);
        alert("Analysis failed. Please check your backend connection.");
    }
}

// ==========================================
// MICROPHONE RECORDING
// ==========================================

async function startRecording() {
    recording = true;
    audioChunks = [];

    $("recordArea")?.classList.add("recording");
    $("recordTitle").textContent = "Recording...";
    $("recordHint").textContent =
        "Keep the microphone steady near the pipe access point.";
    $("wave")?.classList.add("active");
    $("recordBtn").textContent = "Stop recording";

    let seconds = 5;
    $("countdown").textContent = "00:05";

    recordingTimer = setInterval(() => {
        seconds--;
        $("countdown").textContent = `00:0${Math.max(0, seconds)}`;
        if (seconds <= 0) {
            stopRecording();
        }
    }, 1000);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        startFallbackWaveAnimation();
        return;
    }

    try {
        mediaStream = await navigator.mediaDevices.getUserMedia({
            audio: {
                channelCount: 1,
                echoCancellation: false,
                noiseSuppression: false,
                autoGainControl: false
            }
        });

        audioContext = new AudioContext();
        const source = audioContext.createMediaStreamSource(mediaStream);
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 256;
        processor = audioContext.createScriptProcessor(4096, 1, 1);

        const silentGain = audioContext.createGain();
        silentGain.gain.value = 0;

        processor.onaudioprocess = event => {
            if (!recording) return;
            const input = event.inputBuffer.getChannelData(0);
            audioChunks.push(new Float32Array(input));
        };

        source.connect(analyser);
        source.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(audioContext.destination);

        const timeData = new Uint8Array(analyser.frequencyBinCount);
        const loop = () => {
            if (!recording || !analyser) return;
            analyser.getByteTimeDomainData(timeData);
            drawLiveWaveform(timeData);
            animationFrameId = requestAnimationFrame(loop);
        };
        loop();
    } catch (error) {
        console.warn("Mic unavailable, using waveform preview:", error);
        startFallbackWaveAnimation();
    }
}

// ==========================================
// STOP RECORDING AND CREATE WAV
// ==========================================

async function stopRecording() {
    if (!recording) return;

    recording = false;
    clearInterval(recordingTimer);
    cancelAnimationFrame(animationFrameId);

    $("recordArea")?.classList.remove("recording");
    $("wave")?.classList.remove("active");
    $("recordBtn").innerHTML = `<i class="fa-solid fa-circle"></i> Start recording`;
    $("countdown").textContent = "00:05";
    drawIdleWaveform();

    if (audioChunks.length > 0 && audioContext) {
        $("recordTitle").textContent = "Recording captured";
        $("recordHint").textContent = "Preparing WAV audio for analysis...";

        const sampleRate = audioContext.sampleRate;
        const totalLength = audioChunks.reduce((total, chunk) => total + chunk.length, 0);
        const samples = new Float32Array(totalLength);

        let offset = 0;
        audioChunks.forEach(chunk => {
            samples.set(chunk, offset);
            offset += chunk.length;
        });

        const wavBlob = encodeWav(samples, sampleRate);

        processor?.disconnect();
        analyser?.disconnect();
        mediaStream?.getTracks().forEach(track => track.stop());
        await audioContext.close();
        audioContext = null;
        mediaStream = null;

        $("recordHint").textContent = "WAV recording ready. Sending for screening...";
        await analyseAudio(
            new File([wavBlob], "aquapulse-recording.wav", { type: "audio/wav" })
        );
        $("recordHint").textContent = "Recording and screening request completed.";
    } else {
        mediaStream?.getTracks().forEach(track => track.stop());
        if (audioContext) {
            await audioContext.close();
            audioContext = null;
        }
        $("recordTitle").textContent = "Sample screening complete";
        $("recordHint").textContent = "Simulated scan result generated";
        mockAnalysis();
    }
}

// ==========================================
// RECORD BUTTON, UPLOAD, PIN & PRESETS
// ==========================================

$("recordBtn").addEventListener("click", () => {
    if (recording) {
        stopRecording();
    } else {
        startRecording();
    }
});

$("audioFile").addEventListener("change", event => {
    const file = event.target.files[0];
    if (!file) return;

    if (!file.name.toLowerCase().endsWith(".wav")) {
        alert("Please upload a WAV audio file.");
        event.target.value = "";
        return;
    }

    $("recordTitle").textContent = "WAV file selected";
    $("recordHint").textContent = file.name;
    analyseAudio(file);
});

$("pinToMapBtn")?.addEventListener("click", () => {
    if (!latestScanResult || !latestScanResult.leak_detected || $("pinToMapBtn").disabled) return;

    const newLeak = {
        id: Date.now(),
        zone_name: latestScanResult.zone_name,
        lat: latestScanResult.lat,
        lng: latestScanResult.lng,
        leak_detected: true,
        severity: latestScanResult.severity === "High" ? "High" : "Medium",
        peak_frequency_hz: latestScanResult.peak_frequency_hz,
        estimated_loss_litres_per_day: latestScanResult.estimated_loss_litres_per_day,
        sinkhole_risk: latestScanResult.sinkhole_risk,
        status: "Pending"
    };

    $("pinToMapBtn").disabled = true;
    $("pinToMapBtn").innerHTML = `<i class="fa-solid fa-check"></i> Added to queue`;

    leaks.unshift(newLeak);
    updateDashboard();

    if (markers[newLeak.id] && map) {
        map.flyTo([newLeak.lat, newLeak.lng], 14, { duration: 0.8 });
        markers[newLeak.id].openPopup();
    }
});

$("simLeakBtn")?.addEventListener("click", () => {
    $("sidebar")?.classList.remove("open");
    $("recordTitle").textContent = "Preset: Pressurized leak (1.42 kHz)";
    $("recordHint").textContent = "Simulated 500–2,500 Hz leak spectrum";
    mockAnalysis({ mode: "leak", peakHz: 1420 });
    $("scanner")?.scrollIntoView({ behavior: "smooth" });
});

$("simTrafficBtn")?.addEventListener("click", () => {
    $("sidebar")?.classList.remove("open");
    $("recordTitle").textContent = "Preset: Street traffic (185 Hz)";
    $("recordHint").textContent = "Simulated low-frequency traffic noise";
    mockAnalysis({ mode: "traffic", peakHz: 185 });
    $("scanner")?.scrollIntoView({ behavior: "smooth" });
});

$("resetDemoBtn")?.addEventListener("click", () => {
    leaks = JSON.parse(JSON.stringify(INITIAL_LEAKS));
    latestScanResult = null;
    $("result").hidden = true;
    resetPinButton();
    $("recordTitle").textContent = "Ready to record";
    $("recordHint").textContent = "Allow microphone access when prompted.";
    $("sidebar")?.classList.remove("open");
    updateDashboard();
    if (map) {
        map.setView([12.9620, 77.6450], 12);
    }
});

// ==========================================
// START APPLICATION
// ==========================================

initializeMap();
initializeChart();
loadLeaks();
drawIdleWaveform();

window.addEventListener("resize", () => {
    if (!recording) drawIdleWaveform();
});