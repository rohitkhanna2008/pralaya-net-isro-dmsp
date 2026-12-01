import numpy as np
from georef_math import (
    MISSION_ORIGIN,
    calibrate_boresight_lm,
    camera_to_enu_matrix,
    enu_to_geodetic,
    geodetic_to_enu,
    project_bbox_to_enu,
    terrain_elevation_m,
)


def test_python_enu_roundtrip():
    enu = np.array([140.5, -92.3, 18.2])
    lat, lon, alt = enu_to_geodetic(enu)
    back = geodetic_to_enu(lat, lon, alt)
    assert np.linalg.norm(back - enu) < 0.05


def test_python_nadir_projection_accuracy():
    east, north = 12.0, -8.0
    ground_alt = terrain_elevation_m(east, north)
    uav_lat, uav_lon, uav_alt = enu_to_geodetic(
        np.array([east, north, ground_alt + 120.0 - MISSION_ORIGIN[2]])
    )

    enu = project_bbox_to_enu(
        bbox=[954.4, 522.8, 970.4, 538.8],
        uav_lat=uav_lat,
        uav_lon=uav_lon,
        uav_alt=uav_alt,
        yaw_deg=0.0,
        pitch_deg=0.0,
        roll_deg=0.0,
        gimbal_pitch_deg=-90.0,
        gimbal_yaw_deg=0.0,
    )
    err = np.hypot(enu[0] - east, enu[1] - north)
    assert err < 0.5
    assert camera_to_enu_matrix(0, 0, 0, -90, 0).shape == (3, 3)


def test_python_lm_boresight_calibration():
    uav_lat, uav_lon, uav_alt = enu_to_geodetic(np.array([0.0, 0.0, 125.0]))
    tie_pixels = [
        [954.4, 522.8, 970.4, 538.8],
        [720.0, 410.0, 740.0, 430.0],
        [1180.0, 620.0, 1200.0, 640.0],
        [810.0, 660.0, 830.0, 680.0],
    ]
    obs = []
    for bbox in tie_pixels:
        gt_enu = project_bbox_to_enu(
            bbox=bbox,
            uav_lat=uav_lat,
            uav_lon=uav_lon,
            uav_alt=uav_alt,
            yaw_deg=15.0,
            pitch_deg=-2.0,
            roll_deg=1.0,
            gimbal_pitch_deg=-65.0,
            gimbal_yaw_deg=0.0,
        )
        obs.append(
            {
                "bbox": bbox,
                "uav_lat": uav_lat,
                "uav_lon": uav_lon,
                "uav_alt": uav_alt,
                "yaw_deg": 15.0,
                "pitch_deg": -2.0,
                "roll_deg": 1.0,
                "gimbal_pitch_deg": -65.0,
                "gimbal_yaw_deg": 0.0,
                "ground_truth": enu_to_geodetic(gt_enu),
            }
        )

    delta, mean_err = calibrate_boresight_lm(obs, initial_guess=(2.5, -1.8, 2.2))
    assert mean_err < 0.05
    assert all(abs(d) < 0.01 for d in delta)
