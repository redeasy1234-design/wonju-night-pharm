/**
 * js/api.js
 * Google Apps Script(GAS) 백엔드 서버 호출 및 지역별 데이터 필터링 전담 모듈
 */

const PharmApi = (() => {
  function getBackendUrl() {
    const saved = (localStorage.getItem(APP_CONFIG.STORAGE_KEY_GAS_URL) || '').trim();
    if (saved) return saved;
    const def = (APP_CONFIG.DEFAULT_GAS_BACKEND_URL || '').trim();
    if (!def || def.includes('여기에_')) return '';
    return def;
  }

  function setBackendUrl(url) {
    const clean = (url || '').trim();
    if (clean) {
      localStorage.setItem(APP_CONFIG.STORAGE_KEY_GAS_URL, clean);
    } else {
      localStorage.removeItem(APP_CONFIG.STORAGE_KEY_GAS_URL);
    }
  }

  async function fetchPharmaciesByRegion(regionQuery) {
    const baseUrl = getBackendUrl();
    if (!baseUrl) {
      return { status: 'no_backend', source: 'fallback', pharmacies: [] };
    }

    const sep = baseUrl.includes('?') ? '&' : '?';
    const endpoint = `${baseUrl}${sep}region=${encodeURIComponent(regionQuery || APP_CONFIG.DEFAULT_REGION)}`;
    const res = await fetch(endpoint, { method: 'GET' });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    return {
      status: data.status || 'ok',
      source: 'gas',
      pharmacies: Array.isArray(data.pharmacies) ? data.pharmacies : []
    };
  }

  return {
    getBackendUrl,
    setBackendUrl,
    fetchPharmaciesByRegion
  };
})();
