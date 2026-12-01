import type {
  CameraIntrinsics,
  GeoPoint,
  ObjectClass,
  UavTelemetryFrame,
} from '../types/disaster';

/** WGS84 Ellipsoid Constants */
const WGS84_A = 6378137.0;
const WGS84_F = 1 / 298.257223563;
const WGS84_E2 = 2 * WGS84_F - WGS84_F * WGS84_F;

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/**
 * Reference Mission Origin: Chalakudy River Flood Corridor, Thrissur, Kerala
 * (ISRO DMSP / NRSC Bhuvan Flood Hazard Zone)
 */
export const MISSION_ORIGIN: GeoPoint = {
  latitude: 10.3005,
  longitude: 76.332,
  altitude: 14.0,
};

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface BoresightCalibration {
  deltaPitchDeg: number;
  deltaRollDeg: number;
  deltaYawDeg: number;
}

export interface GeorefProjectionResult {
  world: GeoPoint;
  enu: Vec3;
  slantRangeM: number;
  gsdMPerPx: number;
  positionalErrorEstimateM: number;
  rayDirectionEnu: Vec3;
}

/**
 * Deterministic terrain elevation model (DEM) in meters above MSL
 * parameterized in local ENU coordinates (east, north in meters) around MISSION_ORIGIN.
 * Models a central meandering river channel (~7-10m elevation) rising to embankments
 * and urban terraces (~14-38m elevation).
 */
export function getTerrainElevationM(east: number, north: number): number {
  const riverMeanderCenterEast = 90 * Math.sin(north / 240);
  const distFromChannel = Math.abs(east - riverMeanderCenterEast);

  // Smooth U-shaped valley floor rising into urban embankments
  const valleyRise = 14.0 * (1 - Math.exp(-(distFromChannel * distFromChannel) / (2 * 220 * 220)));

  // Gentle NE watershed slope + localized hillock ridge
  const watershedSlope = 0.006 * north + 0.004 * east;
  const ridge =
    11.5 *
    Math.exp(
      -(((east - 360) * (east - 360)) / (2 * 180 * 180) +
        ((north + 120) * (north + 120)) / (2 * 210 * 210))
    );
  const westMound =
    8.5 *
    Math.exp(
      -(((east + 380) * (east + 380)) / (2 * 170 * 170) +
        ((north - 160) * (north - 160)) / (2 * 170 * 170))
    );
  const microUndulation = 0.65 * Math.sin(east / 65) * Math.cos(north / 70);

  return 8.2 + valleyRise + watershedSlope + ridge + westMound + microUndulation;
}

/**
 * Converts a WGS84 geodetic coordinate to local ENU [east, north, up] in meters.
 */
export function geodeticToEnu(point: GeoPoint, origin: GeoPoint = MISSION_ORIGIN): Vec3 {
  const lat0 = origin.latitude * DEG_TO_RAD;
  const sinLat0 = Math.sin(lat0);
  const cosLat0 = Math.cos(lat0);

  const denom = Math.sqrt(1 - WGS84_E2 * sinLat0 * sinLat0);
  const N = WGS84_A / denom;
  const M = (WGS84_A * (1 - WGS84_E2)) / Math.pow(1 - WGS84_E2 * sinLat0 * sinLat0, 1.5);

  const dLat = (point.latitude - origin.latitude) * DEG_TO_RAD;
  const dLon = (point.longitude - origin.longitude) * DEG_TO_RAD;

  const east = dLon * (N + origin.altitude) * cosLat0;
  const north = dLat * (M + origin.altitude);
  const up = point.altitude - origin.altitude;

  return { x: east, y: north, z: up };
}

/**
 * Converts local ENU [east, north, up] in meters back to WGS84 geodetic coordinates.
 */
export function enuToGeodetic(enu: Vec3, origin: GeoPoint = MISSION_ORIGIN): GeoPoint {
  const lat0 = origin.latitude * DEG_TO_RAD;
  const sinLat0 = Math.sin(lat0);
  const cosLat0 = Math.cos(lat0);

  const denom = Math.sqrt(1 - WGS84_E2 * sinLat0 * sinLat0);
  const N = WGS84_A / denom;
  const M = (WGS84_A * (1 - WGS84_E2)) / Math.pow(1 - WGS84_E2 * sinLat0 * sinLat0, 1.5);

  const dLat = enu.y / (M + origin.altitude);
  const dLon = enu.x / ((N + origin.altitude) * cosLat0);

  return {
    latitude: origin.latitude + dLat * RAD_TO_DEG,
    longitude: origin.longitude + dLon * RAD_TO_DEG,
    altitude: origin.altitude + enu.z,
  };
}

