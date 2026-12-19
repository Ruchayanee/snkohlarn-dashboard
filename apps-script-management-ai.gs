const SPREADSHEET_ID = '1m8OQ3gfmJlRvRG1ikXJmz0KFsqH79HmUK3__SmMLKdA';
const FINANCE_SHEET = 'การตอบแบบฟอร์ม 4';
const DEFAULT_MODEL = 'gemini-2.5-flash-lite';
const DASHBOARD_ORIGIN = 'https://ruchayanee.github.io';
const ROOM_COUNT = 10; // ต้องตรงกับ dashboard.html (อัตราเข้าพัก = ห้อง-คืน / (วันในเดือน × 10))

function doGet(e) {
  if (e && e.parameter && e.parameter.bridge === '1') {
    return HtmlService.createHtmlOutput(bridgeHtml_())
      .setTitle('SN Koh Larn Management AI Bridge')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }
  return json_({ status: 'ok', service: 'SN Koh Larn Management AI' });
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    return json_(dispatchRequest_(body));
  } catch (error) {
    return json_({ status: 'error', message: error.message });
  }
}

function handleBridgeRequest(payload) {
  return dispatchRequest_(payload || {});
}

function dispatchRequest_(body) {
  if (body.action === 'askManagementAI') return askManagementAI_(body);
  if (body.action === 'checkExpenseConnection') return checkExpenseConnection_(body);
  if (body.action === 'addExpense') return addExpense_(body);
  return { status: 'error', message: 'Unknown action' };
}

function askManagementAI(body) {
  return askManagementAI_(body || {});
}

function checkExpenseConnection_(body) {
  const props = PropertiesService.getScriptProperties();
  const adminPin = props.getProperty('ADMIN_PIN');
  if (!adminPin) return { status: 'setup_required', message: 'กรุณาตั้งค่า ADMIN_PIN ใน Script Properties' };
  if (String(body.pin || '') !== adminPin) return { status: 'unauthorized', message: 'PIN ไม่ถูกต้อง' };

  const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(FINANCE_SHEET);
  if (!sheet) return { status: 'error', message: 'ไม่พบชีท ' + FINANCE_SHEET };

  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
  const required = ['วันที่เข้าพัก', 'ราคาขายจริง', 'หมายเหตุ'];
  const missing = required.filter(function(header) { return headers.indexOf(header) === -1; });
  if (missing.length) return { status: 'error', message: 'ชีทขาดคอลัมน์: ' + missing.join(', ') };

  return {
    status: 'success',
    message: 'เชื่อมต่อ Google Sheet สำเร็จ',
    sheetName: FINANCE_SHEET,
    headerCount: headers.length
  };
}

function addExpense_(body) {
  const props = PropertiesService.getScriptProperties();
  const adminPin = props.getProperty('ADMIN_PIN');
  if (!adminPin) return { status: 'setup_required', message: 'กรุณาตั้งค่า ADMIN_PIN ใน Script Properties' };
  if (String(body.pin || '') !== adminPin) return { status: 'unauthorized', message: 'PIN ไม่ถูกต้อง' };

  const data = body.data || {};
  const dateText = formatSheetDate_(data.date || data.sheetDate);
  const note = String(data.note || '').trim();
  if (!dateText) return { status: 'error', message: 'กรุณาระบุวันที่' };
  if (!note) return { status: 'error', message: 'กรุณาระบุหมายเหตุค่าใช้จ่าย' };

  const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(FINANCE_SHEET);
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
  const dateIndex = headers.indexOf('วันที่เข้าพัก');
  const noteIndex = headers.indexOf('หมายเหตุ');
  if (dateIndex === -1 || noteIndex === -1) {
    return { status: 'error', message: 'ชีทขาดคอลัมน์วันที่เข้าพักหรือหมายเหตุ' };
  }

  const rows = sheet.getDataRange().getDisplayValues();
  const duplicate = rows.slice(1).some(function(row) {
    return String(row[dateIndex] || '').trim() === dateText && String(row[noteIndex] || '').trim() === note;
  });
  if (duplicate) {
    return { status: 'duplicate', message: 'พบรายการวันที่และหมายเหตุนี้อยู่แล้ว จึงไม่บันทึกซ้ำ' };
  }

  const row = headers.map(function(header) {
    if (header === 'วันที่เข้าพัก') return dateText;
    if (header === 'ราคาขายจริง') return 0;
    if (header === 'หมายเหตุ') return note;
    return '';
  });
  sheet.appendRow(row);

  return {
    status: 'success',
    message: 'บันทึกค่าใช้จ่ายแล้ว',
    date: dateText,
    note: note
  };
}

