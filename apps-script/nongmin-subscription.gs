/**
 * 농민신문 1년 무료 구독 신청(선착순) — Apps Script (데이터 저장용 API)
 * 화면은 GitHub Pages(kh-forms/nongmin-subscription/index.html)에 있고,
 * 이 스크립트는 신청 데이터를 받아 시트에 저장하는 역할만 해.
 *
 * 처음 한 번: 메뉴에서 setupSheets 실행 → 시트 탭 자동 생성
 * 코드를 고친 뒤: 배포 > 배포 관리 > 연필 > 새 버전 > 배포 (새 배포를 누르면 주소가 바뀜)
 */

const CONFIG = {
  DEADLINE: '2026-12-27T18:00:00+09:00', // 마감: 12월 27일(일) 오후 6시
  SHEET: '신청목록',
  CAPACITY: 400,                          // 최종 정원
  FIRST_CLOSE: 380,                       // 1차 마감 인원 (이 인원이 되면 자동으로 접수 중지)
  MAX_SUBSCRIBERS: 30,                    // 한 번에 받을 수 있는 최대 인원
  PREFIX: 'NM-'                           // 접수번호 앞자리
};

const HEADERS = [
  '접수번호', '묶음번호', '접수일시', '구독자명', '전화번호', '우편번호',
  '도로명주소', '상세주소', '권유자', '권유자 부서', '권유자 연락처',
  '개인정보동의', '상태', '메모'
];

/* ---------- 상태 확인 (페이지가 열릴 때 마감 여부 확인용) ---------- */
function doGet() {
  return json_({
    ok: true, open: isOpen_(), deadline: CONFIG.DEADLINE, capacity: CONFIG.CAPACITY,
    stage: stage_(), remaining: Math.max(0, limit_() - countValid_())
  });
}

/* ---------- 신청 접수 ---------- */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);

    if (!isOpen_()) return fail_('신청이 마감되었습니다. (12월 27일 오후 6시 마감)');

    const data = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const rec = data.recommender || {};
    const subs = Array.isArray(data.subscribers) ? data.subscribers : [];

    // 권유자·동의 확인
    const recName = clean_(rec.name);
    const recDept = clean_(rec.dept);
    const recPhone = formatPhone_(rec.phone);
    if (!recName) return fail_('권유자 성명을 입력해 주세요.');
    if (!recDept) return fail_('권유자 부서를 입력해 주세요.');
    if (data.agree !== true) return fail_('개인정보 수집·이용에 동의해 주세요.');
    if (data.isNew !== true) return fail_('유료 구독 안내 확인란에 체크해 주세요.');
    if (subs.length === 0) return fail_('구독자를 1명 이상 입력해 주세요.');
    if (subs.length > CONFIG.MAX_SUBSCRIBERS) {
      return fail_('한 번에 ' + CONFIG.MAX_SUBSCRIBERS + '명까지 신청할 수 있습니다.');
    }

    // 구독자 항목 확인 + 같은 신청 안의 중복 전화번호 확인
    const cleaned = [];
    const seen = {};
    for (let i = 0; i < subs.length; i++) {
      const s = subs[i] || {};
      const n = i + 1;
      const name = clean_(s.name);
      const digits = String(s.phone || '').replace(/\D/g, '');
      const zip = String(s.zip || '').replace(/\D/g, '');
      const road = clean_(s.road);
      const detail = clean_(s.detail);

      if (!name) return fail_(n + '번 구독자의 성명을 입력해 주세요.');
      if (digits.length < 9 || digits.length > 11) return fail_(n + '번 구독자의 휴대폰 번호를 확인해 주세요.');
      if (zip.length !== 5 || !road) return fail_(n + '번 구독자의 주소를 [주소 검색]으로 입력해 주세요.');
      if (seen[digits]) return fail_(n + '번 구독자의 휴대폰 번호가 ' + seen[digits] + '번과 같습니다.');
      seen[digits] = n;

      cleaned.push({ name: name, digits: digits, phone: formatPhone_(digits), zip: zip, road: road, detail: detail });
    }

    const sheet = getSheet_();

    // 이미 접수된 전화번호와 중복 확인 (상태가 '제외'인 건은 빼고)
    const last = sheet.getLastRow();
    if (last > 1) {
      const rows = sheet.getRange(2, 1, last - 1, HEADERS.length).getValues();
      const existing = {};
      rows.forEach(function (r) {
        if (String(r[12]) === '제외') return;
        const d = String(r[4]).replace(/\D/g, '');
        if (d) existing[d] = r[3];
      });
      const dups = cleaned.filter(function (c) { return existing[c.digits]; });
      if (dups.length) {
        return fail_('이미 접수된 휴대폰 번호가 있습니다: ' +
          dups.map(function (d) { return d.name + '(' + d.phone + ')'; }).join(', ') +
          '\n해당 구독자를 빼고 다시 신청해 주세요.');
      }
    }

    // 선착순 확인: 1차 마감(380명) → 추가 접수를 열면 최종 정원(400명)까지
    const count = countValid_();
    if (count >= limit_()) {
      return json_({ ok: false, full: true, stage: stage_(), message: '선착순 접수가 마감되었습니다.' });
    }
    // 여러 명을 한 번에 신청하면 1차 마감 인원은 조금 넘을 수 있지만, 최종 정원은 넘지 않음
    const left = CONFIG.CAPACITY - count;
    if (cleaned.length > left) {
      return fail_('지금은 ' + left + '명까지만 신청할 수 있습니다. 구독자 수를 줄여서 다시 신청해 주세요.');
    }

    // 접수번호 발급
    const props = PropertiesService.getScriptProperties();
    let seq = Number(props.getProperty('seq') || 0);
    const now = new Date();
    const stamp = Utilities.formatDate(now, 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss');
    const batchNo = 'G-' + Utilities.formatDate(now, 'Asia/Seoul', 'MMdd-HHmmss');

    const receipts = [];
    const out = cleaned.map(function (c) {
      seq += 1;
      const no = CONFIG.PREFIX + ('0000' + seq).slice(-4);
      receipts.push({ no: no, name: c.name });
      return [
        no, batchNo, stamp, txt_(c.name), txt_(c.phone), txt_(c.zip),
        txt_(c.road), txt_(c.detail), txt_(recName), txt_(recDept), txt_(recPhone),
        '동의', '접수', ''
      ];
    });

    sheet.getRange(sheet.getLastRow() + 1, 1, out.length, HEADERS.length).setValues(out);
    props.setProperty('seq', String(seq));

    return json_({ ok: true, batch: batchNo, receipts: receipts });
  } catch (err) {
    return fail_('처리 중 오류가 났습니다. 잠시 후 다시 시도해 주세요. (' + err.message + ')');
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

/* ---------- 시트 초기 설정 (처음 한 번 실행) ---------- */
function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  // ① 신청목록
  const sh = getSheet_();
  sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS])
    .setFontWeight('bold').setBackground('#e8f0e3');
  sh.setFrozenRows(1);
  [90, 110, 140, 80, 120, 70, 300, 160, 80, 110, 120, 80, 70, 160]
    .forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
  const statusRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['접수', '확인', '중복', '제외'], true).build();
  sh.getRange('M2:M2000').setDataValidation(statusRule);

  // ② 권유자별 집계
  const sum = ss.getSheetByName('권유자별집계') || ss.insertSheet('권유자별집계');
  sum.clear();
  sum.getRange('A1').setFormula(
    "=QUERY(신청목록!A:N, \"select J, I, count(A) where A is not null and M <> '제외' and M <> '중복' " +
    "group by J, I order by count(A) desc label J '권유자 부서', I '권유자', count(A) '신청 건수'\", 1)"
  );
  sum.setFrozenRows(1);

  // ③ 농민신문 전달용 (중복·제외 건은 자동으로 빠짐)
  const out = ss.getSheetByName('농민신문전달용') || ss.insertSheet('농민신문전달용');
  out.clear();
  out.getRange('A1').setFormula(
    "=QUERY(신청목록!A:N, \"select D, E, F, G, H, A where A is not null and M <> '제외' and M <> '중복' " +
    "label D '구독자명', E '전화번호', F '우편번호', G '도로명주소', H '상세주소', A '접수번호'\", 1)"
  );
  out.setFrozenRows(1);

  SpreadsheetApp.getUi().alert('시트 준비가 끝났어요. 이제 웹 앱으로 배포하면 됩니다.');
}

