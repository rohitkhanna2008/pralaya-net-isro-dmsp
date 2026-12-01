import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { useMissionStore, renderLoopRef } from '../store/useMissionStore';
import { geodeticToEnu, getTerrainElevationM, MISSION_ORIGIN } from '../engine/georeferencing';
import { FLOOD_WATER_LEVEL_M } from '../engine/scenarioData';
import type { DetectionRecord } from '../types/disaster';

const TERRAIN_SIZE_M = 1100;

interface HoverTooltip {
  x: number;
  y: number;
  title: string;
  subtitle: string;
}

/**
 * Maps Three.js scene coordinates from ENU:
 * Three.js X = East, Three.js Y = Up (elevation - base), Three.js Z = -North
 */
function enuToScene(east: number, north: number, elevM: number): THREE.Vector3 {
  return new THREE.Vector3(east, elevM - 8.0, -north);
}

export const Viewport3D: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [tooltip, setTooltip] = useState<HoverTooltip | null>(null);

  const profile = useMissionStore((s) => s.performance.profile);
  const layers = useMissionStore((s) => s.layers);
  const frames = useMissionStore((s) => s.frames);
  const facilities = useMissionStore((s) => s.facilities);
  const roadNodes = useMissionStore((s) => s.roadNodes);
  const roadEdges = useMissionStore((s) => s.roadEdges);
  const selectDetection = useMissionStore((s) => s.selectDetection);
  const triggerWebglFallback = useMissionStore((s) => s.triggerWebglFallback);
  const updatePerfMetrics = useMissionStore((s) => s.updatePerfMetrics);

  // Keep latest layers & callbacks accessible inside RAF without recreating WebGL context
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const profileRef = useRef(profile);
  profileRef.current = profile;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isMobile = profile === 'mobile_drs';
    const segments = isMobile ? 52 : 112;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isMobile,
        powerPreference: isMobile ? 'low-power' : 'high-performance',
        alpha: false,
      });
    } catch {
      triggerWebglFallback(true);
      return;
    }

    let drsScale = isMobile ? 0.78 : Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(drsScale);
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = !isMobile;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      triggerWebglFallback(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost, false);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#060c18');
    scene.fog = new THREE.FogExp2('#060c18', isMobile ? 0.0012 : 0.00075);

    const camera = new THREE.PerspectiveCamera(
      48,
      container.clientWidth / Math.max(1, container.clientHeight),
      2,
      isMobile ? 1650 : 2800
    );
    camera.position.set(0, 310, 440);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.minDistance = 85;
    controls.maxDistance = isMobile ? 950 : 1250;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };

    // Lighting
    const ambient = new THREE.AmbientLight('#93c5fd', 0.65);
    scene.add(ambient);

    const sunLight = new THREE.DirectionalLight('#fff7ed', 1.45);
    sunLight.position.set(280, 420, 220);
    if (!isMobile) {
      sunLight.castShadow = true;
      sunLight.shadow.mapSize.set(1024, 1024);
      sunLight.shadow.camera.near = 50;
      sunLight.shadow.camera.far = 1100;
      const d = 520;
      sunLight.shadow.camera.left = -d;
      sunLight.shadow.camera.right = d;
      sunLight.shadow.camera.top = d;
      sunLight.shadow.camera.bottom = -d;
    }
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight('#38bdf8', 0.45);
    rimLight.position.set(-300, 180, -280);
    scene.add(rimLight);

    // 1. Terrain Mesh with dynamic vertex coloring for Optical / SAR / HySIS
    const terrainGeo = new THREE.PlaneGeometry(TERRAIN_SIZE_M, TERRAIN_SIZE_M, segments, segments);
    terrainGeo.rotateX(-Math.PI / 2);
    const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
    const colorArray = new Float32Array(posAttr.count * 3);
    const terrainElevs = new Float32Array(posAttr.count);

    for (let i = 0; i < posAttr.count; i++) {
      const east = posAttr.getX(i);
      const sceneZ = posAttr.getZ(i);
      const north = -sceneZ;
      const elev = getTerrainElevationM(east, north);
      terrainElevs[i] = elev;
      posAttr.setY(i, elev - 8.0);
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colorArray, 3));
    terrainGeo.computeVertexNormals();

    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.08,
    });
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = !isMobile;
    scene.add(terrainMesh);

    const updateTerrainPalette = () => {
      const l = layersRef.current;
      const col = terrainGeo.attributes.color as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i++) {
        const east = posAttr.getX(i);
        const north = -posAttr.getZ(i);
        const elev = terrainElevs[i];
        const normH = Math.min(1, Math.max(0, (elev - 8) / 28));

        let r = 0.08 + normH * 0.14;
        let g = 0.16 + normH * 0.24;
        let b = 0.14 + normH * 0.12;

        if (l.sarOverlay && !l.opticalOverlay) {
          // EOS-04 C-Band SAR monochrome backscatter
          const sar = 0.12 + normH * 0.42 + 0.05 * Math.sin(east * 0.08) * Math.cos(north * 0.08);
          r = sar;
          g = sar * 1.03;
          b = sar * 1.1;
        } else if (l.sarOverlay && l.opticalOverlay) {
          // Fused Optical + SAR edge-enhanced terrain
          r = 0.09 + normH * 0.22;
          g = 0.19 + normH * 0.26;
          b = 0.22 + normH * 0.18;
        }

        if (l.hyperspectralOverlay) {
          // HySIS turbidity & soil saturation tint
          const sat = Math.max(0, 1 - normH * 1.6);
          r += sat * 0.24;
          g += sat * 0.08;
          b += sat * 0.28;
        }

        col.setXYZ(i, r, g, b);
      }
      col.needsUpdate = true;
    };
    updateTerrainPalette();

    // 2. Dynamic 3D Flood Surface Plane + Contour Grid
    const waterGeo = new THREE.PlaneGeometry(TERRAIN_SIZE_M, TERRAIN_SIZE_M, isMobile ? 24 : 56, isMobile ? 24 : 56);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshPhysicalMaterial({
      color: '#0284c7',
      emissive: '#0c4a6e',
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.62,
      roughness: 0.18,
      metalness: 0.1,
    });
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.y = FLOOD_WATER_LEVEL_M - 8.0;
    scene.add(waterMesh);

    // 3. Road Network
    const roadGroup = new THREE.Group();
    const nodeById = new Map(roadNodes.map((n) => [n.id, n]));
    for (const edge of roadEdges) {
      const nA = nodeById.get(edge.from);
      const nB = nodeById.get(edge.to);
      if (!nA || !nB) continue;
      const eA = geodeticToEnu(nA.coordinates);
      const eB = geodeticToEnu(nB.coordinates);
      const pA = enuToScene(eA.x, eA.y, getTerrainElevationM(eA.x, eA.y) + 1.2);
      const pB = enuToScene(eB.x, eB.y, getTerrainElevationM(eB.x, eB.y) + 1.2);
      const curve = new THREE.LineCurve3(pA, pB);
      const tube = new THREE.TubeGeometry(curve, 6, edge.blocked ? 2.4 : 1.7, 6, false);
      const mat = new THREE.MeshBasicMaterial({
        color: edge.blocked ? '#ef4444' : '#64748b',
      });
      roadGroup.add(new THREE.Mesh(tube, mat));
    }
    scene.add(roadGroup);

    // 4. Critical Facilities
    const facilityGroup = new THREE.Group();
    for (const fac of facilities) {
      const enu = geodeticToEnu(fac.coordinates);
      const elev = getTerrainElevationM(enu.x, enu.y);
      const color =
        fac.type === 'hospital'
          ? '#38bdf8'
          : fac.type === 'power_grid'
            ? '#ef4444'
            : fac.type === 'ndrf_depot'
              ? '#facc15'
              : '#34d399';
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(16, 18, 16),
        new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.25 })
      );
      box.position.copy(enuToScene(enu.x, enu.y, elev + 9));
      box.castShadow = !isMobile;
      box.userData = { tooltipTitle: fac.name, tooltipSub: `${fac.type.toUpperCase()} | Status: ${fac.operationalStatus}` };
      facilityGroup.add(box);
    }
    scene.add(facilityGroup);

    // 5. UAV Trajectory Path + Live Drone Mesh + Frustum Cone
    const uavPathPoints = frames.map((f) => {
      const enu = geodeticToEnu(f.gnss);
      return enuToScene(enu.x, enu.y, MISSION_ORIGIN.altitude + enu.z);
    });
    const pathGeo = new THREE.BufferGeometry().setFromPoints(uavPathPoints);
    const pathMat = new THREE.LineBasicMaterial({ color: '#facc15', transparent: true, opacity: 0.6 });
    const uavPathLine = new THREE.Line(pathGeo, pathMat);
    scene.add(uavPathLine);

    const droneGroup = new THREE.Group();
    const droneBody = new THREE.Mesh(
      new THREE.OctahedronGeometry(7, 0),
      new THREE.MeshStandardMaterial({ color: '#facc15', emissive: '#ca8a04', emissiveIntensity: 0.6 })
    );
    droneGroup.add(droneBody);

    // Camera frustum beam line from UAV to ground center
    const frustumGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, -100, 0),
    ]);
    const frustumLine = new THREE.Line(
      frustumGeo,
      new THREE.LineBasicMaterial({ color: '#22d3ee', transparent: true, opacity: 0.75 })
    );
    scene.add(frustumLine);
    scene.add(droneGroup);

    // 6. Dynamic Rescue Corridors Group & Detection Markers Group
    const corridorGroup = new THREE.Group();
    scene.add(corridorGroup);

    const markersGroup = new THREE.Group();
    scene.add(markersGroup);

    // Pre-allocated shared geometries & materials for detection markers (avoids per-frame GPU reallocations)
    const sharedGeos = {
      person: new THREE.CylinderGeometry(2.5, 2.5, 9, 8),
      vehicle: new THREE.BoxGeometry(7, 5, 11),
      building: new THREE.BoxGeometry(18, 12, 18),
    };
    const sharedMats = {
      person: new THREE.MeshStandardMaterial({ color: '#fb7185', emissive: '#fb7185', emissiveIntensity: 0.35 }),
      personSel: new THREE.MeshStandardMaterial({ color: '#fb7185', emissive: '#22d3ee', emissiveIntensity: 0.95 }),
      vehicle: new THREE.MeshStandardMaterial({ color: '#fbbf24', emissive: '#fbbf24', emissiveIntensity: 0.35 }),
      vehicleSel: new THREE.MeshStandardMaterial({ color: '#fbbf24', emissive: '#22d3ee', emissiveIntensity: 0.95 }),
      building: new THREE.MeshStandardMaterial({ color: '#a78bfa', emissive: '#a78bfa', emissiveIntensity: 0.35 }),
      buildingSel: new THREE.MeshStandardMaterial({ color: '#a78bfa', emissive: '#22d3ee', emissiveIntensity: 0.95 }),
    };

    // Heatmap overlay plane
    const heatmapCanvas = document.createElement('canvas');
    heatmapCanvas.width = 256;
    heatmapCanvas.height = 256;
    const heatmapTex = new THREE.CanvasTexture(heatmapCanvas);
    const heatmapMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(TERRAIN_SIZE_M, TERRAIN_SIZE_M),
      new THREE.MeshBasicMaterial({ map: heatmapTex, transparent: true, opacity: 0.72, depthWrite: false })
    );
    heatmapMesh.rotation.x = -Math.PI / 2;
    heatmapMesh.position.y = 22;
    scene.add(heatmapMesh);

    const rebuildCorridors = () => {
      while (corridorGroup.children.length > 0) {
        const child = corridorGroup.children[0] as THREE.Mesh;
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
        corridorGroup.remove(child);
      }
      for (const route of renderLoopRef.activeRoutes) {
        if (route.routeCoordinates.length < 2) continue;
        const pts = route.routeCoordinates.map((c) => {
          const enu = geodeticToEnu(c);
          return enuToScene(enu.x, enu.y, getTerrainElevationM(enu.x, enu.y) + 4.5);
        });
        const curve = new THREE.CatmullRomCurve3(pts);
        const tube = new THREE.TubeGeometry(curve, 24, 3.0, 8, false);
        const mat = new THREE.MeshBasicMaterial({
          color: route.urgencyLevel === 'CRITICAL' ? '#22c55e' : '#38bdf8',
        });
        corridorGroup.add(new THREE.Mesh(tube, mat));
      }
    };

    const syncMarkersAndHeatmap = () => {
      markersGroup.clear();

      const hCtx = heatmapCanvas.getContext('2d');
      if (hCtx) {
        hCtx.clearRect(0, 0, 256, 256);
      }

      for (const det of renderLoopRef.detections) {
        const enu = geodeticToEnu({
          latitude: det.world_coordinates[0],
          longitude: det.world_coordinates[1],
          altitude: det.world_coordinates[2],
        });
        const elev = getTerrainElevationM(enu.x, enu.y);
        const isSelected = det.id === renderLoopRef.selectedDetectionId;

        const geom = sharedGeos[det.object_class];
        const matKey = isSelected
          ? (`${det.object_class}Sel` as keyof typeof sharedMats)
          : det.object_class;
        const mesh = new THREE.Mesh(geom, sharedMats[matKey]);
        const hOffset = det.object_class === 'building' ? 6 : 4.5;
        mesh.position.copy(enuToScene(enu.x, enu.y, elev + hOffset));
        mesh.userData = {
          detection: det,
          tooltipTitle: `${det.object_class.toUpperCase()} (${det.damageSeverity})`,
          tooltipSub: `Error est: ${det.positional_error_estimate}m | Flood: ${det.floodDepthAtObjectM}m`,
        };
        markersGroup.add(mesh);

        if (hCtx) {
          const hx = ((enu.x + TERRAIN_SIZE_M * 0.5) / TERRAIN_SIZE_M) * 256;
          const hy = ((-enu.y + TERRAIN_SIZE_M * 0.5) / TERRAIN_SIZE_M) * 256;
          const grad = hCtx.createRadialGradient(hx, hy, 2, hx, hy, 22);
          grad.addColorStop(0, det.object_class === 'person' ? 'rgba(244,63,94,0.8)' : 'rgba(251,191,36,0.55)');
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          hCtx.fillStyle = grad;
          hCtx.beginPath();
          hCtx.arc(hx, hy, 22, 0, Math.PI * 2);
          hCtx.fill();
        }
      }
      heatmapTex.needsUpdate = true;
    };

    let lastDetSig = '';
    let lastRouteSig = '';
    let lastLayerSig = '';

    // Keyboard navigation (WASD / Arrow keys / Q-E)
    const pressedKeys = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;
      pressedKeys.add(e.key.toLowerCase());
    };
    const onKeyUp = (e: KeyboardEvent) => pressedKeys.delete(e.key.toLowerCase());
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    // Raycast hover + click selection
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const onPointerMove = (e: PointerEvent) => {
      if (profileRef.current === 'mobile_drs') return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects([...markersGroup.children, ...facilityGroup.children], false);
      if (hits.length > 0) {
        const ud = hits[0].object.userData;
        setTooltip({
          x: e.clientX - rect.left + 12,
          y: e.clientY - rect.top - 12,
          title: ud.tooltipTitle ?? 'Asset',
          subtitle: ud.tooltipSub ?? '',
        });
      } else {
        setTooltip(null);
      }
    };
    const onClick = (e: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(markersGroup.children, false);
      if (hits.length > 0) {
        const det = hits[0].object.userData.detection as DetectionRecord | undefined;
        if (det) selectDetection(det.id);
      }
    };
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('click', onClick);

    const onResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener('resize', onResize);

    // Animation & DRS Loop
    let rafId = 0;
    let lastTime = performance.now();
    let frameCount = 0;
    let fpsAccum = 0;

    const animate = (now: number) => {
      const dtMs = now - lastTime;
      lastTime = now;
      frameCount++;
      fpsAccum += dtMs;

      // Keyboard camera movement
      const moveSpeed = (dtMs / 1000) * 180;
      const forward = new THREE.Vector3();
      camera.getWorldDirection(forward);
      forward.y = 0;
      forward.normalize();
      const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();

      if (pressedKeys.has('w') || pressedKeys.has('arrowup')) {
        camera.position.addScaledVector(forward, moveSpeed);
        controls.target.addScaledVector(forward, moveSpeed);
      }
      if (pressedKeys.has('s') || pressedKeys.has('arrowdown')) {
        camera.position.addScaledVector(forward, -moveSpeed);
        controls.target.addScaledVector(forward, -moveSpeed);
      }
      if (pressedKeys.has('a') || pressedKeys.has('arrowleft')) {
        camera.position.addScaledVector(right, -moveSpeed);
        controls.target.addScaledVector(right, -moveSpeed);
      }
      if (pressedKeys.has('d') || pressedKeys.has('arrowright')) {
        camera.position.addScaledVector(right, moveSpeed);
        controls.target.addScaledVector(right, moveSpeed);
      }
      if (pressedKeys.has('q')) camera.position.y += moveSpeed * 0.7;
      if (pressedKeys.has('e')) camera.position.y = Math.max(40, camera.position.y - moveSpeed * 0.7);

      // Update layer visibility & terrain palette only when changed
      const curLayers = layersRef.current;
      const layerSig = JSON.stringify(curLayers);
      if (layerSig !== lastLayerSig) {
        lastLayerSig = layerSig;
        waterMesh.visible = curLayers.floodContours;
        roadGroup.visible = curLayers.roadNetwork;
        facilityGroup.visible = curLayers.criticalFacilities;
        uavPathLine.visible = curLayers.uavTrajectory;
        corridorGroup.visible = curLayers.rescueCorridors;
        heatmapMesh.visible = curLayers.detectionsHeatmap;
        updateTerrainPalette();
      }

      // Sync UAV position & gentle water wave
      const tel = renderLoopRef.currentTelemetry;
      const uavEnu = geodeticToEnu(tel.gnss);
      const uavScenePos = enuToScene(uavEnu.x, uavEnu.y, MISSION_ORIGIN.altitude + uavEnu.z);
      droneGroup.position.copy(uavScenePos);
      droneGroup.rotation.y = (-tel.orientation.yawDeg * Math.PI) / 180;

      // Update frustum beam line to target centroid
      const fPos = frustumGeo.attributes.position as THREE.BufferAttribute;
      fPos.setXYZ(0, uavScenePos.x, uavScenePos.y, uavScenePos.z);
      fPos.setXYZ(1, -10, getTerrainElevationM(-10, -20) - 8.0, 20);
      fPos.needsUpdate = true;

      waterMesh.position.y =
        FLOOD_WATER_LEVEL_M + renderLoopRef.floodLevelOffsetM - 8.0 + Math.sin(now * 0.002) * 0.12;

      const detSig = renderLoopRef.detections.map((d) => d.id).join(',') + '|' + renderLoopRef.selectedDetectionId;
      if (detSig !== lastDetSig) {
        lastDetSig = detSig;
        syncMarkersAndHeatmap();
      }

      const routeSig = renderLoopRef.activeRoutes.map((r) => r.id + r.priorityScore).join(',');
      if (routeSig !== lastRouteSig) {
        lastRouteSig = routeSig;
        rebuildCorridors();
      }

      controls.update();
      renderer.render(scene, camera);

      // Telemetry & Dynamic Resolution Scaling (DRS) every 500ms
      if (fpsAccum >= 500) {
        const fps = Math.round((frameCount * 1000) / fpsAccum);
        const avgFrameMs = Number((fpsAccum / frameCount).toFixed(1));

        if (profileRef.current === 'mobile_drs') {
          if (fps < 32 && drsScale > 0.55) {
            drsScale = Math.max(0.55, Number((drsScale - 0.1).toFixed(2)));
            renderer.setPixelRatio(drsScale);
          } else if (fps > 48 && drsScale < 1.15) {
            drsScale = Math.min(1.15, Number((drsScale + 0.08).toFixed(2)));
            renderer.setPixelRatio(drsScale);
          }
        }

        updatePerfMetrics({
          fps,
          frameTimeMs: avgFrameMs,
          drsScale: Number(drsScale.toFixed(2)),
          drawCalls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
        });

        frameCount = 0;
        fpsAccum = 0;
      }

      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('click', onClick);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      controls.dispose();
      terrainGeo.dispose();
      terrainMat.dispose();
      waterGeo.dispose();
      waterMat.dispose();
      pathGeo.dispose();
      pathMat.dispose();
      frustumGeo.dispose();
      heatmapTex.dispose();
      Object.values(sharedGeos).forEach((g) => g.dispose());
      Object.values(sharedMats).forEach((m) => m.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [profile, frames, facilities, roadNodes, roadEdges, selectDetection, triggerWebglFallback, updatePerfMetrics]);

  return (
    <div
      ref={containerRef}
      role="application"
      aria-label="Interactive 3D Disaster Terrain, Flood Simulation, UAV Trajectory and Georeferenced Detections Viewport. Use mouse or touch to orbit and zoom, or WASD/Arrow keys to pan and Q/E for elevation."
      tabIndex={0}
      className="relative w-full h-full overflow-hidden bg-[#060c18] focus:outline-none focus:ring-2 focus:ring-white"
    >
      {tooltip && (
        <div
          className="pointer-events-none absolute z-20 rounded-md bg-neutral-950/95 border border-white/40 px-2.5 py-1.5 text-xs shadow-xl"
          style={{ left: tooltip.x, top: tooltip.y }}
        >
          <div className="font-semibold text-neutral-100">{tooltip.title}</div>
          <div className="text-[11px] text-neutral-300">{tooltip.subtitle}</div>
        </div>
      )}
      <div className="pointer-events-none absolute bottom-3 left-3 rounded bg-neutral-950/80 border border-neutral-700/60 px-2.5 py-1 text-[11px] text-neutral-300">
        {profile === 'mobile_drs'
          ? 'Touch: 1-finger rotate • 2-finger pinch/pan (DRS Auto-Scaling)'
          : 'Mouse: Drag rotate • Scroll zoom • Keys: WASD/Arrows pan, Q/E elevation'}
      </div>
    </div>
  );
};
