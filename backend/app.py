import copy
import math
from flask import Flask, jsonify, request
from flask_cors import CORS

app = Flask(__name__)
CORS(app, resources={r"/api/*": {"origins": "*"}})

INITIAL_LEAKS = [
    {
        "id": 1,
        "zone_name": "Whitefield",
        "lat": 12.9698,
        "lng": 77.75,
        "peak_frequency_hz": 1180,
        "estimated_loss_litres_per_day": 6200,
        "severity": "High",
        "sinkhole_risk": "High",
        "status": "Pending",
    },
    {
        "id": 2,
        "zone_name": "Koramangala 4th Block",
        "lat": 12.9352,
        "lng": 77.6245,
        "peak_frequency_hz": 1460,
        "estimated_loss_litres_per_day": 5450,
        "severity": "High",
        "sinkhole_risk": "High",
        "status": "Pending",
    },
    {
        "id": 3,
        "zone_name": "Indiranagar 100ft Rd",
        "lat": 12.9784,
        "lng": 77.6408,
        "peak_frequency_hz": 890,
        "estimated_loss_litres_per_day": 2350,
        "severity": "Medium",
        "sinkhole_risk": "Medium",
        "status": "Pending",
    },
    {
        "id": 4,
        "zone_name": "Jayanagar 4th Block",
        "lat": 12.9299,
        "lng": 77.5824,
        "peak_frequency_hz": 960,
        "estimated_loss_litres_per_day": 1900,
        "severity": "Medium",
        "sinkhole_risk": "Low",
        "status": "Dispatched",
    },
]

leaks = copy.deepcopy(INITIAL_LEAKS)


@app.get("/api/leaks")
def get_leaks():
    return jsonify(leaks)


@app.post("/api/analyze")
def analyze_acoustic():
    data = request.get_json(silent=True) or {}
    preset = str(data.get("preset") or "").lower()
    pressure = float(data.get("pipe_pressure_bar") or 3.2)

    frequencies_hz = list(range(0, 2600, 100))

    if preset == "traffic" or data.get("peak_frequency_hz") == 185:
        peak_hz = 185
        leak_detected = False
        classification = "Street traffic (185 Hz)"
        amplitudes = [
            round(28 * math.exp(-((f - 185) / 140) ** 2) + 4, 1)
            for f in frequencies_hz
        ]
        estimated_loss_litres_per_day = 0
        severity = "Low"
        sinkhole_risk = "Low"
    else:
        peak_hz = int(data.get("peak_frequency_hz") or 1420)
        leak_detected = True
        classification = f"Pressurized leak ({peak_hz / 1000:.2f} kHz)"
        amplitudes = [
            round(
                (26 + pressure * 2.5) * math.exp(-((f - peak_hz) / 260) ** 2)
                + 6 * math.exp(-((f - 200) / 160) ** 2)
                + 5,
                1,
            )
            for f in frequencies_hz
        ]
        estimated_loss_litres_per_day = int(round(3800 * (pressure / 3.0)))
        severity = "High" if estimated_loss_litres_per_day >= 5000 else "Medium"
        sinkhole_risk = "High" if estimated_loss_litres_per_day >= 5000 else "Medium"

    return jsonify(
        {
            "leak_detected": leak_detected,
            "classification": classification,
            "zone_name": data.get("zone_name", "Whitefield"),
            "lat": float(data.get("lat", 12.9698)),
            "lng": float(data.get("lng", 77.75)),
            "pipe_pressure_bar": pressure,
            "peak_frequency_hz": peak_hz,
            "traffic_band_lt_400hz": max(amplitudes[:4]),
            "leak_band_500_2500hz": max(amplitudes[5:]),
            "estimated_loss_litres_per_day": estimated_loss_litres_per_day,
            "severity": severity,
            "sinkhole_risk": sinkhole_risk,
            "frequencies_hz": frequencies_hz,
            "amplitudes": amplitudes,
        }
    )


@app.route("/api/leaks/<int:leak_id>/dispatch", methods=["POST", "PATCH"])
def dispatch_leak(leak_id):
    for leak in leaks:
        if leak["id"] == leak_id:
            leak["status"] = "Dispatched"
            dispatched_count = sum(1 for item in leaks if item["status"] == "Dispatched")
            return jsonify({"leak": leak, "crews_dispatched": dispatched_count})
    return jsonify({"error": "Leak not found"}), 404


@app.post("/api/reset")
def reset_leaks():
    global leaks
    leaks = copy.deepcopy(INITIAL_LEAKS)
    return jsonify({"status": "reset", "leaks": leaks})


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=True)