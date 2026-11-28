# HANDOFF — งาน SN Koh Larn (ต่อจากแชท claude.ai 28 พ.ย. 2026)

อ่าน `AGENTS.md` ก่อนเสมอ ไฟล์นี้สรุปสิ่งที่ทำไปแล้วและสิ่งที่ยังค้าง
ผู้ใช้ต้องการให้ตอบเป็นภาษาไทย

## สถานะล่าสุด
- Commit หน้าเว็บล่าสุดที่ push แล้ว: `b86c532` (Step 1-3) — GitHub Pages เผยแพร่แล้ว
- หลังบ้านจองห้อง @141, หลังบ้านสลิป @33 (ดูหัวข้อ "ขึ้นระบบจริง" ด้านล่าง)
- หัวข้อช่วงต้นไฟล์เป็นบันทึกตามลำดับเวลา บางส่วนเก่ากว่าโค้ดปัจจุบัน — ยึดโค้ดและหัวข้อท้ายไฟล์เป็นหลัก
- งานที่ผู้ใช้แก้ค้างไว้เอง ห้ามแตะ/ห้าม commit: `apps-script-management-ai.gs`,
  `.clasp.json`, `.claspignore`, `AGENTS.md`
- ไม่มีข้อมูลทดสอบค้างในชีต

## หลังบ้าน Apps Script มี 2 deployment (สถานะก่อน Step 1-3; โค้ดหลังบ้านอยู่นอก repo นี้)
| ตัว | ลงท้าย URL | ใช้ใน | คำสั่งที่รองรับ (ตรวจแล้ว) |
|---|---|---|---|
| หลังบ้านจองห้อง | `…krShd5/exec` | `booking.html` (`BACKEND_URL`), `advanced_booking.html` (`APP_URL`) | POST `{action,data}`: processBooking, getActiveBookings, cancelBookingRecords · GET: getBookedRoomsDict, getFBProfile (POST ไม่รองรับ getFBProfile) |
| หลังบ้านสลิป | `…L9CbfA/exec` | `dashboard.html` (`BACKEND_URL`), `index.html`, `booking.html` (`SLIP_BACKEND_URL`) | GET: getPending, approve&rowId=N&admin=… (ตอบ `{"status":"success","message":"อนุมัติคิวที่ N"}`) · POST ใช้กับงานอื่น (ต้องมี data) |

- POST ไปหลังบ้านจองห้องตอบ 200 + JSON ปกติ (ไม่เจอ 405 แล้ว)
- getPending คืน `data` เป็นแถว `[วันที่ "d/m/yyyy, HH:mm:ss", ชื่อLINE, ชื่อลูกค้า, เบอร์, ลิงก์สลิป, สถานะ]`
  เรียงเก่า→ใหม่ rowId = index + 2

## บั๊กที่แก้ใน 35657d8
1. ตั้งแต่ commit `c5bef10` (1 พ.ย.) หน้า Booking ส่ง `approve` ไปหลังบ้านจองห้อง (ผิดตัว)
   สลิปจึงไม่ขึ้น "อนุมัติแล้ว" (อนุมัติสำเร็จครั้งสุดท้ายก่อนพังคือ 28 ก.ค.)
   → แก้ให้ส่งไป `SLIP_BACKEND_URL` และแจ้งผลบนหน้าจอ
2. ลบ GET fallback ที่ใส่ payload ลูกค้าใน URL (booking + advanced_booking) — เสี่ยงจองซ้ำ/ข้อมูลรั่ว
3. ลบ `cancelByName` GET ที่มีชื่อลูกค้าใน URL; เช็กผล cancelBookingRecords
4. ป้องกันกดบันทึกซ้ำ, error ภาษาไทย (405/403/5xx/timeout), ไม่ส่งซ้ำอัตโนมัติ
5. dashboard "ตรวจสอบการโอน": แก้ Invalid Date, เรียงใหม่ก่อน, สร้างแถวด้วย DOM (กัน XSS), ลิงก์สลิป https เท่านั้น
6. escape ชื่อ LINE / ตรวจลิงก์สลิปในหน้า Booking; แจ้งเตือนเมื่อเช็กห้องว่างไม่สำเร็จ

## ทดสอบแล้ว (เว็บจริง, มือถือ 375px)
- getPending แสดง 21 แถว วันที่ถูก ไม่มี Invalid Date, ส่งชื่อ/เบอร์/LINE/สลิป/rowId ไปหน้า Booking ครบ
- ล็อกห้องที่ถูกจองทั้งหน้า Booking และหน้า Facebook
- กดบันทึก 3 ครั้งส่งจริง 1 ครั้งแบบ POST, 405 แสดงข้อความอ่านเข้าใจ (ทดสอบด้วย fetch จำลอง ไม่เขียนข้อมูล)
- อนุมัติสลิปค้าง 3 รายการ (แถว 20, 21, 22) ด้วยความยินยอมของผู้ใช้ — สำเร็จ ไม่มีแถวอื่นเปลี่ยน ตอนนี้ "อนุมัติแล้ว" ครบ 21/21

