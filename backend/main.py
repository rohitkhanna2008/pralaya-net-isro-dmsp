"""
FastAPI Edge Telemetry & Georeferencing Verification Microservice for ISRO DMSP.
Enforces strict input validation on all geodetic, attitude, and bounding-box inputs.
"""

from __future__ import annotations

import math
import os
from typing import List, Tuple

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, field_validator

from georef_math import (
    calibrate_boresight_lm,
    enu_to_geodetic,
    project_bbox_to_enu,
)

app = FastAPI(title="ISRO DMSP Edge Georeferencing API", version="1.0.0")

allowed_origins = os.getenv("DMSP_ALLOWED_ORIGINS", "http://localhost:5173,http://localhost:4173").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in allowed_origins if o.strip()],
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


class ProjectionRequest(BaseModel):
    bbox: List[float] = Field(..., min_length=4, max_length=4)
    uav_lat: float = Field(..., ge=-90.0, le=90.0)
    uav_lon: float = Field(..., ge=-180.0, le=180.0)
    uav_alt: float = Field(..., ge=-400.0, le=20000.0)
    yaw_deg: float = Field(..., ge=-360.0, le=360.0)
    pitch_deg: float = Field(..., ge=-90.0, le=90.0)
    roll_deg: float = Field(..., ge=-180.0, le=180.0)
    gimbal_pitch_deg: float = Field(..., ge=-90.0, le=15.0)
    gimbal_yaw_deg: float = Field(..., ge=-180.0, le=180.0)

    @field_validator("bbox")
    @classmethod
    def validate_bbox(cls, v: List[float]) -> List[float]:
        if not all(math.isfinite(x) for x in v):
            raise ValueError("Bounding box coordinates must be finite numbers.")
        if v[2] <= v[0] or v[3] <= v[1]:
            raise ValueError("Bounding box must satisfy x_max > x_min and y_max > y_min.")
        if v[0] < 0 or v[1] < 0 or v[2] > 7680 or v[3] > 4320:
            raise ValueError("Bounding box coordinates out of sensor bounds.")
        return v


class TiePoint(ProjectionRequest):
    ground_truth: Tuple[float, float, float]

    @field_validator("ground_truth")
    @classmethod
    def validate_ground_truth(cls, v: Tuple[float, float, float]) -> Tuple[float, float, float]:
        lat, lon, alt = v
        if not (math.isfinite(lat) and -90.0 <= lat <= 90.0):
            raise ValueError("Ground truth latitude out of bounds.")
        if not (math.isfinite(lon) and -180.0 <= lon <= 180.0):
            raise ValueError("Ground truth longitude out of bounds.")
        if not (math.isfinite(alt) and -400.0 <= alt <= 9000.0):
            raise ValueError("Ground truth altitude out of bounds.")
        return v


@app.get("/health")
def health():
    return {"status": "ok", "engine": "isro-dmsp-georef-lm"}


@app.post("/georeference")
def georeference_bbox(req: ProjectionRequest):
    enu = project_bbox_to_enu(
        req.bbox,
        req.uav_lat,
        req.uav_lon,
        req.uav_alt,
        req.yaw_deg,
        req.pitch_deg,
        req.roll_deg,
        req.gimbal_pitch_deg,
        req.gimbal_yaw_deg,
    )
    lat, lon, alt = enu_to_geodetic(enu)
    return {"world_coordinates": [lat, lon, alt]}


@app.post("/calibrate")
def calibrate_boresight(tie_points: List[TiePoint] = Field(..., min_length=1, max_length=200)):
    obs = [tp.model_dump() for tp in tie_points]
    delta, mean_err = calibrate_boresight_lm(obs)
    return {
        "delta_pitch_deg": round(delta[0], 4),
        "delta_roll_deg": round(delta[1], 4),
        "delta_yaw_deg": round(delta[2], 4),
        "mean_positional_error_m": round(mean_err, 3),
        "constraint_le_10m": mean_err <= 10.0,
    }
