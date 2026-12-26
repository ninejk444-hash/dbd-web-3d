# คู่มือการนำเข้าโมเดลคนจริง (`.glb` / `.gltf` / `.fbx`) และอนิเมชันจาก Mixamo

เกม **Dead by Daylight (Web 3D)** รองรับการโหลดโมเดล 3D คนจริงพร้อม Skeletal Animation จาก **Mixamo** หรือ **Blender** โดยอัตโนมัติ (มีระบบปรับขนาดความสูงให้พอดี `1.72m` / `2.02m`, วางเท้าติดพื้น `Y=0` และตัด Root Motion กันตัวละครดีดกลับอัตโนมัติ)

---

## วิธีที่ 1: วางไฟล์แบบง่ายที่สุด (แนะนำ)

นำไฟล์โมเดลมาวางในโฟลเดอร์ `public/models/` ด้วยชื่อดังนี้:

```text
public/models/
├── survivor.glb                 ← โมเดลผู้รอดชีวิต (รองรับ .glb / .gltf / .fbx)
├── killer.glb                   ← โมเดลฆาตกร The Trapper (หรือ killer_trapper.glb)
└── animations\                  ← (ไม่บังคับ) สำหรับไฟล์ท่าจาก Mixamo ที่ดาวน์โหลดแยกทีละท่า
    ├── survivor\
    │   ├── idle.glb             (หรือ .fbx)
    │   ├── walk.glb
    │   ├── run.glb
    │   ├── crouch_idle.glb
    │   ├── crouch_walk.glb
    │   ├── injured_walk.glb
    │   ├── injured_run.glb
    │   ├── crawl.glb
    │   ├── repair.glb
    │   ├── heal.glb
    │   ├── vault.glb
    │   └── hooked.glb
    └── killer\
        ├── idle.glb
        ├── walk.glb
        ├── attack.glb
        ├── carry.glb
        └── stun.glb
```

> **เคล็ดลับ:** หลังจากวางไฟล์แล้ว ไม่ต้องแก้โค้ดเลย! แค่รีเฟรชหน้าเกม หรือกด **`M`** เปิด **Model & Animation Studio** แล้วกดปุ่ม **"🔄 สแกนโฟลเดอร์ public/models/"** ตัวเกมจะโหลดโมเดลคนจริงทันที

---

## วิธีที่ 2: ดาวน์โหลดจาก Mixamo (https://www.mixamo.com)

1. เลือกตัวละครที่ต้องการใน Mixamo (เช่น Survivor สวมแจ็คเก็ต หรือ Killer รูปร่างใหญ่)
2. ดาวน์โหลดตัวละครหลัก:
   * Format: **`FBX Binary (.fbx)`** (หรือนำเข้า Blender แล้ว Export เป็น **`.glb`** เพื่อขนาดไฟล์ที่เล็กและภาพ PBR คมชัดกว่า)
   * Skin: **`With Skin`**
   * ตั้งชื่อเป็น `survivor.glb` (หรือ `survivor.fbx`) และ `killer.glb` (หรือ `killer.fbx`)
3. ดาวน์โหลดท่าทางต่าง ๆ (Animations):
   * ติ๊ก **`In Place`** หากมี (หากลืมติ๊ก ระบบเกมก็ตัดการเคลื่อนแกน XZ อัตโนมัติให้อยู่แล้ว)
   * แนะนำตั้งชื่อไฟล์ให้ตรงชื่อท่า เช่น `idle.fbx`, `walk.fbx`, `run.fbx`, `crouch_walk.fbx`, `injured_walk.fbx`, `crawl.fbx`, `repair.fbx`, `vault.fbx`, `attack.fbx`, `stun.fbx`
   * หรือรวมทุกท่าเข้าเป็น NLA Action ใน Blender แล้ว Export เป็นไฟล์ `survivor.glb` เดียวได้เลย!

---

## วิธีที่ 3: ทดสอบลากวางไฟล์ทันที (Live Drag & Drop)

1. เปิดเกมที่ `http://localhost:5174/`
2. กดปุ่ม **"🎨 โมเดล & อนิเมชัน (Model Studio)"** บนหน้าแรก หรือกดปุ่ม **`M`** ระหว่างอยู่ในแผนที่
3. **ลากไฟล์ `.glb` / `.fbx` วางลงหน้าต่างเกมได้เลย** เพื่อหมุนดูตัวละคร 360° ใต้แสงจันทร์จริง และคลิกทดสอบท่าทางทั้ง 26 ท่าของ DBD ได้ทันที
4. หากโมเดลหันหลังให้กล้อง กดปุ่ม **"↩️ หมุนหน้า 180°"** ในแผง Model Studio ได้ทันที