## ทดสอบ end-to-end 28 พ.ย. 2026 (ยินยอมจากผู้ใช้, วันที่ 10→11 มี.ค. 2027)
- processBooking Online ชื่อ LINE "<LINE ทดสอบ ไม่มีจุด>" → ตอบ `"NO_LINE_ID"` แต่ **บันทึกการจองลงชีตแล้ว** (ห้องถูกล็อก)
  เดิมหน้าเว็บแสดง "บันทึกไม่สำเร็จ" + ให้กดซ้ำ → เสี่ยงจองซ้ำ; แก้ใน booking.html ให้ถือว่าบันทึกแล้วแต่ยังไม่ส่งการ์ด
- processBooking Walk-in → `"WALKIN_SUCCESS"`; cancelBookingRecords → `"SUCCESS"` (ห้องปลดล็อก, รายการจองกลับเท่าเดิม)
- advancedBooking (ไม่ใส่ psid) → `{"status":"success"}` แต่ไม่ขึ้นใน getActiveBookings/getBookedRoomsDict/getPending
  (เขียนลงชีตอื่น) — แถวทดสอบ "ทดสอบระบบ-ลบได้ (FB)" ผู้ใช้ลบเองในชีตแล้ว (28 พ.ย.)
- เบอร์โทรในชีตถูกเก็บเป็นตัวเลข เลข 0 นำหน้าหาย (เช่น 0000000000 → 0) — ต้องแก้ที่หลังบ้าน/รูปแบบคอลัมน์
- getBookedRoomsDict ไม่กรองตามวันที่ (คืนทุกวัน) และมีค่าห้องแปลก "1 และ 2" (2026-04-22) ซึ่งไม่ล็อกห้อง 1, 2
- ยังไม่ได้ทดสอบอนุมัติสลิปอัตโนมัติหลังบันทึก เพราะไม่มีสลิปทดสอบ (ไม่ใช้สลิปลูกค้าจริง)
- ชื่อ LINE ทดสอบที่ถูกคือ "<LINE ทดสอบ>" (มีจุดท้าย) → processBooking ตอบ `"SUCCESS"`; ยกเลิกบิลแล้ว (groupKey 1795847768194)
  การจับคู่ชื่อ LINE ต้องตรงทุกตัวอักษร รวมจุด/ช่องว่าง

- แก้แล้ว (ea537fd): booking.html + advanced_booking.html แยกเลขห้อง 1-10 จากค่าอย่าง "1 และ 2" ก่อนล็อกห้อง
- `clasp list` ไม่แสดงโปรเจกต์หลังบ้านจองห้อง/สลิป — ต้องใช้ Script ID โดยตรง

- แก้แล้ว (509396c): ฟอร์มแก้ไขบิลใน booking.html เติม 0 คืนให้เบอร์ที่หลังบ้านส่งมาเป็นตัวเลข 8-9 หลัก

## หลังบ้านจองห้อง (Script ID 1lz_7rc…, โค้ดอยู่ที่ ../booking-backend) — 28 พ.ย.
- แก้: token ย้ายไป Script Properties (LINE_ACCESS_TOKEN, FB_PAGE_ACCESS_TOKEN — ผู้ใช้ตั้งแล้ว), เบอร์/ชื่อเก็บเป็นข้อความ (asSheetText_),
  CancelLog ก่อนลบบิล, getFBProfile รับ POST, ลบ GET write fallback, รวม advancedBooking เป็นฟังก์ชันเดียว, action configStatus
- deploy ทดสอบ AKfycbzG0e8… @140 ผ่าน: ส่งการ์ด <LINE ทดสอบ> SUCCESS, เบอร์ "0000000000", ยกเลิกบิล SUCCESS
- ระบบจริง AKfycbzKj6d… สลับเป็น @140 แล้ว (ย้อนกลับ: clasp deploy -i <live id> -V 137)
- advanced_booking.html ส่ง getFBProfile แบบ POST แล้ว (52280bf); GET getFBProfile ในหลังบ้านเปิดไว้ชั่วคราว ลบได้ภายหลัง
- CancelLog มีแถวทดสอบ 2 แถว (groupKey 1795853281330, 1795853616201)

- dashboard.html escape ตารางสต็อก/ค่าใช้จ่าย (6688324)
- ภายหลัง: ปิด GET getFBProfile ในหลังบ้าน (ต้อง deploy ใหม่)

## งาน 3 Step (เริ่ม 28 พ.ย.) — Step 1 เสร็จในเครื่อง ยังไม่ push/deploy
- โค้ดหลังบ้านจองห้องย้ายมาเก็บที่ ../booking-backend (git ในเครื่อง, ไม่ commit .clasp.json, มี tests/ จำลอง)
- Step 1 commit: web 3003210 (booking.html), backend 56202e8 (BookingRequests.js + รหัส.js)
- ต้อง deploy หลังบ้านก่อน push หน้าเว็บ (หลังบ้านเก่าไม่ย้ายบิลเดิมตอนแก้ไข → บิลซ้ำ)
- Step 2 commit: web 02d5b0a (advanced_booking.html), backend 8941aad (handleAdvancedBooking_, Bookings คอลัมน์ R-T)
  ต้อง deploy หลังบ้านก่อน push หน้าเว็บ (หลังบ้านเก่าไม่ส่ง referenceId → ทุกคำขอจะขึ้น "ยังยืนยันผลไม่ได้")