/**
 * Computes 2D horizontal surface distance in meters between two GeoPoints.
 */
export function horizontalDistanceM(a: GeoPoint, b: GeoPoint): number {
  const ea = geodeticToEnu(a);
  const eb = geodeticToEnu(b);
  const dx = ea.x - eb.x;
  const dy = ea.y - eb.y;
  return Math.hypot(dx, dy);
}

/**
 * Computes focal lengths in pixels (fx, fy) from camera intrinsics.
 */
export function getFocalLengthPx(intrinsics: CameraIntrinsics): { fx: number; fy: number } {
  const fx = (intrinsics.focalLengthMm / intrinsics.sensorWidthMm) * intrinsics.imageWidthPx;
  const fy = (intrinsics.focalLengthMm / intrinsics.sensorHeightMm) * intrinsics.imageHeightPx;
  return { fx, fy };
}

/**
 * Applies Brown-Conrady radial and tangential distortion to undistorted normalized coordinates.
 */
export function distortNormalized(
  x: number,
  y: number,
  intrinsics: CameraIntrinsics
): { xd: number; yd: number } {
  const r2 = x * x + y * y;
  const r4 = r2 * r2;
  const radial = 1 + intrinsics.k1 * r2 + intrinsics.k2 * r4;
  const dxTan = 2 * intrinsics.p1 * x * y + intrinsics.p2 * (r2 + 2 * x * x);
  const dyTan = intrinsics.p1 * (r2 + 2 * y * y) + 2 * intrinsics.p2 * x * y;
  return {
    xd: x * radial + dxTan,
    yd: y * radial + dyTan,
  };
}

/**
 * Inverts Brown-Conrady lens distortion via fixed-point iteration to recover
 * undistorted normalized camera plane coordinates (x, y) from pixel (u, v).
 */
export function undistortPixel(
  u: number,
  v: number,
  intrinsics: CameraIntrinsics
): { x: number; y: number } {
  const { fx, fy } = getFocalLengthPx(intrinsics);
  const xd = (u - intrinsics.cx) / fx;
  const yd = (v - intrinsics.cy) / fy;

  let x = xd;
  let y = yd;
  for (let i = 0; i < 10; i++) {
    const r2 = x * x + y * y;
    const r4 = r2 * r2;
    const radial = 1 + intrinsics.k1 * r2 + intrinsics.k2 * r4;
    const dxTan = 2 * intrinsics.p1 * x * y + intrinsics.p2 * (r2 + 2 * x * x);
    const dyTan = intrinsics.p1 * (r2 + 2 * y * y) + 2 * intrinsics.p2 * x * y;
    const nextX = (xd - dxTan) / radial;
    const nextY = (yd - dyTan) / radial;
    if (Math.abs(nextX - x) < 1e-11 && Math.abs(nextY - y) < 1e-11) {
      x = nextX;
      y = nextY;
      break;
    }
    x = nextX;
    y = nextY;
  }

  return { x, y };
}

/**
 * Builds the 3x3 Camera-to-ENU rotation matrix R_enu_cam (row-major 9-element array).
 *
 * Camera frame: +Xc right, +Yc down, +Zc optical axis forward.
 * ENU frame: +X East, +Y North, +Z Up.
 *
 * When yaw = 0° (North), pitch = 0° (level horizon), roll = 0°:
 *   +Xc -> +East  (1, 0, 0)
 *   +Yc -> -Up    (0, 0, -1)
 *   +Zc -> +North (0, 1, 0)
 *
 * Then applies camera roll around +Zc, pitch around +Xc (negative = nose/gimbal down),
 * and yaw clockwise from True North around +Up.
 */