function askManagementAI_(body) {
  const props = PropertiesService.getScriptProperties();
  const apiKey = props.getProperty('GEMINI_API_KEY');
  const adminPin = props.getProperty('ADMIN_PIN');
  if (!apiKey || !adminPin) return { status: 'setup_required', message: 'กรุณาตั้งค่า GEMINI_API_KEY และ ADMIN_PIN ใน Script Properties' };
  if (String(body.pin || '') !== adminPin) return { status: 'unauthorized', message: 'PIN ไม่ถูกต้อง' };
  const question = String(body.question || '').trim().slice(0, 1000);
  if (!question) return { status: 'error', message: 'กรุณาพิมพ์คำถาม' };

  const context = buildBusinessContext_();
  const prompt = [
    'คุณคือผู้ช่วยบริหารของรีสอร์ต SN Koh Larn ตอบภาษาไทย กระชับ และใช้ตัวเลขจากข้อมูลที่ได้รับเท่านั้น',
    'ห้ามแต่งข้อมูล ห้ามเปิดเผยข้อมูลส่วนตัวลูกค้า หากข้อมูลไม่พอให้บอกตรงๆ',
    'เมื่อวิเคราะห์ค่าไฟที่บิลยังไม่มา ให้ใช้ electricityEstimate และระบุว่าเป็นประมาณการจากค่าไฟต่อคืนห้องพักของเดือนก่อน ไม่ใช่ยอดบิลจริง',
    'เมื่อวิเคราะห์ค่าใช้จ่าย ให้แยกดู electricity, labor, tips, otherExpenses และ totalExpenses ก่อนสรุปภาพรวม',
    'กำไรจริงของรีสอร์ตคือ profitAfterAllExpenses (หักค่าใช้จ่ายทุกหมวด รวม otherExpenses) ส่วน shareBase คือฐานคำนวณส่วนแบ่ง 30/70 ตามสูตรเดิม (รายได้ − ค่าไฟ − คนงาน − ทิป) ห้ามเรียก shareBase ว่ากำไร',
    'จำนวนห้อง-คืนและอัตราเข้าพักให้ใช้ roomNights และ occupancyRatePercent (นับแบบเดียวกับ Dashboard: ห้องเดียวกันวันเดียวกันนับครั้งเดียว ห้องทั้งหมด roomCount ห้อง)',
    'วันหยุดให้ดู holidayPlanning: ถ้าเดือนไหน status เป็น no_calendar_data แปลว่าระบบยังไม่มีข้อมูลวันหยุดของเดือนนั้น ห้ามสรุปว่าไม่มีวันหยุด ; วันหยุดที่ confirmed เป็น false ให้บอกว่ารอยืนยันจากประกาศทางการ',
    'เมื่อวิเคราะห์แนวโน้มเดือนนี้เทียบเดือนก่อน ให้ใช้ latestMonthComparison เป็นหลัก',
    'คำแนะนำราคาต้องระบุว่าเป็นข้อเสนอเพื่อให้ผู้บริหารอนุมัติ ไม่ใช่การเปลี่ยนราคาอัตโนมัติ',
    'วันนี้: ' + Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd'),
    'ข้อมูลสรุปธุรกิจ JSON: ' + JSON.stringify(context),
    'คำถามผู้บริหาร: ' + question
  ].join('\n\n');

  const model = props.getProperty('GEMINI_MODEL') || DEFAULT_MODEL;
  const response = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(apiKey), {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: 900 }
    }),
    muteHttpExceptions: true
  });
  const code = response.getResponseCode();
  const data = JSON.parse(response.getContentText() || '{}');
  if (code < 200 || code >= 300) throw new Error((data.error && data.error.message) || 'Gemini API error ' + code);
  return { status: 'success', answer: extractGeminiText_(data), updatedAt: context.updatedAt };
}

