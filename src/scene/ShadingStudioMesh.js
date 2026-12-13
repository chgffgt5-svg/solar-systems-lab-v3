import * as THREE from 'three';
import { clamp, degToRad } from '../physics/solar.js';
import { getModuleChordLength, getObstacleDims } from '../physics/shadingStudio.js';

function createRowPanelTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0d234a';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.25)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= 256; x += 16) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 128);
    ctx.stroke();
  }
  for (let y = 0; y <= 128; y += 21) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Lightweight (< 500 triangles, 60fps mobile) 3D Shading & Site-Planning Studio Rig:
 * - Architectural concrete/slate rooftop slab receiving crisp real-time WebGL shadows
 * - Cool-blue passive under-roof cooling zone beneath rows (visualizing Cool Roof / Carport / Agri-PV)
 * - 3 consecutive solar rows dynamically adapting to Pitch D, Tilt β, Azimuth, and Portrait⇄Landscape!
 * - Real-time glowing amber/red shaded-strip highlight on Row 2 & Row 3 when self-shading hits!
 * - Toggleable 3D surrounding obstacle (OFF by default — appears cleanly when enabled!)
 */
export class ShadingStudioMesh {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'shading_studio_root';

    this.scaleM = 0.52; // 1 meter in real world = 0.52 Three.js scene units (fits nicely inside SunDome!)