- ทดสอบมือถือ: scratchpad playwright-core 1.65.1 + Firefox ในแคช (สำเนาสคริปต์อยู่ใน booking-backend/tests)
- ทดสอบจริงต้องใช้สำเนาชีต (ไฟล์ → ทำสำเนา จะได้ Apps Script สำเนา) ยังไม่ได้ทำ
- หลังบ้านสลิป = Script ID 1rXAXFaX… (standalone, openById ชีตแยก, แท็บ PendingOrders) deployment …L9CbfA @29
  โค้ดอยู่ที่ ../slip-backend (git ในเครื่อง ไม่ commit .clasp.json) — LINE token ย้ายไป Script Properties แล้ว (763c1a6, @33)
- Step 3 commit: web b86c532 (booking.html, dashboard.html), booking-backend d63d2a5, slip-backend 21db8ee
- ลำดับขึ้นจริง: ตั้ง ADMIN_PIN ในหลังบ้านสลิป → deploy หลังบ้านจองห้อง → สำรองชีตสลิป + push/backfill/deploy หลังบ้านสลิป → push หน้าเว็บ
  (หลังบ้านสลิปใหม่ปิด GET approve → หน้าเว็บเก่าอนุมัติสลิปไม่ได้จนกว่าจะ push หน้าเว็บ)

## ขึ้นระบบจริง 28 พ.ย. 2026 (16:00-16:20)
- หลังบ้านจองห้อง AKfycbzKj6d… → @141 (ย้อนกลับ: clasp deploy -i <id> -V 140)
- หลังบ้านสลิป AKfycbyLFO7…L9CbfA → @30 (ย้อนกลับ: clasp deploy -i <id> -V 29); ADMIN_PIN ตั้งแล้ว; ผู้ใช้สำรองชีตสลิปแล้ว
- backfillSlipIds รันแล้ว: 21/21 แถวมี slipId ไม่ซ้ำ, สถานะ "อนุมัติแล้ว" 21 เท่าเดิม
- หน้าเว็บ push b86c532 (Step 1-3) ขึ้น GitHub Pages แล้ว
- ทดสอบเขียนจริง (<LINE ทดสอบ>, 10 มี.ค. 2027) 12/12 ผ่าน: จองใหม่, กดซ้ำ, ห้องชน, excludeGroupKey, แก้ไขบิล, แก้ไขบิลที่ถูกแทน,
  ชื่อ LINE ผิดแล้วลองใหม่, advancedBooking + ส่งซ้ำ; ยกเลิกบิลทดสอบแล้ว (1795857288644, 1795857301767) รายการจองกลับเป็น 3 เท่าเดิม
- แถวทดสอบที่ต้องลบด้วยมือ: Bookings (Reference SN261128-EC7GS), BookingRequests 3 แถว, BookingHistory 1 แถว, CancelLog 2 แถว
  (ชื่อขึ้นต้น "ทดสอบระบบ-ลบได้") — ยังไม่ได้ทดสอบอนุมัติสลิปแบบเขียนจริง

- 28 พ.ย. 16:22 หลังบ้านสลิป → @33: token จาก Script Properties, configStatus ผ่าน (172 ตัว, LINE ยอมรับ), getPending 21/21 slipId
  ย้อนกลับ: clasp deploy -i <…L9CbfA> -V 30 ; ลบ deployment ทดสอบ AKfycbx058W… แล้ว
- ลบ deployment ทดสอบเก่าของหลังบ้านจองห้อง AKfycbzG0e8… แล้ว (URL ตอบ 404)

## ยังค้าง
- ยังไม่ได้ทดสอบอนุมัติสลิปแบบเขียนจริงบนระบบใหม่ (ต้องมีสลิปจริง + PIN) — ดูตอนอนุมัติใบถัดไป:
  ถาม PIN, สลิปขึ้น "อนุมัติแล้ว", PendingOrders คอลัมน์ I มีรหัสบิล
- ยังไม่ได้ยืนยันว่าแจ้งเตือนสลิปใหม่เข้า LINE แอดมินหลังย้าย token (@33) — ย้อนกลับได้ที่ @30
- ปิด GET getFBProfile ในหลังบ้านจองห้อง (หน้าเว็บใช้ POST แล้ว)
- deployment เก่าของหลังบ้านจองห้อง (@1, @5, @43, @131, @134, @135) ยังเปิดอยู่และมี token ในโค้ดเวอร์ชันเก่า
  — ตรวจ Webhook ใน LINE Developers / Meta ก่อนลบ
- พิจารณาออก LINE/Facebook token ใหม่ (token เดิมอยู่ในประวัติเวอร์ชัน Apps Script) แล้ววางใน Script Properties ทั้งสองโปรเจกต์
- แท็บ BookingRequests, BookingHistory, CancelLog, Bookings R-T, PendingOrders H-K มีข้อมูลลูกค้า ห้ามเผยแพร่เป็น CSV
