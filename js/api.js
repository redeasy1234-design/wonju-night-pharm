/**
 * js/api.js
 * Google Apps Script(GAS) 백엔드 서버 호출 및 지역별 데이터 필터링 전담 모듈
 */

const PharmacyApi = {
  isValidBackendUrl(url) {
    return typeof url === 'string' && url.startsWith('https://script.google.com/');
  },

  /**
   * 백엔드(GAS) URL을 통해 특정 지역의 약국 정보를 실시간 조회
   * @param {string} gasBackendUrl - 배포된 GAS 웹 앱 URL
   * @param {string} regionQuery - 조회할 지역명 (예: "원주시", "원주시 단구동")
   * @returns {Promise<{mode: 'live'|'sample', pharmacies: Array, message?: string}>}
   */
  async fetchByRegion(gasBackendUrl, regionQuery) {
    const cleanRegion = (regionQuery || APP_CONFIG.DEFAULT_REGION).trim();

    // 백엔드 URL이 미설정된 경우 내장 샘플 데이터에서 키워드 필터링 반환
    if (!this.isValidBackendUrl(gasBackendUrl)) {
      const tokens = cleanRegion.replace(/전체/g, '').trim().split(/\s+/).filter(Boolean);
      const matched = INITIAL_PHARMACIES.filter((p) =>
        tokens.every((t) => `${p.dutyAddr} ${p.dong}`.includes(t))
      );
      return {
        mode: 'sample',
        pharmacies: matched.length > 0 ? matched : [...INITIAL_PHARMACIES],
      };
    }

    const requestUrl = `${gasBackendUrl}?region=${encodeURIComponent(cleanRegion)}`;
    const response = await fetch(requestUrl);
    if (!response.ok) {
      throw new Error(`HTTP 오류 (${response.status})`);
    }

    const json = await response.json();
    if (json.status === 'ok' && Array.isArray(json.pharmacies)) {
      return {
        mode: 'live',
        pharmacies: json.pharmacies,
      };
    }

    throw new Error(json.message || '백엔드에서 유효한 약국 데이터를 반환하지 못했습니다.');
  },
};
