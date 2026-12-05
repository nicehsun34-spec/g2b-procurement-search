/**
 * 나라장터 품목별 수요기관 검색 & 분석 프로그램
 */

// 전역 상태
let gRawData = [];
let gFilteredData = [];
let gSortState = { key: 'orderDate', dir: 'desc' };
let chartAgencyInstance = null;
let chartSupplierInstance = null;

// 유틸리티
const escapeHtml = (str) => {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

const formatNumber = (num) => {
  if (num === null || num === undefined || isNaN(num)) return '0';
  return Number(num).toLocaleString('ko-KR');
};

const formatWon = (num) => {
  if (num === null || num === undefined || isNaN(num)) return '0원';
  const val = Number(num);
  if (Math.abs(val) >= 100000000) {
    return `${(val / 100000000).toFixed(1)}억원`;
  }
  if (Math.abs(val) >= 10000) {
    return `${formatNumber(Math.round(val / 10000))}만원`;
  }
  return `${formatNumber(val)}원`;
};

const cleanNumeric = (str) => {
  if (str === null || str === undefined || str === '') return 0;
  const clean = String(str).replace(/[^\d.-]/g, '');
  const val = parseFloat(clean);
  return isNaN(val) ? 0 : val;
};

const formatDate = (str) => {
  if (!str) return '-';
  const s = String(str).trim();
  if (s.length === 8 && /^\d{8}$/.test(s)) {
    return `${s.substring(0, 4)}-${s.substring(4, 6)}-${s.substring(6, 8)}`;
  }
  return s;
};

const stripPromptHeader = (rawText) => {
  const lines = rawText.split(/\r?\n/);
  const startIdx = lines.findIndex(
    (line) =>
      line.includes('납품요구번호') &&
      (line.includes('\t') || line.includes(',') || line.includes('수요기관'))
  );
  return startIdx >= 0 ? lines.slice(startIdx).join('\n') : rawText;
};

// 초기화
document.addEventListener('DOMContentLoaded', () => {
  try {
    initEventListeners();
    loadDefaultData().catch((err) => {
      console.error('데이터 로드 오류:', err);
      alert('데이터를 불러오는 중 오류가 발생했습니다: ' + err.message);
    });
  } catch (err) {
    console.error('초기화 오류:', err);
    alert('프로그램 초기화 중 오류가 발생했습니다: ' + err.message);
  }
});

function initEventListeners() {
  // 필터 이벤트
  document.getElementById('filterItem').addEventListener('change', () => {
    populateProductDropdown();
    applyFilters();
  });
  document.getElementById('filterProduct').addEventListener('change', applyFilters);
  document.getElementById('filterAgency').addEventListener('change', applyFilters);
  document.getElementById('filterSupplier').addEventListener('change', applyFilters);
  document.getElementById('filterDateFrom').addEventListener('change', applyFilters);
  document.getElementById('filterDateTo').addEventListener('change', applyFilters);
  document.getElementById('filterCert').addEventListener('change', applyFilters);
  document.getElementById('checkFinalOnly').addEventListener('change', applyFilters);
  document.getElementById('checkSplitOnly').addEventListener('change', applyFilters);

  let debounceTimer = null;
  const searchInput = document.getElementById('searchKeyword');
  searchInput.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(applyFilters, 200);
  });
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      clearTimeout(debounceTimer);
      applyFilters();
    }
  });

  document.getElementById('btnResetFilters').addEventListener('click', resetFilters);
  document.getElementById('btnExportFiltered').addEventListener('click', exportFilteredDataToCSV);
  document.getElementById('tsvFileInput').addEventListener('change', handleFileUpload);

  // 탭 전환
  const tabBtns = document.querySelectorAll('.tab-btn');
  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      tabBtns.forEach((b) => {
        b.classList.remove('active', 'border-blue-600', 'text-blue-700', 'font-bold');
        b.classList.add('border-transparent', 'text-slate-500', 'font-medium');
      });
      btn.classList.add('active', 'border-blue-600', 'text-blue-700', 'font-bold');
      btn.classList.remove('border-transparent', 'text-slate-500', 'font-medium');

      const targetTab = btn.getAttribute('data-tab');
      document.querySelectorAll('.tab-pane').forEach((p) => p.classList.add('hidden'));
      const activePane = document.getElementById(targetTab);
      if (activePane) activePane.classList.remove('hidden');
    });
  });

  // 테이블 정렬
  document.querySelectorAll('#tabDetail th[data-sort]').forEach((th) => {
    th.addEventListener('click', () => {
      const key = th.getAttribute('data-sort');
      if (gSortState.key === key) {
        gSortState.dir = gSortState.dir === 'asc' ? 'desc' : 'asc';
      } else {
        gSortState.key = key;
        gSortState.dir = key === 'agencyName' || key === 'supplierName' ? 'asc' : 'desc';
      }
      renderDetailTable();
    });
  });

  // 상세 모달
  document.getElementById('modalCloseBtn').addEventListener('click', closeModal);
  document.getElementById('modalCloseBtnBottom').addEventListener('click', closeModal);
  document.getElementById('rowDetailModal').addEventListener('click', (e) => {
    if (e.target.id === 'rowDetailModal') closeModal();
  });

  // 붙여넣기 모달
  document.getElementById('btnOpenPasteModal').addEventListener('click', () => {
    document.getElementById('pasteDataModal').classList.remove('hidden');
    document.getElementById('pasteTextarea').focus();
  });
  const closePasteModal = () => document.getElementById('pasteDataModal').classList.add('hidden');
  document.getElementById('pasteModalCloseBtn').addEventListener('click', closePasteModal);
  document.getElementById('pasteCancelBtn').addEventListener('click', closePasteModal);
  document.getElementById('pasteDataModal').addEventListener('click', (e) => {
    if (e.target.id === 'pasteDataModal') closePasteModal();
  });
  document.getElementById('pasteApplyBtn').addEventListener('click', () => {
    const raw = document.getElementById('pasteTextarea').value.trim();
    if (!raw) {
      alert('붙여넣은 데이터가 없습니다.');
      return;
    }
    parseData(stripPromptHeader(raw));
    closePasteModal();
  });
}

