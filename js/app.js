(function () {
  const state = {
    pharmacies: [],
    currentRegion: APP_CONFIG.DEFAULT_REGION,
    selectedDong: 'ALL',
    selectedDay: '1',
    selectedTime: APP_CONFIG.DEFAULT_TIME,
    keyword: '',
    onlyOpen: true,
    onlyLateNight: false,
    sortBy: 'distance',
    userLocation: { ...APP_CONFIG.PRESET_LOCATIONS[0] },
    compareIds: [],
    isLoading: false,
    favoriteDongs: [],
    recentRegions: []
  };

  function showToast(msg) {
    const box = document.getElementById('toastBox');
    if (!box) return;
    box.textContent = msg;
    box.classList.remove('hidden');
    clearTimeout(box._timer);
    box._timer = setTimeout(() => box.classList.add('hidden'), 2400);
  }

  function loadSavedPreferences() {
    try {
      const fav = JSON.parse(localStorage.getItem(APP_CONFIG.STORAGE_KEY_FAVORITE_DONGS) || '[]');
      const rec = JSON.parse(localStorage.getItem(APP_CONFIG.STORAGE_KEY_RECENT_REGIONS) || '[]');
      state.favoriteDongs = Array.isArray(fav) ? fav : [];
      state.recentRegions = Array.isArray(rec) ? rec : [];
    } catch {
      state.favoriteDongs = [];
      state.recentRegions = [];
    }
  }

  function saveFavoriteDongs() {
    localStorage.setItem(APP_CONFIG.STORAGE_KEY_FAVORITE_DONGS, JSON.stringify(state.favoriteDongs));
  }

  function addRecentRegion(regionText) {
    const clean = (regionText || '').trim();
    if (!clean) return;
    state.recentRegions = [clean, ...state.recentRegions.filter((r) => r !== clean)].slice(0, 5);
    localStorage.setItem(APP_CONFIG.STORAGE_KEY_RECENT_REGIONS, JSON.stringify(state.recentRegions));
    renderFavoriteAndRecentBar();
  }

  function toggleFavoriteDong(dong) {
    if (!dong || dong === 'ALL') return;
    if (state.favoriteDongs.includes(dong)) {
      state.favoriteDongs = state.favoriteDongs.filter((d) => d !== dong);
      showToast(`'${dong}' 즐겨찾기에서 해제되었습니다.`);
    } else {
      state.favoriteDongs = [dong, ...state.favoriteDongs].slice(0, 6);
      showToast(`⭐ '${dong}' 즐겨찾기에 추가되었습니다.`);
    }
    saveFavoriteDongs();
    renderFavoriteAndRecentBar();
  }

  function formatTime(raw) {
    if (!raw) return '';
    const s = String(raw).padStart(4, '0');
    return `${s.slice(0, 2)}:${s.slice(2, 4)}`;
  }

  function toMinutes(hhmm) {
    if (!hhmm || !hhmm.includes(':')) return null;
    const [h, m] = hhmm.split(':').map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return h * 60 + m;
  }

  function getDayRange(pharm, dayKey) {
    const startRaw = pharm[`dutyTime${dayKey}s`];
    const endRaw = pharm[`dutyTime${dayKey}c`];
    if (!startRaw || !endRaw) return null;
    const startStr = formatTime(startRaw);
    const endStr = formatTime(endRaw);
    const startMin = toMinutes(startStr);
    let endMin = toMinutes(endStr);
    if (startMin === null || endMin === null) return null;
    if (endMin <= startMin) endMin += 24 * 60;
    return { startStr, endStr, startMin, endMin };
  }

  function evaluateOpenStatus(pharm, dayKey, targetTimeStr) {
    const range = getDayRange(pharm, dayKey);
    if (!range) {
      return { isOpen: false, isClosingSoon: false, remainingMin: 0, label: '휴무', rangeText: '휴무', range: null };
    }
    let targetMin = toMinutes(targetTimeStr);
    if (targetMin < range.startMin && range.endMin > 24 * 60) {
      targetMin += 24 * 60;
    }
    const isOpen = targetMin >= range.startMin && targetMin <= range.endMin;
    const remainingMin = isOpen ? range.endMin - targetMin : 0;
    const isClosingSoon = isOpen && remainingMin <= 60;
    const rangeText = `${range.startStr} ~ ${range.endStr}`;

    let label = '영업 종료';
    if (isClosingSoon) label = `마감 ${remainingMin}분 전`;
    else if (isOpen) label = '영업 중';

    return { isOpen, isClosingSoon, remainingMin, label, rangeText, range };
  }

  function calcDistanceKm(lat1, lon1, lat2, lon2) {
    if (!lat1 || !lon1 || !lat2 || !lon2) return null;
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function buildMapLinks(pharm) {
    const query = encodeURIComponent(`${pharm.dutyName} ${pharm.dong || '원주시'}`);
    return {
      kakao: `https://map.kakao.com/link/search/${query}`,
      naver: `https://map.naver.com/p/search/${query}`
    };
  }

  function buildShareSummary(pharm) {
    const status = evaluateOpenStatus(pharm, state.selectedDay, state.selectedTime);
    const maps = buildMapLinks(pharm);
    const distText = pharm.distanceKm != null ? ` (현 위치에서 약 ${pharm.distanceKm.toFixed(1)}km)` : '';
    return [
      `[원주밤약국 안내] ${pharm.dutyName}${distText}`,
      `• 운영시간: ${status.rangeText} (${status.label})`,
      `• 주소: ${pharm.dutyAddr || '주소 정보 없음'}`,
      `• 전화: ${pharm.dutyTel1 || '전화번호 없음'}`,
      `• 카카오맵: ${maps.kakao}`
    ].join('\n');
  }

  async function copyPharmacySummary(pharm) {
    const text = buildShareSummary(pharm);
    try {
      await navigator.clipboard.writeText(text);
      showToast('📋 약국 위치·운영시간 안내가 복사되었습니다!');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      showToast('📋 약국 안내가 클립보드에 복사되었습니다!');
    }
  }

  function syncToCurrentTime() {
    const now = new Date();
    const jsDay = now.getDay(); // 0(일)~6(토)
    const dayKey = jsDay === 0 ? '7' : String(jsDay);
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    state.selectedDay = dayKey;
    state.selectedTime = `${hh}:${mm}`;
    document.getElementById('dayFilter').value = dayKey;
    document.getElementById('timeFilter').value = state.selectedTime;
    renderAll();
    showToast(`현재 시각(${state.selectedTime}) 기준으로 맞췄습니다.`);
  }

  function initTheme() {
    const saved = localStorage.getItem(APP_CONFIG.STORAGE_KEY_THEME);
    if (saved === 'dark') document.documentElement.classList.add('dark');
    updateThemeIcon();
  }

  function updateThemeIcon() {
    const isDark = document.documentElement.classList.contains('dark');
    document.getElementById('darkModeToggle').textContent = isDark ? '☀️' : '🌙';
  }

  function renderQuickDongChips() {
    const container = document.getElementById('quickDongChips');
    container.innerHTML = APP_CONFIG.QUICK_DONGS.map((dong) => {
      const isFav = state.favoriteDongs.includes(dong);
      return `
        <span class="inline-flex items-center rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 overflow-hidden">
          <button type="button" data-region="원주시 ${dong}"
            class="quick-region-chip px-2.5 py-1 hover:bg-pharm-50 dark:hover:bg-pharm-900/40 font-medium transition">
            ${dong}
          </button>
          <button type="button" data-fav-dong="${dong}" title="즐겨찾기 토글"
            class="fav-toggle-btn pr-2 pl-0.5 py-1 text-[11px] ${isFav ? 'text-amber-500' : 'text-slate-400 hover:text-amber-500'}">
            ${isFav ? '★' : '☆'}
          </button>
        </span>
      `;
    }).join('');
  }

  function renderFavoriteAndRecentBar() {
    const bar = document.getElementById('favoriteAndRecentBar');
    const parts = [];

    if (state.favoriteDongs.length > 0) {
      const favHtml = state.favoriteDongs
        .map(
          (d) => `<button type="button" data-region="원주시 ${d}"
            class="quick-region-chip px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800 font-semibold">
            ★ ${d}
          </button>`
        )
        .join('');
      parts.push(`<span class="text-slate-500 dark:text-slate-400 font-semibold">즐겨찾기:</span>${favHtml}`);
    }

    if (state.recentRegions.length > 0) {
      const recHtml = state.recentRegions
        .map(
          (r) => `<button type="button" data-region="${r}"
            class="quick-region-chip px-2.5 py-0.5 rounded-full bg-pharm-50 dark:bg-pharm-900/40 text-pharm-700 dark:text-pharm-200 border border-pharm-200 dark:border-pharm-800">
            🕒 ${r}
          </button>`
        )
        .join('');
      parts.push(`<span class="text-slate-500 dark:text-slate-400 font-semibold ml-1">최근 검색:</span>${recHtml}`);
    }

    bar.innerHTML = parts.join(' ');
  }

  function renderPresetLocations() {
    const wrap = document.getElementById('presetLocationBtns');
    wrap.innerHTML = APP_CONFIG.PRESET_LOCATIONS.map((loc) => {
      const active = state.userLocation?.id === loc.id;
      return `
        <button type="button" data-preset-id="${loc.id}"
          class="preset-loc-btn text-xs px-3 py-1.5 rounded-full border font-semibold transition ${
            active
              ? 'bg-pharm-600 text-white border-pharm-600 shadow-xs'
              : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-pharm-400'
          }">
          ${active ? '✓ ' : ''}${loc.name}
        </button>
      `;
    }).join('');
  }

  function populateDongDropdown() {
    const select = document.getElementById('dongFilter');
    const prev = state.selectedDong;
    const dongs = Array.from(new Set(state.pharmacies.map((p) => p.dong).filter((d) => d && d !== '기타'))).sort();
    select.innerHTML =
      `<option value="ALL">원주시 전체 (${state.pharmacies.length}곳)</option>` +
      dongs.map((d) => `<option value="${d}">${d}</option>`).join('');
    select.value = dongs.includes(prev) ? prev : 'ALL';
    state.selectedDong = select.value;
  }

  function getProcessedPharmacies() {
    return state.pharmacies
      .map((p) => {
        const status = evaluateOpenStatus(p, state.selectedDay, state.selectedTime);
        const distanceKm = calcDistanceKm(
          state.userLocation?.lat,
          state.userLocation?.lon,
          Number(p.wgs84Lat),
          Number(p.wgs84Lon)
        );
        return { ...p, status, distanceKm };
      })
      .filter((p) => {
        if (state.selectedDong !== 'ALL' && p.dong !== state.selectedDong) return false;
        if (state.onlyOpen && !p.status.isOpen) return false;
        if (state.onlyLateNight && (!p.status.range || p.status.range.endMin < 21 * 60)) return false;
        if (state.keyword.trim()) {
          const kw = state.keyword.trim().toLowerCase();
          const target = `${p.dutyName} ${p.dutyAddr} ${p.dong} ${p.dutyEtc || ''}`.toLowerCase();
          if (!target.includes(kw)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (state.sortBy === 'distance') {
          if (a.distanceKm == null) return 1;
          if (b.distanceKm == null) return -1;
          return a.distanceKm - b.distanceKm;
        }
        if (state.sortBy === 'closing') {
          const endA = a.status.range ? a.status.range.endMin : -1;
          const endB = b.status.range ? b.status.range.endMin : -1;
          return endB - endA;
        }
        return (a.dutyName || '').localeCompare(b.dutyName || '', 'ko');
      });
  }

  function renderNearestHighlight(list) {
    const box = document.getElementById('nearestHighlightBox');
    const openWithDist = list.filter((p) => p.status.isOpen && p.distanceKm != null);
    if (openWithDist.length === 0) {
      box.classList.add('hidden');
      return;
    }
    const top = [...openWithDist].sort((a, b) => a.distanceKm - b.distanceKm)[0];
    const maps = buildMapLinks(top);
    box.classList.remove('hidden');
    box.innerHTML = `
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div class="flex items-center gap-2">
            <span class="text-[11px] font-extrabold px-2 py-0.5 rounded bg-pharm-600 text-white">최단거리 추천</span>
            <span class="text-xs font-bold text-pharm-700 dark:text-pharm-300">약 ${top.distanceKm.toFixed(1)}km · ${top.status.label}</span>
          </div>
          <div class="font-extrabold text-base mt-1">${top.dutyName} <span class="text-xs font-normal text-slate-500">(${top.status.rangeText})</span></div>
          <div class="text-xs text-slate-600 dark:text-slate-300 mt-0.5">${top.dutyAddr}</div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          ${top.dutyTel1 ? `<a href="tel:${top.dutyTel1}" class="px-3 py-2 rounded-xl bg-pharm-600 hover:bg-pharm-700 text-white text-xs font-bold">📞 전화</a>` : ''}
          <a href="${maps.kakao}" target="_blank" rel="noreferrer" class="px-3 py-2 rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 text-xs font-bold">카카오맵</a>
          <button type="button" data-copy-id="${top.hpid}" class="copy-pharm-btn px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold">📋 복사</button>
        </div>
      </div>
    `;
  }

  function renderTimelineBar(range) {
    if (!range) {
      return `<div class="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 mt-2"></div>`;
    }
    // 08:00(480분) ~ 익일 02:00(1560분) 기준 시각화
    const minBase = 8 * 60;
    const maxBase = 26 * 60;
    const span = maxBase - minBase;
    const leftPct = Math.max(0, Math.min(100, ((range.startMin - minBase) / span) * 100));
    const rightPct = Math.max(leftPct + 5, Math.min(100, ((range.endMin - minBase) / span) * 100));
    const widthPct = rightPct - leftPct;

    return `
      <div class="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden mt-2 relative" title="08:00 ~ 02:00 운영 시간대">
        <div class="h-full bg-pharm-500 rounded-full absolute top-0" style="left:${leftPct}%; width:${widthPct}%;"></div>
      </div>
    `;
  }

  function renderCards(list) {
    const grid = document.getElementById('pharmacyGrid');
    document.getElementById('resultCountText').textContent = `검색 결과 ${list.length}곳`;

    if (state.isLoading) {
      grid.innerHTML = Array.from({ length: 4 })
        .map(
          () => `
        <div class="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 animate-pulse space-y-3">
          <div class="h-4 bg-slate-200 dark:bg-slate-800 rounded w-1/3"></div>
          <div class="h-5 bg-slate-200 dark:bg-slate-800 rounded w-2/3"></div>
          <div class="h-3 bg-slate-200 dark:bg-slate-800 rounded w-full"></div>
          <div class="h-8 bg-slate-200 dark:bg-slate-800 rounded w-full mt-4"></div>
        </div>`
        )
        .join('');
      return;
    }

    if (list.length === 0) {
      grid.innerHTML = `
        <div class="col-span-full bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          조건에 맞는 약국이 없습니다. <strong>'영업 중만 보기'</strong> 체크를 해제하거나 다른 동네·시간대로 조회해 보세요.
        </div>
      `;
      return;
    }

    grid.innerHTML = list
      .map((p) => {
        const isChecked = state.compareIds.includes(p.hpid);
        const maps = buildMapLinks(p);
        const badgeClass = p.status.isClosingSoon
          ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200'
          : p.status.isOpen
          ? 'bg-pharm-100 text-pharm-800 dark:bg-pharm-900/60 dark:text-pharm-200'
          : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400';

        return `
          <article class="bg-white dark:bg-slate-900 rounded-2xl border ${
            isChecked ? 'border-indigo-500 ring-1 ring-indigo-500' : 'border-slate-200 dark:border-slate-800'
          } p-4 shadow-xs transition flex flex-col justify-between ${p.status.isOpen ? '' : 'opacity-70'}">
            <div>
              <div class="flex items-start justify-between gap-2">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="text-[11px] font-bold px-2 py-0.5 rounded-md bg-pharm-50 dark:bg-pharm-900/40 text-pharm-700 dark:text-pharm-300">
                    ${p.dong || '원주시'}
                  </span>
                  ${
                    p.distanceKm != null
                      ? `<span class="text-[11px] font-semibold text-slate-500 dark:text-slate-400">약 ${p.distanceKm.toFixed(1)}km</span>`
                      : ''
                  }
                </div>
                <span class="text-[11px] font-extrabold px-2.5 py-1 rounded-full shrink-0 ${badgeClass}">
                  ${p.status.label}
                </span>
              </div>

              <h3 class="font-extrabold text-base sm:text-lg text-slate-900 dark:text-white mt-2">
                <button type="button" data-detail-id="${p.hpid}" class="detail-open-btn text-left hover:text-pharm-600 transition">
                  ${p.dutyName}
                </button>
              </h3>

              <p class="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 mt-1.5">
                운영시간: <span class="text-pharm-700 dark:text-pharm-400">${p.status.rangeText}</span>
              </p>
              ${renderTimelineBar(p.status.range)}

              <p class="text-xs text-slate-500 dark:text-slate-400 mt-2.5 line-clamp-1">${p.dutyAddr || ''}</p>
              <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">전화: ${p.dutyTel1 || '정보없음'}</p>
            </div>

            <div class="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <label class="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 cursor-pointer">
                <input type="checkbox" data-compare-id="${p.hpid}" ${isChecked ? 'checked' : ''} class="compare-checkbox accent-indigo-600 rounded" />
                1:1 비교
              </label>

              <div class="flex items-center gap-1.5">
                ${
                  p.dutyTel1
                    ? `<a href="tel:${p.dutyTel1}" class="px-2.5 py-1 rounded-lg bg-pharm-50 dark:bg-pharm-900/40 text-pharm-700 dark:text-pharm-300 text-xs font-bold hover:bg-pharm-100">📞 전화</a>`
                    : ''
                }
                <a href="${maps.kakao}" target="_blank" rel="noreferrer"
                  class="px-2.5 py-1 rounded-lg bg-yellow-100 dark:bg-yellow-900/40 text-yellow-900 dark:text-yellow-200 text-xs font-bold">
                  카카오맵
                </a>
                <a href="${maps.naver}" target="_blank" rel="noreferrer"
                  class="px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-900/40 text-emerald-900 dark:text-emerald-200 text-xs font-bold">
                  네이버
                </a>
                <button type="button" data-copy-id="${p.hpid}"
                  class="copy-pharm-btn px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold">
                  📋 복사
                </button>
                <button type="button" data-detail-id="${p.hpid}"
                  class="detail-open-btn px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold">
                  상세
                </button>
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function renderCompareSection() {
    const section = document.getElementById('compareSection');
    const floatingBar = document.getElementById('floatingCompareBar');
    const selected = state.pharmacies.filter((p) => state.compareIds.includes(p.hpid));

    if (selected.length === 0) {
      section.classList.add('hidden');
      floatingBar.classList.add('hidden');
      return;
    }

    floatingBar.classList.remove('hidden');
    document.getElementById('floatingCompareText').textContent = `${selected.length}/2개 약국 선택됨`;

    if (selected.length < 2) {
      section.classList.add('hidden');
      return;
    }

    section.classList.remove('hidden');
    const [a, b] = selected.map((p) => ({
      ...p,
      status: evaluateOpenStatus(p, state.selectedDay, state.selectedTime),
      distanceKm: calcDistanceKm(state.userLocation?.lat, state.userLocation?.lon, Number(p.wgs84Lat), Number(p.wgs84Lon))
    }));

    document.getElementById('compareTableContainer').innerHTML = `
      <table class="w-full text-xs sm:text-sm text-left border-collapse">
        <thead>
          <tr class="bg-indigo-50 dark:bg-indigo-950/60 border-b border-indigo-100 dark:border-indigo-900">
            <th class="p-2.5 w-28">비교 항목</th>
            <th class="p-2.5 font-extrabold text-indigo-800 dark:text-indigo-200">${a.dutyName}</th>
            <th class="p-2.5 font-extrabold text-indigo-800 dark:text-indigo-200">${b.dutyName}</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
          <tr>
            <td class="p-2.5 font-semibold text-slate-500">현재 상태</td>
            <td class="p-2.5 font-bold">${a.status.label} (${a.status.rangeText})</td>
            <td class="p-2.5 font-bold">${b.status.label} (${b.status.rangeText})</td>
          </tr>
          <tr>
            <td class="p-2.5 font-semibold text-slate-500">거리</td>
            <td class="p-2.5">${a.distanceKm != null ? `약 ${a.distanceKm.toFixed(1)}km` : '좌표 없음'}</td>
            <td class="p-2.5">${b.distanceKm != null ? `약 ${b.distanceKm.toFixed(1)}km` : '좌표 없음'}</td>
          </tr>
          <tr>
            <td class="p-2.5 font-semibold text-slate-500">일요일 / 공휴일</td>
            <td class="p-2.5">일: ${getDayRange(a, '7')?.rangeText || '휴무'} / 공휴일: ${getDayRange(a, '8')?.rangeText || '휴무'}</td>
            <td class="p-2.5">일: ${getDayRange(b, '7')?.rangeText || '휴무'} / 공휴일: ${getDayRange(b, '8')?.rangeText || '휴무'}</td>
          </tr>
          <tr>
            <td class="p-2.5 font-semibold text-slate-500">전화 / 지도</td>
            <td class="p-2.5 space-x-2">
              ${a.dutyTel1 ? `<a href="tel:${a.dutyTel1}" class="text-pharm-600 font-bold underline">전화걸기</a>` : ''}
              <a href="${buildMapLinks(a).kakao}" target="_blank" rel="noreferrer" class="text-indigo-600 font-bold underline">카카오맵</a>
            </td>
            <td class="p-2.5 space-x-2">
              ${b.dutyTel1 ? `<a href="tel:${b.dutyTel1}" class="text-pharm-600 font-bold underline">전화걸기</a>` : ''}
              <a href="${buildMapLinks(b).kakao}" target="_blank" rel="noreferrer" class="text-indigo-600 font-bold underline">카카오맵</a>
            </td>
          </tr>
        </tbody>
      </table>
    `;
  }

  function openDetailModal(hpid) {
    const pharm = state.pharmacies.find((p) => p.hpid === hpid);
    if (!pharm) return;

    const maps = buildMapLinks(pharm);
    document.getElementById('modalDongBadge').textContent = pharm.dong || '원주시';
    document.getElementById('modalTitle').textContent = pharm.dutyName;

    const callBtn = document.getElementById('modalCallBtn');
    if (pharm.dutyTel1) {
      callBtn.href = `tel:${pharm.dutyTel1}`;
      callBtn.classList.remove('opacity-50', 'pointer-events-none');
    } else {
      callBtn.href = '#';
      callBtn.classList.add('opacity-50', 'pointer-events-none');
    }

    document.getElementById('modalKakaoMapBtn').href = maps.kakao;
    document.getElementById('modalNaverMapBtn').href = maps.naver;
    document.getElementById('modalCopyBtn').onclick = () => copyPharmacySummary(pharm);

    const scheduleRows = APP_CONFIG.DAY_META.map((d) => {
      const r = getDayRange(pharm, d.key);
      return `<div class="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800 text-xs">
        <span class="font-semibold text-slate-500">${d.label}</span>
        <span class="font-bold">${r ? r.rangeText : '휴무'}</span>
      </div>`;
    }).join('');

    document.getElementById('modalBody').innerHTML = `
      <div class="space-y-1.5 text-xs sm:text-sm">
        <p><strong>주소:</strong> ${pharm.dutyAddr || '정보 없음'}</p>
        <p><strong>대표전화:</strong> ${pharm.dutyTel1 || '정보 없음'}</p>
        ${pharm.dutyMapimg ? `<p><strong>위치 안내:</strong> ${pharm.dutyMapimg}</p>` : ''}
        ${pharm.dutyEtc ? `<p><strong>비고:</strong> ${pharm.dutyEtc}</p>` : ''}
      </div>
      <div class="pt-2">
        <div class="text-xs font-bold text-slate-500 mb-1">요일별 전체 운영시간</div>
        ${scheduleRows}
      </div>
    `;

    document.getElementById('detailModal').classList.remove('hidden');
  }

  function renderAll() {
    renderPresetLocations();
    const list = getProcessedPharmacies();
    renderNearestHighlight(list);
    renderCards(list);
    renderCompareSection();
  }

  async function executeRegionSearch(regionQuery) {
    const query = (regionQuery || '').trim() || APP_CONFIG.DEFAULT_REGION;
    state.currentRegion = query;
    document.getElementById('regionInput').value = query;
    document.getElementById('currentQueryLabel').textContent = query;
    state.isLoading = true;
    renderCards([]);

    const result = await PharmApi.fetchPharmaciesByRegion(query);
    state.isLoading = false;
    state.pharmacies = result.pharmacies || [];
    addRecentRegion(query);
    populateDongDropdown();
    renderAll();

    const now = new Date();
    document.getElementById('lastSyncText').textContent = `동기화: ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    if (result.source === 'fallback') {
      showToast('백엔드 미연결 상태로 기본 데이터를 표시합니다.');
    }
  }

  function bindEvents() {
    document.getElementById('darkModeToggle').addEventListener('click', () => {
      document.documentElement.classList.toggle('dark');
      const isDark = document.documentElement.classList.contains('dark');
      localStorage.setItem(APP_CONFIG.STORAGE_KEY_THEME, isDark ? 'dark' : 'light');
      updateThemeIcon();
    });

    document.getElementById('searchRegionBtn').addEventListener('click', () => {
      executeRegionSearch(document.getElementById('regionInput').value);
    });

    document.getElementById('regionInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') executeRegionSearch(e.target.value);
    });

    document.addEventListener('click', (e) => {
      const regionChip = e.target.closest('.quick-region-chip');
      if (regionChip) {
        executeRegionSearch(regionChip.dataset.region);
        return;
      }

      const favBtn = e.target.closest('.fav-toggle-btn');
      if (favBtn) {
        toggleFavoriteDong(favBtn.dataset.favDong);
        renderQuickDongChips();
        return;
      }

      const presetBtn = e.target.closest('.preset-loc-btn');
      if (presetBtn) {
        const found = APP_CONFIG.PRESET_LOCATIONS.find((l) => l.id === presetBtn.dataset.presetId);
        if (found) {
          state.userLocation = { ...found };
          document.getElementById('locationStatusText').textContent = `기준 위치: ${found.name}`;
          renderAll();
        }
        return;
      }

      const copyBtn = e.target.closest('.copy-pharm-btn');
      if (copyBtn) {
        const pharm = state.pharmacies.find((p) => p.hpid === copyBtn.dataset.copyId);
        if (pharm) copyPharmacySummary(pharm);
        return;
      }

      const detailBtn = e.target.closest('.detail-open-btn');
      if (detailBtn) {
        openDetailModal(detailBtn.dataset.detailId);
      }
    });

    document.addEventListener('change', (e) => {
      if (e.target.classList.contains('compare-checkbox')) {
        const id = e.target.dataset.compareId;
        if (e.target.checked) {
          if (state.compareIds.length >= 2) state.compareIds.shift();
          state.compareIds.push(id);
        } else {
          state.compareIds = state.compareIds.filter((item) => item !== id);
        }
        renderAll();
      }
    });

    document.getElementById('gpsBtn').addEventListener('click', () => {
      if (!navigator.geolocation) {
        showToast('이 브라우저에서는 GPS 위치를 지원하지 않습니다.');
        return;
      }
      showToast('현재 GPS 위치를 확인하는 중입니다...');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          state.userLocation = {
            id: 'gps',
            name: '내 현재 GPS 위치',
            lat: pos.coords.latitude,
            lon: pos.coords.longitude
          };
          document.getElementById('locationStatusText').textContent = '기준 위치: 내 현재 GPS 위치';
          renderAll();
          showToast('📍 현재 GPS 위치 기준으로 최단거리를 계산했습니다.');
        },
        () => showToast('위치 권한이 거부되어 기본 거점을 유지합니다.')
      );
    });

    document.getElementById('dongFilter').addEventListener('change', (e) => {
      state.selectedDong = e.target.value;
      renderAll();
    });
    document.getElementById('dayFilter').addEventListener('change', (e) => {
      state.selectedDay = e.target.value;
      renderAll();
    });
    document.getElementById('timeFilter').addEventListener('change', (e) => {
      state.selectedTime = e.target.value;
      renderAll();
    });
    document.getElementById('nowTimeBtn').addEventListener('click', syncToCurrentTime);
    document.getElementById('keywordFilter').addEventListener('input', (e) => {
      state.keyword = e.target.value;
      renderAll();
    });
    document.getElementById('onlyOpenCheckbox').addEventListener('change', (e) => {
      state.onlyOpen = e.target.checked;
      renderAll();
    });
    document.getElementById('lateNightCheckbox').addEventListener('change', (e) => {
      state.onlyLateNight = e.target.checked;
      renderAll();
    });
    document.getElementById('sortSelect').addEventListener('change', (e) => {
      state.sortBy = e.target.value;
      renderAll();
    });

    document.getElementById('clearCompareBtn').addEventListener('click', () => {
      state.compareIds = [];
      renderAll();
    });
    document.getElementById('floatingClearBtn').addEventListener('click', () => {
      state.compareIds = [];
      renderAll();
    });
    document.getElementById('scrollToCompareBtn').addEventListener('click', () => {
      document.getElementById('compareSection').scrollIntoView({ behavior: 'smooth' });
    });

    document.getElementById('closeDetailModalBtn').addEventListener('click', () => {
      document.getElementById('detailModal').classList.add('hidden');
    });

    document.getElementById('openBackendModalBtn').addEventListener('click', () => {
      document.getElementById('gasUrlInput').value = PharmApi.getBackendUrl();
      document.getElementById('backendModal').classList.remove('hidden');
    });
    document.getElementById('closeBackendModalBtn').addEventListener('click', () => {
      document.getElementById('backendModal').classList.add('hidden');
    });
    document.getElementById('saveGasUrlBtn').addEventListener('click', () => {
      PharmApi.setBackendUrl(document.getElementById('gasUrlInput').value);
      document.getElementById('backendModal').classList.add('hidden');
      executeRegionSearch(state.currentRegion);
    });
    document.getElementById('resetGasUrlBtn').addEventListener('click', () => {
      localStorage.removeItem(APP_CONFIG.STORAGE_KEY_GAS_URL);
      document.getElementById('gasUrlInput').value = APP_CONFIG.DEFAULT_GAS_BACKEND_URL;
      showToast('기본 GAS 백엔드 주소로 복원했습니다.');
    });
  }

  function init() {
    initTheme();
    loadSavedPreferences();

    const daySelect = document.getElementById('dayFilter');
    daySelect.innerHTML = APP_CONFIG.DAY_META.map((d) => `<option value="${d.key}">${d.label}</option>`).join('');

    renderQuickDongChips();
    renderFavoriteAndRecentBar();
    bindEvents();
    syncToCurrentTime();
    executeRegionSearch(APP_CONFIG.DEFAULT_REGION);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
