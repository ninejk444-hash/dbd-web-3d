# ASHES BEFORE DAWN — Web 3D 4v1 Horror (Blackforge Foundry)

เกม **Asymmetrical 4v1 Horror Survival 3D** บนเว็บเบราว์เซอร์ พัฒนาด้วย **Three.js + TypeScript + Authoritative WebSocket Server (Node.js)**

---

## ฟีเจอร์หลักที่มีครบพร้อมเล่น

- **แผนที่ 3D Blackforge Foundry (84m × 84m)**: 7 Generators, 9 Hooks, 11 Pallets, 7 Windows, 2 Exit Gates, Lockers, Supply Chests, Hatch และระบบแสงจันทร์ PBR + UnrealBloom + Horror Film Grain
- **4 Original Killers พร้อมพลังพิเศษ, Viewmodel และเสียง 3D เฉพาะตัว**:
  - **The Ironjaw** (Jaw Snares กับดักเหล็ก 6 ชิ้น + วาง/เก็บ/จับเหยื่อ)
  - **The Phantom** (Hollow Bell Cloak ล่องหน 6.0 m/s + Surprise Uncloak Boost)
  - **The Woodsman** (Throwing Axes ขวานขว้างระยะไกล + เติมที่ Locker + Lullaby 45m)
  - **The Ravager** (Sawblade Rush 9.2–11.0 m/s + Overdrive + ตัด Pallet)
- **ระบบ Survivor ครบสูตร**: Skill Checks (Generator / Heal / Hook Stage 2 Struggle), Anti-Face-Camp, Stage 3 Eclipse Ascension, Dawn Collapse, Hatch + Skeleton Key, 5 ไอเทมพร้อมคลังและระบบใช้หมดจริง (Med-Kit, Flashlight + Save, Toolbox + Sabotage, Map, Skeleton Key)
- **11 Perks พร้อม Tier I–III, Ashweb & ร้าน Soul Shards**: อัปเกรด Perk/ไอเทม/Offering ผ่าน Ashweb, ปลดล็อกชุด 3D Survivor 6 สี, เก็บ Ash Points / Soul Shards / Grade Pips / MMR / ประวัติการแข่ง พร้อม Export & Import Save `.json`
- **โหมดการเล่น 4 แบบ**:
  1. **Play vs Bots (4v1)** — เล่นได้ทั้งฝั่ง Survivor และ Killer (AI A* 0.75m Navigation)
  2. **Online Multiplayer 4v1** — Authoritative Server (30Hz Physics / 20Hz Snapshots), สร้างห้อง/แชร์ลิงก์ `?room=CODE`, AI Bot Backfill, Auto-Reconnect 25 วินาที, Host Kick, Anti-Cheat & Anti-Wallhack
  3. **Training Drills (3 ระดับ)** — ด่านฝึกสอน Beginner / Intermediate / Advanced พร้อมรางวัล AP
  4. **Sandbox + Model Studio (`[M]`)** — รองรับนำเข้าโมเดลคนจริง `.glb / .gltf / .fbx` + ท่าทาง Mixamo 26 ท่า
- **3D Spatial Web Audio**: เสียงสังเคราะห์ครบทุกเหตุการณ์ (Terror Radius Heartbeat, Chase Music, Directional Generator/Hatch/Lullaby, 3D Footsteps/Screams/Explosions)

---

## วิธีรันใช้งาน

### 1. โหมดพัฒนา (รัน Client + Multiplayer Server พร้อมกัน)

```bash
npm install
npm run dev:all
```

เปิดเบราว์เซอร์ที่ `http://localhost:5174` (WebSocket proxy `/ws` เชื่อมต่อไปยัง `:3001` อัตโนมัติ)

### 2. โหมดผลิต / เล่นผ่าน LAN / Deploy จริง (Unified Single-Port Server)

```bash
npm run build
npm start
```

เซิร์ฟเวอร์เดียวบนพอร์ต `3001` (หรือ `PORT` จาก environment variable) จะให้บริการทั้งหน้าเว็บ `dist/`, WebSocket `/ws`, `/api/models-scan` และ `/health` ในตัวเดียว

- **เล่นกับเพื่อนในวง LAN**: เปิด `http://<IP-เครื่องของคุณ>:3001` แล้วกดสร้างห้องและคัดลอกลิงก์ `?room=CODE` ส่งให้เพื่อน
- **Deploy ขึ้น Cloud**:
  - **Render.com**: เชื่อม Git repo แล้วใช้ไฟล์ [`render.yaml`](./render.yaml) ได้ทันที
  - **Docker / Fly.io / Railway / VPS**: ใช้ [`Dockerfile`](./Dockerfile) พร้อม Healthcheck `/health`
  - **ตั้งค่าความปลอดภัย Origin (แนะนำเมื่อเปิดสาธารณะ)**: กำหนด env `ALLOWED_ORIGINS=https://your-domain.com`

---

## การทดสอบและตรวจสอบโค้ด

```bash
npm run typecheck         # ตรวจ TypeScript ฝั่ง Client
npm run typecheck:server  # ตรวจ TypeScript ฝั่ง Server
npm test                  # รันชุดทดสอบอัตโนมัติ (Server + Gameplay + Progression)
npm run build             # Build Client (dist/) และ Server (dist-server/)
```

---

## การนำเข้าโมเดลคนจริง (`.glb` / `.fbx`)

ดูคู่มือละเอียดที่ [`public/models/README.md`](./public/models/README.md) — วางไฟล์ `survivor.glb` และ/หรือ `killer.glb` ใน `public/models/` (สามารถปรับ `facingOffsetDeg` และ `heightMeters` ใน `public/models/models.json` ได้) หรือลากวางสดใน **Model Studio (`[M]`)**
