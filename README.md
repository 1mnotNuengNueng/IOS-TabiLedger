# TabiLedger (v3.2.0)

**Offline-first Personal Finance, Multi-Trip & Japan Internship Expense Manager, Scholarship Receipt Vault, and What-If Scenario Planner**

**TabiLedger** คือแอปพลิเคชันบริหารจัดการรายรับ-รายจ่ายส่วนบุคคลและงบประมาณแบบแยกทริป (ใช้งานได้ทั้งบนเว็บ/PWA, โปรแกรม Windows `.exe`, และแอป Android `.apk`) ออกแบบมาโดยเฉพาะสำหรับผู้ที่ต้องวางแผนการเงินระหว่างไปศึกษา/ฝึกงานต่างประเทศ (เช่น อินเทิร์นชิปญี่ปุ่น 4 เดือน), จัดการค่าหอพักและบิลประจำ, บันทึกย้อนหลังค่าตั๋วเครื่องบิน/มัดจำก่อนเดินทาง, แนบสลิปใบเสร็จเพื่อยื่นเบิกทุนการศึกษา และจำลองสถานการณ์ค่าใช้จ่ายล่วงหน้าแบบ **Best / Base / Worst Case**

---

## โปรเจกต์นี้คืออะไรและแก้ปัญหาอะไร? (What Problem Does It Solve?)

แอปบันทึกรายรับ-รายจ่ายทั่วไปมักคำนวณรวมทุกอย่างปนกันและไม่รองรับบริบทการเดินทาง/รับทุนการศึกษาในต่างประเทศ TabiLedger จึงถูกออกแบบให้จัดการปัญหาเหล่านี้ครบในที่เดียว:

1. **แยกกระเป๋าและบริบทการใช้งานชัดเจน (Multi-Context):** สลับดูข้อมูลระหว่าง *ภาพรวมทั้งหมด*, *ชีวิตประจำวันส่วนตัว*, หรือ *เฉพาะทริปที่เลือก* ได้ทันที โดยไม่ทำให้ยอดเงินหรือค่าเฉลี่ยรายวันเพี้ยน
2. **แยกต้นทุนก่อนเดินทาง vs ค่ากินอยู่จริงในพื้นที่ (`pre_trip` / `in_trip` / `post_trip`):** บันทึกค่าตั๋วเครื่องบิน ค่าวีซ่า หรือเงินมัดจำหอพักย้อนหลังก่อนวันเดินทาง โดยไม่ดึงค่าเฉลี่ยค่าครองชีพรายวันระหว่างอยู่ญี่ปุ่นให้สูงเกินจริง
3. **คลังใบเสร็จพร้อมรหัสเบิกทุน (Double-Date Receipt Vault):** บันทึกได้ทั้ง **วันที่จ่ายเงินจริง** และ **วันที่บนใบเสร็จ**, ติดตามสถานะการยื่นขอคืนเงิน (`personal` → `claimable` → `submitted` → `reimbursed`), ออกรหัส Voucher อัตโนมัติ (เช่น `JP26-0001`), และสแกนสลิปอัตโนมัติด้วย Gemini AI (BYO Key)
4. **จำลองแผนค่าใช้จ่ายก่อนจ่ายจริง (What-If Scenario Planner):** ทดลองวางแผนงบแบบร่างโดยไม่หักเงินในกระเป๋าจริง เทียบยอดรวม **Best Case / Base Case / Worst Case** พร้อมจำลองอัตราแลกเปลี่ยน (`JPY ⇄ THB`) แล้วค่อยกดแปลงเป็นรายจ่ายจริงเมื่อจ่ายเงินแล้ว

---

## ฟีเจอร์หลัก (Key Features in v3.2.0)

### 1. Multi-Trip Builder & Japan Internship Tracker
- สร้างทริปเองได้อย่างอิสระ กำหนดวันเริ่ม-วันจบ สกุลเงินหลัก (`JPY` / `THB`) เป้าหมายงบประมาณ และเรทตั้งต้น หรือเลือกใช้เทมเพลต **อินเทิร์นชิปญี่ปุ่น 4 เดือน**
- ตารางติดตามค่าหอพักและบิลประจำรายเดือน (เช่น ค่าไฟ ค่าน้ำ ซิมอินเทิร์นชิป ตั๋วเดือนรถไฟ) พร้อมส่งออกแจ้งเตือนปฏิทิน `.ics`
- จัดการ **ทริปย่อย (Side-Trips)** พร้อมช่วงวันเดินทางและระบบ `#Tag` (เช่น `#KyotoWeekend`, `#MtFuji`) แยกงบจากค่ากินอยู่ประจำวัน