// 기본 데이터 로드 (오프라인 file:// 호환 내장 데이터 우선, 실패 시 data.tsv fetch)
async function loadDefaultData() {
  if (typeof window.DEFAULT_TSV_DATA === 'string' && window.DEFAULT_TSV_DATA.trim() !== '') {
    parseData(stripPromptHeader(window.DEFAULT_TSV_DATA), '\t');
    return;
  }
  try {
    const response = await fetch('data.tsv');
    if (!response.ok) throw new Error('data.tsv 로드 실패');
    const tsvText = await response.text();
    parseData(stripPromptHeader(tsvText), '\t');
  } catch (err) {
    console.warn('기본 데이터 로드 실패:', err);
    alert('기본 데이터를 불러오지 못했습니다. 상단의 [파일 열기] 또는 [데이터 붙여넣기] 버튼을 이용해주세요.');
  }
}

// 파일 업로드 처리
function handleFileUpload(e) {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (event) => {
    const text = event.target.result;
    parseData(stripPromptHeader(text));
  };
  reader.readAsText(file, 'UTF-8');
  e.target.value = '';
}

// 내장 TSV/CSV 파서 (외부 CDN 없이도 동작)
function parseDelimitedText(text, defaultDelimiter) {
  const firstNewline = text.search(/\r?\n/);
  const headerLine = firstNewline >= 0 ? text.slice(0, firstNewline) : text;
  const delimiter = defaultDelimiter || (headerLine.includes('\t') ? '\t' : ',');

  const rows = [];
  let currentRow = [];
  let currentVal = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentVal += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentVal += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        currentRow.push(currentVal);
        currentVal = '';
      } else if (ch === '\r') {
        if (text[i + 1] === '\n') i++;
        currentRow.push(currentVal);
        if (currentRow.some((cell) => cell.trim() !== '')) rows.push(currentRow);
        currentRow = [];
        currentVal = '';
      } else if (ch === '\n') {
        currentRow.push(currentVal);
        if (currentRow.some((cell) => cell.trim() !== '')) rows.push(currentRow);
        currentRow = [];
        currentVal = '';
      } else {
        currentVal += ch;
      }
    }
  }
  if (currentVal.length > 0 || currentRow.length > 0) {
    currentRow.push(currentVal);
    if (currentRow.some((cell) => cell.trim() !== '')) rows.push(currentRow);
  }

  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.replace(/[\r\n]+/g, '').trim());
  return rows.slice(1).map((vals) => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = vals[idx] !== undefined ? vals[idx] : '';
    });
    return obj;
  });
}

// 데이터 파싱
function parseData(content, defaultDelimiter) {
  const rawRows = parseDelimitedText(content, defaultDelimiter);
  if (!rawRows || rawRows.length === 0) {
    alert('데이터를 파싱할 수 없습니다. 나라장터 TSV 또는 CSV 형식인지 확인해주세요.');
    return;
  }

  const parsed = rawRows
    .filter((r) => r['납품요구번호'] && String(r['납품요구번호']).trim() !== '')
    .map((row, idx) => {
      const qty = cleanNumeric(row['납품수량']);
      const unitPrice = cleanNumeric(row['납품단가'] || row['계약단가']);
      const contractPrice = cleanNumeric(row['계약단가']);
      const amount = cleanNumeric(row['납품금액']);
      const diffQty = cleanNumeric(row['납품증감수량']);
      const diffAmount = cleanNumeric(row['납품증감금액']);
      const isFinal = String(row['최종납품요구여부'] || 'Y').trim().toUpperCase() === 'Y';
      const changeSeq = String(row['납품요구변경차수'] || '00').trim();
      const isSplitOrChanged = changeSeq !== '00' || diffQty < 0 || diffAmount < 0;

      return {
        _id: idx,
        orderNo: String(row['납품요구번호'] || '').trim(),
        changeSeq,
        itemSeq: String(row['물품순번'] || '1').trim(),
        agencyCode: String(row['수요기관코드'] || '').trim(),
        agencyName: String(row['수요기관'] || '').trim(),
        orderDate: String(row['납품요구일자'] || '').trim(),
        orderTitle: String(row['납품요구명'] || '').trim(),
        bizNo: String(row['업체사업자등록번호'] || '').trim(),
        supplierName: String(row['업체명'] || '').trim(),
        categoryCode: String(row['물품분류번호'] || '').trim(),
        itemName: String(row['품명'] || '').trim(),
        detailCategoryCode: String(row['세부품명번호'] || '').trim(),
        detailItemName: String(row['세부품명'] || '').trim(),
        productId: String(row['물품식별번호'] || '').trim(),
        productName: String(row['품목명'] || '').trim(),
        dueDate: String(row['납품기한'] || '').trim(),
        contractType: String(row['계약구분'] || '').trim(),
        contractNo: String(row['계약번호'] || '').trim(),
        contractSeq: String(row['변경차수'] || '').trim(),
        masYn: String(row['MAS여부'] || '').trim(),
        directBuyYn: String(row['직접구매대상여부'] || '').trim(),
        excellentYn: String(row['우수제품여부'] || '').trim(),
        certList: String(row['물품인증유형목록'] || '').trim(),
        isFinal,
        jurisdiction: String(row['소관구분'] || '').trim(),
        region: String(row['수요기관소재시군구'] || '').trim(),
        companySize: String(row['기업구분'] || '').trim(),
        supplierRegion: String(row['계약시점 업체소재시군구'] || '').trim(),
        womanYn: String(row['계약시점 여성기업인증여부'] || '').trim(),
        disabledYn: String(row['계약시점 장애인기업인증여부'] || '').trim(),
        socialYn: String(row['계약시점 사회적기업인증여부'] || '').trim(),
        branch: String(row['지청'] || '').trim(),
        contractPrice,
        unitPrice,
        unit: String(row['단위'] || '').trim(),
        qty,
        amount,
        diffQty,
        diffAmount,
        totalDiffQty: cleanNumeric(row['합계납품증감수량']),
        totalDiffAmount: cleanNumeric(row['합계납품증감금액']),
        isSplitOrChanged,
      };
    });

  if (parsed.length === 0) {
    alert('유효한 납품요구 행을 찾을 수 없습니다.');
    return;
  }

  gRawData = parsed;
  initializeFiltersAndUI();
  applyFilters();
}