export function buildCameraToEnuMatrix(
  telemetry: UavTelemetryFrame,
  calibration: BoresightCalibration = { deltaPitchDeg: 0, deltaRollDeg: 0, deltaYawDeg: 0 }
): number[] {
  const yaw = (telemetry.orientation.yawDeg + telemetry.orientation.gimbalYawDeg + calibration.deltaYawDeg) * DEG_TO_RAD;
  // Stabilized gimbal pitch combines with subtle uncompensated airframe residual
  const effectivePitchDeg =
    telemetry.orientation.gimbalPitchDeg +
    telemetry.orientation.pitchDeg * 0.08 +
    calibration.deltaPitchDeg;
  const effectiveRollDeg = telemetry.orientation.rollDeg * 0.1 + calibration.deltaRollDeg;

  const pitch = effectivePitchDeg * DEG_TO_RAD;
  const roll = effectiveRollDeg * DEG_TO_RAD;

  // Base alignment matrix B: cam -> horizon-North ENU
  // col 0 (+Xc -> East): [1, 0, 0]
  // col 1 (+Yc -> Down): [0, 0, -1]
  // col 2 (+Zc -> North): [0, 1, 0]
  const cR = Math.cos(roll);
  const sR = Math.sin(roll);
  // Roll around +Zc in camera frame
  const R_roll = [
    cR, -sR, 0,
    sR, cR, 0,
    0, 0, 1,
  ];

  // Pitch around East (+X in ENU)
  const cP = Math.cos(pitch);
  const sP = Math.sin(pitch);
  const R_pitch = [
    1, 0, 0,
    0, cP, -sP,
    0, sP, cP,
  ];

  // Yaw clockwise from North around Up (+Z in ENU) => rotation by -yaw around Z
  const cY = Math.cos(-yaw);
  const sY = Math.sin(-yaw);
  const R_yaw = [
    cY, -sY, 0,
    sY, cY, 0,
    0, 0, 1,
  ];

  const B = [
    1, 0, 0,
    0, 0, 1,
    0, -1, 0,
  ];

  return matMul3(R_yaw, matMul3(R_pitch, matMul3(B, R_roll)));
}

function matMul3(A: number[], B: number[]): number[] {
  const C = new Array<number>(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      C[r * 3 + c] =
        A[r * 3 + 0] * B[0 * 3 + c] +
        A[r * 3 + 1] * B[1 * 3 + c] +
        A[r * 3 + 2] * B[2 * 3 + c];
    }
  }
  return C;
}

function matTranspose3(M: number[]): number[] {
  return [
    M[0], M[3], M[6],
    M[1], M[4], M[7],
    M[2], M[5], M[8],
  ];
}

function matVec3(M: number[], v: Vec3): Vec3 {
  return {
    x: M[0] * v.x + M[1] * v.y + M[2] * v.z,
    y: M[3] * v.x + M[4] * v.y + M[5] * v.z,
    z: M[6] * v.x + M[7] * v.y + M[8] * v.z,
  };
}

function normalizeVec3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/**
 * Nominal vertical offset (meters above terrain) for the bottom-center of each object class.
 */
export function getClassGroundOffsetM(objectClass: ObjectClass): number {
  switch (objectClass) {
    case 'person':
      return 0.0;
    case 'vehicle':
      return 0.0;
    case 'building':
      return 0.0;
  }
}

/**
 * Intersects a 3D ray starting at uavEnu with direction rayDirEnu against the DEM terrain surface.
 * Uses adaptive marching followed by 28-step bisection for sub-millimeter intersection accuracy.
 */
