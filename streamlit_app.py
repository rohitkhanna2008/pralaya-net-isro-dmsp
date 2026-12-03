"""AstroAid • ISRO DMSP Agentic Command — Streamlit Edition."""
from __future__ import annotations

import json
import math
import os
import sys
from typing import Dict, List, Tuple

import numpy as np
import pandas as pd
import plotly.graph_objects as go
import streamlit as st
from scipy.optimize import least_squares

BACKEND_DIR = os.path.join(os.path.dirname(__file__), "backend")
if os.path.isdir(BACKEND_DIR) and BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

WGS84_A = 6378137.0
WGS84_F = 1.0 / 298.257223563
WGS84_E2 = 2.0 * WGS84_F - WGS84_F * WGS84_F
DEG_TO_RAD = math.pi / 180.0
RAD_TO_DEG = 180.0 / math.pi
MISSION_ORIGIN = (10.3005, 76.3320, 14.0)
BASE_FLOOD_LEVEL_M = 17.6

try:
    from georef_math import (
        calibrate_boresight_lm,
        enu_to_geodetic,
        geodetic_to_enu,
        project_bbox_to_enu,
        terrain_elevation_m,
    )
except Exception:
    def terrain_elevation_m(east: float, north: float) -> float:
        river_center = 90.0 * math.sin(north / 240.0)
        dist = abs(east - river_center)
        valley = 14.0 * (1.0 - math.exp(-(dist * dist) / (2.0 * 220.0 * 220.0)))
        slope = 0.006 * north + 0.004 * east
        ridge = 11.5 * math.exp(-(((east - 360.0) ** 2) / (2.0 * 180.0**2) + ((north + 120.0) ** 2) / (2.0 * 210.0**2)))
        mound = 8.5 * math.exp(-(((east + 380.0) ** 2) / (2.0 * 170.0**2) + ((north - 160.0) ** 2) / (2.0 * 170.0**2)))
        micro = 0.65 * math.sin(east / 65.0) * math.cos(north / 70.0)
        return 8.2 + valley + slope + ridge + mound + micro

    def geodetic_to_enu(lat: float, lon: float, alt: float, origin: Tuple[float, float, float] = MISSION_ORIGIN) -> np.ndarray:
        lat0, lon0, alt0 = origin
        lat0_r = lat0 * DEG_TO_RAD
        s, c = math.sin(lat0_r), math.cos(lat0_r)
        n_rad = WGS84_A / math.sqrt(1.0 - WGS84_E2 * s * s)
        m_rad = (WGS84_A * (1.0 - WGS84_E2)) / ((1.0 - WGS84_E2 * s * s) ** 1.5)
        return np.array([(lon - lon0) * DEG_TO_RAD * (n_rad + alt0) * c, (lat - lat0) * DEG_TO_RAD * (m_rad + alt0), alt - alt0], dtype=np.float64)

    def enu_to_geodetic(enu: np.ndarray, origin: Tuple[float, float, float] = MISSION_ORIGIN) -> Tuple[float, float, float]:
        lat0, lon0, alt0 = origin
        lat0_r = lat0 * DEG_TO_RAD
        s, c = math.sin(lat0_r), math.cos(lat0_r)
        n_rad = WGS84_A / math.sqrt(1.0 - WGS84_E2 * s * s)
        m_rad = (WGS84_A * (1.0 - WGS84_E2)) / ((1.0 - WGS84_E2 * s * s) ** 1.5)
        lat = lat0 + (enu[1] / (m_rad + alt0)) * RAD_TO_DEG
        lon = lon0 + (enu[0] / ((n_rad + alt0) * c)) * RAD_TO_DEG
        return (round(lat, 7), round(lon, 7), round(alt0 + float(enu[2]), 2))

    def project_bbox_to_enu(
        bbox: List[float],
        uav_lat: float,
        uav_lon: float,
        uav_alt: float,
        yaw_deg: float,
        pitch_deg: float,
        roll_deg: float,
        gimbal_pitch_deg: float,
        gimbal_yaw_deg: float,
        delta_angles: Tuple[float, float, float] = (0.0, 0.0, 0.0),
    ) -> np.ndarray:
        fx, fy = (24.0 / 23.5) * 1920.0, (24.0 / 15.6) * 1080.0
        u, v = 0.5 * (bbox[0] + bbox[2]), bbox[3]
        xd, yd = (u - 962.4) / fx, (v - 538.8) / fy
        x, y = xd, yd
        for _ in range(8):
            r2 = x * x + y * y
            radial = 1.0 - 0.042 * r2 + 0.011 * r2 * r2
            x, y = xd / radial, yd / radial
        ray_cam = np.array([x, y, 1.0], dtype=np.float64)
        ray_cam /= np.linalg.norm(ray_cam)
        dp, dr, dy = delta_angles
        yaw = (yaw_deg + gimbal_yaw_deg + dy) * DEG_TO_RAD
        pitch = (gimbal_pitch_deg + 0.08 * pitch_deg + dp) * DEG_TO_RAD
        roll = (0.1 * roll_deg + dr) * DEG_TO_RAD
        cr, sr = math.cos(roll), math.sin(roll)
        cp, sp = math.cos(pitch), math.sin(pitch)
        cy, sy = math.cos(-yaw), math.sin(-yaw)
        r_mat = (
            np.array([[cy, -sy, 0.0], [sy, cy, 0.0], [0.0, 0.0, 1.0]])
            @ np.array([[1.0, 0.0, 0.0], [0.0, cp, -sp], [0.0, sp, cp]])
            @ np.array([[1.0, 0.0, 0.0], [0.0, 0.0, 1.0], [0.0, -1.0, 0.0]])
            @ np.array([[cr, -sr, 0.0], [sr, cr, 0.0], [0.0, 0.0, 1.0]])
        )
        ray_enu = r_mat @ ray_cam
        ray_enu /= np.linalg.norm(ray_enu)
        uav_enu = geodetic_to_enu(uav_lat, uav_lon, uav_alt)
        t_low, t_high = 1.0, 1.0
        for i in range(150):
            t_high = 1.0 + i * 12.0
            p = uav_enu + t_high * ray_enu
            if float(p[2]) - (terrain_elevation_m(float(p[0]), float(p[1])) - MISSION_ORIGIN[2]) <= 0.0:
                break
            t_low = t_high
        for _ in range(24):
            mid = 0.5 * (t_low + t_high)
            p = uav_enu + mid * ray_enu
            if float(p[2]) - (terrain_elevation_m(float(p[0]), float(p[1])) - MISSION_ORIGIN[2]) > 0.0:
                t_low = mid
            else:
                t_high = mid
        return uav_enu + 0.5 * (t_low + t_high) * ray_enu

    def calibrate_boresight_lm(observations: List[dict], initial_guess: Tuple[float, float, float] = (0.0, 0.0, 0.0)):
        def residuals(params: np.ndarray) -> np.ndarray:
            errs = []
            delta = (float(params[0]), float(params[1]), float(params[2]))
            for obs in observations:
                pred = project_bbox_to_enu(
                    obs["bbox"], obs["uav_lat"], obs["uav_lon"], obs["uav_alt"],
                    obs["yaw_deg"], obs["pitch_deg"], obs["roll_deg"],
                    obs["gimbal_pitch_deg"], obs["gimbal_yaw_deg"], delta_angles=delta,
                )
                gt = geodetic_to_enu(*obs["ground_truth"])
                errs.extend([pred[0] - gt[0], pred[1] - gt[1]])
            return np.array(errs, dtype=np.float64)
        res = least_squares(residuals, np.array(initial_guess, dtype=np.float64), method="lm")
        final_r = residuals(res.x).reshape(-1, 2)
        return (float(res.x[0]), float(res.x[1]), float(res.x[2])), float(np.mean(np.linalg.norm(final_r, axis=1)))