// 필터 드롭다운 및 상단 하이라이트 초기화
function initializeFiltersAndUI() {
  // 날짜 범위
  const dates = gRawData.map((r) => r.orderDate).filter((d) => /^\d{8}$/.test(d)).sort();
  if (dates.length > 0) {
    const minD = formatDate(dates[0]);
    const maxD = formatDate(dates[dates.length - 1]);
    document.getElementById('datasetDateRange').textContent =
      `기준일자: ${minD} ~ ${maxD} (총 ${formatNumber(gRawData.length)}건)`;
    document.getElementById('filterDateFrom').value = '';
    document.getElementById('filterDateTo').value = '';
  }

  // 1. 품명
  const items = [...new Set(gRawData.map((r) => r.itemName).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'ko')
  );
  const itemSelect = document.getElementById('filterItem');
  itemSelect.innerHTML = `<option value="ALL">전체 품명 (${items.length}종)</option>`;
  items.forEach((item) => {
    const opt = document.createElement('option');
    opt.value = item;
    opt.textContent = item;
    itemSelect.appendChild(opt);
  });
  document.getElementById('itemCountLabel').textContent = `${items.length}개 분류`;

  // 2. 세부 품목명
  populateProductDropdown();

  // 3. 수요기관
  const agencies = [...new Set(gRawData.map((r) => r.agencyName).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'ko')
  );
  const agencySelect = document.getElementById('filterAgency');
  agencySelect.innerHTML = `<option value="ALL">전체 수요기관 (${agencies.length}곳)</option>`;
  agencies.forEach((ag) => {
    const opt = document.createElement('option');
    opt.value = ag;
    opt.textContent = ag;
    agencySelect.appendChild(opt);
  });
  document.getElementById('agencyCountLabel').textContent = `${agencies.length}개 기관`;

  // 4. 공급업체
  const suppliers = [...new Set(gRawData.map((r) => r.supplierName).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'ko')
  );
  const supplierSelect = document.getElementById('filterSupplier');
  supplierSelect.innerHTML = `<option value="ALL">전체 공급업체 (${suppliers.length}개사)</option>`;
  suppliers.forEach((sup) => {
    const opt = document.createElement('option');
    opt.value = sup;
    opt.textContent = sup;
    supplierSelect.appendChild(opt);
  });
  document.getElementById('supplierCountLabel').textContent = `${suppliers.length}개사`;

  // 빠른 바로가기 태그 (품명 + 상위 업체)
  renderQuickTags(items);

  // 상단 하이라이트 배너
  renderTopHighlights();
}

function populateProductDropdown() {
  const selectedItem = document.getElementById('filterItem').value;
  const source = selectedItem === 'ALL' ? gRawData : gRawData.filter((r) => r.itemName === selectedItem);

  const products = [...new Set(source.map((r) => r.productName).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'ko')
  );
  const productSelect = document.getElementById('filterProduct');
  const prevVal = productSelect.value;

  productSelect.innerHTML = `<option value="ALL">전체 세부 품목 (${products.length}종)</option>`;
  products.forEach((prod) => {
    const opt = document.createElement('option');
    opt.value = prod;
    opt.textContent = prod;
    productSelect.appendChild(opt);
  });

  if (products.includes(prevVal)) {
    productSelect.value = prevVal;
  } else {
    productSelect.value = 'ALL';
  }
  document.getElementById('productCountLabel').textContent = `${products.length}개 품목`;
}

function renderQuickTags(items) {
  const container = document.getElementById('quickSupplierTags');
  container.innerHTML = '';

  // 품명 태그
  items.forEach((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className =
      'px-2.5 py-1 rounded-full bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-semibold transition cursor-pointer';
    btn.innerHTML = `<i class="fa-solid fa-tag mr-1 text-[10px]"></i>${escapeHtml(item)}`;
    btn.addEventListener('click', () => {
      document.getElementById('filterItem').value = item;
      populateProductDropdown();
      applyFilters();
    });
    container.appendChild(btn);
  });

  // 상위 공급업체 6개
  const supTotals = {};
  gRawData.forEach((r) => {
    if (r.isFinal) supTotals[r.supplierName] = (supTotals[r.supplierName] || 0) + r.amount;
  });
  const topSuppliers = Object.entries(supTotals)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  topSuppliers.forEach(([supName]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className =
      'px-2.5 py-1 rounded-full bg-slate-100 hover:bg-indigo-100 text-slate-700 hover:text-indigo-700 border border-slate-200 font-medium transition cursor-pointer';
    btn.textContent = supName;
    btn.addEventListener('click', () => {
      document.getElementById('filterSupplier').value = supName;
      applyFilters();
    });
    container.appendChild(btn);
  });
}