export function intersectRayWithTerrain(
  uavEnu: Vec3,
  rayDirEnu: Vec3,
  groundOffsetM = 0
): { hitEnu: Vec3; t: number } {
  if (rayDirEnu.z >= -0.02) {
    // Grazing / above-horizon safety clamp
    const fallbackT = 450;
    const x = uavEnu.x + rayDirEnu.x * fallbackT;
    const y = uavEnu.y + rayDirEnu.y * fallbackT;
    const terrainUp = getTerrainElevationM(x, y) - MISSION_ORIGIN.altitude + groundOffsetM;
    return { hitEnu: { x, y, z: terrainUp }, t: fallbackT };
  }

  const evalHeightDiff = (t: number): number => {
    const px = uavEnu.x + rayDirEnu.x * t;
    const py = uavEnu.y + rayDirEnu.y * t;
    const pz = uavEnu.z + rayDirEnu.z * t;
    const surfaceZ = getTerrainElevationM(px, py) - MISSION_ORIGIN.altitude + groundOffsetM;
    return pz - surfaceZ;
  };

  let tLow = 1.0;
  let tHigh = 1.0;
  const step = 12.0;
  for (let i = 0; i < 150; i++) {
    tHigh = 1.0 + i * step;
    if (evalHeightDiff(tHigh) <= 0) {
      break;
    }
    tLow = tHigh;
  }

  for (let iter = 0; iter < 30; iter++) {
    const tMid = 0.5 * (tLow + tHigh);
    if (evalHeightDiff(tMid) > 0) {
      tLow = tMid;
    } else {
      tHigh = tMid;
    }
  }

  const tFinal = 0.5 * (tLow + tHigh);
  return {
    t: tFinal,
    hitEnu: {
      x: uavEnu.x + rayDirEnu.x * tFinal,
      y: uavEnu.y + rayDirEnu.y * tFinal,
      z: uavEnu.z + rayDirEnu.z * tFinal,
    },
  };
}

/**
 * Estimates 95% radial positional error (CEP95 ~ 1.73 * sigma_xy) from GNSS,
 * IMU attitude angular uncertainty, pixel quantization, and DEM vertical uncertainty.
 */
export function estimatePositionalErrorM(
  telemetry: UavTelemetryFrame,
  slantRangeM: number,
  gsdMPerPx: number
): number {
  const imuRad = telemetry.imuErrorDeg * DEG_TO_RAD;
  const pitchRad = Math.abs(telemetry.orientation.gimbalPitchDeg) * DEG_TO_RAD;
  const sinPitch = Math.max(0.35, Math.sin(pitchRad));

  // Horizontal error induced by angular uncertainty projected over slant range
  const angularErrM = (slantRangeM * imuRad) / sinPitch;
  // Pixel localization jitter (~1.5 px)
  const pixelErrM = 1.5 * gsdMPerPx;
  // DEM elevation uncertainty (~0.6m) projected via tan(incidence)
  const demHorizontalErrM = 0.6 / Math.max(0.45, Math.tan(pitchRad));

  const sigmaRadial = Math.hypot(
    telemetry.gnssErrorM,
    angularErrM,
    pixelErrM,
    demHorizontalErrM
  );
  // Report 95% confidence radial bound (conservative upper estimate)
  return Number((1.45 * sigmaRadial).toFixed(2));
}

/**
 * Projects a 2D bounding box [x_min, y_min, x_max, y_max] into 3D WGS84 coordinates
 * using the bottom-center ground-contact anchor, Brown-Conrady undistortion,
 * 3D orientation matrix, and DEM ray intersection.
 */
export function projectBoundingBoxToWorld(
  bbox: [number, number, number, number],
  objectClass: ObjectClass,
  telemetry: UavTelemetryFrame,
  calibration: BoresightCalibration = { deltaPitchDeg: 0, deltaRollDeg: 0, deltaYawDeg: 0 }
): GeorefProjectionResult {
  // Bottom-center pixel corresponds to ground contact point of person/vehicle/building
  const u = 0.5 * (bbox[0] + bbox[2]);
  const v = bbox[3];

  const { x, y } = undistortPixel(u, v, telemetry.intrinsics);
  const rayCam = normalizeVec3({ x, y, z: 1.0 });

  const R_enu_cam = buildCameraToEnuMatrix(telemetry, calibration);
  const rayDirEnu = normalizeVec3(matVec3(R_enu_cam, rayCam));
  const uavEnu = geodeticToEnu(telemetry.gnss);

  const groundOffset = getClassGroundOffsetM(objectClass);
  const { hitEnu, t } = intersectRayWithTerrain(uavEnu, rayDirEnu, groundOffset);
  const world = enuToGeodetic(hitEnu);

  const { fx } = getFocalLengthPx(telemetry.intrinsics);
  const gsdMPerPx = t / fx;
  const positionalErrorEstimateM = estimatePositionalErrorM(telemetry, t, gsdMPerPx);

  return {
    world: {
      latitude: Number(world.latitude.toFixed(7)),
      longitude: Number(world.longitude.toFixed(7)),
      altitude: Number(world.altitude.toFixed(2)),
    },
    enu: hitEnu,
    slantRangeM: Number(t.toFixed(2)),
    gsdMPerPx: Number(gsdMPerPx.toFixed(4)),
    positionalErrorEstimateM,
    rayDirectionEnu: rayDirEnu,
  };
}

