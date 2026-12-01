# PRALAYA-NET: ISRO DMSP Agentic AI Disaster Assessment & Response System

Production-grade **Agentic AI-Powered Disaster Assessment & Response System** aligned with **ISRO's Disaster Management Support Programme (DMSP)** and Earth Observation missions (**EOS-04 / RISAT-1A SAR**, **Cartosat-3 Optical**, and **HySIS Hyperspectral**).

## System Architecture

1. **Multi-Source & Multimodal Ingestion (`src/engine/scenarioData.ts`, `src/components/DataPipelinePanel.tsx`)**
   - Satellite layers: EOS-04 C-Band SAR (cloud-penetrating/night), Cartosat-3 MX Optical, HySIS Hyperspectral turbidity/contamination.
   - UAV Video & Telemetry: 120-frame multi-temporal UAV mission (`lat, lon, alt`, `pitch, roll, yaw`, gimbal orientation, camera intrinsics `focalLengthMm`, `sensorWidthMm/HeightMm`, `cx, cy`, Brown-Conrady `k1, k2, p1, p2`).
   - GIS Layers: Road network with blockage/flood depth attributes, critical facilities (hospitals, power substations, shelters, NDRF depots), population density zones, and rescue assets.

2. **Object Detection & 3D Georeferencing Engine (`src/engine/detector.ts`, `src/engine/georeferencing.ts`, `backend/georef_math.py`)**
   - Edge-optimized detector pipeline (`person`, `vehicle`, `building`) with lazy `onnxruntime-web` (WebGPU/WASM) session support.
   - Iterative Brown-Conrady lens undistortion -> Camera-to-ENU 3D rotation matrix -> Ray-DEM terrain intersection -> WGS84 `[latitude, longitude, altitude]`.
   - Gauss-Newton / Levenberg-Marquardt boresight optimization enforcing **mean positional error <= 10.0 meters**.

3. **Multi-Agent AI Decision Core (`src/engine/agents.ts`)**
   - **Perception Agent**: Frame-level detection monitoring across optical/SAR feeds.
   - **Geospatial & Georeferencing Agent**: GeoJSON feature conversion, positional error verification, and multi-temporal flood extent delta tracking.
   - **Damage Assessor Agent**: Structural severity classification (`intact`, `minor`, `major`, `destroyed`, `submerged`), road blockage auditing, and isolated facility flagging.
   - **Action & Resource Allocation Agent**: Flood-aware Dijkstra shortest-safe-path routing & weighted explainable priority scoring for NDRF boats, ambulances, and helicopters.

4. **Responsive 3D Visualization & Stability (`src/components/Viewport3D.tsx`, `src/components/MapLibre3DView.tsx`, `src/components/FallbackMap2D.tsx`)**
   - **Three.js WebGL 3D Terrain** with volumetric flood depth contours, UAV 3D trajectory + gimbal beam, animated markers, heatmap, and rescue corridors.
   - **MapLibre GL 3D GIS Mode**: Token-free offline vector extrusions & GeoJSON layers.
   - **Laptop vs. Mobile DRS Profiles**: Automatic Dynamic Resolution Scaling (DRS), touch gestures, and keyboard navigation (`WASD` / Arrows / `Q` / `E`).
   - **Reliability**: Isolated Zustand transient ref (`renderLoopRef`) decoupled from React UI state, automatic **2D Canvas Fallback** on `webglcontextlost`, and **IndexedDB + Service Worker** offline edge caching (`src/store/offlineCache.ts`, `public/sw.js`).

## Quick Start

```bash
# Install & run tests
npm install
npm test

# Typecheck & build production bundle
npm run build

# Start preview server
npm run preview
```

### Python Edge Georeferencing Backend (Optional)

```bash
cd backend
pip install -r requirements.txt
python -c "import test_georef; test_georef.test_python_enu_roundtrip(); test_georef.test_python_nadir_projection_accuracy(); print('Python georef tests passed')"
uvicorn main:app --host 0.0.0.0 --port 8000
```