function renderTopHighlights() {
  const container = document.getElementById('topHighlightsContainer');
  const validRows = gRawData.filter((r) => r.isFinal);

  // 1. Top 품명
  const itemStats = {};
  validRows.forEach((r) => {
    if (!itemStats[r.itemName]) itemStats[r.itemName] = { amount: 0, agencies: new Set(), count: 0 };
    itemStats[r.itemName].amount += r.amount;
    itemStats[r.itemName].agencies.add(r.agencyName);
    itemStats[r.itemName].count += 1;
  });
  const topItems = Object.entries(itemStats).sort((a, b) => b[1].amount - a[1].amount).slice(0, 3);

  // 2. Top 수요기관
  const agencyStats = {};
  validRows.forEach((r) => {
    if (!agencyStats[r.agencyName]) agencyStats[r.agencyName] = { amount: 0, count: 0 };
    agencyStats[r.agencyName].amount += r.amount;
    agencyStats[r.agencyName].count += 1;
  });
  const topAgencies = Object.entries(agencyStats).sort((a, b) => b[1].amount - a[1].amount).slice(0, 3);

  // 3. Top 공급업체
  const supStats = {};
  validRows.forEach((r) => {
    if (!supStats[r.supplierName]) supStats[r.supplierName] = { amount: 0, count: 0 };
    supStats[r.supplierName].amount += r.amount;
    supStats[r.supplierName].count += 1;
  });
  const topSups = Object.entries(supStats).sort((a, b) => b[1].amount - a[1].amount).slice(0, 3);

  container.innerHTML = `
    <div class="bg-white/5 border border-white/10 rounded-xl p-3.5">
      <div class="text-[11px] font-semibold text-blue-300 mb-2 flex items-center gap-1.5">
        <i class="fa-solid fa-tags"></i> 주요 품명 (납품액 순)
      </div>
      <div class="space-y-1.5">
        ${topItems
      .map(
        ([name, st]) => `
          <button type="button" data-hl-type="item" data-hl-val="${escapeHtml(name)}"
            class="w-full flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 transition text-left cursor-pointer">
            <span class="font-medium text-white truncate pr-2">${escapeHtml(name)} <span class="text-slate-400 text-[11px]">(${st.agencies.size}개 기관)</span></span>
            <span class="font-bold text-amber-300 shrink-0">${formatWon(st.amount)}</span>
          </button>`
      )
      .join('')}
      </div>
    </div>

    <div class="bg-white/5 border border-white/10 rounded-xl p-3.5">
      <div class="text-[11px] font-semibold text-emerald-300 mb-2 flex items-center gap-1.5">
        <i class="fa-solid fa-landmark"></i> 최다 발주 수요기관 Top 3
      </div>
      <div class="space-y-1.5">
        ${topAgencies
      .map(
        ([name, st]) => `
          <button type="button" data-hl-type="agency" data-hl-val="${escapeHtml(name)}"
            class="w-full flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 transition text-left cursor-pointer">
            <span class="font-medium text-white truncate pr-2">${escapeHtml(name)} <span class="text-slate-400 text-[11px]">(${st.count}건)</span></span>
            <span class="font-bold text-emerald-300 shrink-0">${formatWon(st.amount)}</span>
          </button>`
      )
      .join('')}
      </div>
    </div>

    <div class="bg-white/5 border border-white/10 rounded-xl p-3.5">
      <div class="text-[11px] font-semibold text-indigo-300 mb-2 flex items-center gap-1.5">
        <i class="fa-solid fa-industry"></i> 최다 수주 공급업체 Top 3
      </div>
      <div class="space-y-1.5">
        ${topSups
      .map(
        ([name, st]) => `
          <button type="button" data-hl-type="supplier" data-hl-val="${escapeHtml(name)}"
            class="w-full flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 transition text-left cursor-pointer">
            <span class="font-medium text-white truncate pr-2">${escapeHtml(name)} <span class="text-slate-400 text-[11px]">(${st.count}건)</span></span>
            <span class="font-bold text-indigo-300 shrink-0">${formatWon(st.amount)}</span>
          </button>`
      )
      .join('')}
      </div>
    </div>
  `;

  container.querySelectorAll('button[data-hl-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const type = btn.getAttribute('data-hl-type');
      const val = btn.getAttribute('data-hl-val');
      if (type === 'item') {
        document.getElementById('filterItem').value = val;
        populateProductDropdown();
      } else if (type === 'agency') {
        document.getElementById('filterAgency').value = val;
      } else if (type === 'supplier') {
        document.getElementById('filterSupplier').value = val;
      }
      applyFilters();
    });
  });
}

// 필터 적용
function applyFilters() {
  const itemVal = document.getElementById('filterItem').value;
  const productVal = document.getElementById('filterProduct').value;
  const agencyVal = document.getElementById('filterAgency').value;
  const supplierVal = document.getElementById('filterSupplier').value;
  const keyword = document.getElementById('searchKeyword').value.trim().toLowerCase();
  const dateFrom = document.getElementById('filterDateFrom').value.replace(/-/g, '');
  const dateTo = document.getElementById('filterDateTo').value.replace(/-/g, '');
  const certVal = document.getElementById('filterCert').value;
  const finalOnly = document.getElementById('checkFinalOnly').checked;
  const splitOnly = document.getElementById('checkSplitOnly').checked;

  gFilteredData = gRawData.filter((row) => {
    if (itemVal !== 'ALL' && row.itemName !== itemVal) return false;
    if (productVal !== 'ALL' && row.productName !== productVal) return false;
    if (agencyVal !== 'ALL' && row.agencyName !== agencyVal) return false;
    if (supplierVal !== 'ALL' && row.supplierName !== supplierVal) return false;
    if (finalOnly && !row.isFinal) return false;
    if (splitOnly && !row.isSplitOrChanged) return false;
    if (dateFrom && row.orderDate < dateFrom) return false;
    if (dateTo && row.orderDate > dateTo) return false;
    if (certVal !== 'ALL' && !row.certList.includes(certVal)) return false;

    if (keyword) {
      const tokens = keyword.split(/\s+/).filter(Boolean);
      const hay = [
        row.productName,
        row.productId,
        row.itemName,
        row.detailItemName,
        row.agencyName,
        row.supplierName,
        row.orderTitle,
        row.orderNo,
        row.contractNo,
        row.bizNo,
        row.region,
      ]
        .join(' ')
        .toLowerCase();
      if (!tokens.every((t) => hay.includes(t))) return false;
    }
    return true;
  });

  updateKPIs();
  renderCharts();
  renderAgencyCentricView();
  renderProductCentricView();
  renderDetailTable();
}

function resetFilters() {
  document.getElementById('filterItem').value = 'ALL';
  populateProductDropdown();
  document.getElementById('filterProduct').value = 'ALL';
  document.getElementById('filterAgency').value = 'ALL';
  document.getElementById('filterSupplier').value = 'ALL';
  document.getElementById('searchKeyword').value = '';
  document.getElementById('filterDateFrom').value = '';
  document.getElementById('filterDateTo').value = '';
  document.getElementById('filterCert').value = 'ALL';
  document.getElementById('checkFinalOnly').checked = true;
  document.getElementById('checkSplitOnly').checked = false;
  applyFilters();
}

