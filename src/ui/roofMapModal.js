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

/**
 * Interactive Zero-Dependency Web Mercator Satellite Roof & Neighbor Obstacle Picker.
 * Renders Esri World Imagery / OpenStreetMap tiles over an architectural fallback grid.
 */
export class RoofMapController {
  constructor({ modalEl, backdropEl, onConfirmCompare, onConfirmShading, onClose } = {}) {
    this.modalEl = modalEl;
    this.backdropEl = backdropEl;
    this.onConfirmCompare = onConfirmCompare;
    this.onConfirmShading = onConfirmShading;
    this.onClose = onClose;

    this.layer = 'satellite'; // 'satellite' | 'osm'
    this.tool = 'pan';        // 'pan' | 'draw_roof' | 'place_obs'
    this.centerLat = 30.0444;
    this.centerLon = 31.2357;
    this.zoom = 18;
    this.tzOffset = 2;
    this.presetId = 'cairo_commercial';
    this.label = 'القاهرة — مبنى تجاري وإداري';

    this.points = [];
    this.roofHeightM = 15;
    this.obstacleHeightM = 17;
    this.obstaclePin = null;
    this.climate = { tAmb: 29, cloudFactor: 0.94, windSpeed: 3.2, source: 'offline-profile' };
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
  }

  _el(id) {
    return this.modalEl ? this.modalEl.querySelector(`#${id}`) : document.getElementById(id);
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

    // Base map layer toggle (Satellite vs OSM Street)
    this.modalEl.querySelectorAll('.roof-layer-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.layer = btn.dataset.layer === 'osm' ? 'osm' : 'satellite';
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

    // Search location bar
    const searchInput = this._el('roof-search-input');
    this._el('btn-roof-search')?.addEventListener('click', () => this.handleSearch(searchInput?.value));
    searchInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.handleSearch(searchInput.value);
      }
    });

    // GPS current location
    this._el('btn-roof-gps')?.addEventListener('click', () => this.handleGPS());

    // Polygon & Obstacle quick actions
    this._el('btn-roof-new-poly')?.addEventListener('click', () => {
      this.points = [];
      this.tool = 'draw_roof';
      this.syncControlsUI();
      this.syncReadouts();
      this.requestDraw();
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
      this.syncReadouts();
      this.requestDraw();
    });

    // Zoom buttons
    this._el('btn-roof-zoom-in')?.addEventListener('click', () => {
      this.zoom = clamp(this.zoom + 1, 4, 19);
      this.syncReadouts();
      this.requestDraw();
    });
    this._el('btn-roof-zoom-out')?.addEventListener('click', () => {
      this.zoom = clamp(this.zoom - 1, 4, 19);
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
    window.addEventListener('resize', () => {
      if (this.modalEl?.classList.contains('open')) {
        this.resizeCanvas();
        this.requestDraw();
      }
    });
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

    const findNearestVertex = (x, y, maxDistPx = 15) => {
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

    this.canvas.addEventListener('pointerdown', (e) => {
      const pos = getCanvasPos(e);
      this._pointerDownPos = pos;
      this._lastPointerPos = pos;
      this._pointerMoved = false;
      this._dragVertexIdx = findNearestVertex(pos.x, pos.y);
      this._dragging = true;
      this.canvas.setPointerCapture?.(e.pointerId);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this._dragging || !this._lastPointerPos) return;
      const pos = getCanvasPos(e);
      const dx = pos.x - this._lastPointerPos.x;
      const dy = pos.y - this._lastPointerPos.y;
      if (Math.hypot(pos.x - this._pointerDownPos.x, pos.y - this._pointerDownPos.y) > 4) {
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
      if (!this._dragging) return;
      const pos = getCanvasPos(e);
      const wasClick = !this._pointerMoved && this._dragVertexIdx < 0;
      this._dragging = false;
      this._dragVertexIdx = -1;
      this.canvas.releasePointerCapture?.(e.pointerId);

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
          this.syncReadouts();
          this.requestDraw();
        }
      }
    };

    this.canvas.addEventListener('pointerup', endPointer);
    this.canvas.addEventListener('pointercancel', endPointer);

    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 1 : -1;
      const nextZ = clamp(this.zoom + delta, 4, 19);
      if (nextZ !== this.zoom) {
        this.zoom = nextZ;
        this.syncReadouts();
        this.requestDraw();
      }
    }, { passive: false });
  }

  open(initialSiteRoof = null) {
    this.bindUI();
    if (initialSiteRoof && initialSiteRoof.points?.length >= 3) {
      this.applySiteRoofObject(initialSiteRoof);
    } else if (this.points.length < 3) {
      this.loadPreset(this.presetId || 'cairo_commercial', false);
    }

    this.backdropEl?.classList.add('open');
    this.modalEl?.classList.add('open');
    this.resizeCanvas();
    this.syncControlsUI();
    this.syncReadouts();
    this.requestDraw();
    // Double resize check after layout transition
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
    this.roofHeightM = site.roofHeightM ?? 9;
    this.obstacleHeightM = site.obstacleHeightM ?? 15;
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

  async handleSearch(queryText) {
    const resultsBox = this._el('roof-search-results');
    const q = String(queryText || '').trim();
    if (!q) return;
    this.intelStatusText = 'جاري البحث عن الموقع الجغرافي...';
    this.syncReadouts();

    const hits = await searchMapLocation(q);
    if (!hits || hits.length === 0) {
      this.intelStatusText = 'لم يتم العثور على نتائج — جرّب اسم مدينة أو إحداثيات.';
      if (resultsBox) resultsBox.innerHTML = '';
      this.syncReadouts();
      return;
    }

    if (hits.length === 1 || !resultsBox) {
      this.jumpToCoordinates(hits[0].lat, hits[0].lon, {
        label: hits[0].displayName.split(',')[0],
        tzOffset: hits[0].tzOffset,
        zoom: 17
      });
      if (resultsBox) resultsBox.innerHTML = '';
      return;
    }

    resultsBox.innerHTML = hits.slice(0, 4).map((h, idx) => `
      <button class="roof-search-hit" data-hit-idx="${idx}" type="button">
        📍 ${h.displayName.slice(0, 68)}
      </button>
    `).join('');
    resultsBox.querySelectorAll('.roof-search-hit').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = hits[Number(btn.dataset.hitIdx)];
        if (item) {
          this.jumpToCoordinates(item.lat, item.lon, {
            label: item.displayName.split(',')[0],
            tzOffset: item.tzOffset,
            zoom: 18
          });
        }
        resultsBox.innerHTML = '';
      });
    });
  }

  handleGPS() {
    if (!navigator.geolocation) {
      this.intelStatusText = 'خدمة GPS غير متاحة — يمكنك اختيار موقع من القوائم أو البحث.';
      this.syncReadouts();
      return;
    }
    this.intelStatusText = 'جاري تحديد إحداثيات GPS الفعلية...';
    this.syncReadouts();
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        this.jumpToCoordinates(pos.coords.latitude, pos.coords.longitude, {
          label: 'موقعي الحالي (GPS)',
          tzOffset: Math.round(pos.coords.longitude / 15),
          zoom: 18
        });
      },
      () => {
        this.intelStatusText = 'تعذّر التقاط GPS تلقائياً — استمر بالخريطة أو البحث اليدوي.';
        this.syncReadouts();
      },
      { timeout: 5000, maximumAge: 60000 }
    );
  }

  jumpToCoordinates(lat, lon, { label = '', tzOffset = null, zoom = 18 } = {}) {
    this.presetId = '';
    this.centerLat = lat;
    this.centerLon = lon;
    this.tzOffset = tzOffset ?? Math.round(lon / 15);
    this.zoom = zoom;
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
    parts.push(heightRes.ok ? `ارتفاع OSM: ${heightRes.roofHeightM}m` : 'ارتفاع قياسي للمبنى');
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

    return {
      presetId: this.presetId,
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

    const roofSlider = this._el('slider-roof-height');
    if (roofSlider) roofSlider.value = String(this.roofHeightM);
    const obsSlider = this._el('slider-obs-height');
    if (obsSlider) obsSlider.value = String(this.obstacleHeightM);

    const hintEl = this._el('roof-tool-hint');
    if (hintEl) {
      if (this.tool === 'draw_roof') {
        hintEl.textContent = 'انقر على أركان السطح في الخريطة أو اسحب أي زاوية لتعديل الحدود بدقة.';
      } else if (this.tool === 'place_obs') {
        hintEl.textContent = 'انقر فوق أي مبنى مجاور لقياس المسافة والاتجاه وتأثير ظله على السطح.';
      } else {
        hintEl.textContent = 'اسحب الخريطة للتحريك أو اسحب أركان المضلع لتعديل مساحة السطح مباشرة.';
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
        obsEl.textContent = 'لا يوجد عائق مجاور محدد';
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
    if (zEl) zEl.textContent = `Z${this.zoom}`;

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

  _getTileUrl(tx, ty, z) {
    if (this.layer === 'osm') {
      return `https://tile.openstreetmap.org/${z}/${tx}/${ty}.png`;
    }
    return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}`;
  }

  _getOrLoadTile(tx, ty, z) {
    const key = `${this.layer}:${z}:${tx}:${ty}`;
    const existing = this.tileCache.get(key);
    if (existing) return existing;

    if (this.tileCache.size > 160) {
      const oldestKey = this.tileCache.keys().next().value;
      this.tileCache.delete(oldestKey);
    }

    const entry = { img: null, status: 'loading' };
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
      entry.status = 'error';
    };
    img.src = this._getTileUrl(tx, ty, z);
    return entry;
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
    const centerPx = latLonToWorldPx(this.centerLat, this.centerLon, this.zoom);
    const offsetX = -((centerPx.x % gridStepPx + gridStepPx) % gridStepPx);
    const offsetY = -((centerPx.y % gridStepPx + gridStepPx) % gridStepPx);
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

    // 2. Web Mercator Satellite / OSM Tiles
    const z = this.zoom;
    const maxTiles = Math.pow(2, z);
    const minWx = centerPx.x - w * 0.5;
    const maxWx = centerPx.x + w * 0.5;
    const minWy = centerPx.y - h * 0.5;
    const maxWy = centerPx.y + h * 0.5;

    const startTx = Math.floor(minWx / TILE_SIZE);
    const endTx = Math.floor(maxWx / TILE_SIZE);
    const startTy = Math.floor(minWy / TILE_SIZE);
    const endTy = Math.floor(maxWy / TILE_SIZE);

    for (let ty = startTy; ty <= endTy; ty++) {
      if (ty < 0 || ty >= maxTiles) continue;
      for (let tx = startTx; tx <= endTx; tx++) {
        const wrappedTx = ((tx % maxTiles) + maxTiles) % maxTiles;
        const tile = this._getOrLoadTile(wrappedTx, ty, z);
        if (tile.status === 'ready' && tile.img) {
          const drawX = Math.floor(tx * TILE_SIZE - minWx);
          const drawY = Math.floor(ty * TILE_SIZE - minWy);
          ctx.drawImage(tile.img, drawX, drawY, TILE_SIZE, TILE_SIZE);
        }
      }
    }

    // Slight dark vignette scrim for vector contrast
    ctx.fillStyle = 'rgba(8, 15, 28, 0.16)';
    ctx.fillRect(0, 0, w, h);

    // 3. Draw Roof Polygon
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

      // Edge dimension badges
      if (metrics.valid) {
        ctx.font = '600 11px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        metrics.edges.forEach((edge) => {
          const mid = this.latLonToScreen(edge.midLat, edge.midLon);
          const label = `${edge.lengthM.toFixed(1)}m`;
          const bw = ctx.measureText(label).width + 10;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
          ctx.fillRect(mid.x - bw * 0.5, mid.y - 9, bw, 18);
          ctx.fillStyle = '#fde68a';
          ctx.fillText(label, mid.x, mid.y);
        });
      }

      // Corner drag handles
      screenPts.forEach((sp, idx) => {
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 6, 0, Math.PI * 2);
        ctx.fillStyle = idx === 0 ? '#38bdf8' : '#fbbf24';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#0f172a';
        ctx.stroke();
      });

      // Centroid + Roof height & area badge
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

    // 4. Neighbor Obstacle Pin + Shadow Ray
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

      // Obstacle marker
      ctx.beginPath();
      ctx.arc(obsScr.x, obsScr.y, 8, 0, Math.PI * 2);
      ctx.fillStyle = '#e11d48';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fff1f2';
      ctx.stroke();

      const obsTag = `عائق ${obs.distanceM}m (${obs.relHeightM > 0 ? `+${obs.relHeightM}m` : 'منخفض'})`;
      ctx.font = '700 11px sans-serif';
      const ow = ctx.measureText(obsTag).width + 12;
      ctx.fillStyle = 'rgba(136, 19, 55, 0.92)';
      ctx.fillRect(obsScr.x - ow * 0.5, obsScr.y + 12, ow, 20);
      ctx.fillStyle = '#fff1f2';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(obsTag, obsScr.x, obsScr.y + 22);
    }

    // 5. Compass & Metric Scale Bar (Bottom Left)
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