function buildBusinessContext_() {
  const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(FINANCE_SHEET);
  const values = sheet.getDataRange().getDisplayValues();
  const headers = values.shift();
  const idx = {};
  headers.forEach(function(name, index) { idx[name] = index; });
  const now = new Date();
  const from = new Date(now.getTime() - 365 * 86400000);
  const monthly = {};
  const recentRooms = {};

  values.forEach(function(row) {
    const date = parseDate_(row[idx['วันที่เข้าพัก']]);
    if (!date || date < from) return;
    const key = Utilities.formatDate(date, 'Asia/Bangkok', 'yyyy-MM');
    const item = monthly[key] || (monthly[key] = {
      income: 0, electricity: 0, labor: 0, tips: 0, laborAndTips: 0, otherExpenses: 0, roomNights: 0, occupiedDates: {}, roomDays: {}
    });
    const note = row[idx['หมายเหตุ']];
    const labor = extractAmount_(note, ['คนงาน']);
    const tips = extractAmount_(note, ['ทิป']);
    item.income += number_(row[idx['ราคาขายจริง']]);
    item.electricity += extractAmount_(note, ['ค่าไฟ']);
    item.labor += labor;
    item.tips += tips;
    item.laborAndTips += labor + tips;
    item.otherExpenses += extractAmount_(note, ['ค่าน้ำ', 'ซักผ้า', 'ซ่อมบำรุง', 'ของใช้']);
    // นับห้อง-คืนแบบเดียวกับ dashboard.html (roomNumbers + countRoomNights): ห้องเดียวกันวันเดียวกันนับครั้งเดียว
    // (แถวค่าใช้จ่ายที่ไม่มีเลขห้อง หรือแถวซ้ำของห้องเดิม จะไม่ถูกนับเป็นห้องพัก)
    // ช่องเดียวมีหลายห้องได้ (เช่น "1, 2") → นับทุกเลขห้อง 1–ROOM_COUNT
    const day = Utilities.formatDate(date, 'Asia/Bangkok', 'yyyy-MM-dd');
    roomNumbers_(row[idx['เลขห้อง']]).forEach(function(room) {
      if (item.roomDays[day + '|' + room]) return;
      item.roomDays[day + '|' + room] = true;
      item.roomNights++;
      item.occupiedDates[day] = true;
      recentRooms[room] = (recentRooms[room] || 0) + 1;
    });
  });

  Object.keys(monthly).forEach(function(key) {
    const item = monthly[key];
    const parts = key.split('-');
    const daysInMonth = new Date(Number(parts[0]), Number(parts[1]), 0).getDate();
    item.totalExpenses = item.electricity + item.laborAndTips + item.otherExpenses;
    item.profitAfterAllExpenses = round2_(item.income - item.totalExpenses);
    // ฐานส่วนแบ่ง 30/70 ตามสูตรเดิมของ Dashboard (ไม่หัก otherExpenses) — ไม่ใช่กำไรจริง
    item.shareBase = round2_(item.income - item.electricity - item.laborAndTips);
    item.share30Percent = round2_(item.shareBase * 0.3);
    item.share70Percent = round2_(item.shareBase * 0.7);
    item.occupancyRatePercent = round2_(daysInMonth ? item.roomNights / (daysInMonth * ROOM_COUNT) * 100 : 0);
    item.occupiedDayCount = Object.keys(item.occupiedDates).length;
    delete item.occupiedDates;
    delete item.roomDays;
  });
  return {
    updatedAt: Utilities.formatDate(now, 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss'),
    roomCount: ROOM_COUNT,
    roomBaseRates: { Standard: 1900, Family: 2900, DeluxeTwinBed: 2900, Jacuzzi: 3500 },
    monthly: monthly,
    latestMonthComparison: buildLatestMonthComparison_(monthly, now),
    electricityEstimate: buildElectricityEstimate_(monthly, now),
    roomNightPopularityLast365Days: recentRooms,
    holidayPlanning: holidayPlanning_(now, readHolidays_()),
    note: 'ข้อมูลนี้ไม่มีชื่อ เบอร์โทร LINE หรือข้อมูลส่วนตัวลูกค้า'
  };
}

function buildLatestMonthComparison_(monthly, now) {
  const currentMonth = Utilities.formatDate(now, 'Asia/Bangkok', 'yyyy-MM');
  const previousDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const previousMonth = Utilities.formatDate(previousDate, 'Asia/Bangkok', 'yyyy-MM');
  const current = monthly[currentMonth] || {};
  const previous = monthly[previousMonth] || {};
  return {
    currentMonth: currentMonth,
    previousMonth: previousMonth,
    income: compareMetric_(current.income, previous.income, 'up'),
    electricity: compareMetric_(current.electricity, previous.electricity, 'down'),
    laborAndTips: compareMetric_(current.laborAndTips, previous.laborAndTips, 'down'),
    otherExpenses: compareMetric_(current.otherExpenses, previous.otherExpenses, 'down'),
    totalExpenses: compareMetric_(current.totalExpenses, previous.totalExpenses, 'down'),
    profitAfterAllExpenses: compareMetric_(current.profitAfterAllExpenses, previous.profitAfterAllExpenses, 'up'),
    roomNights: compareMetric_(current.roomNights, previous.roomNights, 'up')
  };
}

function compareMetric_(currentValue, previousValue, goodWhen) {
  const current = Number(currentValue || 0);
  const previous = Number(previousValue || 0);
  const change = current - previous;
  const percentChange = previous ? (change / previous) * 100 : null;
  let status = 'no_previous_data';
  if (previous || current) {
    if (!previous) status = 'new_data';
    else if (change === 0) status = 'flat';
    else status = (goodWhen === 'up' ? change > 0 : change < 0) ? 'better' : 'watch';
  }
  return {
    current: current,
    previous: previous,
    change: Math.round(change * 100) / 100,
    percentChange: percentChange === null ? null : Math.round(percentChange * 100) / 100,
    status: status
  };
}

function buildElectricityEstimate_(monthly, now) {
  const currentMonth = Utilities.formatDate(now, 'Asia/Bangkok', 'yyyy-MM');
  const previousDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const previousMonth = Utilities.formatDate(previousDate, 'Asia/Bangkok', 'yyyy-MM');
  const current = monthly[currentMonth] || { roomNights: 0, electricity: 0 };
  const previous = monthly[previousMonth] || { roomNights: 0, electricity: 0 };
  const canEstimate = previous.electricity > 0 && previous.roomNights > 0;
  const electricityPerRoomNight = canEstimate ? previous.electricity / previous.roomNights : 0;
  return {
    status: canEstimate ? 'estimated' : 'insufficient_data',
    currentMonth: currentMonth,
    previousMonth: previousMonth,
    previousMonthElectricityBill: previous.electricity,
    previousMonthRoomNights: previous.roomNights,
    currentMonthLatestBookedRoomNights: current.roomNights,
    electricityPerRoomNightFromPreviousMonth: Math.round(electricityPerRoomNight * 100) / 100,
    estimatedCurrentMonthElectricity: Math.round(electricityPerRoomNight * current.roomNights * 100) / 100,
    actualCurrentMonthElectricityRecorded: current.electricity,
    formula: 'previousMonthElectricityBill / previousMonthRoomNights * currentMonthLatestBookedRoomNights',
    note: canEstimate
      ? 'เป็นประมาณการจากคืนห้องพักที่ถูกจองล่าสุด ไม่ใช่ยอดบิลค่าไฟจริง'
      : 'ยังประมาณการไม่ได้ ต้องมีบิลค่าไฟและจำนวนคืนห้องพักของเดือนก่อน'
  };
}

// ปฏิทินวันหยุด (วันที่หยุดจริง รวมวันหยุดชดเชย) — confirmed:false = ยังรอประกาศ/แหล่งข้อมูลไม่ตรงกัน
// ปี 2570 (2027): ตามปฏิทินที่สื่อเผยแพร่ (infoquest / sanook อ้าง ธปท. ประกาศ 27 ส.ค. 2569) — ตรวจกับประกาศทางการอีกครั้ง
// ปีถัดไป: เพิ่มแถวในแท็บ "วันหยุด" ของสเปรดชีต (ดู readHolidays_) ไม่ต้องแก้โค้ด
const HOLIDAY_CALENDAR_UNTIL_ = '2027-12-31';
const THAI_HOLIDAYS_ = {
  '2026-06-03': ['วันเฉลิมพระชนมพรรษาสมเด็จพระนางเจ้าฯ พระบรมราชินี', true],
  '2026-07-28': ['วันเฉลิมพระชนมพรรษาพระบาทสมเด็จพระเจ้าอยู่หัว', true],
  '2026-07-29': ['วันอาสาฬหบูชา', true],
  '2026-07-30': ['วันเข้าพรรษา', true],
  '2026-08-12': ['วันแม่แห่งชาติ', true],
  '2026-10-13': ['วันนวมินทรมหาราช', true],
  '2026-10-23': ['วันปิยมหาราช', true],
  '2026-12-05': ['วันพ่อแห่งชาติ', true],
  '2026-12-10': ['วันรัฐธรรมนูญ', true],
  '2026-12-31': ['วันสิ้นปี', true],
  '2027-01-01': ['วันขึ้นปีใหม่', true],
  '2027-02-21': ['วันมาฆบูชา (วันอาทิตย์)', true],
  '2027-02-22': ['วันหยุดชดเชยวันมาฆบูชา', true],
  '2027-04-06': ['วันจักรี', true],
  '2027-04-13': ['วันสงกรานต์', true],
  '2027-04-14': ['วันสงกรานต์', true],
  '2027-04-15': ['วันสงกรานต์', true],
  '2027-05-01': ['วันแรงงานแห่งชาติ (วันเสาร์; ธนาคาร/เอกชน)', true],
  '2027-05-03': ['วันหยุดชดเชยวันแรงงานแห่งชาติ (ธนาคาร/เอกชน)', true],
  '2027-05-04': ['วันฉัตรมงคล', true],
  '2027-05-20': ['วันวิสาขบูชา', true],
  '2027-06-03': ['วันเฉลิมพระชนมพรรษาสมเด็จพระนางเจ้าฯ พระบรมราชินี', true],
  '2027-07-18': ['วันอาสาฬหบูชา (วันอาทิตย์)', true],
  '2027-07-19': ['วันเข้าพรรษา / วันหยุดชดเชยวันอาสาฬหบูชา', true],
  '2027-07-28': ['วันเฉลิมพระชนมพรรษาพระบาทสมเด็จพระเจ้าอยู่หัว', true],
  '2027-08-12': ['วันแม่แห่งชาติ', true],
  '2027-10-13': ['วันนวมินทรมหาราช', true],
  '2027-10-23': ['วันปิยมหาราช (วันเสาร์)', true],
  '2027-10-25': ['วันหยุดชดเชยวันปิยมหาราช (แหล่งข้อมูลไม่ตรงกันว่าหยุดทุกหน่วยงานหรือเฉพาะธนาคาร)', false],
  '2027-12-05': ['วันพ่อแห่งชาติ (วันอาทิตย์)', true],
  '2027-12-06': ['วันหยุดชดเชยวันพ่อแห่งชาติ', true],
  '2027-12-10': ['วันรัฐธรรมนูญ', true],
  '2027-12-31': ['วันสิ้นปี', true]
};
const HOLIDAY_PENDING_ = { '2027-05': 'วันพืชมงคล ปี 2570 ยังรอประกาศวันที่ (หยุดเฉพาะราชการ)' };

// แท็บ "วันหยุด" ในสเปรดชีตบัญชี: วันที่ (yyyy-mm-dd) | ชื่อวันหยุด | ยืนยันแล้ว (TRUE/FALSE)
// ปีใหม่: เพิ่มแถวในแท็บนี้ ไม่ต้องแก้โค้ด — ปฏิทินครอบคลุมถึง 31 ธ.ค. ของปีล่าสุดที่มีในแท็บ
// ไม่มีแท็บ/อ่านไม่ได้ → ใช้รายการในโค้ด (THAI_HOLIDAYS_) ; สร้างแท็บพร้อมข้อมูลตั้งต้น: setupHolidaySheet()
const HOLIDAY_SHEET_ = 'วันหยุด';

function readHolidays_() {
  const list = {};
  Object.keys(THAI_HOLIDAYS_).forEach(function(date) { list[date] = THAI_HOLIDAYS_[date]; });
  let until = HOLIDAY_CALENDAR_UNTIL_;
  try {
    const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(HOLIDAY_SHEET_);
    if (sheet && sheet.getLastRow() >= 2) {
      sheet.getRange(2, 1, sheet.getLastRow() - 1, 3).getDisplayValues().forEach(function(r) {
        const date = holidayDateKey_(r[0]);
        const name = String(r[1] || '').trim();
        if (!date || !name) return;
        list[date] = [name, !/^(false|no|ไม่|n)$/i.test(String(r[2] || '').trim())];
        const yearEnd = date.slice(0, 4) + '-12-31';
        if (yearEnd > until) until = yearEnd;
      });
    }
  } catch (error) {}
  return { list: list, until: until };
}

function holidayDateKey_(value) {
  const text = String(value || '').trim();
  let m = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  m = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    const year = Number(m[3]) > 2400 ? Number(m[3]) - 543 : Number(m[3]);
    return year + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  }
  return '';
}