// KPI 업데이트
function updateKPIs() {
  const totalRows = gFilteredData.length;
  const uniqueOrders = new Set(gFilteredData.map((r) => r.orderNo)).size;
  const validRows = gFilteredData.filter((r) => r.isFinal);

  const finalAmount = validRows.reduce((acc, r) => acc + r.amount, 0);
  const allAmount = gFilteredData.reduce((acc, r) => acc + r.amount, 0);

  const uniqueAgencies = new Set(gFilteredData.map((r) => r.agencyName)).size;
  const uniqueSuppliers = new Set(gFilteredData.map((r) => r.supplierName)).size;

  const totalQty = validRows.reduce((acc, r) => acc + r.qty, 0);
  const unitMap = {};
  validRows.forEach((r) => {
    const u = r.unit || '기타';
    unitMap[u] = (unitMap[u] || 0) + r.qty;
  });
  const unitText = Object.entries(unitMap)
    .map(([u, q]) => `${formatNumber(q)}${u}`)
    .join(', ');

  document.getElementById('statTotalCount').innerHTML = `${formatNumber(totalRows)}<span class="text-sm font-normal text-slate-500 ml-1">건</span>`;
  document.getElementById('statUniqueOrders').textContent = `고유 납품요구번호: ${formatNumber(uniqueOrders)}건`;

  document.getElementById('statFinalAmount').innerHTML = `${formatWon(finalAmount)}`;
  document.getElementById('statTotalAmount').textContent = `전체 행 합산: ${formatWon(allAmount)}`;

  document.getElementById('statAgencyCount').innerHTML = `${formatNumber(uniqueAgencies)}<span class="text-sm font-normal text-slate-500 ml-1">기관</span>`;
  document.getElementById('statUniqueSuppliers').textContent = `참여 공급업체: ${formatNumber(uniqueSuppliers)}개사`;

  document.getElementById('statTotalQty').textContent = formatNumber(totalQty);
  document.getElementById('statUnitSummary').textContent = unitText ? `단위별: ${unitText}` : '단위별: -';

  document.getElementById('tabCountDetail').textContent = formatNumber(totalRows);
  document.getElementById('tabCountAgency').textContent = formatNumber(uniqueAgencies);
  const uniqueProducts = new Set(gFilteredData.map((r) => r.productName)).size;
  document.getElementById('tabCountProduct').textContent = formatNumber(uniqueProducts);
}