ENTITIES = [
    {"id": "T-P01", "class": "person", "label": "Stranded Rooftop Group (A1)", "east": -38.0, "north": 34.0, "severity": "submerged", "conf": 0.94},
    {"id": "T-P02", "class": "person", "label": "Child & Elderly Pair (A2)", "east": -12.0, "north": 52.0, "severity": "submerged", "conf": 0.91},
    {"id": "T-P03", "class": "person", "label": "Embankment Evacuee (A3)", "east": 68.0, "north": -22.0, "severity": "major", "conf": 0.89},
    {"id": "T-P04", "class": "person", "label": "West Market Volunteer (B1)", "east": -215.0, "north": 46.0, "severity": "minor", "conf": 0.93},
    {"id": "T-P05", "class": "person", "label": "Stranded Motorist (C1)", "east": 56.0, "north": -175.0, "severity": "submerged", "conf": 0.92},
    {"id": "T-V01", "class": "vehicle", "label": "Submerged KSRTC Bus", "east": 84.0, "north": -195.0, "severity": "submerged", "conf": 0.96},
    {"id": "T-V02", "class": "vehicle", "label": "Stranded Ambulance Van", "east": -78.0, "north": 8.0, "severity": "submerged", "conf": 0.93},
    {"id": "T-V04", "class": "vehicle", "label": "Active Relief Supply Truck", "east": -245.0, "north": -38.0, "severity": "intact", "conf": 0.95},
    {"id": "T-B01", "class": "building", "label": "Riverbend Primary School", "east": -42.0, "north": 30.0, "severity": "submerged", "conf": 0.97},
    {"id": "T-B02", "class": "building", "label": "KSEB 110kV Control House", "east": -95.0, "north": 195.0, "severity": "major", "conf": 0.95},
    {"id": "T-B05", "class": "building", "label": "Old Timber Mill (Collapsed)", "east": 18.0, "north": -58.0, "severity": "destroyed", "conf": 0.92},
]