/* ---------- 메뉴 ---------- */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('농민신문 신청')
    .addItem('접수 현황 보기', 'showStatus')
    .addItem('추가 접수 열기 (400명까지)', 'openExtra')
    .addItem('추가 접수 닫기 (380명 기준)', 'closeExtra')
    .addSeparator()
    .addItem('시트 초기 설정', 'setupSheets')
    .addToUi();
}

/* ---------- 1차 마감 / 추가 접수 ---------- */
function openExtra() {
  PropertiesService.getScriptProperties().setProperty('extraOpen', 'Y');
  showStatus();
}

function closeExtra() {
  PropertiesService.getScriptProperties().deleteProperty('extraOpen');
  showStatus();
}

function showStatus() {
  const count = countValid_();
  let state = '접수 중';
  if (!isOpen_()) state = '기한 마감';
  else if (count >= CONFIG.CAPACITY) state = '최종 마감';
  else if (count >= limit_()) state = '1차 마감';
  SpreadsheetApp.getUi().alert(
    '상태: ' + state +
    '\n신청 인원: ' + count + '명 (제외·중복 빼고)' +
    '\n지금 마감 기준: ' + limit_() + '명' +
    '\n최종 정원: ' + CONFIG.CAPACITY + '명');
}

// 1: 1차 접수(380명까지), 2: 추가 접수(400명까지)
function stage_() {
  return PropertiesService.getScriptProperties().getProperty('extraOpen') === 'Y' ? 2 : 1;
}

function limit_() {
  return stage_() === 2 ? CONFIG.CAPACITY : CONFIG.FIRST_CLOSE;
}

/* ---------- 도우미 ---------- */
function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(CONFIG.SHEET) || ss.insertSheet(CONFIG.SHEET, 0);
}

// 유효 신청 수 (상태가 '제외'·'중복'인 건은 빼고 셈)
function countValid_() {
  const sh = getSheet_();
  const last = sh.getLastRow();
  if (last < 2) return 0;
  return sh.getRange(2, 1, last - 1, 13).getValues()
    .filter(function (r) { return r[0] && r[12] !== '제외' && r[12] !== '중복'; }).length;
}

function isOpen_() {
  return new Date() < new Date(CONFIG.DEADLINE);
}

function clean_(v) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, 200);
}

// 앞에 '를 붙여 텍스트로 저장 (0으로 시작하는 번호 보존, 수식 입력 방지)
function txt_(v) {
  return v ? "'" + v : '';
}

function formatPhone_(v) {
  const d = String(v || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.indexOf('02') === 0) {
    if (d.length === 9) return d.replace(/(\d{2})(\d{3})(\d{4})/, '$1-$2-$3');
    if (d.length === 10) return d.replace(/(\d{2})(\d{4})(\d{4})/, '$1-$2-$3');
  }
  if (d.length === 10) return d.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3');
  if (d.length === 11) return d.replace(/(\d{3})(\d{4})(\d{4})/, '$1-$2-$3');
  return d;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function fail_(msg) {
  return json_({ ok: false, message: msg });
}