// 차트 렌더링
function renderCharts() {
  if (typeof Chart === 'undefined') return;
  const validRows = gFilteredData.filter((r) => r.isFinal);

  // 1. 수요기관별 납품금액 Top 10
  const agencyMap = {};
  validRows.forEach((r) => {
    agencyMap[r.agencyName] = (agencyMap[r.agencyName] || 0) + r.amount;
  });
  const sortedAgencies = Object.entries(agencyMap).sort((a, b) => b[1] - a[1]).slice(0, 10);
  const fullAgencyNames = sortedAgencies.map((a) => a[0]);
  const agencyLabels = fullAgencyNames.map((n) => n.replace('전남광주통합특별시 ', ''));
  const agencyValues = sortedAgencies.map((a) => Math.round((a[1] / 1000000) * 10) / 10);

  const ctxAgency = document.getElementById('chartAgency').getContext('2d');
  if (chartAgencyInstance) chartAgencyInstance.destroy();

  chartAgencyInstance = new Chart(ctxAgency, {
    type: 'bar',
    data: {
      labels: agencyLabels,
      datasets: [
        {
          label: '납품금액(백만원)',
          data: agencyValues,
          backgroundColor: '#3b82f6',
          hoverBackgroundColor: '#1d4ed8',
          borderRadius: 6,
          barThickness: 22,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      onClick: (evt, elements) => {
        if (elements.length > 0) {
          const idx = elements[0].index;
          const targetAgency = fullAgencyNames[idx];
          if (targetAgency) {
            document.getElementById('filterAgency').value = targetAgency;
            applyFilters();
          }
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: (items) => fullAgencyNames[items[0].dataIndex] || items[0].label,
            label: (ctx) => ` ${formatNumber(ctx.raw)}백만원 (${formatWon(ctx.raw * 1000000)})`,
          },
        },
      },
      scales: {
        y: {
          beginAtZero: true,
          ticks: { callback: (v) => `${v}백만` },
          grid: { color: '#f1f5f9' },
        },
        x: {
          grid: { display: false },
          ticks: { font: { size: 11 } },
        },
      },
    },
  });

  // 2. 공급업체별 수주 비중
  const supMap = {};
  validRows.forEach((r) => {
    supMap[r.supplierName] = (supMap[r.supplierName] || 0) + r.amount;
  });
  const sortedSups = Object.entries(supMap).sort((a, b) => b[1] - a[1]);
  const top5 = sortedSups.slice(0, 5);
  const otherAmt = sortedSups.slice(5).reduce((acc, cur) => acc + cur[1], 0);

  const supLabels = top5.map((s) => s[0]);
  const supValues = top5.map((s) => s[1]);
  if (otherAmt > 0) {
    supLabels.push('기타 업체');
    supValues.push(otherAmt);
  }

  const ctxSupplier = document.getElementById('chartSupplier').getContext('2d');
  if (chartSupplierInstance) chartSupplierInstance.destroy();

  chartSupplierInstance = new Chart(ctxSupplier, {
    type: 'doughnut',
    data: {
      labels: supLabels,
      datasets: [
        {
          data: supValues,
          backgroundColor: ['#6366f1', '#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#94a3b8'],
          borderWidth: 2,
          borderColor: '#ffffff',
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      onClick: (evt, elements) => {
        if (elements.length > 0) {
          const idx = elements[0].index;
          const label = supLabels[idx];
          if (label && label !== '기타 업체') {
            document.getElementById('filterSupplier').value = label;
            applyFilters();
          }
        }
      },
      plugins: {
        legend: {
          position: 'right',
          labels: { boxWidth: 12, font: { size: 11 } },
        },
        tooltip: {
          callbacks: {
            label: (ctx) => ` ${ctx.label}: ${formatWon(ctx.raw)}`,
          },
        },
      },
      cutout: '62%',
    },
  });
}

// 탭 1: 수요기관별 품목 집계 뷰
function renderAgencyCentricView() {
  const container = document.getElementById('agencyCentricContainer');
  if (gFilteredData.length === 0) {
    container.innerHTML = `<div class="text-center py-12 text-slate-400">검색 조건에 해당하는 수요기관이 없습니다.</div>`;
    return;
  }

  const groups = {};
  gFilteredData.forEach((r) => {
    if (!groups[r.agencyName]) {
      groups[r.agencyName] = {
        agencyName: r.agencyName,
        agencyCode: r.agencyCode,
        region: r.region,
        rows: [],
        validAmount: 0,
        validQtyByUnit: {},
        items: new Set(),
        suppliers: new Set(),
      };
    }
    const g = groups[r.agencyName];
    g.rows.push(r);
    g.items.add(r.itemName);
    g.suppliers.add(r.supplierName);
    if (r.isFinal) {
      g.validAmount += r.amount;
      const u = r.unit || '개';
      g.validQtyByUnit[u] = (g.validQtyByUnit[u] || 0) + r.qty;
    }
  });

  const sortedGroups = Object.values(groups).sort((a, b) => b.validAmount - a.validAmount);

  container.innerHTML = sortedGroups
    .map((g) => {
      const qtySummary =
        Object.entries(g.validQtyByUnit)
          .map(([u, q]) => `${formatNumber(q)}${u}`)
          .join(' / ') || '0';

      // 품목별 소계
      const productMap = {};
      g.rows.forEach((r) => {
        const key = `${r.productName}||${r.supplierName}`;
        if (!productMap[key]) {
          productMap[key] = {
            itemName: r.itemName,
            productName: r.productName,
            productId: r.productId,
            supplierName: r.supplierName,
            unit: r.unit,
            qty: 0,
            amount: 0,
            count: 0,
          };
        }
        productMap[key].count += 1;
        if (r.isFinal) {
          productMap[key].qty += r.qty;
          productMap[key].amount += r.amount;
        }
      });

      const subItems = Object.values(productMap).sort((a, b) => b.amount - a.amount);

      return `
      <div class="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-2xs">
        <div class="bg-slate-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200">
          <div class="flex items-center gap-2.5 flex-wrap">
            <span class="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-xs">
              <i class="fa-solid fa-landmark"></i>
            </span>
            <div>
              <div class="text-sm font-bold text-slate-900 flex items-center gap-2">
                ${escapeHtml(g.agencyName)}
                <span class="text-[11px] font-normal text-slate-500">(${escapeHtml(g.agencyCode)})</span>
              </div>
              <div class="text-[11px] text-slate-500">
                소재지: ${escapeHtml(g.region || '-')} · 품명: ${[...g.items].map(escapeHtml).join(', ')} · 공급업체 ${g.suppliers.size}개사
              </div>
            </div>
          </div>
          <div class="flex items-center gap-4 text-right">
            <div>
              <div class="text-[11px] text-slate-400">발주 건수 / 수량</div>
              <div class="text-xs font-bold text-slate-700">${g.rows.length}건 · ${qtySummary}</div>
            </div>
            <div>
              <div class="text-[11px] text-slate-400">유효 납품금액</div>
              <div class="text-sm font-extrabold text-emerald-600">${formatWon(g.validAmount)}</div>
            </div>
          </div>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-xs text-left">
            <thead class="bg-white text-slate-400 border-b border-slate-100">
              <tr>
                <th class="py-2 px-4 font-medium">품명</th>
                <th class="py-2 px-4 font-medium">세부 품목명 (규격/모델)</th>
                <th class="py-2 px-4 font-medium">공급업체</th>
                <th class="py-2 px-4 font-medium text-right">건수</th>
                <th class="py-2 px-4 font-medium text-right">수량</th>
                <th class="py-2 px-4 font-medium text-right">납품금액</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${subItems
          .map(
            (p) => `
                <tr class="hover:bg-blue-50/40">
                  <td class="py-2 px-4 whitespace-nowrap">
                    <span class="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-medium text-[11px]">${escapeHtml(p.itemName)}</span>
                  </td>
                  <td class="py-2 px-4 text-slate-800 font-medium">${escapeHtml(p.productName)} <span class="text-[11px] text-slate-400">(${escapeHtml(p.productId)})</span></td>
                  <td class="py-2 px-4 text-indigo-700 font-medium whitespace-nowrap">${escapeHtml(p.supplierName)}</td>
                  <td class="py-2 px-4 text-right text-slate-600">${p.count}건</td>
                  <td class="py-2 px-4 text-right font-semibold text-slate-800 whitespace-nowrap">${formatNumber(p.qty)} ${escapeHtml(p.unit)}</td>
                  <td class="py-2 px-4 text-right font-bold text-slate-900 whitespace-nowrap">${formatNumber(p.amount)}원</td>
                </tr>`
          )
          .join('')}
            </tbody>
          </table>
        </div>
      </div>`;
    })
    .join('');
}

// 탭 2: 품목별 수요기관 집계 뷰
function renderProductCentricView() {
  const container = document.getElementById('productCentricContainer');
  if (gFilteredData.length === 0) {
    container.innerHTML = `<div class="text-center py-12 text-slate-400">검색 조건에 해당하는 품목이 없습니다.</div>`;
    return;
  }

  const groups = {};
  gFilteredData.forEach((r) => {
    const key = `${r.productId}||${r.productName}`;
    if (!groups[key]) {
      groups[key] = {
        productId: r.productId,
        productName: r.productName,
        itemName: r.itemName,
        supplierName: r.supplierName,
        unit: r.unit,
        unitPrice: r.unitPrice,
        agencies: {},
        validAmount: 0,
        validQty: 0,
        totalCount: 0,
      };
    }
    const g = groups[key];
    g.totalCount += 1;
    if (!g.agencies[r.agencyName]) {
      groups[key].agencies[r.agencyName] = { agencyName: r.agencyName, qty: 0, amount: 0, count: 0, lastDate: r.orderDate };
    }
    const ag = g.agencies[r.agencyName];
    ag.count += 1;
    if (r.orderDate > ag.lastDate) ag.lastDate = r.orderDate;
    if (r.isFinal) {
      g.validAmount += r.amount;
      g.validQty += r.qty;
      ag.qty += r.qty;
      ag.amount += r.amount;
    }
  });

  const sortedProducts = Object.values(groups).sort((a, b) => b.validAmount - a.validAmount);

  container.innerHTML = sortedProducts
    .map((p) => {
      const agencyList = Object.values(p.agencies).sort((a, b) => b.amount - a.amount);
      return `
      <div class="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-2xs">
        <div class="bg-slate-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200">
          <div class="min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-bold text-[11px]">${escapeHtml(p.itemName)}</span>
              <span class="text-[11px] font-mono text-slate-500">식별번호: ${escapeHtml(p.productId)}</span>
              <span class="text-[11px] font-semibold text-indigo-600">${escapeHtml(p.supplierName)}</span>
            </div>
            <div class="text-sm font-bold text-slate-900 mt-1">${escapeHtml(p.productName)}</div>
          </div>
          <div class="flex items-center gap-4 text-right shrink-0">
            <div>
              <div class="text-[11px] text-slate-400">구매 수요기관</div>
              <div class="text-xs font-bold text-purple-700">${agencyList.length}개 기관 (${p.totalCount}건)</div>
            </div>
            <div>
              <div class="text-[11px] text-slate-400">총 수량 / 단가</div>
              <div class="text-xs font-bold text-slate-800">${formatNumber(p.validQty)}${escapeHtml(p.unit)} · ${formatNumber(p.unitPrice)}원</div>
            </div>
            <div>
              <div class="text-[11px] text-slate-400">누적 납품액</div>
              <div class="text-sm font-extrabold text-blue-600">${formatWon(p.validAmount)}</div>
            </div>
          </div>
        </div>
        <div class="p-3 bg-white flex flex-wrap gap-2">
          ${agencyList
          .map(
            (ag) => `
            <div class="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50/70 text-xs flex items-center gap-2.5">
              <span class="font-bold text-slate-800">${escapeHtml(ag.agencyName)}</span>
              <span class="text-slate-500">${formatNumber(ag.qty)}${escapeHtml(p.unit)} (${ag.count}건)</span>
              <span class="font-bold text-emerald-700">${formatWon(ag.amount)}</span>
              <span class="text-[11px] text-slate-400">${formatDate(ag.lastDate)}</span>
            </div>`
          )
          .join('')}
        </div>
      </div>`;
    })
    .join('');
}

// 탭 3: 상세 목록 테이블
function renderDetailTable() {
  const tbody = document.getElementById('detailTableBody');
  if (gFilteredData.length === 0) {
    tbody.innerHTML = `<tr><td colspan="11" class="py-12 text-center text-slate-400">검색 조건에 일치하는 납품요구 내역이 없습니다.</td></tr>`;
    return;
  }

  const sorted = [...gFilteredData].sort((a, b) => {
    const k = gSortState.key;
    let cmp = 0;
    if (typeof a[k] === 'number' && typeof b[k] === 'number') {
      cmp = a[k] - b[k];
    } else {
      cmp = String(a[k] || '').localeCompare(String(b[k] || ''), 'ko');
    }
    return gSortState.dir === 'asc' ? cmp : -cmp;
  });

  tbody.innerHTML = sorted
    .map((row) => {
      const statusBadge = !row.isFinal
        ? `<span class="px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[10px] font-semibold">이전(${escapeHtml(row.changeSeq)}차)</span>`
        : row.isSplitOrChanged
          ? `<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">변경(${escapeHtml(row.changeSeq)}차)</span>`
          : `<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-semibold">최종(Y)</span>`;

      const rowOpacity = row.isFinal ? '' : 'opacity-60 bg-slate-50';

      return `
      <tr class="hover:bg-blue-50/50 transition cursor-pointer ${rowOpacity}" data-row-id="${row._id}">
        <td class="py-2.5 px-3 whitespace-nowrap">${statusBadge}</td>
        <td class="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">${escapeHtml(row.agencyName)}</td>
        <td class="py-2.5 px-3 font-medium text-indigo-700 whitespace-nowrap">${escapeHtml(row.supplierName)}</td>
        <td class="py-2.5 px-3 whitespace-nowrap">
          <span class="px-2 py-0.5 rounded bg-blue-50 text-blue-700 text-[11px] font-medium">${escapeHtml(row.itemName)}</span>
        </td>
        <td class="py-2.5 px-3 text-slate-700 max-w-xs truncate" title="${escapeHtml(row.productName)}">${escapeHtml(row.productName)}</td>
        <td class="py-2.5 px-3 text-right font-mono text-slate-700 whitespace-nowrap">${formatNumber(row.unitPrice)}</td>
        <td class="py-2.5 px-3 text-right font-semibold text-slate-800 whitespace-nowrap">${formatNumber(row.qty)} ${escapeHtml(row.unit)}</td>
        <td class="py-2.5 px-3 text-right font-bold text-slate-900 whitespace-nowrap">${formatNumber(row.amount)}</td>
        <td class="py-2.5 px-3 text-slate-600 whitespace-nowrap">${formatDate(row.orderDate)}</td>
        <td class="py-2.5 px-3 text-slate-500 whitespace-nowrap">${formatDate(row.dueDate)}</td>
        <td class="py-2.5 px-3 text-center whitespace-nowrap">
          <button type="button" class="text-blue-600 hover:text-blue-800 font-semibold text-xs cursor-pointer">보기</button>
        </td>
      </tr>`;
    })
    .join('');

  tbody.querySelectorAll('tr[data-row-id]').forEach((tr) => {
    tr.addEventListener('click', () => {
      const id = Number(tr.getAttribute('data-row-id'));
      const row = gRawData.find((r) => r._id === id);
      if (row) openModal(row);
    });
  });
}

// 상세 모달
function openModal(row) {
  const modal = document.getElementById('rowDetailModal');
  const title = document.getElementById('modalTitle');
  const content = document.getElementById('modalContent');

  title.textContent = `납품요구 상세 [${row.orderNo} · ${row.changeSeq}차 · 순번 ${row.itemSeq}]`;

  content.innerHTML = `
    <div class="bg-slate-50 p-3.5 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
      <div><span class="text-slate-400">발주 수요기관:</span> <strong class="text-slate-900">${escapeHtml(row.agencyName)}</strong> <span class="text-slate-400">(${escapeHtml(row.agencyCode)})</span></div>
      <div><span class="text-slate-400">기관 소재지:</span> <strong class="text-slate-800">${escapeHtml(row.region || '-')}</strong></div>
      <div><span class="text-slate-400">공급업체:</span> <strong class="text-indigo-700">${escapeHtml(row.supplierName)}</strong></div>
      <div><span class="text-slate-400">사업자번호:</span> <span class="text-slate-800">${escapeHtml(row.bizNo || '-')}</span></div>
      <div><span class="text-slate-400">업체 소재지:</span> <span class="text-slate-800">${escapeHtml(row.supplierRegion || '-')}</span></div>
      <div><span class="text-slate-400">기업규모 / 지청:</span> <span class="text-slate-800">${escapeHtml(row.companySize || '-')} · ${escapeHtml(row.branch || '-')}</span></div>
    </div>

    <div class="bg-blue-50/50 p-3.5 rounded-xl border border-blue-100 space-y-1.5">
      <div><span class="text-slate-500">납품요구명:</span> <strong class="text-slate-900">${escapeHtml(row.orderTitle || '-')}</strong></div>
      <div><span class="text-slate-500">품명 / 세부품명:</span> <strong class="text-blue-800">${escapeHtml(row.itemName)}</strong> (${escapeHtml(row.categoryCode)}) / ${escapeHtml(row.detailItemName)}</div>
      <div><span class="text-slate-500">품목명 (규격):</span> <strong class="text-slate-900">${escapeHtml(row.productName)}</strong></div>
      <div><span class="text-slate-500">물품식별번호:</span> <span class="font-mono text-slate-800">${escapeHtml(row.productId)}</span></div>
    </div>

    <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-white p-3.5 rounded-xl border border-slate-200">
      <div><div class="text-slate-400 text-[11px]">계약단가</div><div class="font-bold text-slate-800">${formatNumber(row.contractPrice)}원</div></div>
      <div><div class="text-slate-400 text-[11px]">납품단가</div><div class="font-bold text-slate-800">${formatNumber(row.unitPrice)}원</div></div>
      <div><div class="text-slate-400 text-[11px]">납품수량</div><div class="font-bold text-slate-900">${formatNumber(row.qty)} ${escapeHtml(row.unit)}</div></div>
      <div><div class="text-slate-400 text-[11px]">납품금액</div><div class="font-extrabold text-emerald-600">${formatNumber(row.amount)}원</div></div>
    </div>

    <div class="bg-slate-50 p-3.5 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-2">
      <div><span class="text-slate-400">납품요구일자:</span> <span class="text-slate-800">${formatDate(row.orderDate)}</span></div>
      <div><span class="text-slate-400">납품기한:</span> <span class="text-slate-800">${formatDate(row.dueDate)}</span></div>
      <div><span class="text-slate-400">계약번호 (차수):</span> <span class="font-mono text-slate-800">${escapeHtml(row.contractNo)} (${escapeHtml(row.contractSeq)}차)</span></div>
      <div><span class="text-slate-400">최종납품요구여부:</span> <strong class="${row.isFinal ? 'text-emerald-600' : 'text-amber-600'}">${row.isFinal ? 'Y (최종 유효)' : 'N (변경전)'}</strong></div>
      <div><span class="text-slate-400">증감수량 / 증감금액:</span> <span class="text-slate-800">${formatNumber(row.diffQty)} ${escapeHtml(row.unit)} / ${formatNumber(row.diffAmount)}원</span></div>
      <div><span class="text-slate-400">MAS / 직접구매 / 우수:</span> <span class="text-slate-800">${escapeHtml(row.masYn)} / ${escapeHtml(row.directBuyYn)} / ${escapeHtml(row.excellentYn)}</span></div>
      <div class="sm:col-span-2"><span class="text-slate-400">물품인증유형:</span> <span class="text-slate-800">${escapeHtml(row.certList || '없음')}</span></div>
    </div>
  `;

  modal.classList.remove('hidden');
}

function closeModal() {
  document.getElementById('rowDetailModal').classList.add('hidden');
}

// 검색결과 CSV 다운로드
function exportFilteredDataToCSV() {
  if (gFilteredData.length === 0) {
    alert('다운로드할 검색 결과가 없습니다.');
    return;
  }

  const headers = [
    '납품요구번호',
    '변경차수',
    '최종여부',
    '수요기관코드',
    '수요기관',
    '수요기관소재지',
    '공급업체명',
    '사업자번호',
    '품명',
    '물품식별번호',
    '품목명',
    '단가',
    '단위',
    '납품수량',
    '납품금액',
    '납품요구일자',
    '납품기한',
    '납품요구명',
  ];

  const rows = gFilteredData.map((r) => [
    r.orderNo,
    r.changeSeq,
    r.isFinal ? 'Y' : 'N',
    r.agencyCode,
    r.agencyName,
    r.region,
    r.supplierName,
    r.bizNo,
    r.itemName,
    r.productId,
    r.productName,
    r.unitPrice,
    r.unit,
    r.qty,
    r.amount,
    r.orderDate,
    r.dueDate,
    r.orderTitle,
  ]);

  const csvContent =
    '\uFEFF' +
    [headers, ...rows]
      .map((row) => row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const today = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `품목별_수요기관_검색결과_${today}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