    // Architectural Rooftop / Site Ground Plane
    const roofGeo = new THREE.BoxGeometry(8.2, 0.08, 8.2);
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.88,
      metalness: 0.08
    });
    this.roofSlab = new THREE.Mesh(roofGeo, roofMat);
    this.roofSlab.position.y = -0.04;
    this.roofSlab.receiveShadow = true;
    this.root.add(this.roofSlab);

    // Subtle rooftop architectural perimeter trim
    const trimGeo = new THREE.EdgesGeometry(roofGeo);
    const trim = new THREE.LineSegments(trimGeo, new THREE.LineBasicMaterial({ color: 0x334155 }));
    trim.position.y = -0.04;
    this.root.add(trim);
    this.roofTrim = trim;

    // Array Pivot rotated to compass Azimuth (matches ENU convention: rotation.y = Math.PI - azRad)
    this.arrayPivot = new THREE.Group();
    this.root.add(this.arrayPivot);

    // Cool-blue Passive Cooling / Shade Asset Zone right beneath the rows on the roof slab
    this.coolingZoneMat = new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0.16,
      depthWrite: false
    });
    this.coolingZone = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.8), this.coolingZoneMat);
    this.coolingZone.rotation.x = -Math.PI / 2;
    this.coolingZone.position.y = 0.008;
    this.arrayPivot.add(this.coolingZone);

    // Translucent Amber Array Setback Keepout Strip along front roof edge when arraySetbackM > 0
    this.setbackZoneMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.24,
      depthWrite: false
    });
    this.setbackZone = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 1.0), this.setbackZoneMat);
    this.setbackZone.rotation.x = -Math.PI / 2;
    this.setbackZone.position.y = 0.009;
    this.setbackZone.visible = false;
    this.arrayPivot.add(this.setbackZone);

    // 3 Consecutive Solar Rows (each with tilt pivot + panel + support legs + shaded-strip alert overlay)
    const panelTex = createRowPanelTexture();
    this.rowPanelMat = new THREE.MeshStandardMaterial({
      map: panelTex,
      color: 0xffffff,
      metalness: 0.35,
      roughness: 0.22
    });
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.78,
      roughness: 0.3
    });
    const legMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      metalness: 0.7,
      roughness: 0.38
    });

    this.rows = [];
    for (let r = 0; r < 3; r++) {
      const rowGroup = new THREE.Group();
      const tiltGroup = new THREE.Group();
      rowGroup.add(tiltGroup);

      // Base unit geometry (scaled dynamically for Portrait vs Landscape chord L)
      const panelMesh = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.036, 1.0), this.rowPanelMat);
      panelMesh.castShadow = true;
      panelMesh.receiveShadow = true;
      tiltGroup.add(panelMesh);

      // Aluminum edge frame bars
      const edgeMesh = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.042, 1.03), frameMat);
      edgeMesh.position.y = -0.006;
      tiltGroup.add(edgeMesh);

      // Glowing Amber/Red Shaded-Strip Alert Overlay on Row 2 & Row 3 (r > 0)
      const shadeAlertMat = new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.0,
        depthWrite: false
      });
      const shadeAlertMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.84, 1.0), shadeAlertMat);
      shadeAlertMesh.rotation.x = -Math.PI / 2;
      shadeAlertMesh.position.y = 0.022;
      tiltGroup.add(shadeAlertMesh);

      // Two lightweight mounting support pedestals
      const legL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.45, 0.05), legMat);
      legL.position.set(-1.1, 0.22, 0);
      legL.castShadow = true;
      const legR = legL.clone();
      legR.position.x = 1.1;
      rowGroup.add(legL, legR);

      this.arrayPivot.add(rowGroup);
      this.rows.push({ rowGroup, tiltGroup, panelMesh, edgeMesh, shadeAlertMesh, shadeAlertMat, legL, legR });
    }

    // Toggleable 3D Surrounding Obstacle (OFF by default — visible ONLY when obstacleType !== 'none')
    this.obstacleMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.72,
      metalness: 0.22
    });
    this.obstacleMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.obstacleMat);
    this.obstacleMesh.castShadow = true;
    this.obstacleMesh.receiveShadow = true;
    this.obstacleMesh.visible = false;
    this.root.add(this.obstacleMesh);

    // Subtle copper roof cap highlight on obstacle so it reads cleanly in dark studio theme
    this.obsCapMat = new THREE.MeshStandardMaterial({ color: 0xd98245, roughness: 0.4, metalness: 0.6 });
    this.obsCap = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.04, 1.02), this.obsCapMat);
    this.obsCap.position.y = 0.51;
    this.obstacleMesh.add(this.obsCap);
  }

  _mapClonedRowNodes(origNode, cloneNode, map = new Map()) {
    map.set(origNode, cloneNode);
    for (let i = 0; i < origNode.children.length; i++) {
      this._mapClonedRowNodes(origNode.children[i], cloneNode.children[i], map);
    }
    return map;
  }

  _ensureRowPool(targetCount = 6) {
    if (this.rows.length >= targetCount || !this.rows[0]) return;
    const template = this.rows[0];
    const parent = template.rowGroup.parent;
    if (!parent) return;
    while (this.rows.length < targetCount) {
      const clonedGroup = template.rowGroup.clone(true);
      const nodeMap = this._mapClonedRowNodes(template.rowGroup, clonedGroup);
      const alertMesh = nodeMap.get(template.shadeAlertMesh);
      const clonedAlertMat = template.shadeAlertMat.clone();
      if (alertMesh) alertMesh.material = clonedAlertMat;
      parent.add(clonedGroup);
      this.rows.push({
        rowGroup: clonedGroup,
        tiltGroup: nodeMap.get(template.tiltGroup),
        panelMesh: nodeMap.get(template.panelMesh),
        edgeMesh: nodeMap.get(template.edgeMesh),
        legL: nodeMap.get(template.legL),
        legR: nodeMap.get(template.legR),
        shadeAlertMesh: alertMesh,
        shadeAlertMat: clonedAlertMat
      });
    }
  }

  _ensureObstaclePool(targetCount = 4) {
    if (!this._obsPool) {
      this._obsPool = [this.obstacleMesh];
    }
    const parent = this.obstacleMesh?.parent;
    if (!parent) return;
    while (this._obsPool.length < targetCount) {
      const clone = this.obstacleMesh.clone();
      clone.visible = false;
      parent.add(clone);
      this._obsPool.push(clone);
    }
  }

  updateFromStudio({ tiltDeg, azimuthDeg, cfg, instantShading, baseSystem = 'pv' }) {
    const s = this.scaleM;
    const L = getModuleChordLength(cfg.orientationMode, baseSystem, cfg.modulePresetId) * s;
    const targetRows = clamp(Math.round(cfg.rowCount || 3), 1, 6);
    this._ensureRowPool(6);
    this._ensureObstaclePool(4);

    const roofAreaScale = Math.max(0.75, Math.min(1.55, Math.sqrt((cfg.roofAreaM2 || 150) / 150)));
    this.roofSlab.scale.set(roofAreaScale, 1, roofAreaScale);
    if (this.roofTrim) {
      this.roofTrim.scale.set(roofAreaScale, 1, roofAreaScale);
    }
    const pitchScene = clamp(cfg.pitchM, 0.9, 6.2) * s;
    const betaRad = degToRad(clamp(tiltDeg, 2, 72));
    const setbackShiftScene = clamp((Number(cfg.arraySetbackM) || 0) * s * 0.35, 0, 1.35);

    // Align array to compass azimuth (front edge faces +Z in local arrayPivot space!)
    this.arrayPivot.rotation.y = Math.PI - degToRad(azimuthDeg);

    // Tint panels subtly to reflect user's active technology (sapphire PV / dark bronze FPC / silver-amber PTC)
    if (baseSystem === 'flatplate') {
      this.rowPanelMat.color.setHex(0xd4b89c);
    } else if (baseSystem === 'concentrator') {
      this.rowPanelMat.color.setHex(0xfde68a);
    } else {
      this.rowPanelMat.color.setHex(0xffffff);
    }

    // Center 1..6 rows around Z = 0, then shift back (-Z) when inward arraySetbackM is applied
    const rowH = L * Math.sin(betaRad);
    const pivotY = 0.16 + rowH * 0.5;
    const shadeFrac = instantShading?.rowGeom || 0;
    const centerIdx = (targetRows - 1) * 0.5;

    for (let r = 0; r < this.rows.length; r++) {
      const row = this.rows[r];
      if (r >= targetRows) {
        row.rowGroup.visible = false;
        continue;
      }
      row.rowGroup.visible = true;
      const zPos = (centerIdx - r) * pitchScene - setbackShiftScene;
      row.rowGroup.position.set(0, 0, zPos);
      row.tiltGroup.position.set(0, pivotY, 0);
      row.tiltGroup.rotation.x = betaRad;

      // Scale chord length along local Z for commercial module / collector dimension
      row.panelMesh.scale.set(1, 1, L);
      row.edgeMesh.scale.set(1, 1, L);

      row.legL.scale.set(1, Math.max(0.3, pivotY / 0.45), 1);
      row.legL.position.y = pivotY * 0.5;
      row.legR.scale.set(1, Math.max(0.3, pivotY / 0.45), 1);
      row.legR.position.y = pivotY * 0.5;

      // Show glowing amber/red strip on lower edge (+Z edge) of rear rows (r > 0) when shaded!
      if (r > 0 && shadeFrac > 0.02) {
        const stripLen = L * clamp(shadeFrac, 0.05, 1);
        row.shadeAlertMesh.visible = true;
        row.shadeAlertMesh.scale.set(1, stripLen, 1);
        row.shadeAlertMesh.position.z = L * 0.5 - stripLen * 0.5;
        const isSevere = (instantShading?.rowElec || 0) > 0.5;
        row.shadeAlertMat.color.setHex(isSevere ? 0xef4444 : 0xf59e0b);
        row.shadeAlertMat.opacity = clamp(0.28 + shadeFrac * 0.45, 0.28, 0.68);
      } else {
        row.shadeAlertMesh.visible = false;
      }
    }

    // Update Cool-Blue Passive Cooling / Shade Asset Zone & Amber Setback Strip beneath active rows
    const totalDepth = pitchScene * Math.max(1, targetRows - 1) + L * Math.cos(betaRad);
    this.coolingZone.scale.set(1, Math.max(0.5, totalDepth / 2.8), 1);
    this.coolingZone.position.z = -setbackShiftScene;

    if (setbackShiftScene > 0.04) {
      this.setbackZone.visible = true;
      this.setbackZone.scale.set(1, setbackShiftScene, 1);
      this.setbackZone.position.z = centerIdx * pitchScene + L * Math.cos(betaRad) * 0.5 - setbackShiftScene * 0.5;
    } else {
      this.setbackZone.visible = false;
    }
    if (cfg.benefitMode === 'agrivoltaics') {
      this.coolingZoneMat.color.setHex(0x22c55e);
      this.coolingZoneMat.opacity = 0.22;
    } else if (cfg.benefitMode === 'carport') {
      this.coolingZoneMat.color.setHex(0xf59e0b);
      this.coolingZoneMat.opacity = 0.16;
    } else {
      this.coolingZoneMat.color.setHex(0x38bdf8);
      this.coolingZoneMat.opacity = 0.22;
    }

    // Update up to 4 Simultaneous 3D Obstacles
    const obsList = Array.isArray(cfg.obstacles) && cfg.obstacles.length > 0
      ? cfg.obstacles.filter((o) => o && o.type && o.type !== 'none' && Number(o.heightM) > 0).slice(0, 4).map((o) => ({
          type: o.type,
          height: Number(o.heightM) || 5,
          dist: Number(o.distM) || 6,
          width: Number(o.widthM) || 6,
          azDeg: Number(o.azDeg) ?? 180
        }))
      : (() => {
          const single = getObstacleDims(cfg);
          return single ? [single] : [];
        })();

    const rotY = this.arrayPivot.rotation.y;
    const cosR = Math.cos(rotY);
    const sinR = Math.sin(rotY);
    const halfW = 1.44;
    const halfD = pitchScene * Math.max(0.5, (targetRows - 1) * 0.5) + L * 0.48;

    for (let i = 0; i < this._obsPool.length; i++) {
      const mesh = this._obsPool[i];
      const obs = obsList[i];
      if (!obs) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      const azRad = degToRad(obs.azDeg);
      const hScene = obs.height * s * 0.62;
      const wScene = Math.min(3.6, obs.width * s * 0.52);
      const dScene = Math.max(0.24, Math.min(obs.type === 'wall' ? 0.6 : 5.5, obs.width * 0.45) * s * 0.52);

      const wx = Math.sin(azRad);
      const wz = -Math.cos(azRad);
      const lx = wx * cosR - wz * sinR;
      const lz = wx * sinR + wz * cosR;
      const edgeDist = Math.min(
        Math.abs(lx) > 0.02 ? halfW / Math.abs(lx) : 9,
        Math.abs(lz) > 0.02 ? halfD / Math.abs(lz) : 9
      );
      const minClearance = edgeDist + dScene * 0.5 + 0.14;
      const distScene = clamp(minClearance + Math.max(0, obs.dist - 2.0) * 0.04, minClearance, 3.6);

      mesh.position.set(wx * distScene, hScene * 0.5, wz * distScene);
      mesh.rotation.y = -azRad;
      mesh.scale.set(wScene, hScene, dScene);
    }
  }
}
