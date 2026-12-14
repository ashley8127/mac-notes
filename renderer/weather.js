/* MacNotes — Weather window (issue 6).
   Clicking the pixel-room window opens today's forecast for an area
   the user picks by name (Open-Meteo geocoding, no key). The chosen
   area persists in settings.json (settings.weather, sanitized in
   main/storage.js); the last forecast is cached in localStorage so
   the panel — and the scenery outside the window — still show
   offline, labelled with when they were updated. Refreshes on open
   and every 30 minutes; the scenery itself animates on the room's
   existing loop via PixelHome.setData({ weather }). */
(function () {
  'use strict';
  var CACHE_KEY = 'macnotes-weather-cache-v1';
  var REFRESH_MS = 30 * 60 * 1000;
  var area = null;        // {name, admin1, country, latitude, longitude, timezone}
  var cache = null;       // {areaKey, fetchedAt, forecast}
  var fetching = false;
  var els = {};

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function areaKey(a) { return a ? a.latitude.toFixed(4) + ',' + a.longitude.toFixed(4) : ''; }
  function areaLabel(a) {
    return [a.name, a.admin1, a.country].filter(Boolean).join(', ');
  }
  function conditionLabel(code) {
    code = Number(code);
    if (code === 0) return 'Clear sky';
    if (code === 1) return 'Mainly clear';
    if (code === 2) return 'Partly cloudy';
    if (code === 3) return 'Overcast';
    if (code === 45 || code === 48) return 'Fog';
    if (code >= 51 && code <= 57) return 'Drizzle';
    if (code >= 61 && code <= 67) return 'Rain';
    if (code >= 71 && code <= 77) return 'Snow';
    if (code >= 80 && code <= 82) return 'Rain showers';
    if (code === 85 || code === 86) return 'Snow showers';
    if (code >= 95) return 'Thunderstorm';
    return 'Weather';
  }
  function round(v) { return (typeof v === 'number' && isFinite(v)) ? Math.round(v) : null; }
  function timeOf(iso) { // "2026-12-14T17:12" -> "17:12"
    var m = /T(\d{2}:\d{2})/.exec(String(iso || ''));
    return m ? m[1] : '—';
  }

  function loadCache() {
    try { cache = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); }
    catch (e) { cache = null; }
    if (!cache || !cache.forecast || !cache.forecast.current) cache = null;
  }
  function saveCache() {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch (e) { /* full/blocked */ }
  }

  function pushScenery(forecast) {
    if (!window.PixelHome) return;
    if (!area || !forecast || !forecast.current) {
      window.PixelHome.setData({ weather: null });
      return;
    }
    window.PixelHome.setData({ weather: {
      code: forecast.current.weather_code,
      isDay: forecast.current.is_day === 1,
    } });
  }

  function setStatus(text) {
    if (els.status) els.status.textContent = text || '';
  }

  function render(forecast, fetchedAt, offline) {
    if (!els.body) return;
    if (!area) { els.body.innerHTML = ''; return; }
    if (!forecast || !forecast.current) {
      els.body.innerHTML = '<p class="muted">No forecast yet for ' + esc(areaLabel(area)) +
        '. Check your connection and reopen the window.</p>';
      return;
    }
    var cur = forecast.current, daily = forecast.daily || {}, hourly = forecast.hourly || {};
    var temp = round(cur.temperature_2m), feels = round(cur.apparent_temperature);
    var hi = round((daily.temperature_2m_max || [])[0]);
    var lo = round((daily.temperature_2m_min || [])[0]);
    var sunset = timeOf((daily.sunset || [])[0]);
    // Remaining hours today: from the current hour (area-local time
    // strings from the API) to midnight.
    var nowHour = String(cur.time || '').slice(0, 13);
    var hours = [];
    (hourly.time || []).forEach(function (t, i) {
      if (String(t).slice(0, 13) < nowHour) return;
      if (String(t).slice(0, 10) !== String(cur.time || '').slice(0, 10)) return;
      hours.push({
        time: timeOf(t),
        temp: round((hourly.temperature_2m || [])[i]),
        rain: round((hourly.precipitation_probability || [])[i]),
      });
    });
    var updated = fetchedAt
      ? new Date(fetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : '';
    els.body.innerHTML =
      '<div class="weather-now">' +
        '<div class="weather-temp">' + (temp == null ? '—' : temp + '°') + '</div>' +
        '<div class="grow">' +
          '<b>' + esc(areaLabel(area)) + '</b>' +
          '<div class="muted small">' + esc(conditionLabel(cur.weather_code)) +
            (feels == null ? '' : ' · feels like ' + feels + '°') + '</div>' +
          '<div class="muted small">H ' + (hi == null ? '—' : hi + '°') +
            ' · L ' + (lo == null ? '—' : lo + '°') + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="weather-grid">' +
        '<div><span>Humidity</span><b>' +
          (round(cur.relative_humidity_2m) == null ? '—' : round(cur.relative_humidity_2m) + '%') + '</b></div>' +
        '<div><span>Wind</span><b>' +
          (round(cur.wind_speed_10m) == null ? '—' : round(cur.wind_speed_10m) + ' km/h') + '</b></div>' +
        '<div><span>Sunset</span><b>' + esc(sunset) + '</b></div>' +
      '</div>' +
      '<h3 class="weather-hours-head">Rest of today</h3>' +
      (hours.length
        ? '<div class="weather-hours">' + hours.map(function (h) {
            return '<div class="weather-hour"><span>' + esc(h.time) + '</span>' +
              '<b>' + (h.temp == null ? '—' : h.temp + '°') + '</b>' +
              '<small>' + (h.rain == null ? '—' : h.rain + '% rain') + '</small></div>';
          }).join('') + '</div>'
        : '<p class="muted small">No hours left today.</p>') +
      '<p class="muted small weather-updated">' +
        (offline ? 'Offline — showing the last forecast' : 'Updated') +
        (updated ? ' · ' + esc(updated) : '') + ' · Open-Meteo</p>';
  }

  function forecastUrl(a) {
    return 'https://api.open-meteo.com/v1/forecast?latitude=' + encodeURIComponent(a.latitude) +
      '&longitude=' + encodeURIComponent(a.longitude) +
      '&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m' +
      '&hourly=temperature_2m,precipitation_probability,weather_code' +
      '&daily=temperature_2m_max,temperature_2m_min,sunset' +
      '&timezone=auto&forecast_days=1';
  }

  function refresh() {
    if (!area || fetching) return Promise.resolve();
    fetching = true;
    setStatus('Updating…');
    return fetch(forecastUrl(area))
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (forecast) {
        cache = { areaKey: areaKey(area), fetchedAt: Date.now(), forecast: forecast };
        saveCache();
        render(forecast, cache.fetchedAt, false);
        pushScenery(forecast);
        setStatus('');
      })
      .catch(function () {
        if (cache && cache.areaKey === areaKey(area)) {
          render(cache.forecast, cache.fetchedAt, true);
          pushScenery(cache.forecast);
        } else {
          render(null);
        }
        setStatus('');
      })
      .then(function () { fetching = false; });
  }

  function showSearch(show) {
    if (els.search) els.search.classList.toggle('hidden', !show);
    if (show && els.input) els.input.focus();
  }

  function searchAreas() {
    var q = els.input ? els.input.value.trim() : '';
    if (!q) return;
    setStatus('Searching…');
    els.results.innerHTML = '';
    fetch('https://geocoding-api.open-meteo.com/v1/search?name=' +
        encodeURIComponent(q) + '&count=5&language=en&format=json')
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (data) {
        setStatus('');
        var results = (data && data.results) || [];
        if (!results.length) {
          els.results.innerHTML = '<p class="muted small">No places found for “' + esc(q) + '”.</p>';
          return;
        }
        results.forEach(function (r) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'weather-result';
          btn.textContent = areaLabel(r);
          btn.onclick = function () { chooseArea(r); };
          els.results.appendChild(btn);
        });
      })
      .catch(function () {
        setStatus('');
        els.results.innerHTML = '<p class="muted small">Could not search — check your connection.</p>';
      });
  }

  function chooseArea(r) {
    area = {
      name: r.name || '', admin1: r.admin1 || '', country: r.country || '',
      latitude: r.latitude, longitude: r.longitude, timezone: r.timezone || '',
    };
    if (window.Store && window.Store.saveSettings) {
      window.Store.saveSettings({ weather: area }).catch(function () { /* session only */ });
    }
    els.results.innerHTML = '';
    if (els.input) els.input.value = '';
    showSearch(false);
    if (cache && cache.areaKey !== areaKey(area)) render(null);
    refresh();
  }

  function open() {
    if (!area) { showSearch(true); render(null); return; }
    if (cache && cache.areaKey === areaKey(area)) {
      render(cache.forecast, cache.fetchedAt, false);
      pushScenery(cache.forecast);
    }
    refresh();
  }

  function init() {
    els = {
      body: $('weather-body'), status: $('weather-status'),
      search: $('weather-search'), input: $('weather-search-input'),
      results: $('weather-results'), change: $('weather-change'),
      searchBtn: $('weather-search-btn'),
    };
    if (!els.body) return;
    loadCache();
    if (els.change) els.change.onclick = function () {
      showSearch(els.search.classList.contains('hidden'));
    };
    if (els.searchBtn) els.searchBtn.onclick = searchAreas;
    if (els.input) els.input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); searchAreas(); }
    });
    var load = (window.Store && window.Store.getSettings)
      ? window.Store.getSettings() : Promise.reject(new Error('no store'));
    load.then(function (s) {
      area = (s && s.weather && typeof s.weather.latitude === 'number') ? s.weather : null;
      if (!area) { pushScenery(null); showSearch(true); return; }
      showSearch(false);
      if (cache && cache.areaKey === areaKey(area)) {
        render(cache.forecast, cache.fetchedAt, false);
        pushScenery(cache.forecast);
      }
      refresh();
    }).catch(function () { showSearch(true); });
    setInterval(function () { if (area) refresh(); }, REFRESH_MS);
  }

  var api = { open: open, refresh: refresh, _label: conditionLabel };
  if (typeof window !== 'undefined') {
    window.MacNotesWeather = api;
    if (document.readyState === 'loading')
      document.addEventListener('DOMContentLoaded', init);
    else init();
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