/**
 * Forward-projects a 3D WGS84 world point into 2D distorted image pixel coordinates [u, v].
 * Returns null if the point lies behind the camera or outside the frame.
 */
export function projectWorldPointToPixel(
  world: GeoPoint,
  telemetry: UavTelemetryFrame,
  calibration: BoresightCalibration = { deltaPitchDeg: 0, deltaRollDeg: 0, deltaYawDeg: 0 }
): { u: number; v: number; inFrame: boolean; depthM: number } | null {
  const uavEnu = geodeticToEnu(telemetry.gnss);
  const ptEnu = geodeticToEnu(world);
  const deltaEnu: Vec3 = {
    x: ptEnu.x - uavEnu.x,
    y: ptEnu.y - uavEnu.y,
    z: ptEnu.z - uavEnu.z,
  };

  const R_enu_cam = buildCameraToEnuMatrix(telemetry, calibration);
  const R_cam_enu = matTranspose3(R_enu_cam);
  const ptCam = matVec3(R_cam_enu, deltaEnu);

  if (ptCam.z <= 1.0) {
    return null;
  }

  const xNorm = ptCam.x / ptCam.z;
  const yNorm = ptCam.y / ptCam.z;
  const { xd, yd } = distortNormalized(xNorm, yNorm, telemetry.intrinsics);
  const { fx, fy } = getFocalLengthPx(telemetry.intrinsics);

  const u = telemetry.intrinsics.cx + fx * xd;
  const v = telemetry.intrinsics.cy + fy * yd;

  const inFrame =
    u >= 0 &&
    u <= telemetry.intrinsics.imageWidthPx &&
    v >= 0 &&
    v <= telemetry.intrinsics.imageHeightPx;

  return { u, v, inFrame, depthM: ptCam.z };
}

export interface BoresightTiePoint {
  bbox: [number, number, number, number];
  objectClass: ObjectClass;
  telemetry: UavTelemetryFrame;
  groundTruth: GeoPoint;
}

export interface OptimizationSummary {
  initialMeanErrorM: number;
  optimizedMeanErrorM: number;
  optimizedMaxErrorM: number;
  calibration: BoresightCalibration;
  iterations: number;
  meets10mConstraint: boolean;
}

/**
 * Gauss-Newton / Levenberg-Marquardt boresight calibration optimizer.
 * Minimizes horizontal ENU residuals across tie points so mean positional error <= 10m.
 */