// รันครั้งเดียวจากหน้าแก้ไขสคริปต์: สร้างแท็บ "วันหยุด" และใส่วันหยุดตั้งต้น (ไม่ทับแถวที่มีอยู่แล้ว)
function setupHolidaySheet() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheet = ss.getSheetByName(HOLIDAY_SHEET_) || ss.insertSheet(HOLIDAY_SHEET_);
  if (sheet.getLastRow() === 0) sheet.appendRow(['วันที่ (ปปปป-ดด-วว ค.ศ.)', 'ชื่อวันหยุด', 'ยืนยันแล้ว (TRUE/FALSE)']);
  const have = {};
  if (sheet.getLastRow() >= 2) sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getDisplayValues().forEach(function(r) { const k = holidayDateKey_(r[0]); if (k) have[k] = true; });
  const rows = Object.keys(THAI_HOLIDAYS_).sort().filter(function(d) { return !have[d]; })
    .map(function(d) { return ["'" + d, THAI_HOLIDAYS_[d][0], THAI_HOLIDAYS_[d][1] ? 'TRUE' : 'FALSE']; });
  if (rows.length) sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, 3).setValues(rows);
  sheet.setFrozenRows(1);
  Logger.log('แท็บ "' + HOLIDAY_SHEET_ + '": เพิ่ม ' + rows.length + ' แถว (รวม ' + (sheet.getLastRow() - 1) + ' แถว)');
}