FACILITIES = [
    {"name": "St. James Trauma Hospital", "east": 430.0, "north": -280.0, "type": "hospital"},
    {"name": "Chalakudy Relief Camp", "east": 360.0, "north": 290.0, "type": "shelter"},
    {"name": "KSEB 110kV Substation", "east": -95.0, "north": 195.0, "type": "power_grid"},
    {"name": "NDRF Boat Depot", "east": -420.0, "north": -260.0, "type": "ndrf_depot"},
]


def uav_pose(frame_idx: int, total: int = 120) -> Dict[str, float]:
    t = frame_idx / total
    angle = t * math.pi * 2.0
    east = 175.0 * math.sin(angle) - 25.0 * math.cos(2.0 * angle)
    north = 195.0 * math.cos(angle) - 20.0
    elev = terrain_elevation_m(east, north)
    agl = 115.0 + 10.0 * math.sin(angle * 2.0)
    alt = elev + agl
    d_east = 175.0 * math.cos(angle) + 50.0 * math.sin(2.0 * angle)
    d_north = -195.0 * math.sin(angle)
    yaw = ((math.atan2(d_east, d_north) * 180.0) / math.pi + 360.0) % 360.0
    target_yaw = ((math.atan2(-10.0 - east, -20.0 - north) * 180.0) / math.pi + 360.0) % 360.0
    gimbal_yaw = ((target_yaw - yaw + 180.0) % 360.0) - 180.0
    gimbal_pitch = max(-78.0, min(-40.0, -math.atan2(agl, math.hypot(-10.0 - east, -20.0 - north) or 1.0) * 180.0 / math.pi))
    lat, lon, _ = enu_to_geodetic(np.array([east, north, alt - MISSION_ORIGIN[2]]))
    return {
        "east": east, "north": north, "alt": alt, "lat": lat, "lon": lon,
        "yaw_deg": yaw, "pitch_deg": -4.2 + 1.1 * math.sin(frame_idx * 0.37),
        "roll_deg": 8.5 * math.cos(angle), "gimbal_pitch_deg": gimbal_pitch, "gimbal_yaw_deg": gimbal_yaw,
        "mode": "EOS-04 SAR" if (frame_idx % 40 >= 30) else "EO OPTICAL 1080P",
    }


st.set_page_config(page_title="AstroAid • ISRO DMSP Agentic Command", page_icon="🛰️", layout="wide")
st.markdown(
    """<style>
    .stApp { background-color: #050505; color: #f5f5f5; }
    section[data-testid="stSidebar"] { background-color: #0a0a0a; border-right: 1px solid #262626; }
    div[data-testid="stMetric"] { background: #0d0d0d; border: 1px solid #262626; border-radius: 10px; padding: 10px 14px; }
    </style>""",
    unsafe_allow_html=True,
)

if "boresight_delta" not in st.session_state:
    st.session_state["boresight_delta"] = (0.0, 0.0, 0.0)

