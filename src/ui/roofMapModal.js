import { clamp } from '../physics/solar.js';
import {
  TILE_SIZE,
  ROOF_MAP_PRESETS,
  buildPresetSiteRoof,
  latLonToWorldPx,
  worldPxToLatLon,
  metersPerPixelAtLat,
  createDefaultRoofRectangle,
  computeRoofPolygonMetrics,
  computeObstacleFromMapPin,
  fetchSiteClimate,
  fetchNearbyBuildingHeight,
  searchMapLocation
} from '../physics/sitePlanner.js';
import { requestDeviceGPS } from '../sensors/gps.js';

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Interactive Zero-Dependency Web Mercator Satellite Roof & Neighbor Obstacle Picker.
 * Supports Arabic Google Hybrid tiles with Esri fallback, smooth fractional pinch-to-zoom,
 * 3-tier resilient GPS, Libya-first normalized search, and direct Neighbor-to-3D flow.
 */
export class RoofMapController {
  constructor({ modalEl, backdropEl, onConfirmCompare, onConfirmShading, onClose } = {}) {
    this.modalEl = modalEl;
    this.backdropEl = backdropEl;
    this.onConfirmCompare = onConfirmCompare;
    this.onConfirmShading = onConfirmShading;
    this.onClose = onClose;

    this.layer = 'hybrid'; // 'hybrid' | 'satellite' | 'osm'
    this.tool = 'pan';     // 'pan' | 'draw_roof' | 'place_obs'
    this.centerLat = 32.8520;
    this.centerLon = 13.2196;
    this.zoom = 18;
    this.tzOffset = 2;
    this.presetId = 'engineering_tripoli';
    this.label = 'كلية الهندسة — جامعة طرابلس';

    this.points = [];
    this.roofHeightM = 12;
    this.obstacleHeightM = 18;
    this.obstaclePin = null;
    this.userGpsPos = null;
    this.climate = { tAmb: 27, cloudFactor: 0.96, windSpeed: 3.2, source: 'offline-profile' };
    this.osmBuildingHeightM = null;
    this.intelStatusText = 'ملف الموقع المرجعي جاهز (مناخ + أبعاد السطح)';

    this.tileCache = new Map();
    this._rafPending = false;
    this._bound = false;
    this._dragging = false;
    this._dragVertexIdx = -1;
    this._pointerDownPos = null;
    this._lastPointerPos = null;
    this._pointerMoved = false;
    this._activePointers = new Map();
    this._pinchPrevDist = 0;
    this._pinchPrevMid = null;
    this._didPinch = false;
    this._lastTapTime = 0;
    this._lastTapPos = null;
    this._searchDebounce = null;
    this._mapToastTimer = null;
  }

  _el(id) {
    return this.modalEl ? this.modalEl.querySelector(`#${id}`) : document.getElementById(id);
  }

  showMapToast(msg, durationMs = 3400) {
    const toastEl = this._el('roof-map-toast');
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    if (this._mapToastTimer) clearTimeout(this._mapToastTimer);
    this._mapToastTimer = setTimeout(() => {
      toastEl.classList.remove('show');
    }, durationMs);
  }