// วันหยุดของเดือนนี้และอีก 2 เดือนข้างหน้า ; เดือนที่เลยปฏิทิน → no_calendar_data (ไม่ใช่ "ไม่มีวันหยุด")
function holidayPlanning_(now, calendar) {
  const cal = calendar || { list: THAI_HOLIDAYS_, until: HOLIDAY_CALENDAR_UNTIL_ };
  const months = [];
  for (let i = 0; i < 3; i++) {
    const target = new Date(now.getFullYear(), now.getMonth() + i, 1);
    const month = Utilities.formatDate(target, 'Asia/Bangkok', 'yyyy-MM');
    const covered = month + '-01' <= cal.until;
    const holidays = [];
    Object.keys(cal.list).sort().forEach(function(date) {
      if (date.indexOf(month + '-') !== 0) return;
      const d = new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
      holidays.push({ date: date, weekday: ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'][d.getDay()], name: cal.list[date][0], confirmed: cal.list[date][1] });
    });
    months.push({
      month: month,
      status: covered ? 'ok' : 'no_calendar_data',
      holidays: holidays,
      pending: HOLIDAY_PENDING_[month] || ''
    });
  }
  return { calendarCoversUntil: cal.until, source: 'แท็บ "' + HOLIDAY_SHEET_ + '" + รายการตั้งต้นในโค้ด', months: months };
}

// เลขห้องทุกตัวในช่อง (เช่น "1, 2" → [1, 2]) เฉพาะ 1–ROOM_COUNT ไม่ซ้ำ — ต้องตรงกับ roomNumbers() ใน dashboard.html
function roomNumbers_(value) {
  const out = [];
  (String(value == null ? '' : value).match(/\d+/g) || []).forEach(function(n) {
    const room = Number(n);
    if (room >= 1 && room <= ROOM_COUNT && out.indexOf(room) < 0) out.push(room);
  });
  return out;
}

function round2_(value) {
  return Math.round(Number(value || 0) * 100) / 100;
}

function parseDate_(value) {
  const text = String(value || '').trim();
  if (!text) return null;
  const parts = text.split('/');
  if (parts.length === 3) {
    const year = Number(parts[2]) > 2400 ? Number(parts[2]) - 543 : Number(parts[2]);
    return new Date(year, Number(parts[1]) - 1, Number(parts[0]));
  }
  const date = new Date(text);
  return isNaN(date.getTime()) ? null : date;
}

function number_(value) {
  return Number(String(value || '').replace(/,/g, '')) || 0;
}

function formatSheetDate_(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return Number(iso[3]) + '/' + Number(iso[2]) + '/' + iso[1];
  return text;
}

function extractAmount_(text, words) {
  const value = String(text || '');
  return words.reduce(function(total, word) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped + '\\s*[:=]?\\s*(\\d[\\d,.]*)', 'g');
    let match;
    while ((match = regex.exec(value)) !== null) {
      total += number_(match[1]);
    }
    return total;
  }, 0);
}