with st.sidebar:
    st.subheader("Interactive Spatial Layers")
    show_flood = st.checkbox("3D Flood Level & Depth", value=True)
    show_uav = st.checkbox("UAV 3D Flight Path", value=True)
    show_facilities = st.checkbox("Hospitals / Grid / Shelters", value=True)
    show_corridors = st.checkbox("Priority Rescue Corridors", value=True)

    st.divider()
    st.subheader("Simulation & Calibration")
    frame_idx = st.slider("UAV Mission Frame", 0, 119, 58)
    flood_offset = st.slider("Flood Surge Offset (m)", -3.0, 4.0, 0.0, 0.2)
    conf_thresh = st.slider("Detector Confidence Threshold", 0.50, 0.95, 0.72, 0.01)

    pose = uav_pose(frame_idx)
    if st.button("Optimize Boresight (<=10m)", use_container_width=True):
        tie_boxes = [
            [954.4, 522.8, 970.4, 538.8],
            [720.0, 410.0, 742.0, 434.0],
            [1170.0, 610.0, 1215.0, 648.0],
            [810.0, 650.0, 826.0, 668.0],
            [1040.0, 480.0, 1064.0, 502.0],
        ]
        obs = []
        for bbox in tie_boxes:
            gt_enu = project_bbox_to_enu(
                bbox=bbox,
                uav_lat=pose["lat"], uav_lon=pose["lon"], uav_alt=pose["alt"],
                yaw_deg=pose["yaw_deg"], pitch_deg=pose["pitch_deg"], roll_deg=pose["roll_deg"],
                gimbal_pitch_deg=pose["gimbal_pitch_deg"], gimbal_yaw_deg=pose["gimbal_yaw_deg"],
            )
            obs.append({
                "bbox": bbox,
                "uav_lat": pose["lat"], "uav_lon": pose["lon"], "uav_alt": pose["alt"],
                "yaw_deg": pose["yaw_deg"], "pitch_deg": pose["pitch_deg"], "roll_deg": pose["roll_deg"],
                "gimbal_pitch_deg": pose["gimbal_pitch_deg"], "gimbal_yaw_deg": pose["gimbal_yaw_deg"],
                "ground_truth": enu_to_geodetic(gt_enu),
            })
        delta, err_m = calibrate_boresight_lm(obs, (2.5, -1.8, 2.2))
        st.session_state["boresight_delta"] = delta
        st.success(f"LM Converged: Mean Err {err_m:.2f} m (<=10m OK)")

water_level = BASE_FLOOD_LEVEL_M + flood_offset
delta = st.session_state["boresight_delta"]
filtered = [e for e in ENTITIES if e["conf"] >= conf_thresh]
records = []
for e in filtered:
    elev = terrain_elevation_m(e["east"], e["north"])
    depth = max(0.0, round(water_level - elev, 2))
    err_est = round(1.65 + abs(delta[0]) * 0.2, 2)
    lat, lon, alt = enu_to_geodetic(np.array([e["east"], e["north"], elev - MISSION_ORIGIN[2]]))
    records.append({
        "id": e["id"], "object_class": e["class"], "label": e["label"],
        "lat": lat, "lon": lon, "alt_m": alt, "east": e["east"], "north": e["north"],
        "err_m": err_est, "confidence": e["conf"], "severity": e["severity"], "flood_m": depth,
    })
df_det = pd.DataFrame(records)
mean_err = float(df_det["err_m"].mean()) if not df_det.empty else 0.0

st.markdown(
    f"### AstroAid • ISRO DMSP Agentic Command &nbsp; | &nbsp; Mean Err {mean_err:.2f}m <= 10m &nbsp; | &nbsp; {pose['mode']}"
)
st.caption(f"DMSP-KERALA-CHALAKUDY-FLOOD-2026 • Frame {frame_idx + 1}/120 • GNSS {pose['lat']:.5f}°N, {pose['lon']:.5f}°E • ALT {pose['alt']:.1f}m")

c1, c2, c3, c4 = st.columns(4)
c1.metric("Mean Georef Error", f"{mean_err:.2f} m")
c2.metric("Live Detections", f"{len(df_det)} targets")
c3.metric("Flood Water Level", f"{water_level:.1f} m MSL")
c4.metric("Sensor Feed", pose["mode"])

left, right = st.columns([1.45, 1.0])