  bindUI() {
    if (this._bound || !this.modalEl) return;
    this._bound = true;

    this.canvas = this._el('roof-map-canvas');
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;

    // Close controls
    this._el('btn-roof-map-close')?.addEventListener('click', () => this.onClose?.());
    this.backdropEl?.addEventListener('click', () => this.onClose?.());

    // Preset location pills
    this.modalEl.querySelectorAll('.roof-preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.preset;
        if (id && ROOF_MAP_PRESETS[id]) {
          this.loadPreset(id);
        }
      });
    });

    // Base map layer toggle (Google Hybrid / Pure Satellite / OSM Street)
    this.modalEl.querySelectorAll('.roof-layer-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.layer;
        this.layer = next === 'osm' || next === 'satellite' ? next : 'hybrid';
        this.syncControlsUI();
        this.requestDraw();
      });
    });

    // Interactive map tools (Pan / Draw Roof / Place Obstacle)
    this.modalEl.querySelectorAll('.roof-tool-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.tool = btn.dataset.tool || 'pan';
        this.syncControlsUI();
      });
    });

    // Search location bar with debounced live autocomplete
    const searchInput = this._el('roof-search-input');
    const resultsBox = this._el('roof-search-results');
    this._el('btn-roof-search')?.addEventListener('click', () => {
      if (this._searchDebounce) clearTimeout(this._searchDebounce);
      this.handleSearch(searchInput?.value, { autoJumpSingle: true });
    });
    searchInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (this._searchDebounce) clearTimeout(this._searchDebounce);
        this.handleSearch(searchInput.value, { autoJumpSingle: true });
      } else if (e.key === 'Escape' && resultsBox) {
        resultsBox.innerHTML = '';
      }
    });
    searchInput?.addEventListener('input', () => {
      if (this._searchDebounce) clearTimeout(this._searchDebounce);
      const val = searchInput.value.trim();
      if (val.length < 2) {
        if (resultsBox) resultsBox.innerHTML = '';
        return;
      }
      this._searchDebounce = setTimeout(() => {
        this.handleSearch(val, { autoJumpSingle: false });
      }, 280);
    });

    // GPS current location
    this._el('btn-roof-gps')?.addEventListener('click', () => this.handleGPS());

    // Polygon & Obstacle compact actions
    this._el('btn-roof-new-poly')?.addEventListener('click', () => {
      this.points = [];
      this.tool = 'draw_roof';
      this.syncControlsUI();
      this.syncReadouts();
      this.requestDraw();
      this.showMapToast('انقر على أركان السطح في الخريطة لتحديده (3 نقاط فأكثر).');
    });
    this._el('btn-roof-undo')?.addEventListener('click', () => {
      if (this.points.length > 0) {
        this.points = this.points.slice(0, -1);
        this.syncReadouts();
        this.requestDraw();
      }
    });
    this._el('btn-roof-default-rect')?.addEventListener('click', () => {
      this.points = createDefaultRoofRectangle(this.centerLat, this.centerLon, 16, 11);
      this.syncReadouts();
      this.requestDraw();
    });
    this._el('btn-roof-clear-obs')?.addEventListener('click', () => {
      this.obstaclePin = null;
      this.syncControlsUI();
      this.syncReadouts();
      this.requestDraw();
      this.showMapToast('تم مسح المبنى المجاور.');
    });

    // Smooth Zoom buttons centered on canvas
    this._el('btn-roof-zoom-in')?.addEventListener('click', () => {
      this.zoomAtScreenPoint(this.zoom + 0.75, (this.cssWidth || 640) * 0.5, (this.cssHeight || 400) * 0.5);
      this.syncReadouts();
      this.requestDraw();
    });
    this._el('btn-roof-zoom-out')?.addEventListener('click', () => {
      this.zoomAtScreenPoint(this.zoom - 0.75, (this.cssWidth || 640) * 0.5, (this.cssHeight || 400) * 0.5);
      this.syncReadouts();
      this.requestDraw();
    });

    // Height sliders
    const roofHSlider = this._el('slider-roof-height');
    roofHSlider?.addEventListener('input', () => {
      this.roofHeightM = Number(roofHSlider.value);
      this.syncReadouts();
      this.requestDraw();
    });

    const obsHSlider = this._el('slider-obs-height');
    obsHSlider?.addEventListener('input', () => {
      this.obstacleHeightM = Number(obsHSlider.value);
      this.syncReadouts();
      this.requestDraw();
    });
    this.modalEl.querySelectorAll('[data-map-obs-floors]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const floors = Number(btn.dataset.mapObsFloors) || 1;
        this.obstacleHeightM = clamp(floors * 3.5, 3, 45);
        this.syncControlsUI();
        this.syncReadouts();
        this.requestDraw();
      });
    });

    // Re-fetch live Open-Meteo & Overpass data
    this._el('btn-roof-fetch-intel')?.addEventListener('click', () => this.refreshSiteIntelligence(true));

    // Confirm workflow buttons
    this._el('btn-roof-confirm-compare')?.addEventListener('click', () => {
      this.onConfirmCompare?.(this.getSiteRoofSnapshot());
    });
    this._el('btn-roof-confirm-shading')?.addEventListener('click', () => {
      this.onConfirmShading?.(this.getSiteRoofSnapshot());
    });

    this.bindCanvasEvents();
    window.addEventListener('online', () => this.syncOfflineBanner());
    window.addEventListener('offline', () => this.syncOfflineBanner());
    window.addEventListener('resize', () => {
      if (this.modalEl?.classList.contains('open')) {
        this.resizeCanvas();
        this.requestDraw();
      }
    });
  }

  zoomAtScreenPoint(nextZoom, sx, sy) {
    const clampedZoom = clamp(nextZoom, 4, 20);
    if (Math.abs(clampedZoom - this.zoom) < 1e-4) return;
    const w = this.cssWidth || 640;
    const h = this.cssHeight || 400;
    const anchorGeo = this.screenToLatLon(sx, sy);
    this.zoom = clampedZoom;
    const anchorNewPx = latLonToWorldPx(anchorGeo.lat, anchorGeo.lon, this.zoom);
    const nextCenterPx = {
      x: anchorNewPx.x - (sx - w * 0.5),
      y: anchorNewPx.y - (sy - h * 0.5)
    };
    const nextCenter = worldPxToLatLon(nextCenterPx.x, nextCenterPx.y, this.zoom);
    this.centerLat = nextCenter.lat;
    this.centerLon = nextCenter.lon;
  }

  bindCanvasEvents() {
    if (!this.canvas) return;

    const getCanvasPos = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
      };
    };

    const findNearestVertex = (x, y, maxDistPx = 22) => {
      let bestIdx = -1;
      let bestDist = maxDistPx;
      this.points.forEach((pt, idx) => {
        const scr = this.latLonToScreen(pt.lat, pt.lon);
        const d = Math.hypot(scr.x - x, scr.y - y);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = idx;
        }
      });
      return bestIdx;
    };

    const getPinchMetrics = () => {
      const pts = Array.from(this._activePointers.values());
      const p0 = pts[0];
      const p1 = pts[1];
      return {
        dist: Math.max(10, Math.hypot(p1.x - p0.x, p1.y - p0.y)),
        mid: { x: (p0.x + p1.x) * 0.5, y: (p0.y + p1.y) * 0.5 }
      };
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      const pos = getCanvasPos(e);
      this._activePointers.set(e.pointerId, pos);
      this.canvas.setPointerCapture?.(e.pointerId);

      // Hide open search dropdown when interacting with canvas
      const resultsBox = this._el('roof-search-results');
      if (resultsBox && resultsBox.innerHTML) resultsBox.innerHTML = '';

      if (this._activePointers.size === 2) {
        this._dragging = false;
        this._dragVertexIdx = -1;
        this._didPinch = true;
        const { dist, mid } = getPinchMetrics();
        this._pinchPrevDist = dist;
        this._pinchPrevMid = mid;
        return;
      }

      if (this._activePointers.size === 1) {
        this._didPinch = false;
        this._pointerDownPos = pos;
        this._lastPointerPos = pos;
        this._pointerMoved = false;
        this._dragVertexIdx = findNearestVertex(pos.x, pos.y);
        this._dragging = true;
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const pos = getCanvasPos(e);
      if (this._activePointers.has(e.pointerId)) {
        this._activePointers.set(e.pointerId, pos);
      }

      // Two-finger smooth Pinch-to-Zoom + Pan
      if (this._activePointers.size === 2 && this._pinchPrevMid) {
        const { dist, mid } = getPinchMetrics();
        const panDx = mid.x - this._pinchPrevMid.x;
        const panDy = mid.y - this._pinchPrevMid.y;
        const centerPx = latLonToWorldPx(this.centerLat, this.centerLon, this.zoom);
        const pannedCenter = worldPxToLatLon(centerPx.x - panDx, centerPx.y - panDy, this.zoom);
        this.centerLat = pannedCenter.lat;
        this.centerLon = pannedCenter.lon;

        if (this._pinchPrevDist > 0 && Math.abs(dist - this._pinchPrevDist) > 0.5) {
          const deltaZoom = Math.log2(dist / this._pinchPrevDist);
          this.zoomAtScreenPoint(this.zoom + deltaZoom, mid.x, mid.y);
        }

        this._pinchPrevDist = dist;
        this._pinchPrevMid = mid;
        this.syncReadouts();
        this.requestDraw();
        return;
      }

      if (!this._dragging || !this._lastPointerPos || this._didPinch) return;
      const dx = pos.x - this._lastPointerPos.x;
      const dy = pos.y - this._lastPointerPos.y;
      if (Math.hypot(pos.x - this._pointerDownPos.x, pos.y - this._pointerDownPos.y) > 5) {
        this._pointerMoved = true;
      }

      if (this._dragVertexIdx >= 0) {
        const geo = this.screenToLatLon(pos.x, pos.y);
        const next = [...this.points];
        next[this._dragVertexIdx] = geo;
        this.points = next;
        this.syncReadouts();
        this.requestDraw();
      } else if (this.tool === 'pan' || this._pointerMoved) {
        const centerPx = latLonToWorldPx(this.centerLat, this.centerLon, this.zoom);
        const nextCenter = worldPxToLatLon(centerPx.x - dx, centerPx.y - dy, this.zoom);
        this.centerLat = nextCenter.lat;
        this.centerLon = nextCenter.lon;
        this.requestDraw();
      }
      this._lastPointerPos = pos;
    });

    const endPointer = (e) => {
      const pos = getCanvasPos(e);
      this._activePointers.delete(e.pointerId);
      this.canvas.releasePointerCapture?.(e.pointerId);

      if (this._activePointers.size < 2) {
        this._pinchPrevDist = 0;
        this._pinchPrevMid = null;
      }

      if (this._didPinch) {
        if (this._activePointers.size === 0) {
          this._didPinch = false;
        }
        this._dragging = false;
        this._dragVertexIdx = -1;
        return;
      }

      if (!this._dragging) return;
      const wasClick = !this._pointerMoved && this._dragVertexIdx < 0;
      this._dragging = false;
      this._dragVertexIdx = -1;

      if (wasClick) {
        const geo = this.screenToLatLon(pos.x, pos.y);
        if (this.tool === 'draw_roof') {
          if (this.points.length < 12) {
            this.points = [...this.points, geo];
            this.syncReadouts();
            this.requestDraw();
          }
        } else if (this.tool === 'place_obs') {
          this.obstaclePin = geo;
          if (this.obstacleHeightM <= this.roofHeightM + 1) {
            this.obstacleHeightM = Math.min(45, this.roofHeightM + 6);
          }
          this.syncControlsUI();
          this.syncReadouts();
          this.requestDraw();
          this.showMapToast('✓ تم تحديد المبنى المجاور — اضغط «محاكاة المبنى والظل 3D الآن» بالأسفل');
        } else {
          // Smooth double-tap zoom in pan mode
          const now = Date.now();
          if (
            this._lastTapPos &&
            now - this._lastTapTime < 300 &&
            Math.hypot(pos.x - this._lastTapPos.x, pos.y - this._lastTapPos.y) < 26
          ) {
            this.zoomAtScreenPoint(this.zoom + 1.1, pos.x, pos.y);
            this.syncReadouts();
            this.requestDraw();
            this._lastTapTime = 0;
            this._lastTapPos = null;
          } else {
            this._lastTapTime = now;
            this._lastTapPos = pos;
          }
        }
      }
    };

    this.canvas.addEventListener('pointerup', endPointer);
    this.canvas.addEventListener('pointercancel', endPointer);

    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const pos = getCanvasPos(e);
      const step = clamp(-e.deltaY * 0.0022, -0.75, 0.75);
      this.zoomAtScreenPoint(this.zoom + step, pos.x, pos.y);
      this.syncReadouts();
      this.requestDraw();
    }, { passive: false });
  }

  syncOfflineBanner() {
    const banner = this._el('map-offline-banner');
    if (!banner) return;
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    banner.style.display = isOffline ? 'block' : 'none';
  }

  open(initialSiteRoof = null) {
    this.bindUI();
    if (initialSiteRoof && initialSiteRoof.points?.length >= 3) {
      this.applySiteRoofObject(initialSiteRoof);
    } else if (this.points.length < 3) {
      this.loadPreset(this.presetId || 'engineering_tripoli', false);
    }

    this.backdropEl?.classList.add('open');
    this.modalEl?.classList.add('open');
    this.syncOfflineBanner();
    this.resizeCanvas();
    this.syncControlsUI();
    this.syncReadouts();
    this.requestDraw();
    requestAnimationFrame(() => {
      this.resizeCanvas();
      this.requestDraw();
    });
  }

  close() {
    this.modalEl?.classList.remove('open');
    this.backdropEl?.classList.remove('open');
  }

  applySiteRoofObject(site) {
    this.presetId = site.presetId || '';
    this.label = site.label || `${site.lat.toFixed(3)}°, ${site.lon.toFixed(3)}°`;
    this.centerLat = site.lat;
    this.centerLon = site.lon;
    this.tzOffset = site.tzOffset ?? Math.round(site.lon / 15);
    this.zoom = site.zoom ?? 18;
    this.points = Array.isArray(site.points) && site.points.length >= 3
      ? site.points.map((p) => ({ lat: p.lat, lon: p.lon }))
      : createDefaultRoofRectangle(site.lat, site.lon, 14, 10);
    this.roofHeightM = site.roofHeightM ?? 12;
    this.obstacleHeightM = site.obstacleHeightM ?? 18;
    this.obstaclePin = site.obstaclePin ? { ...site.obstaclePin } : null;
    this.climate = site.climate ? { ...site.climate } : { tAmb: 27, cloudFactor: 0.94, windSpeed: 3.0, source: 'offline-profile' };
    this.osmBuildingHeightM = site.osmBuildingHeightM ?? null;
  }

  loadPreset(presetId, fetchLive = false) {
    const built = buildPresetSiteRoof(presetId);
    this.applySiteRoofObject(built);
    this.intelStatusText = `تم تحميل موقع: ${built.shortLabel || built.label}`;
    this.syncControlsUI();
    this.syncReadouts();
    this.requestDraw();
    if (fetchLive) {
      this.refreshSiteIntelligence(false);
    }
  }

  async handleSearch(queryText, { autoJumpSingle = true } = {}) {
    const resultsBox = this._el('roof-search-results');
    const q = String(queryText || '').trim();
    if (!q) return;
    this.intelStatusText = 'جاري البحث داخل ليبيا...';
    this.syncReadouts();

    const hits = await searchMapLocation(q);
    if (!hits || hits.length === 0) {
      this.intelStatusText = 'لم يُعثر على نتائج — جرّب اسم منطقة في ليبيا أو الصق إحداثيات.';
      if (resultsBox) resultsBox.innerHTML = '';
      this.syncReadouts();
      return;
    }

    if ((autoJumpSingle && hits.length === 1) || !resultsBox) {
      this.jumpToCoordinates(hits[0].lat, hits[0].lon, {
        label: hits[0].displayName.split('،')[0].split(',')[0],
        tzOffset: hits[0].tzOffset,
        zoom: hits[0].zoom || 17.5
      });
      if (resultsBox) resultsBox.innerHTML = '';
      this.showMapToast(`📍 تم الانتقال إلى: ${hits[0].displayName.split('،')[0]}`);
      return;
    }

    resultsBox.innerHTML = hits.slice(0, 6).map((h, idx) => `
      <button class="roof-search-hit" data-hit-idx="${idx}" type="button">
        📍 ${escapeHtml(h.displayName.slice(0, 72))}
      </button>
    `).join('');
    resultsBox.querySelectorAll('.roof-search-hit').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = hits[Number(btn.dataset.hitIdx)];
        if (item) {
          this.jumpToCoordinates(item.lat, item.lon, {
            label: item.displayName.split('،')[0].split(',')[0],
            tzOffset: item.tzOffset,
            zoom: item.zoom || 18
          });
          this.showMapToast(`📍 تم الانتقال إلى: ${item.displayName.split('،')[0]}`);
        }
        resultsBox.innerHTML = '';
      });
    });
  }

  async handleGPS() {
    this.showMapToast('جاري تحديد موقعك بدقة عبر GPS...');
    this.intelStatusText = 'جاري تحديد إحداثيات موقعك الحالي...';
    this.syncReadouts();

    const tryHighAccuracyNative = () =>
      new Promise((resolve, reject) => {
        if (typeof navigator === 'undefined' || !navigator.geolocation) {
          reject(new Error('unsupported'));
          return;
        }
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve({
            lat: Number(pos.coords.latitude.toFixed(5)),
            lon: Number(pos.coords.longitude.toFixed(5)),
            tzOffset: Math.round(pos.coords.longitude / 15),
            accuracy: Math.round(pos.coords.accuracy || 20),
            source: 'gps-high'
          }),
          (err) => reject(err),
          { enableHighAccuracy: true, timeout: 4500, maximumAge: 60000 }
        );
      });

    try {
      let loc;
      try {
        loc = await tryHighAccuracyNative();
      } catch (nativeErr) {
        loc = await requestDeviceGPS({ nativeFn: () => Promise.reject(nativeErr) });
      }

      this.userGpsPos = { lat: loc.lat, lon: loc.lon, accuracy: loc.accuracy, source: loc.source };
      const isNetwork = loc.source === 'network';
      const targetZoom = loc.accuracy && loc.accuracy < 450 ? 18.5 : 15;
      const label = isNetwork ? 'موقعي التقريبي (عبر الشبكة)' : 'موقعي الحالي (GPS)';
      this.jumpToCoordinates(loc.lat, loc.lon, {
        label,
        tzOffset: Math.round(loc.lon / 15),
        zoom: targetZoom
      });
      const toastMsg = isNetwork
        ? '✓ تم تحديد المنطقة عبر الشبكة — حرّك الخريطة فوق مبناك وحدد السطح'
        : `✓ تم التقاط موقع GPS بدقة (${loc.accuracy || 15} m)`;
      this.showMapToast(toastMsg, 4200);
    } catch (err) {
      const errMsg = err?.message || 'تعذّر التقاط الموقع — جرّب البحث باسم منطقتك أو لصق الإحداثيات.';
      this.intelStatusText = errMsg;
      this.syncReadouts();
      this.showMapToast(`⚠ ${errMsg}`, 4200);
    }
  }

  jumpToCoordinates(lat, lon, { label = '', tzOffset = null, zoom = 18 } = {}) {
    this.presetId = '';
    this.centerLat = lat;
    this.centerLon = lon;
    this.tzOffset = tzOffset ?? Math.round(lon / 15);
    this.zoom = clamp(zoom, 4, 20);
    this.label = label || `${lat.toFixed(3)}°, ${lon.toFixed(3)}°`;
    this.points = createDefaultRoofRectangle(lat, lon, 15, 11);
    this.obstaclePin = null;
    this.syncControlsUI();
    this.syncReadouts();
    this.requestDraw();
    this.refreshSiteIntelligence(true);
  }

  async refreshSiteIntelligence(updateHeightIfFound = true) {
    const metrics = this.getMetrics();
    const qLat = metrics.valid ? metrics.centroidLat : this.centerLat;
    const qLon = metrics.valid ? metrics.centroidLon : this.centerLon;

    this.intelStatusText = 'جاري جلب المناخ الحي (Open-Meteo) وارتفاع المبنى (OSM)...';
    this.syncReadouts();

    const [climateRes, heightRes] = await Promise.all([
      fetchSiteClimate(qLat, qLon, this.climate),
      fetchNearbyBuildingHeight(qLat, qLon, this.roofHeightM)
    ]);

    this.climate = {
      tAmb: climateRes.tAmb,
      cloudFactor: climateRes.cloudFactor,
      windSpeed: climateRes.windSpeed,
      source: climateRes.source
    };
    if (typeof climateRes.tzOffset === 'number') {
      this.tzOffset = climateRes.tzOffset;
    }
    if (heightRes.ok && updateHeightIfFound) {
      this.roofHeightM = heightRes.roofHeightM;
      this.osmBuildingHeightM = heightRes.roofHeightM;
    }

    const parts = [];
    parts.push(climateRes.ok ? 'مناخ حي Open-Meteo' : 'مناخ تقديري محلي');
    parts.push(
      heightRes.ok
        ? `ارتفاع OSM: ${heightRes.roofHeightM}m`
        : 'بيانات ارتفاع المبنى/العائق غير متوفرة من الخريطة — اضبط الارتفاع يدوياً أو بالأدوار'
    );
    this.intelStatusText = parts.join(' • ');

    this.syncControlsUI();
    this.syncReadouts();
    this.requestDraw();
  }

  getMetrics() {
    return computeRoofPolygonMetrics(this.points, this.centerLat);
  }

  getSiteRoofSnapshot() {
    const metrics = this.getMetrics();
    const safeMetrics = metrics.valid
      ? metrics
      : computeRoofPolygonMetrics(createDefaultRoofRectangle(this.centerLat, this.centerLon, 14, 10), this.centerLat);

    const roofLat = safeMetrics.centroidLat;
    const roofLon = safeMetrics.centroidLon;
    const obstacleMetrics = this.obstaclePin
      ? computeObstacleFromMapPin({
          roofLat,
          roofLon,
          obsLat: this.obstaclePin.lat,
          obsLon: this.obstaclePin.lon,
          roofHeightM: this.roofHeightM,
          obstacleHeightM: this.obstacleHeightM
        })
      : null;

    const presetMeta = this.presetId ? ROOF_MAP_PRESETS[this.presetId] : null;
    return {
      presetId: this.presetId,
      presetFacilityType: presetMeta?.facilityType || null,
      presetEnergyNeed: presetMeta?.energyNeed || null,
      presetTargetTempC: presetMeta?.targetTempC ?? null,
      label: this.label,
      lat: roofLat,
      lon: roofLon,
      tzOffset: this.tzOffset,
      zoom: this.zoom,
      points: this.points.length >= 3
        ? this.points.map((p) => ({ ...p }))
        : createDefaultRoofRectangle(this.centerLat, this.centerLon, 14, 10),
      metrics: safeMetrics,
      roofHeightM: this.roofHeightM,
      obstacleHeightM: this.obstacleHeightM,
      obstaclePin: this.obstaclePin ? { ...this.obstaclePin } : null,
      obstacleMetrics,
      climate: { ...this.climate },
      osmBuildingHeightM: this.osmBuildingHeightM,
      confirmedAt: Date.now()
    };
  }

  syncControlsUI() {
    if (!this.modalEl) return;
    this.modalEl.querySelectorAll('.roof-preset-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.preset === this.presetId);
    });
    this.modalEl.querySelectorAll('.roof-layer-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.layer === this.layer);
    });
    this.modalEl.querySelectorAll('.roof-tool-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tool === this.tool);
    });

    const clearObsBtn = this._el('btn-roof-clear-obs');
    if (clearObsBtn) {
      clearObsBtn.style.display = this.obstaclePin ? '' : 'none';
    }

    const roofSlider = this._el('slider-roof-height');
    if (roofSlider) roofSlider.value = String(this.roofHeightM);
    const obsSlider = this._el('slider-obs-height');
    if (obsSlider) obsSlider.value = String(this.obstacleHeightM);

    const hintEl = this._el('roof-tool-hint');
    if (hintEl) {
      if (this.tool === 'draw_roof') {
        hintEl.textContent = 'انقر على أركان السطح أو اسحب الزوايا الصفراء؛ استخدم إصبعين للتقريب السلس.';
      } else if (this.tool === 'place_obs') {
        hintEl.textContent = 'انقر فوق المبنى المجاور لتحديده ثم اضغط زر «محاكاة المبنى والظل 3D» بالأسفل.';
      } else {
        hintEl.textContent = 'اسحب للتحريك، قرّب بإصبعين بسلاسة، أو اسحب الزوايا الصفراء لتعديل مساحة السطح.';
      }
    }

    // Contextual Sticky Footer Action Promotion
    const confirmCompareBtn = this._el('btn-roof-confirm-compare');
    const confirmShadingBtn = this._el('btn-roof-confirm-shading');
    if (confirmCompareBtn && confirmShadingBtn) {
      if (this.obstaclePin) {
        confirmShadingBtn.classList.add('primary');
        confirmShadingBtn.style.order = '-1';
        confirmShadingBtn.textContent = '🏢 محاكاة المبنى والظل 3D الآن';
        confirmCompareBtn.classList.remove('primary');
        confirmCompareBtn.style.order = '1';
        confirmCompareBtn.textContent = '🚀 مقارنة الـ 3 أنظمة (0→100%)';
      } else {
        confirmCompareBtn.classList.add('primary');
        confirmCompareBtn.style.order = '-1';
        confirmCompareBtn.textContent = '🚀 اعتمد السطح وقارن الأنظمة الـ 3 (0→100%)';
        confirmShadingBtn.classList.remove('primary');
        confirmShadingBtn.style.order = '1';
        confirmShadingBtn.textContent = '⛅ محاكاة التظليل 3D';
      }
    }
  }

  syncReadouts() {
    if (!this.modalEl) return;
    const m = this.getMetrics();
    const lat = m.valid ? m.centroidLat : this.centerLat;
    const lon = m.valid ? m.centroidLon : this.centerLon;

    const coordsEl = this._el('roof-val-coords');
    if (coordsEl) {
      const latD = `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? 'N' : 'S'}`;
      const lonD = `${Math.abs(lon).toFixed(4)}°${lon >= 0 ? 'E' : 'W'}`;
      coordsEl.textContent = `${latD}, ${lonD} (UTC${this.tzOffset >= 0 ? '+' : ''}${this.tzOffset})`;
    }

    const areaEl = this._el('roof-val-area');
    if (areaEl) {
      areaEl.textContent = m.valid
        ? `${Math.round(m.areaM2)} m² (متاح ${Math.round(m.usableAreaM2)} m²)`
        : `أضف ${Math.max(0, 3 - this.points.length)} زوايا على الأقل لحساب المساحة`;
    }

    const dimsEl = this._el('roof-val-dims');
    if (dimsEl) {
      dimsEl.textContent = m.valid
        ? `${m.lengthM.toFixed(1)} × ${m.widthM.toFixed(1)} m | مواجهة ${m.roofAzimuthDeg}°`
        : '—';
    }

    const obsEl = this._el('roof-val-obs');
    if (obsEl) {
      if (!this.obstaclePin) {
        obsEl.textContent = 'لا يوجد مبنى مجاور محدد';
      } else {
        const obs = computeObstacleFromMapPin({
          roofLat: lat,
          roofLon: lon,
          obsLat: this.obstaclePin.lat,
          obsLon: this.obstaclePin.lon,
          roofHeightM: this.roofHeightM,
          obstacleHeightM: this.obstacleHeightM
        });
        const sign = obs.relHeightM > 0 ? `+${obs.relHeightM}m` : 'أقل/مساوٍ للسطح';
        obsEl.textContent = `${obs.distanceM} m | زاوية ${obs.azimuthDeg}° | فرق ارتفاع ${sign}`;
      }
    }

    const climEl = this._el('roof-val-climate');
    if (climEl) {
      climEl.textContent = `${Math.round(this.climate.tAmb)}°C | صفاء ${Math.round(this.climate.cloudFactor * 100)}% | رياح ${this.climate.windSpeed} m/s`;
    }

    const statusEl = this._el('roof-val-intel-status');
    if (statusEl) statusEl.textContent = this.intelStatusText;

    const zEl = this._el('roof-zoom-badge');
    if (zEl) zEl.textContent = `Z${this.zoom.toFixed(1)}`;

    const rhVal = this._el('val-roof-height');
    if (rhVal) rhVal.textContent = `${this.roofHeightM} m`;
    const ohVal = this._el('val-obs-height');
    if (ohVal) ohVal.textContent = `${this.obstacleHeightM} m`;
  }

  resizeCanvas() {
    if (!this.canvas) return;
    const wrap = this.canvas.parentElement;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    const w = Math.max(280, Math.round(rect.width));
    const h = Math.max(240, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    this.cssWidth = w;
    this.cssHeight = h;
    this.dpr = dpr;
  }

  latLonToScreen(lat, lon) {
    const centerPx = latLonToWorldPx(this.centerLat, this.centerLon, this.zoom);
    const ptPx = latLonToWorldPx(lat, lon, this.zoom);
    return {
      x: (this.cssWidth || 640) * 0.5 + (ptPx.x - centerPx.x),
      y: (this.cssHeight || 400) * 0.5 + (ptPx.y - centerPx.y)
    };
  }

  screenToLatLon(sx, sy) {
    const centerPx = latLonToWorldPx(this.centerLat, this.centerLon, this.zoom);
    const wx = centerPx.x + (sx - (this.cssWidth || 640) * 0.5);
    const wy = centerPx.y + (sy - (this.cssHeight || 400) * 0.5);
    return worldPxToLatLon(wx, wy, this.zoom);
  }

  _getTileUrl(tx, ty, z, useEsriFallback = false) {
    if (useEsriFallback) {
      return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}`;
    }
    if (this.layer === 'osm') {
      return `https://tile.openstreetmap.org/${z}/${tx}/${ty}.png`;
    }
    const sub = (tx + ty) & 3;
    if (this.layer === 'satellite') {
      return `https://mt${sub}.google.com/vt/lyrs=s&hl=ar&x=${tx}&y=${ty}&z=${z}`;
    }
    return `https://mt${sub}.google.com/vt/lyrs=y&hl=ar&x=${tx}&y=${ty}&z=${z}`;
  }

  _getOrLoadTile(tx, ty, z) {
    const key = `${this.layer}:${z}:${tx}:${ty}`;
    const existing = this.tileCache.get(key);
    if (existing) return existing;

    if (this.tileCache.size > 220) {
      const oldestKey = this.tileCache.keys().next().value;
      this.tileCache.delete(oldestKey);
    }

    const entry = { img: null, status: 'loading', triedFallback: false };
    this.tileCache.set(key, entry);

    if (typeof Image !== 'function') {
      entry.status = 'error';
      return entry;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      entry.img = img;
      entry.status = 'ready';
      this.requestDraw();
    };
    img.onerror = () => {
      if (this.layer !== 'osm' && !entry.triedFallback) {
        entry.triedFallback = true;
        img.src = this._getTileUrl(tx, ty, z, true);
      } else {
        entry.status = 'error';
      }
    };
    img.src = this._getTileUrl(tx, ty, z, false);
    return entry;
  }

  _drawParentTileFallback(ctx, wrappedTx, ty, tileZ, drawX, drawY, drawSize) {
    for (let up = 1; up <= 2; up++) {
      const pz = tileZ - up;
      if (pz < 4) break;
      const factor = 1 << up;
      const ptx = Math.floor(wrappedTx / factor);
      const pty = Math.floor(ty / factor);
      const pEntry = this.tileCache.get(`${this.layer}:${pz}:${ptx}:${pty}`);
      if (pEntry?.status === 'ready' && pEntry.img) {
        const subSize = TILE_SIZE / factor;
        const sx = (wrappedTx % factor) * subSize;
        const sy = (ty % factor) * subSize;
        ctx.drawImage(pEntry.img, sx, sy, subSize, subSize, drawX, drawY, drawSize, drawSize);
        return true;
      }
    }
    return false;
  }

  requestDraw() {
    if (this._rafPending) return;
    this._rafPending = true;
    requestAnimationFrame(() => {
      this._rafPending = false;
      this.draw();
    });
  }

  draw() {
    if (!this.ctx || !this.canvas) return;
    this.resizeCanvas();
    const ctx = this.ctx;
    const w = this.cssWidth || 640;
    const h = this.cssHeight || 400;
    const dpr = this.dpr || 1;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Dark Engineering Base Background (works offline too)
    ctx.fillStyle = '#091426';
    ctx.fillRect(0, 0, w, h);

    const mpp = metersPerPixelAtLat(this.centerLat, this.zoom);
    const gridMeters = mpp < 0.8 ? 5 : mpp < 3 ? 20 : 100;
    const gridStepPx = Math.max(24, gridMeters / mpp);

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
    ctx.lineWidth = 1;
    const centerFracPx = latLonToWorldPx(this.centerLat, this.centerLon, this.zoom);
    const offsetX = -((centerFracPx.x % gridStepPx + gridStepPx) % gridStepPx);
    const offsetY = -((centerFracPx.y % gridStepPx + gridStepPx) % gridStepPx);
    for (let x = offsetX; x < w; x += gridStepPx) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = offsetY; y < h; y += gridStepPx) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // 2. Smooth Fractional Web Mercator Tiles (with parent-tile placeholder for zero flicker)
    const tileZ = clamp(Math.floor(this.zoom), 4, 19);
    const scale = Math.pow(2, this.zoom - tileZ);
    const drawSize = Math.ceil(TILE_SIZE * scale) + 1;
    const maxTiles = Math.pow(2, tileZ);
    const centerTilePx = latLonToWorldPx(this.centerLat, this.centerLon, tileZ);
    const halfTileSpanW = (w * 0.5) / scale;
    const halfTileSpanH = (h * 0.5) / scale;

    const startTx = Math.floor((centerTilePx.x - halfTileSpanW) / TILE_SIZE);
    const endTx = Math.floor((centerTilePx.x + halfTileSpanW) / TILE_SIZE);
    const startTy = Math.floor((centerTilePx.y - halfTileSpanH) / TILE_SIZE);
    const endTy = Math.floor((centerTilePx.y + halfTileSpanH) / TILE_SIZE);

    for (let ty = startTy; ty <= endTy; ty++) {
      if (ty < 0 || ty >= maxTiles) continue;
      for (let tx = startTx; tx <= endTx; tx++) {
        const wrappedTx = ((tx % maxTiles) + maxTiles) % maxTiles;
        const drawX = Math.floor((tx * TILE_SIZE - centerTilePx.x) * scale + w * 0.5);
        const drawY = Math.floor((ty * TILE_SIZE - centerTilePx.y) * scale + h * 0.5);
        const tile = this._getOrLoadTile(wrappedTx, ty, tileZ);
        if (tile.status === 'ready' && tile.img) {
          ctx.drawImage(tile.img, drawX, drawY, drawSize, drawSize);
        } else {
          this._drawParentTileFallback(ctx, wrappedTx, ty, tileZ, drawX, drawY, drawSize);
        }
      }
    }

    // Subtle scrim for vector overlay contrast
    ctx.fillStyle = 'rgba(8, 15, 28, 0.14)';
    ctx.fillRect(0, 0, w, h);

    // 3. Draw Blue User GPS Marker if captured
    if (this.userGpsPos) {
      const uScr = this.latLonToScreen(this.userGpsPos.lat, this.userGpsPos.lon);
      ctx.beginPath();
      ctx.arc(uScr.x, uScr.y, 16, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(uScr.x, uScr.y, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#0ea5e9';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }

    // 4. Draw Roof Polygon
    const metrics = this.getMetrics();
    if (this.points.length > 0) {
      const screenPts = this.points.map((p) => this.latLonToScreen(p.lat, p.lon));
      ctx.beginPath();
      screenPts.forEach((sp, i) => {
        if (i === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      });
      if (screenPts.length >= 3) {
        ctx.closePath();
        ctx.fillStyle = 'rgba(245, 158, 11, 0.28)';
        ctx.fill();
      }
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      if (metrics.valid) {
        ctx.font = '600 11px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        metrics.edges.forEach((edge) => {
          const spA = this.latLonToScreen(edge.a.lat, edge.a.lon);
          const spB = this.latLonToScreen(edge.b.lat, edge.b.lon);
          if (Math.hypot(spB.x - spA.x, spB.y - spA.y) < 46) return;
          const mid = this.latLonToScreen(edge.midLat, edge.midLon);
          const label = `${edge.lengthM.toFixed(1)}m`;
          const bw = ctx.measureText(label).width + 10;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
          ctx.fillRect(mid.x - bw * 0.5, mid.y - 9, bw, 18);
          ctx.fillStyle = '#fde68a';
          ctx.fillText(label, mid.x, mid.y);
        });
      }

      screenPts.forEach((sp, idx) => {
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 6.5, 0, Math.PI * 2);
        ctx.fillStyle = idx === 0 ? '#38bdf8' : '#fbbf24';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#0f172a';
        ctx.stroke();
      });

      if (metrics.valid) {
        const cScr = this.latLonToScreen(metrics.centroidLat, metrics.centroidLon);
        ctx.beginPath();
        ctx.arc(cScr.x, cScr.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = '#38bdf8';
        ctx.fill();

        const tag = `${Math.round(metrics.areaM2)} m² | H:${this.roofHeightM}m`;
        ctx.font = '700 11px sans-serif';
        const tw = ctx.measureText(tag).width + 14;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
        ctx.fillRect(cScr.x - tw * 0.5, cScr.y - 26, tw, 20);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1;
        ctx.strokeRect(cScr.x - tw * 0.5, cScr.y - 26, tw, 20);
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(tag, cScr.x, cScr.y - 16);
      }
    }

    // 5. Neighbor Obstacle Pin + Shadow Ray
    if (this.obstaclePin) {
      const roofLat = metrics.valid ? metrics.centroidLat : this.centerLat;
      const roofLon = metrics.valid ? metrics.centroidLon : this.centerLon;
      const roofScr = this.latLonToScreen(roofLat, roofLon);
      const obsScr = this.latLonToScreen(this.obstaclePin.lat, this.obstaclePin.lon);
      const obs = computeObstacleFromMapPin({
        roofLat,
        roofLon,
        obsLat: this.obstaclePin.lat,
        obsLon: this.obstaclePin.lon,
        roofHeightM: this.roofHeightM,
        obstacleHeightM: this.obstacleHeightM
      });

      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(roofScr.x, roofScr.y);
      ctx.lineTo(obsScr.x, obsScr.y);
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(obsScr.x, obsScr.y, 8.5, 0, Math.PI * 2);
      ctx.fillStyle = '#e11d48';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fff1f2';
      ctx.stroke();

      const obsTag = `مبنى مجاور ${obs.distanceM}m (${obs.relHeightM > 0 ? `+${obs.relHeightM}m` : 'منخفض'})`;
      ctx.font = '700 11px sans-serif';
      const ow = ctx.measureText(obsTag).width + 12;
      ctx.fillStyle = 'rgba(136, 19, 55, 0.92)';
      ctx.fillRect(obsScr.x - ow * 0.5, obsScr.y + 12, ow, 20);
      ctx.fillStyle = '#fff1f2';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(obsTag, obsScr.x, obsScr.y + 22);
    }

    // 6. Metric Scale Bar (Bottom Left)
    const targetMeters = gridMeters;
    const barPx = clamp(targetMeters / mpp, 40, 120);
    const bx = 14;
    const by = h - 18;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(bx - 6, by - 18, barPx + 14, 24);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx, by - 5);
    ctx.lineTo(bx, by);
    ctx.lineTo(bx + barPx, by);
    ctx.lineTo(bx + barPx, by - 5);
    ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${Math.round(barPx * mpp)} m`, bx + barPx * 0.5, by - 9);

    ctx.restore();
  }
}
