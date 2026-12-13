#!/usr/bin/env python3
"""สร้างหน้าเมนู Cafe Khunnay สำหรับเครื่อง POS (index.html, menu.json, menu.csv) จากแท็บ CafeMenu
อ่านผ่านหลังบ้านจองห้อง (GET action=cafeMenu: เฉพาะเมนูที่เปิดขาย ไม่มีข้อมูลลูกค้า)
ถ้าดึงไม่ได้หรือได้เมนูว่าง จะไม่เขียนทับไฟล์เดิม
ทดสอบด้วยไฟล์: MENU_JSON_FILE=ตัวอย่าง.json python3 cafe-menu/build_menu.py"""
import csv, glob, html, json, os, sys, urllib.request

API = "https://script.google.com/macros/s/AKfycbzKj6d7mAV-9SVvIKHA1SyWMJcUFMQ5241Mz5xWTLMtOaPRQgfQFfdaGOqOHRkrShd5/exec?action=cafeMenu"
SITE = "https://ruchayanee.github.io/snkohlarn-dashboard/cafe-menu/"
HERE = os.path.dirname(os.path.abspath(__file__))


def load():
    if os.environ.get("MENU_JSON_FILE"):
        with open(os.environ["MENU_JSON_FILE"], encoding="utf-8") as f:
            return json.load(f)
    with urllib.request.urlopen(API, timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))


def main():
    try:
        data = load()
    except Exception as e:  # หลังบ้านยังไม่พร้อม / เน็ตล่ม → เก็บไฟล์เดิมไว้
        print("ดึงเมนูไม่ได้ ไม่เปลี่ยนไฟล์:", e)
        return 0
    src = data.get("items") if isinstance(data, dict) and data.get("status") == "success" else None
    if not src:
        print("ไม่มีเมนูที่เปิดขาย/หลังบ้านตอบไม่ถูกต้อง ไม่เปลี่ยนไฟล์")
        return 0
    local = {os.path.basename(p).split("-")[0]: os.path.basename(p) for p in glob.glob(os.path.join(HERE, "images", "*.jpg"))}
    items = []
    for i, m in enumerate(sorted(src, key=lambda x: (x.get("order") or 9999)), 1):
        code = str(m.get("code") or "").strip()
        name = str(m.get("name") or "").strip()
        price = m.get("price")
        if not code or not name or not isinstance(price, (int, float)) or price <= 0:
            continue
        detail = str(m.get("detail") or "").strip()
        name_th = detail[:-4] if detail.endswith("เย็น") and len(detail) > 4 else detail
        image = SITE + "images/" + local[code] if code in local else str(m.get("image") or "")
        items.append({"order": i, "code": code, "name_en": name, "name_th": name_th, "category": str(m.get("category") or ""),
                      "price_thb": price, "hot_or_iced": bool(m.get("hotOrIced")), "image": image})
    if not items:
        print("ไม่มีรายการที่ใช้ได้ ไม่เปลี่ยนไฟล์")
        return 0
    # เมนูเหมือนเดิม → ไม่เขียนไฟล์ (เวลาในข้อมูลเปลี่ยนทุกครั้งที่ดึง จะได้ไม่ commit ทุก 30 นาที)
    try:
        with open(os.path.join(HERE, "menu.json"), encoding="utf-8") as f:
            if json.load(f).get("items") == items:
                print("เมนูไม่เปลี่ยน", len(items), "รายการ")
                return 0
    except (OSError, ValueError):
        pass
    updated = str(data.get("updated") or "")
    meta = {"shop": "Cafe Khunnay (SN Koh Larn)", "currency": "THB", "updated": updated,
            "note": "Synced from the CafeMenu sheet (on-sale items only). Hot/iced applies where hot_or_iced is true; sweetness 0/25/50/75/100%.",
            "poster": SITE + "poster.jpg", "items": items}
    with open(os.path.join(HERE, "menu.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)
    with open(os.path.join(HERE, "menu.csv"), "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["order", "code", "name_en", "name_th", "category", "price_thb", "hot_or_iced", "image"])
        for it in items:
            w.writerow([it["order"], it["code"], it["name_en"], it["name_th"], it["category"], it["price_thb"], "yes" if it["hot_or_iced"] else "no", it["image"]])
    e = html.escape
    rows = "".join(
        f'<tr><td>{it["order"]}</td><td>{e(it["code"])}</td><td>'
        + (f'<img src="{e(it["image"])}" alt="{e(it["name_en"])}" width="72" height="72" loading="lazy">' if it["image"].startswith("https://") else "-")
        + f'</td><td>{e(it["name_en"])}</td><td>{e(it["name_th"])}</td><td>{e(it["category"])}</td><td>{e(str(it["price_thb"]).removesuffix(".0"))}</td>'
        f'<td>{"ร้อน/เย็น" if it["hot_or_iced"] else "-"}</td></tr>'
        for it in items)
    page = f'''<!DOCTYPE html>
<html lang="th"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>เมนู Cafe Khunnay (สำหรับตั้งค่า POS)</title>
<style>body{{font-family:system-ui,'Noto Sans Thai',sans-serif;margin:16px;color:#1c1c1c}}table{{border-collapse:collapse;width:100%;max-width:820px}}th,td{{border-bottom:1px solid #e5e0d8;padding:6px 8px;text-align:left;vertical-align:middle}}th{{background:#f4f1ec}}td:nth-child(7){{text-align:right;font-weight:600}}a{{color:#7a5134}}img{{object-fit:contain}}</style></head>
<body>
<h1>เมนู Cafe Khunnay</h1>
<p>{len(items)} เมนู · ราคาเป็นบาท · ข้อมูลจากชีตล่าสุด {e(updated)} (อัปเดตอัตโนมัติทุก 30 นาที) · ร้อน/เย็นเลือกได้เฉพาะเมนูที่ระบุ · ความหวาน 0/25/50/75/100%</p>
<p>ข้อมูลแบบไฟล์: <a href="menu.json">menu.json</a> · <a href="menu.csv">menu.csv</a> · <a href="poster.jpg">โปสเตอร์</a> · รูปแต่ละเมนูอยู่ในช่อง image</p>
<table><thead><tr><th>#</th><th>รหัส</th><th>รูป</th><th>Name</th><th>ชื่อไทย</th><th>หมวด</th><th>ราคา</th><th>ตัวเลือก</th></tr></thead><tbody>{rows}</tbody></table>
</body></html>
'''
    with open(os.path.join(HERE, "index.html"), "w", encoding="utf-8") as f:
        f.write(page)
    print("อัปเดตเมนู", len(items), "รายการ", updated)
    return 0


if __name__ == "__main__":
    sys.exit(main())