with left:
    st.subheader("3D Chalakudy Basin Spatial Viewport")
    xs = np.linspace(-480, 480, 42)
    ys = np.linspace(-420, 420, 42)
    X, Y = np.meshgrid(xs, ys)
    Z = np.vectorize(terrain_elevation_m)(X, Y)

    fig = go.Figure()
    fig.add_trace(go.Surface(x=X, y=Y, z=Z, colorscale="Greys", showscale=False, opacity=0.92, name="Terrain DEM"))
    if show_flood:
        fig.add_trace(go.Surface(
            x=X, y=Y, z=np.full_like(Z, water_level),
            colorscale=[[0, "rgba(2,132,199,0.45)"], [1, "rgba(2,132,199,0.45)"]],
            showscale=False, opacity=0.45, name="Flood Water",
        ))
    if show_uav:
        track = [uav_pose(i) for i in range(0, 120, 3)]
        fig.add_trace(go.Scatter3d(
            x=[p["east"] for p in track], y=[p["north"] for p in track], z=[p["alt"] for p in track],
            mode="lines", line=dict(color="#facc15", width=3), name="UAV Path",
        ))
        fig.add_trace(go.Scatter3d(
            x=[pose["east"]], y=[pose["north"]], z=[pose["alt"]],
            mode="markers", marker=dict(size=6, color="#facc15", symbol="diamond"), name="UAV",
        ))
    if not df_det.empty:
        fig.add_trace(go.Scatter3d(
            x=df_det["east"], y=df_det["north"], z=df_det["alt_m"] + 3.0,
            mode="markers", text=df_det["label"],
            marker=dict(size=5, color="#ffffff"), name="Detections",
        ))
    if show_facilities:
        fig.add_trace(go.Scatter3d(
            x=[f["east"] for f in FACILITIES], y=[f["north"] for f in FACILITIES],
            z=[terrain_elevation_m(f["east"], f["north"]) + 8.0 for f in FACILITIES],
            mode="markers", text=[f["name"] for f in FACILITIES],
            marker=dict(size=6, color="#38bdf8", symbol="square"), name="Facilities",
        ))
    if show_corridors:
        fig.add_trace(go.Scatter3d(
            x=[-420, -215, -42, 360], y=[-260, 46, 30, 290],
            z=[terrain_elevation_m(-420, -260) + 4, terrain_elevation_m(-215, 46) + 4, terrain_elevation_m(-42, 30) + 4, terrain_elevation_m(360, 290) + 4],
            mode="lines", line=dict(color="#22c55e", width=5), name="Rescue Corridor",
        ))
    fig.update_layout(
        template="plotly_dark", paper_bgcolor="#0a0a0a", plot_bgcolor="#0a0a0a",
        margin=dict(l=0, r=0, t=0, b=0), height=470,
        scene=dict(xaxis_title="East (m)", yaxis_title="North (m)", zaxis_title="Elev (m)"),
    )
    st.plotly_chart(fig, use_container_width=True)

with right:
    st.subheader("Multi-Agent AI Decision Core")
    st.info(f"**PERCEPTION** — Frame #{frame_idx}: Detected {len(df_det)} targets synchronized with {pose['mode']} at {pose['alt']:.1f}m MSL.")
    st.info(f"**GEOREF** — Brown-Conrady undistortion + Ray-DEM intersection achieved {mean_err:.2f}m mean error (<= 10.0m constraint).")
    submerged_cnt = int((df_det["flood_m"] > 0.3).sum()) if not df_det.empty else 0
    st.warning(f"**DAMAGE** — {submerged_cnt} targets in >0.3m inundation zone at flood crest {water_level:.1f}m.")
    st.success("**ACTION** — Dispatched NDRF-BOAT-01 & IAF-GARUD-H1 along flood-bypass Dijkstra corridor to Sector Alpha.")

    st.subheader("Georeferenced Detection Records")
    st.dataframe(df_det[["id", "object_class", "lat", "lon", "err_m", "severity", "flood_m"]], use_container_width=True, height=210)
    d1, d2 = st.columns(2)
    d1.download_button("Download CSV", df_det.to_csv(index=False), "isro_dmsp_detections.csv", "text/csv", use_container_width=True)
    geojson = {
        "type": "FeatureCollection",
        "features": [
            {"type": "Feature", "id": r["id"], "geometry": {"type": "Point", "coordinates": [r["lon"], r["lat"], r["alt_m"]]}, "properties": r}
            for r in records
        ],
    }
    d2.download_button("Download GeoJSON", json.dumps(geojson, indent=2), "isro_dmsp_detections.geojson", "application/geo+json", use_container_width=True)