### 2. What-If & Draft Expense Planner (ใหม่ใน v3.2.0)
- **แบบร่างไม่กระทบยอดกระเป๋าจริง:** เพิ่มรายการวางแผนจากแท็บ **แผนจำลอง & แบบร่าง** หรือสลับโหมด `แบบร่าง / วางแผน` ได้ทันทีจากหน้า Quick Add (`+`)
- **3 สถานการณ์เทียบชัด:** คำนวณยอดรวมคาดการณ์ตลอดทริปทั้ง **Best Case (ประหยัดสุด)**, **Base Case (แผนกลาง)** และ **Worst Case (เผื่อบานปลาย + Contingency Buffer 0–15%)** เทียบกับงบที่ตั้งและทุนสนับสนุนที่มี
- **FX Stress Testing & Quick Actions:** ทดลองปรับเรทเงินเยนแยกแต่ละกรณี, ติ๊กเปิด/ปิดรายการแบบร่างหรือรายการเผื่อเลือก (`optional`) เพื่อดูผลลัพธ์ทันที, และกด **"บันทึกเป็นจ่ายจริง"** ใน 1 คลิกเพื่อแปลงรายการร่างเป็นธุรกรรมจริงโดยไม่คิดยอดซ้ำ

### 3. Receipt Vault, AI OCR, CSV Import & Scholarship Export
- **Split-Pane Auditor & Gallery View:** ดูรูปสลิปคู่ตาราง ซูม/หมุนรูปใบเสร็จ ตรวจรายการที่ติ๊กเบิกทุนแต่ยังขาดสลิป (`missing_receipt`) และอัปเดตสถานะครั้งละหลายรายการ
- **Batch Slip Scanner & Travel Card CSV Import:** โยนรูปใบเสร็จหลายใบพร้อมกัน, ใช้ Gemini Vision (คีย์ของผู้ใช้เอง) ช่วยอ่านร้านค้า/วันที่/ยอดเงิน, หรือนำเข้า Statement บัตร Travel Card (.csv) พร้อมตรวจจับรายการซ้ำ
- **One-Click Scholarship Pack Export:**
  - **Excel (`.xlsx`):** สรุป 4 ชีต (Overview, Claimable Ledger, Pre-Trip & Fixed, Side-Trips) พร้อมสูตรคำนวณ
  - **ZIP Archive (`.zip`):** รวมไฟล์รูปสลิปทั้งหมดตั้งชื่อเรียงตามรหัส Voucher ID สำหรับส่งฝ่ายทุน
  - **Print / PDF A4 Audit Sheet:** เอกสารสรุปรายการพร้อมหลักฐานภาพใบเสร็จสำหรับพิมพ์ยื่นเรื่อง

### 4. Security, Privacy & Cross-Platform Safety
- **App Lock PIN (4–6 หลัก):** เข้ารหัสด้วย Salted `SHA-256`, ระบบล็อกอัตโนมัติ (`0 / 5 / 15 นาที`), ปุ่ม **ล็อกทันที**, และ Cooldown เมื่อกรอกผิดครบ 5 ครั้ง
- **Privacy Balance Mask:** กดไอคอนรูปดวงตาบน Header เพื่อซ่อนยอดเงินทั้งหมดเป็น `••••••` เมื่อเปิดใช้งานในที่สาธารณะ
- **Encrypted Backup (`.tlbackup`):** สำรองและกู้คืนข้อมูลทั้งหมด (รวมรูปสลิปและแผนจำลอง `plannedItems`) ด้วยการเข้ารหัส `PBKDF2-SHA256` (`100,000` รอบ) + `AES-256-GCM` และป้องกัน Prototype Pollution ระหว่าง parse JSON
- **Mobile Safe-Area Compliance:** รองรับ Capacitor 8 `SystemBars` (`insetsHandling: 'css'`, `viewport-fit=cover`) และ Sticky Footer clearance บน Android 7–16 (`targetSdkVersion 36`)

---

## สถาปัตยกรรมและเทคโนโลยีที่ใช้ (Tech Stack & Architecture)

- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS v4, Lucide Icons, Recharts
- **Local Storage (Offline-First):** IndexedDB ผ่าน `Dexie` v4 (ข้อมูลและใบเสร็จอยู่บนเครื่องผู้ใช้ 100%)
- **Export / Import Engine:** `ExcelJS`, `JSZip`, Custom `.ics` calendar generator, Browser/Capacitor File Share
- **Desktop Packaging:** Electron (`tabiledger://` sandboxed custom protocol, `contextIsolation: true`, `nodeIntegration: false`) → Windows Portable `.exe`
- **Mobile Packaging:** Capacitor 8 (`@capacitor/android`, `camera`, `filesystem`, `share`, `status-bar`, `haptics`) → Signed Release `.apk`
- **Optional Cloud Sync:** Supabase (PostgreSQL schema ใน [supabase/schema.sql](supabase/schema.sql) — ใส่ URL & Anon Key ของตนเองในหน้า Settings)
- **Testing:** Vitest unit tests สำหรับ FX conversion, analytics phases/budgets, CSV parsing, PIN hashing, AES-256 `.tlbackup`, และ What-If simulation

---

## โครงสร้างโปรเจกต์ (Project Structure)

```text
TabiLedger/
├── android/                  # โปรเจกต์ Capacitor Android (keystores ถูก ignore ไม่ขึ้น git)
├── build/                    # ไอคอนแอปสำหรับเดสก์ท็อป Windows (.ico)
├── electron/                 # Electron main/preload sandboxed shell สำหรับ .exe
├── public/                   # ไอคอน PWA (SVG, 192px, 512px)
├── src/
│   ├── components/           # UI modals, QuickAddSheet, PinLockOverlay, TripScenarioPlanner, ExportModal ฯลฯ
│   ├── db/                   # Dexie v2 database schema, seed demo dataset, image compression utils
│   ├── i18n/                 # ระบบแปลภาษาไทย / อังกฤษ (translations.ts)
│   ├── pages/                # HomePage, TripsPage, ReceiptsPage, AnalyticsPage, SettingsPage
│   ├── services/             # analytics, fx, export (xlsx/zip), backup (.tlbackup), security, scenario, ocr
│   ├── store/                # AppContext state management, live queries & auto-lock
│   └── types/                # TypeScript domain models
└── supabase/
    └── schema.sql            # ตัวอย่างตาราง SQL กรณีต้องการเชื่อม Supabase Cloud Sync ส่วนตัว
```

---

## การติดตั้งและพัฒนาต่อ (Getting Started)

### 1. รันบนเครื่อง (Web Development)
```bash
pnpm install
pnpm dev
```

### 2. ทดสอบและ Build
```bash
pnpm exec tsc -b    # ตรวจสอบ TypeScript
pnpm test --run     # รัน Vitest unit tests (16 tests)
pnpm build          # สร้างไฟล์ production ใน dist/
```

### 3. สร้างแอป Windows (`.exe`)
```bash
pnpm electron:build
# ได้ไฟล์ portable executable ที่ dist-electron/TabiLedger-Windows.exe
```

### 4. สร้างแอป Android (`.apk`)
```bash
pnpm build
npx cap sync android
cd android
./gradlew assembleRelease
```
> **หมายเหตุสำหรับนักพัฒนาที่ต้องการเซ็น APK เวอร์ชัน Release เอง:**
> กุญแจลงนาม (.jks) และไฟล์รหัสผ่าน (`keystore.properties`) ถูกแยกไว้ใน `.gitignore` เพื่อความปลอดภัย หากต้องการ build Release APK ด้วยคีย์ของตนเอง ให้สร้างไฟล์ Keystore ไว้ที่ `android/keystore/tabiledger-release.jks` และตั้งค่า `android/keystore/keystore.properties` (ดูคำแนะนำใน `android/keystore/KEYSTORE_README.txt`)

---

## ความเป็นส่วนตัวของข้อมูล (Privacy Note)

- TabiLedger ทำงานแบบ **Offline-First 100%**: รายการบัญชี รูปใบเสร็จ รหัส PIN (salted SHA-256) และรายการแบบร่างทั้งหมดถูกจัดเก็บบนเครื่องของผู้ใช้เท่านั้น
- ไม่มีเซิร์ฟเวอร์กลางหรือระบบติดตามผู้ใช้งาน (Analytics tracking) หากไม่กรอก Supabase URL หรือ Gemini API Key ด้วยตนเอง ข้อมูลจะไม่ออกนอกอุปกรณ์เลย (ยกเว้นการดึงอัตราแลกเปลี่ยน JPY/THB เมื่อกดปุ่ม Refresh หรือฟีเจอร์เสริมที่ผู้ใช้กดเลือกใช้)