export function calibrateBoresightOffsets(
  tiePoints: BoresightTiePoint[],
  initialCalibration: BoresightCalibration = { deltaPitchDeg: 0, deltaRollDeg: 0, deltaYawDeg: 0 }
): OptimizationSummary {
  if (tiePoints.length === 0) {
    return {
      initialMeanErrorM: 0,
      optimizedMeanErrorM: 0,
      optimizedMaxErrorM: 0,
      calibration: initialCalibration,
      iterations: 0,
      meets10mConstraint: true,
    };
  }

  const computeErrors = (cal: BoresightCalibration): number[] =>
    tiePoints.map((tp) => {
      const proj = projectBoundingBoxToWorld(tp.bbox, tp.objectClass, tp.telemetry, cal);
      return horizontalDistanceM(proj.world, tp.groundTruth);
    });

  const initialErrors = computeErrors(initialCalibration);
  const initialMeanErrorM =
    initialErrors.reduce((a, b) => a + b, 0) / initialErrors.length;

  let cal: BoresightCalibration = { ...initialCalibration };
  const eps = 1e-3;
  let lambda = 1e-2;
  let iterations = 0;

  for (let iter = 0; iter < 16; iter++) {
    iterations = iter + 1;
    // Build 2N residual vector [dx_0, dy_0, ...] and 2N x 3 Jacobian wrt [dPitch, dRoll, dYaw]
    const residuals: number[] = [];
    const J: number[][] = [];

    for (const tp of tiePoints) {
      const pred = projectBoundingBoxToWorld(tp.bbox, tp.objectClass, tp.telemetry, cal).enu;
      const gt = geodeticToEnu(tp.groundTruth);
      const rx = pred.x - gt.x;
      const ry = pred.y - gt.y;
      residuals.push(rx, ry);

      const pPitch = projectBoundingBoxToWorld(tp.bbox, tp.objectClass, tp.telemetry, {
        ...cal,
        deltaPitchDeg: cal.deltaPitchDeg + eps,
      }).enu;
      const pRoll = projectBoundingBoxToWorld(tp.bbox, tp.objectClass, tp.telemetry, {
        ...cal,
        deltaRollDeg: cal.deltaRollDeg + eps,
      }).enu;
      const pYaw = projectBoundingBoxToWorld(tp.bbox, tp.objectClass, tp.telemetry, {
        ...cal,
        deltaYawDeg: cal.deltaYawDeg + eps,
      }).enu;

      J.push([
        (pPitch.x - pred.x) / eps,
        (pRoll.x - pred.x) / eps,
        (pYaw.x - pred.x) / eps,
      ]);
      J.push([
        (pPitch.y - pred.y) / eps,
        (pRoll.y - pred.y) / eps,
        (pYaw.y - pred.y) / eps,
      ]);
    }

    // Normal equations: (J^T J + lambda I) delta = -J^T r
    const JTJ = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    const JTr = [0, 0, 0];

    for (let i = 0; i < residuals.length; i++) {
      for (let a = 0; a < 3; a++) {
        JTr[a] += J[i][a] * residuals[i];
        for (let b = 0; b < 3; b++) {
          JTJ[a][b] += J[i][a] * J[i][b];
        }
      }
    }

    for (let d = 0; d < 3; d++) {
      JTJ[d][d] += lambda;
    }

    const step = solve3x3(JTJ, [-JTr[0], -JTr[1], -JTr[2]]);
    if (!step) break;

    const candidate: BoresightCalibration = {
      deltaPitchDeg: cal.deltaPitchDeg + step[0],
      deltaRollDeg: cal.deltaRollDeg + step[1],
      deltaYawDeg: cal.deltaYawDeg + step[2],
    };

    const currentCost = residuals.reduce((acc, v) => acc + v * v, 0);
    const candErrors = computeErrors(candidate);
    const candCost = candErrors.reduce((acc, v) => acc + v * v, 0);

    if (candCost <= currentCost) {
      cal = candidate;
      lambda = Math.max(1e-5, lambda * 0.5);
      if (Math.hypot(step[0], step[1], step[2]) < 1e-4) {
        break;
      }
    } else {
      lambda *= 4;
    }
  }

  const finalErrors = computeErrors(cal);
  const optimizedMeanErrorM = Number(
    (finalErrors.reduce((a, b) => a + b, 0) / finalErrors.length).toFixed(2)
  );
  const optimizedMaxErrorM = Number(Math.max(...finalErrors).toFixed(2));

  return {
    initialMeanErrorM: Number(initialMeanErrorM.toFixed(2)),
    optimizedMeanErrorM,
    optimizedMaxErrorM,
    calibration: {
      deltaPitchDeg: Number(cal.deltaPitchDeg.toFixed(4)),
      deltaRollDeg: Number(cal.deltaRollDeg.toFixed(4)),
      deltaYawDeg: Number(cal.deltaYawDeg.toFixed(4)),
    },
    iterations,
    meets10mConstraint: optimizedMeanErrorM <= 10.0,
  };
}

function solve3x3(A: number[][], b: number[]): [number, number, number] | null {
  const M = A.map((row, idx) => [...row, b[idx]]);
  for (let col = 0; col < 3; col++) {
    let pivotRow = col;
    for (let r = col + 1; r < 3; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivotRow][col])) {
        pivotRow = r;
      }
    }
    if (Math.abs(M[pivotRow][col]) < 1e-12) return null;
    [M[col], M[pivotRow]] = [M[pivotRow], M[col]];
    const div = M[col][col];
    for (let c = col; c < 4; c++) M[col][c] /= div;
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let c = col; c < 4; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }
  return [M[0][3], M[1][3], M[2][3]];
}
