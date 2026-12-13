/**
 * js/app.js
 * 애플리케이션 상태 관리, 거리 계산(Haversine), 영업시간 판별, DOM 렌더링 및 이벤트 바인딩
 */

function resolveInitialBackendUrl() {
  const saved = localStorage.getItem(APP_CONFIG.STORAGE_KEY_GAS_URL);
  if (PharmacyApi.isValidBackendUrl(saved)) return saved;
  if (PharmacyApi.isValidBackendUrl(APP_CONFIG.DEFAULT_GAS_BACKEND_URL)) {
    return APP_CONFIG.DEFAULT_GAS_BACKEND_URL;
  }
  return '';
}

const state = {
  gasBackendUrl: resolveInitialBackendUrl(),
  currentRegion: APP_CONFIG.DEFAULT_REGION,
  pharmacies: [...INITIAL_PHARMACIES],
  userLocation: { ...LOCATION_PRESETS.gwnu },
  activePresetKey: 'gwnu',
  selectedDong: 'ALL',
  selectedDay: getTodayKey(),
  selectedTime: APP_CONFIG.DEFAULT_TIME,
  onlyOpen: true,
  onlyNight: false,
  keyword: '',
  sortBy: 'distance',
  compareHpids: [],
};

function getCurrentHHMM() {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function getTodayKey() {
  const map = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  return map[new Date().getDay()];
}

function showToast(msg) {
  const box = document.getElementById('toastBox');
  if (!box) return;
  box.textContent = msg;
  box.classList.remove('hidden');
  clearTimeout(box._timer);
  box._timer = setTimeout(() => {
    box.classList.add('hidden');
  }, 3200);
}

function calcDistanceKm(lat1, lon1, lat2, lon2) {
  const nLat1 = parseFloat(lat1);
  const nLon1 = parseFloat(lon1);
  const nLat2 = parseFloat(lat2);
  const nLon2 = parseFloat(lon2);
  if (isNaN(nLat1) || isNaN(nLon1) || isNaN(nLat2) || isNaN(nLon2)) return null;

  const R = 6371;
  const dLat = ((nLat2 - nLat1) * Math.PI) / 180;
  const dLon = ((nLon2 - nLon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((nLat1 * Math.PI) / 180) *
      Math.cos((nLat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function formatDistance(km) {
  if (km === null || km === undefined) return '거리 정보 없음';
  if (km < 1) return `${Math.round(km * 1000)}m`;
  return `${km.toFixed(1)}km`;
}

function formatRawTime(raw) {
  if (!raw) return '';
  const str = String(raw).trim().padStart(4, '0');
  return `${str.slice(0, 2)}:${str.slice(2, 4)}`;
}

function getDaySchedule(pharm, dayKey) {
  const meta = DAY_META.find((d) => d.key === dayKey) || DAY_META[0];
  const s = pharm[meta.s];
  const c = pharm[meta.c];
  if (!s || !c) {
    return {
      text: '휴무 / 정보없음',
      isOpen: false,
      isClosingSoon: false,
      remainingMins: -1,
      closeMins: -1,
      barLeftPct: 0,
      barWidthPct: 0,
    };
  }
  const sNum = parseInt(String(s).padStart(4, '0'), 10);
  const cNum = parseInt(String(c).padStart(4, '0'), 10);
  const startMins = Math.floor(sNum / 100) * 60 + (sNum % 100);
  let closeMins = Math.floor(cNum / 100) * 60 + (cNum % 100);
  if (closeMins <= startMins) closeMins += 24 * 60;

  const [tH, tM] = (state.selectedTime || APP_CONFIG.DEFAULT_TIME).split(':').map(Number);
  let targetMins = tH * 60 + tM;
  if (targetMins < startMins && closeMins > 24 * 60) {
    targetMins += 24 * 60;
  }

  const isOpen = targetMins >= startMins && targetMins <= closeMins;
  const remainingMins = isOpen ? closeMins - targetMins : -1;
  const isClosingSoon = isOpen && remainingMins <= 60;

  const windowStart = 8 * 60;
  const windowSpan = 18 * 60;
  const clampedStart = Math.max(windowStart, Math.min(windowStart + windowSpan, startMins));
  const clampedEnd = Math.max(clampedStart, Math.min(windowStart + windowSpan, closeMins));
  const barLeftPct = ((clampedStart - windowStart) / windowSpan) * 100;
  const barWidthPct = Math.max(6, ((clampedEnd - clampedStart) / windowSpan) * 100);

  return {
    text: `${formatRawTime(s)} ~ ${formatRawTime(c)}`,
    isOpen,
    isClosingSoon,
    remainingMins,
    closeMins,
    barLeftPct,
    barWidthPct,
  };
}

function renderSkeletonGrid() {
  const grid = document.getElementById('pharmacyGrid');
  if (!grid) return;
  grid.innerHTML = Array.from({ length: 4 })
    .map(
      () => `
      <div class="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 space-y-3 animate-pulse">
        <div class="flex justify-between">
          <div class="h-5 w-20 bg-slate-200 dark:bg-slate-800 rounded-lg"></div>
          <div class="h-5 w-16 bg-emerald-100 dark:bg-emerald-950 rounded-full"></div>
        </div>
        <div class="h-6 w-40 bg-slate-200 dark:bg-slate-800 rounded-lg"></div>
        <div class="h-4 w-32 bg-emerald-100/70 dark:bg-slate-800 rounded"></div>
        <div class="h-3 w-full bg-slate-100 dark:bg-slate-800 rounded"></div>
        <div class="h-3 w-2/3 bg-slate-100 dark:bg-slate-800 rounded"></div>
      </div>
    `
    )
    .join('');
}

function populateDongDropdown() {
  const select = document.getElementById('dongFilter');
  if (!select) return;
  const dongs = new Set(
    state.pharmacies.map((p) => p.dong).filter((d) => d && d !== '기타')
  );
  const sorted = Array.from(dongs).sort((a, b) => a.localeCompare(b, 'ko'));
  select.innerHTML = `<option value="ALL">전체 행정구역 (${state.pharmacies.length}곳)</option>`;
  sorted.forEach((d) => {
    const opt = document.createElement('option');
    opt.value = d;
    opt.textContent = d;
    select.appendChild(opt);
  });
  select.value = state.selectedDong;
}

function getProcessedPharmacies() {
  const kw = state.keyword.trim().toLowerCase();
  return state.pharmacies
    .map((p) => {
      const schedule = getDaySchedule(p, state.selectedDay);
      const distKm = calcDistanceKm(
        state.userLocation.lat,
        state.userLocation.lon,
        p.wgs84Lat,
        p.wgs84Lon
      );
      return { ...p, schedule, distKm };
    })
    .filter((p) => {
      if (state.selectedDong !== 'ALL' && p.dong !== state.selectedDong) return false;
      if (state.onlyOpen && !p.schedule.isOpen) return false;
      if (state.onlyNight && p.schedule.closeMins < 21 * 60) return false;
      if (kw) {
        const hay = `${p.dutyName} ${p.dutyAddr} ${p.dong} ${p.dutyEtc || ''} ${p.dutyMapimg || ''}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (state.sortBy === 'distance') {
        if (a.distKm === null) return 1;
        if (b.distKm === null) return -1;
        return a.distKm - b.distKm;
      }
      if (state.sortBy === 'closing') {
        return b.schedule.closeMins - a.schedule.closeMins;
      }
      return (a.dutyName || '').localeCompare(b.dutyName || '', 'ko');
    });
}

function renderNearestHighlight(processedList) {
  const box = document.getElementById('nearestHighlightBox');
  if (!box) return;

  const withDist = processedList.filter((p) => p.distKm !== null).sort((a, b) => a.distKm - b.distKm);
  const nearest = withDist[0];

  if (!nearest) {
    box.innerHTML = `
      <div class="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
        기준 위치: <strong>${state.userLocation.name}</strong> · 현재 조건에 일치하는 영업 중 약국이 없습니다. 필터를 완화해 보세요.
      </div>
    `;
    return;
  }

  box.innerHTML = `
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div class="space-y-1">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-600 text-white">
            최단거리 추천 · ${formatDistance(nearest.distKm)}
          </span>
          <span class="text-xs text-slate-500 dark:text-slate-400">
            기준: ${state.userLocation.name}
          </span>
        </div>
        <h3 class="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
          ${nearest.dutyName}
          <span class="text-xs font-semibold text-emerald-700 dark:text-emerald-400 ml-1.5">(${nearest.schedule.text})</span>
        </h3>
        <p class="text-xs text-slate-600 dark:text-slate-300">${nearest.dutyAddr}</p>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onclick="openDetailModal('${nearest.hpid}')"
          class="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-emerald-200 dark:border-slate-700 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50"
        >
          상세정보
        </button>
        <a
          href="https://map.kakao.com/link/search/${encodeURIComponent(nearest.dutyName + ' ' + (nearest.dong || ''))}"
          target="_blank"
          rel="noreferrer"
          class="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs"
        >
          길찾기 →
        </a>
      </div>
    </div>
  `;
}

function renderPharmacyGrid(processedList) {
  const grid = document.getElementById('pharmacyGrid');
  const countEl = document.getElementById('resultCountText');
  if (!grid || !countEl) return;

  countEl.textContent = `${processedList.length}곳`;

  if (processedList.length === 0) {
    grid.innerHTML = `
      <div class="col-span-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center space-y-2">
        <p class="text-sm font-bold text-slate-700 dark:text-slate-200">조건에 맞는 약국이 없습니다.</p>
        <p class="text-xs text-slate-500 dark:text-slate-400">'영업 중만 보기' 체크를 해제하거나 방문 시각·지역 조건을 변경해 보세요.</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = processedList
    .map((p) => {
      const isCompared = state.compareHpids.includes(p.hpid);
      const statusBadge = p.schedule.isClosingSoon
        ? `<span class="text-xs font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/70 dark:text-amber-300">마감 ${p.schedule.remainingMins}분 전</span>`
        : p.schedule.isOpen
        ? `<span class="text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/70 dark:text-emerald-300">영업 중</span>`
        : `<span class="text-xs font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">영업 종료</span>`;

      const closedCardStyle = !p.schedule.isOpen ? 'opacity-70 grayscale-[25%]' : '';

      return `
        <article
          onclick="openDetailModal('${p.hpid}')"
          class="pharmacy-card cursor-pointer rounded-2xl bg-white dark:bg-slate-900 border ${
            isCompared
              ? 'border-emerald-500 ring-2 ring-emerald-500/30'
              : 'border-slate-200/90 dark:border-slate-800'
          } ${closedCardStyle} p-5 shadow-xs flex flex-col justify-between gap-4"
        >
          <div class="space-y-2.5">
            <div class="flex items-start justify-between gap-2">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="text-xs font-bold px-2.5 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                  ${p.dong || '원주시'}
                </span>
                ${
                  p.distKm !== null
                    ? `<span class="text-xs font-semibold px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">${formatDistance(p.distKm)}</span>`
                    : ''
                }
              </div>
              ${statusBadge}
            </div>

            <div>
              <h3 class="text-lg font-extrabold text-slate-900 dark:text-white">${p.dutyName}</h3>
              <p class="text-sm font-bold ${
                p.schedule.isClosingSoon
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              } mt-0.5">
                운영시간: ${p.schedule.text}
              </p>

              <div class="mt-2 space-y-1">
                <div class="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden relative">
                  <div
                    class="h-full rounded-full ${
                      p.schedule.isClosingSoon
                        ? 'bg-amber-500'
                        : p.schedule.isOpen
                        ? 'bg-emerald-500'
                        : 'bg-slate-400'
                    }"
                    style="margin-left: ${p.schedule.barLeftPct}%; width: ${p.schedule.barWidthPct}%;"
                  ></div>
                </div>
                <div class="flex justify-between text-[10px] text-slate-400 font-mono">
                  <span>08:00</span>
                  <span>18:00</span>
                  <span>24:00</span>
                  <span>02:00</span>
                </div>
              </div>
            </div>

            <div class="text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <p>${p.dutyAddr}</p>
              <p class="text-slate-500 dark:text-slate-400">전화: ${p.dutyTel1 || '정보없음'}</p>
              ${
                p.dutyEtc
                  ? `<p class="text-emerald-700 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/40 px-2.5 py-1.5 rounded-lg mt-1.5 line-clamp-2">${p.dutyEtc}</p>`
                  : ''
              }
            </div>
          </div>

          <div class="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between" onclick="event.stopPropagation()">
            <label class="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                ${isCompared ? 'checked' : ''}
                onchange="toggleCompare('${p.hpid}')"
                class="w-4 h-4 rounded accent-emerald-600"
              />
              1:1 비교 담기
            </label>

            <div class="flex items-center gap-2.5">
              ${
                p.dutyTel1
                  ? `<a href="tel:${p.dutyTel1}" class="px-2 py-1 rounded-lg bg-slate-100 hover:bg-emerald-50 text-slate-700 hover:text-emerald-700 dark:bg-slate-800 dark:text-slate-300 text-xs font-bold transition">전화</a>`
                  : ''
              }
              <button
                type="button"
                onclick="openDetailModal('${p.hpid}')"
                class="text-xs font-semibold text-slate-500 hover:text-emerald-600 dark:text-slate-400"
              >
                상세
              </button>
              <a
                href="https://map.kakao.com/link/search/${encodeURIComponent(p.dutyName + ' ' + (p.dong || ''))}"
                target="_blank"
                rel="noreferrer"
                class="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline"
              >
                길찾기 ↗
              </a>
            </div>
          </div>
        </article>
      `;
    })
    .join('');
}

function toggleCompare(hpid) {
  if (state.compareHpids.includes(hpid)) {
    state.compareHpids = state.compareHpids.filter((id) => id !== hpid);
  } else if (state.compareHpids.length >= 2) {
    state.compareHpids = [state.compareHpids[1], hpid];
  } else {
    state.compareHpids = [...state.compareHpids, hpid];
  }
  renderAll();
}

function renderCompareSection() {
  const section = document.getElementById('compareSection');
  const badge = document.getElementById('compareCountBadge');
  const container = document.getElementById('compareTableContainer');
  const floatingBar = document.getElementById('floatingCompareBar');
  const floatingText = document.getElementById('floatingCompareText');
  if (!section || !badge || !container) return;

  const selected = state.pharmacies
    .filter((p) => state.compareHpids.includes(p.hpid))
    .map((p) => ({
      ...p,
      schedule: getDaySchedule(p, state.selectedDay),
      sunSched: getDaySchedule(p, 'sun'),
      holSched: getDaySchedule(p, 'holiday'),
      distKm: calcDistanceKm(state.userLocation.lat, state.userLocation.lon, p.wgs84Lat, p.wgs84Lon),
    }));

  if (selected.length === 0) {
    section.classList.add('hidden');
    if (floatingBar) floatingBar.classList.add('hidden');
    return;
  }

  section.classList.remove('hidden');
  badge.textContent = `${selected.length}/2`;

  if (floatingBar && floatingText) {
    floatingBar.classList.remove('hidden');
    floatingText.textContent =
      selected.length === 1
        ? `1개 선택됨 (${selected[0].dutyName}) · 1개 더 담으면 1:1 비교`
        : `2개 약국 선택 완료 · 1:1 비교표 준비됨`;
  }

  container.innerHTML = `
    <table class="w-full text-xs sm:text-sm text-left border-collapse">
      <thead>
        <tr class="bg-emerald-50 dark:bg-emerald-950/60 border-b border-emerald-200 dark:border-emerald-800">
          <th class="p-2.5 w-28 font-bold text-slate-700 dark:text-slate-200">비교 항목</th>
          ${selected.map((p) => `<th class="p-2.5 font-extrabold text-emerald-800 dark:text-emerald-300">${p.dutyName}</th>`).join('')}
        </tr>
      </thead>
      <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
        <tr>
          <td class="p-2.5 font-semibold text-slate-500">기준 위치 거리</td>
          ${selected.map((p) => `<td class="p-2.5 font-bold">${formatDistance(p.distKm)}</td>`).join('')}
        </tr>
        <tr>
          <td class="p-2.5 font-semibold text-slate-500">선택 요일 운영</td>
          ${selected.map((p) => `<td class="p-2.5 font-bold text-emerald-600 dark:text-emerald-400">${p.schedule.text}</td>`).join('')}
        </tr>
        <tr>
          <td class="p-2.5 font-semibold text-slate-500">일요일 / 공휴일</td>
          ${selected.map((p) => `<td class="p-2.5">일: ${p.sunSched.text}<br/>공휴일: ${p.holSched.text}</td>`).join('')}
        </tr>
        <tr>
          <td class="p-2.5 font-semibold text-slate-500">주소 및 약도</td>
          ${selected.map((p) => `<td class="p-2.5 text-xs">${p.dutyAddr}<br/><span class="text-slate-400">${p.dutyMapimg || ''}</span></td>`).join('')}
        </tr>
      </tbody>
    </table>
  `;
}

function openDetailModal(hpid) {
  const pharm = state.pharmacies.find((p) => p.hpid === hpid);
  if (!pharm) return;

  document.getElementById('modalDongBadge').textContent = pharm.dong || '원주시';
  document.getElementById('modalTitle').textContent = pharm.dutyName;
  document.getElementById('modalHpid').textContent = `기관코드(hpid): ${pharm.hpid || '-'} · 좌표: ${pharm.wgs84Lat || '-'}, ${pharm.wgs84Lon || '-'}`;

  const scheduleRows = DAY_META.map((d) => {
    const s = pharm[d.s];
    const c = pharm[d.c];
    const range = s && c ? `${formatRawTime(s)} ~ ${formatRawTime(c)}` : '휴무 / 정보없음';
    return `
      <div class="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800 text-xs">
        <span class="font-semibold text-slate-600 dark:text-slate-400">${d.label}</span>
        <span class="font-bold ${s && c ? 'text-slate-900 dark:text-white' : 'text-slate-400'}">${range}</span>
      </div>
    `;
  }).join('');

  document.getElementById('modalBodyContent').innerHTML = `
    <div class="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3.5 space-y-2 text-xs">
      <p><strong class="text-slate-500">도로명 주소:</strong> ${pharm.dutyAddr || '-'}</p>
      <p><strong class="text-slate-500">우편번호:</strong> ${(pharm.postCdn1 || '') + (pharm.postCdn2 || '') || '-'}</p>
      <p><strong class="text-slate-500">대표 전화:</strong> ${pharm.dutyTel1 || '-'}</p>
      <p><strong class="text-slate-500">간이약도 설명:</strong> ${pharm.dutyMapimg || '등록된 약도 설명 없음'}</p>
      <p><strong class="text-slate-500">비고 / 안내:</strong> ${pharm.dutyEtc || '특이사항 없음'}</p>
    </div>
    <div>
      <h4 class="text-xs font-extrabold text-emerald-700 dark:text-emerald-400 mb-2">요일별 전체 운영시간 (오픈 API 원본 기준)</h4>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-x-6">${scheduleRows}</div>
    </div>
  `;

  document.getElementById('modalCallLink').href = pharm.dutyTel1 ? `tel:${pharm.dutyTel1}` : '#';
  document.getElementById('modalMapLink').href = `https://map.kakao.com/link/search/${encodeURIComponent(pharm.dutyName + ' ' + (pharm.dong || ''))}`;

  const modal = document.getElementById('detailModal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function renderAll() {
  const processed = getProcessedPharmacies();
  renderNearestHighlight(processed);
  renderPharmacyGrid(processed);
  renderCompareSection();
  updatePresetButtonsUI();
}

function updatePresetButtonsUI() {
  document.querySelectorAll('.preset-loc-btn').forEach((btn) => {
    const isSelected = btn.dataset.preset === state.activePresetKey;
    if (isSelected) {
      btn.className =
        'preset-loc-btn px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 text-white border border-emerald-600 shadow-xs transition';
    } else {
      btn.className =
        'preset-loc-btn px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 transition';
    }
  });
}

function updateBackendIndicator() {
  const dot = document.getElementById('backendStatusDot');
  const label = document.getElementById('backendStatusLabel');
  if (PharmacyApi.isValidBackendUrl(state.gasBackendUrl)) {
    dot.className = 'w-2 h-2 rounded-full bg-emerald-500 animate-pulse';
    label.textContent = '실시간 API 연동됨';
  } else {
    dot.className = 'w-2 h-2 rounded-full bg-amber-500';
    label.textContent = '백엔드 서버 연결';
  }
}

async function handleRegionSearch(regionText) {
  const queryRegion = (regionText || document.getElementById('regionQueryInput').value || APP_CONFIG.DEFAULT_REGION).trim();
  const badgeEl = document.getElementById('currentRegionBadge');
  const searchBtn = document.getElementById('regionSearchBtn');

  searchBtn.disabled = true;
  searchBtn.textContent = '실시간 조회 중...';
  badgeEl.textContent = `조회 중: ${queryRegion}...`;
  renderSkeletonGrid();

  try {
    const result = await PharmacyApi.fetchByRegion(state.gasBackendUrl, queryRegion);
    state.currentRegion = queryRegion;
    state.pharmacies = result.pharmacies;
    state.selectedDong = 'ALL';
    state.compareHpids = [];
    populateDongDropdown();
    renderAll();

    if (result.mode === 'sample') {
      badgeEl.textContent = `현재 조회: ${queryRegion} (샘플 모드 · 백엔드 미연결)`;
      showToast('js/config.js에 GAS 웹 앱 URL을 설정하면 접속 즉시 실시간 연동됩니다.');
    } else {
      badgeEl.textContent = `실시간 조회 완료: ${queryRegion} (${result.pharmacies.length}곳)`;
      showToast(`'${queryRegion}' 지역 약국 ${result.pharmacies.length}곳을 실시간으로 불러왔습니다.`);
    }
  } catch (err) {
    console.error(err);
    badgeEl.textContent = '백엔드 통신 오류';
    showToast(err.message || 'GAS 백엔드 서버와 통신하지 못했습니다.');
  } finally {
    searchBtn.disabled = false;
    searchBtn.textContent = '해당 지역 실시간 조회';
  }
}

async function saveAndConnectBackend() {
  const inputUrl = document.getElementById('gasUrlInput').value.trim();
  const statusEl = document.getElementById('apiStatusMessage');

  if (!PharmacyApi.isValidBackendUrl(inputUrl)) {
    statusEl.textContent = '올바른 Google Apps Script 웹 앱 URL(https://script.google.com/...)을 입력해 주세요.';
    return;
  }

  state.gasBackendUrl = inputUrl;
  localStorage.setItem(APP_CONFIG.STORAGE_KEY_GAS_URL, inputUrl);
  updateBackendIndicator();
  statusEl.textContent = '백엔드 URL이 저장되었습니다. 현재 지역 데이터를 실시간으로 불러옵니다...';

  await handleRegionSearch(document.getElementById('regionQueryInput').value);
  document.getElementById('apiConfigModal').classList.add('hidden');
  document.getElementById('apiConfigModal').classList.remove('flex');
}

window.addEventListener('DOMContentLoaded', () => {
  const htmlEl = document.documentElement;
  if (localStorage.getItem(APP_CONFIG.STORAGE_KEY_THEME) === 'dark') {
    htmlEl.classList.add('dark');
  }

  document.getElementById('themeToggleBtn').addEventListener('click', () => {
    htmlEl.classList.toggle('dark');
    const isDark = htmlEl.classList.contains('dark');
    localStorage.setItem(APP_CONFIG.STORAGE_KEY_THEME, isDark ? 'dark' : 'light');
  });

  document.getElementById('detectGpsBtn').addEventListener('click', () => {
    if (!navigator.geolocation) {
      showToast('이 브라우저에서는 위치 정보(GPS)를 지원하지 않습니다.');
      return;
    }
    showToast('현재 GPS 위치를 확인하는 중입니다...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        state.userLocation = {
          name: '내 현재 GPS 위치',
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
        };
        state.activePresetKey = null;
        state.sortBy = 'distance';
        document.getElementById('sortSelect').value = 'distance';
        renderAll();
        showToast('현재 위치를 기준으로 최단거리 약국을 정렬했습니다.');
      },
      () => {
        showToast('위치 권한이 거부되었거나 확인할 수 없습니다. 아래 거점 버튼을 선택해 주세요.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  });

  document.querySelectorAll('.preset-loc-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.preset;
      if (LOCATION_PRESETS[key]) {
        state.userLocation = { ...LOCATION_PRESETS[key] };
        state.activePresetKey = key;
        state.sortBy = 'distance';
        document.getElementById('sortSelect').value = 'distance';
        renderAll();
        showToast(`기준 위치가 '${state.userLocation.name}'(으)로 설정되었습니다.`);
      }
    });
  });

  document.getElementById('dayFilter').value = state.selectedDay;
  document.getElementById('timeFilter').value = state.selectedTime;

  document.getElementById('setNowTimeBtn').addEventListener('click', () => {
    state.selectedDay = getTodayKey();
    state.selectedTime = getCurrentHHMM();
    document.getElementById('dayFilter').value = state.selectedDay;
    document.getElementById('timeFilter').value = state.selectedTime;
    renderAll();
    showToast(`현재 시각(${state.selectedTime}) 기준으로 영업 상태를 업데이트했습니다.`);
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
  document.getElementById('keywordInput').addEventListener('input', (e) => {
    state.keyword = e.target.value;
    renderAll();
  });
  document.getElementById('onlyOpenCheckbox').addEventListener('change', (e) => {
    state.onlyOpen = e.target.checked;
    renderAll();
  });
  document.getElementById('onlyNightCheckbox').addEventListener('change', (e) => {
    state.onlyNight = e.target.checked;
    renderAll();
  });
  document.getElementById('sortSelect').addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    renderAll();
  });
  document.getElementById('clearCompareBtn').addEventListener('click', () => {
    state.compareHpids = [];
    renderAll();
  });
  document.getElementById('floatingClearBtn').addEventListener('click', () => {
    state.compareHpids = [];
    renderAll();
  });
  document.getElementById('floatingJumpBtn').addEventListener('click', () => {
    const sec = document.getElementById('compareSection');
    if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  const detailModal = document.getElementById('detailModal');
  document.getElementById('closeDetailModalBtn').addEventListener('click', () => {
    detailModal.classList.add('hidden');
    detailModal.classList.remove('flex');
  });
  detailModal.addEventListener('click', (e) => {
    if (e.target === detailModal) {
      detailModal.classList.add('hidden');
      detailModal.classList.remove('flex');
    }
  });

  const apiModal = document.getElementById('apiConfigModal');
  document.getElementById('openApiModalBtn').addEventListener('click', () => {
    document.getElementById('gasUrlInput').value = state.gasBackendUrl;
    document.getElementById('apiStatusMessage').textContent = '';
    apiModal.classList.remove('hidden');
    apiModal.classList.add('flex');
  });
  document.getElementById('closeApiModalBtn').addEventListener('click', () => {
    apiModal.classList.add('hidden');
    apiModal.classList.remove('flex');
  });
  document.getElementById('fetchLiveApiBtn').addEventListener('click', saveAndConnectBackend);
  document.getElementById('resetSampleDataBtn').addEventListener('click', () => {
    state.gasBackendUrl = '';
    localStorage.removeItem(APP_CONFIG.STORAGE_KEY_GAS_URL);
    updateBackendIndicator();
    state.pharmacies = [...INITIAL_PHARMACIES];
    state.selectedDong = 'ALL';
    populateDongDropdown();
    renderAll();
    document.getElementById('currentRegionBadge').textContent = '현재 조회: 원주시 (기본 데이터)';
    document.getElementById('apiStatusMessage').textContent = '백엔드 연결이 해제되고 기본 샘플 데이터로 전환되었습니다.';
  });

  document.getElementById('regionSearchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    handleRegionSearch(document.getElementById('regionQueryInput').value);
  });

  document.querySelectorAll('.quick-region-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const region = btn.dataset.region;
      document.getElementById('regionQueryInput').value = region;
      handleRegionSearch(region);
    });
  });

  updateBackendIndicator();
  populateDongDropdown();
  renderAll();

  // 백엔드 URL이 설정되어 있으면 접속 즉시 실시간 데이터 자동 로드
  if (PharmacyApi.isValidBackendUrl(state.gasBackendUrl)) {
    handleRegionSearch(state.currentRegion);
  }
});
