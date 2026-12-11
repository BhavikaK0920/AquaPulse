from flask import Flask, jsonify, request
from flask_cors import CORS
from acoustic_engine import analyse_wav_bytes

app = Flask(__name__)
CORS(app, resources={r"/*": {"origins": "*"}})

# Pre-loaded Bengaluru BWSSB monitoring points (matches exact frontend schema)
LEAKS = [
    {
        "id": 1,
        "zone_name": "Whitefield",
        "lat": 12.9698,
        "lng": 77.7500,
        "leak_detected": True,
        "severity": "High",
        "peak_frequency_hz": 1180,
        "estimated_loss_litres_per_day": 6200,
        "sinkhole_risk": "High",
        "status": "Pending",
    },
    {
        "id": 2,
        "zone_name": "Koramangala 4th Block",
        "lat": 12.9352,
        "lng": 77.6245,
        "leak_detected": True,
        "severity": "High",
        "peak_frequency_hz": 1460,
        "estimated_loss_litres_per_day": 5450,
        "sinkhole_risk": "High",
        "status": "Pending",
    },
    {
        "id": 3,
        "zone_name": "Indiranagar 100ft Rd",
        "lat": 12.9784,
        "lng": 77.6408,
        "leak_detected": True,
        "severity": "Medium",
        "peak_frequency_hz": 890,
        "estimated_loss_litres_per_day": 2350,
        "sinkhole_risk": "Medium",
        "status": "Pending",
    },
    {
        "id": 4,
        "zone_name": "Jayanagar 4th Block",
        "lat": 12.9299,
        "lng": 77.5824,
        "leak_detected": True,
        "severity": "Medium",
        "peak_frequency_hz": 960,
        "estimated_loss_litres_per_day": 1900,
        "sinkhole_risk": "Low",
        "status": "Dispatched",
    },
]
NEXT_LEAK_ID = 5


def _safe_float(value, default: float) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


@app.get("/api/leaks")
def get_leaks():
    return jsonify(LEAKS), 200


@app.post("/api/analyse")
def analyse_audio():
    global NEXT_LEAK_ID

    zone_name = request.form.get("zone_name", "Whitefield").strip() or "Whitefield"
    lat = _safe_float(request.form.get("lat"), 12.9698)
    lng = _safe_float(request.form.get("lng"), 77.7500)
    pipe_pressure_bar = _safe_float(request.form.get("pipe_pressure_bar"), 3.2)

    audio_file = request.files.get("audio")
    wav_bytes = audio_file.read() if audio_file else b""

    analysis = analyse_wav_bytes(wav_bytes, pipe_pressure_bar=pipe_pressure_bar)

    response_payload = {
        "zone_name": zone_name,
        "lat": lat,
        "lng": lng,
        **analysis,
    }

    # Include integer id and persist when a leak is detected so the frontend
    # automatically prepends it to the live map and repair queue.
    if analysis["leak_detected"]:
        new_id = NEXT_LEAK_ID
        NEXT_LEAK_ID += 1
        response_payload["id"] = new_id

        # Store lightweight leak record in memory (without spectrum payload)
        LEAKS.insert(
            0,
            {
                "id": new_id,
                "zone_name": zone_name,
                "lat": lat,
                "lng": lng,
                "leak_detected": analysis["leak_detected"],
                "severity": analysis["severity"],
                "peak_frequency_hz": analysis["peak_frequency_hz"],
                "estimated_loss_litres_per_day": analysis["estimated_loss_litres_per_day"],
                "sinkhole_risk": analysis["sinkhole_risk"],
                "status": "Pending",
            },
        )

    return jsonify(response_payload), 200


@app.post("/api/leaks/<int:leak_id>/dispatch")
def dispatch_leak(leak_id: int):
    for leak in LEAKS:
        if leak["id"] == leak_id:
            leak["status"] = "Dispatched"
            return jsonify({"ok": True, "id": leak_id, "status": "Dispatched"}), 200

    return jsonify({"ok": False, "error": f"Leak {leak_id} not found"}), 404


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=True)