function extractGeminiText_(data) {
  const parts = [];
  (data.candidates || []).forEach(function(candidate) {
    ((candidate.content && candidate.content.parts) || []).forEach(function(part) {
      if (part.text) parts.push(part.text);
    });
  });
  return parts.join('\n').trim() || 'AI ไม่ได้ส่งคำตอบกลับมา';
}

function bridgeHtml_() {
  return '<!DOCTYPE html><html><body><script>' +
    'var allowedOrigin=' + JSON.stringify(DASHBOARD_ORIGIN) + ';' +
    'function send(type,requestId,data){window.top.postMessage({type:type,requestId:requestId,data:data},allowedOrigin);}' +
    'window.addEventListener("message",function(event){' +
      'if(event.origin!==allowedOrigin)return;' +
      'var message=event.data||{};' +
      'if(message.type==="SN_MANAGEMENT_AI_PING"){send("SN_MANAGEMENT_AI_READY");return;}' +
      'if(message.type!=="SN_MANAGEMENT_AI_REQUEST")return;' +
      'google.script.run.withSuccessHandler(function(data){send("SN_MANAGEMENT_AI_RESPONSE",message.requestId,data);})' +
      '.withFailureHandler(function(error){send("SN_MANAGEMENT_AI_RESPONSE",message.requestId,{status:"error",message:(error&&error.message)||"Apps Script error"});})' +
      '.handleBridgeRequest(message.payload);' +
    '});' +
    'send("SN_MANAGEMENT_AI_READY");' +
  '<\/script></body></html>';
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
