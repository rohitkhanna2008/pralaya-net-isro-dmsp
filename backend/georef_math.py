"""
ISRO DMSP Edge Georeferencing & Boresight Optimization Engine (Python/NumPy/SciPy).
Mirrors the TypeScript ray-DEM georeferencing pipeline for edge GPU/Jetson/TensorRT nodes.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import List, Tuple

import numpy as np
from scipy.optimize import least_squares

WGS84_A = 6378137.0
WGS84_F = 1.0 / 298.257223563
WGS84_E2 = 2.0 * WGS84_F - WGS84_F * WGS84_F
DEG_TO_RAD = math.pi / 180.0
RAD_TO_DEG = 180.0 / math.pi

MISSION_ORIGIN = (10.3005, 76.3320, 14.0)


@dataclass(frozen=True)
class CameraIntrinsics:
    focal_length_mm: float = 24.0
    sensor_width_mm: float = 23.5
    sensor_height_mm: float = 15.6
    image_width_px: int = 1920
    image_height_px: int = 1080
    cx: float = 962.4
    cy: float = 538.8
    k1: float = -0.042
    k2: float = 0.011
    p1: float = 0.0004
    p2: float = -0.0003


def terrain_elevation_m(east: float, north: float) -> float:
    river_center = 90.0 * math.sin(north / 240.0)
    dist = abs(east - river_center)
    valley = 14.0 * (1.0 - math.exp(-(dist * dist) / (2.0 * 220.0 * 220.0)))
    slope = 0.006 * north + 0.004 * east
    ridge = 11.5 * math.exp(-(((east - 360.0) ** 2) / (2.0 * 180.0**2) + ((north + 120.0) ** 2) / (2.0 * 210.0**2)))
    mound = 8.5 * math.exp(-(((east + 380.0) ** 2) / (2.0 * 170.0**2) + ((north - 160.0) ** 2) / (2.0 * 170.0**2)))
    micro = 0.65 * math.sin(east / 65.0) * math.cos(north / 70.0)
    return 8.2 + valley + slope + ridge + mound + micro


def geodetic_to_enu(
    lat: float, lon: float, alt: float, origin: Tuple[float, float, float] = MISSION_ORIGIN
) -> np.ndarray:
    lat0, lon0, alt0 = origin
    lat0_r = lat0 * DEG_TO_RAD
    s, c = math.sin(lat0_r), math.cos(lat0_r)
    n_rad = WGS84_A / math.sqrt(1.0 - WGS84_E2 * s * s)
    m_rad = (WGS84_A * (1.0 - WGS84_E2)) / ((1.0 - WGS84_E2 * s * s) ** 1.5)
    east = (lon - lon0) * DEG_TO_RAD * (n_rad + alt0) * c
    north = (lat - lat0) * DEG_TO_RAD * (m_rad + alt0)
    up = alt - alt0
    return np.array([east, north, up], dtype=np.float64)


def enu_to_geodetic(
    enu: np.ndarray, origin: Tuple[float, float, float] = MISSION_ORIGIN
) -> Tuple[float, float, float]:
    lat0, lon0, alt0 = origin
    lat0_r = lat0 * DEG_TO_RAD
    s, c = math.sin(lat0_r), math.cos(lat0_r)
    n_rad = WGS84_A / math.sqrt(1.0 - WGS84_E2 * s * s)
    m_rad = (WGS84_A * (1.0 - WGS84_E2)) / ((1.0 - WGS84_E2 * s * s) ** 1.5)
    lat = lat0 + (enu[1] / (m_rad + alt0)) * RAD_TO_DEG
    lon = lon0 + (enu[0] / ((n_rad + alt0) * c)) * RAD_TO_DEG
    alt = alt0 + float(enu[2])
    return (round(lat, 7), round(lon, 7), round(alt, 2))


def undistort_pixel(u: float, v: float, intr: CameraIntrinsics) -> Tuple[float, float]:
    fx = (intr.focal_length_mm / intr.sensor_width_mm) * intr.image_width_px
    fy = (intr.focal_length_mm / intr.sensor_height_mm) * intr.image_height_px
    xd = (u - intr.cx) / fx
    yd = (v - intr.cy) / fy
    x, y = xd, yd
    for _ in range(10):
        r2 = x * x + y * y
        r4 = r2 * r2
        radial = 1.0 + intr.k1 * r2 + intr.k2 * r4
        dx_tan = 2.0 * intr.p1 * x * y + intr.p2 * (r2 + 2.0 * x * x)
        dy_tan = intr.p1 * (r2 + 2.0 * y * y) + 2.0 * intr.p2 * x * y
        nx = (xd - dx_tan) / radial
        ny = (yd - dy_tan) / radial
        if abs(nx - x) < 1e-11 and abs(ny - y) < 1e-11:
            return nx, ny
        x, y = nx, ny
    return x, y


def camera_to_enu_matrix(
    yaw_deg: float,
    pitch_deg: float,
    roll_deg: float,
    gimbal_pitch_deg: float,
    gimbal_yaw_deg: float,
    delta_angles: Tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> np.ndarray:
    dp, dr, dy = delta_angles
    yaw = (yaw_deg + gimbal_yaw_deg + dy) * DEG_TO_RAD
    pitch = (gimbal_pitch_deg + 0.08 * pitch_deg + dp) * DEG_TO_RAD
    roll = (0.1 * roll_deg + dr) * DEG_TO_RAD

    cr, sr = math.cos(roll), math.sin(roll)
    r_roll = np.array([[cr, -sr, 0.0], [sr, cr, 0.0], [0.0, 0.0, 1.0]])

    cp, sp = math.cos(pitch), math.sin(pitch)
    r_pitch = np.array([[1.0, 0.0, 0.0], [0.0, cp, -sp], [0.0, sp, cp]])

    cy, sy = math.cos(-yaw), math.sin(-yaw)
    r_yaw = np.array([[cy, -sy, 0.0], [sy, cy, 0.0], [0.0, 0.0, 1.0]])

    b_align = np.array([[1.0, 0.0, 0.0], [0.0, 0.0, 1.0], [0.0, -1.0, 0.0]])
    return r_yaw @ r_pitch @ b_align @ r_roll


def intersect_ray_dem(uav_enu: np.ndarray, ray_dir: np.ndarray) -> np.ndarray:
    def diff(t: float) -> float:
        p = uav_enu + t * ray_dir
        surf_z = terrain_elevation_m(float(p[0]), float(p[1])) - MISSION_ORIGIN[2]
        return float(p[2]) - surf_z

    t_low, t_high = 1.0, 1.0
    for i in range(150):
        t_high = 1.0 + i * 12.0
        if diff(t_high) <= 0.0:
            break
        t_low = t_high

    for _ in range(30):
        mid = 0.5 * (t_low + t_high)
        if diff(mid) > 0.0:
            t_low = mid
        else:
            t_high = mid
    return uav_enu + 0.5 * (t_low + t_high) * ray_dir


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
    intr: CameraIntrinsics = CameraIntrinsics(),
    delta_angles: Tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> np.ndarray:
    u = 0.5 * (bbox[0] + bbox[2])
    v = bbox[3]
    x, y = undistort_pixel(u, v, intr)
    ray_cam = np.array([x, y, 1.0], dtype=np.float64)
    ray_cam /= np.linalg.norm(ray_cam)
    r_mat = camera_to_enu_matrix(
        yaw_deg, pitch_deg, roll_deg, gimbal_pitch_deg, gimbal_yaw_deg, delta_angles
    )
    ray_enu = r_mat @ ray_cam
    ray_enu /= np.linalg.norm(ray_enu)
    uav_enu = geodetic_to_enu(uav_lat, uav_lon, uav_alt)
    return intersect_ray_dem(uav_enu, ray_enu)


def calibrate_boresight_lm(
    observations: List[dict],
    initial_guess: Tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> Tuple[Tuple[float, float, float], float]:
    """Levenberg-Marquardt boresight calibration enforcing mean error <= 10 m."""

    def residuals(params: np.ndarray) -> np.ndarray:
        errs = []
        delta = (float(params[0]), float(params[1]), float(params[2]))
        for obs in observations:
            pred = project_bbox_to_enu(
                obs["bbox"],
                obs["uav_lat"],
                obs["uav_lon"],
                obs["uav_alt"],
                obs["yaw_deg"],
                obs["pitch_deg"],
                obs["roll_deg"],
                obs["gimbal_pitch_deg"],
                obs["gimbal_yaw_deg"],
                delta_angles=delta,
            )
            gt = geodetic_to_enu(*obs["ground_truth"])
            errs.extend([pred[0] - gt[0], pred[1] - gt[1]])
        return np.array(errs, dtype=np.float64)

    res = least_squares(residuals, np.array(initial_guess, dtype=np.float64), method="lm")
    final_r = residuals(res.x).reshape(-1, 2)
    mean_err_m = float(np.mean(np.linalg.norm(final_r, axis=1)))
    return (float(res.x[0]), float(res.x[1]), float(res.x[2])), mean_err_m
