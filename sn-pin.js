/*
 * SN Kohlarn Super App — สแกนหน้า / ลายนิ้วมือแทนการกรอก PIN (เฉพาะในโทรศัพท์)
 *
 * ใช้ระบบปลดล็อกของโทรศัพท์เอง (passkey + WebAuthn PRF): Face ID / สแกนหน้า / ลายนิ้วมือ
 * - ข้อมูลใบหน้าไม่ออกจากโทรศัพท์ และหน้านี้ไม่เคยเห็นภาพหน้า (โทรศัพท์ตรวจเอง)
 * - PIN ถูกเข้ารหัส (AES-GCM) เก็บในเครื่องนี้เท่านั้น กุญแจได้มาจาก passkey หลังสแกนผ่านเท่านั้น
 * - ไม่ส่งอะไรเพิ่มไปหลังบ้าน หลังบ้านยังตรวจ PIN แบบเดิม
 * - เครื่องที่ไม่รองรับ → กรอก PIN แบบเดิม
 *
 * ใช้ในหน้า:  const pin = await SNPin.get('slipAdminPin', 'กรอก PIN แอดมิน');   ('' = ผู้ใช้ยกเลิก)
 *             SNPin.drop('slipAdminPin')   แทน sessionStorage.removeItem เมื่อหลังบ้านตอบ UNAUTHORIZED
 */
(function (w) {
  'use strict';
  var VAULT = 'snFaceVault.v1';
  var DECLINED = 'snFaceDeclined';
  var FROM_FACE = 'snPinFromFace';
  var enc = new TextEncoder();
  var SALT = enc.encode('sn-kohlarn/pin-vault/v1');
  var memKey = null;

  function b64(buf) { var s = '', a = new Uint8Array(buf); for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); }
  function unb64(s) { var b = atob(s), a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
  function rand(n) { return w.crypto.getRandomValues(new Uint8Array(n)); }
  function readVault() { try { var v = JSON.parse(w.localStorage.getItem(VAULT) || 'null'); return v && v.id ? v : null; } catch (e) { return null; } }
  function writeVault(v) { w.localStorage.setItem(VAULT, JSON.stringify(v)); }
  function fail(code, message) { var e = new Error(message); e.code = code; return e; }

  function supported() {
    return !!(w.isSecureContext && w.PublicKeyCredential && w.navigator.credentials && w.crypto && w.crypto.subtle);
  }
  function enabled() { return !!readVault(); }
  function has(name) { var v = readVault(); return !!(v && v.items && v.items[name]); }

  async function keyFromPrf(bytes) {
    var base = await w.crypto.subtle.importKey('raw', bytes, 'HKDF', false, ['deriveKey']);
    return w.crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: enc.encode('sn-pin-aes') },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  function prfOf(cred) {
    var r = cred && cred.getClientExtensionResults ? cred.getClientExtensionResults() : {};
    return r && r.prf && r.prf.results && r.prf.results.first ? r.prf.results.first : null;
  }
  async function scan(id) {
    var a = await w.navigator.credentials.get({ publicKey: {
      challenge: rand(32), allowCredentials: [{ type: 'public-key', id: id }], userVerification: 'required', timeout: 60000,
      extensions: { prf: { eval: { first: SALT } } } } });
    var out = prfOf(a);
    if (!out) throw fail('NO_PRF', 'โทรศัพท์เครื่องนี้ยังใช้สแกนหน้าแทน PIN ไม่ได้');
    return out;
  }

  /** เปิดใช้: สร้าง passkey ในโทรศัพท์ (ต้องเรียกจากการแตะปุ่มโดยตรง) */
  async function enroll() {
    if (!supported()) throw fail('UNSUPPORTED', 'เบราว์เซอร์นี้ยังใช้สแกนหน้าแทน PIN ไม่ได้');
    var cred = await w.navigator.credentials.create({ publicKey: {
      rp: { name: 'SN Kohlarn Super App' },
      user: { id: rand(16), name: 'sn-admin', displayName: 'SN Kohlarn แอดมิน' },
      challenge: rand(32),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' },
      timeout: 60000, extensions: { prf: { eval: { first: SALT } } } } });
    var ext = cred.getClientExtensionResults ? cred.getClientExtensionResults() : {};
    if (!ext.prf || ext.prf.enabled === false) throw fail('NO_PRF', 'โทรศัพท์เครื่องนี้ยังใช้สแกนหน้าแทน PIN ไม่ได้ (ต้อง iPhone iOS 18 ขึ้นไป หรือ Android ที่ใช้ Chrome)');
    var first = prfOf(cred) || await scan(new Uint8Array(cred.rawId));
    memKey = await keyFromPrf(first);
    writeVault({ id: b64(cred.rawId), items: {} });
    w.localStorage.removeItem(DECLINED);
  }

  async function unlockKey() {
    if (memKey) return memKey;
    var v = readVault(); if (!v) throw fail('OFF', 'ยังไม่ได้เปิดสแกนหน้า');
    memKey = await keyFromPrf(await scan(unb64(v.id)));
    return memKey;
  }
  /** เก็บ PIN (เข้ารหัส) — ต้องสแกนหน้าถ้ายังไม่ได้สแกนในหน้านี้ */
  async function save(name, pin) {
    var key = await unlockKey(), iv = rand(12);
    var ct = await w.crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, enc.encode(pin));
    var v = readVault(); if (!v) return;
    v.items = v.items || {}; v.items[name] = { iv: b64(iv), ct: b64(ct) }; writeVault(v);
  }
  /** สแกนหน้า → PIN ที่เก็บไว้ (ใส่ใน sessionStorage ให้หน้าเดิมใช้ต่อ) */
  async function unlock(name) {
    var v = readVault(), item = v && v.items && v.items[name];
    if (!item) throw fail('NO_ITEM', 'ยังไม่ได้เก็บ PIN นี้ไว้กับการสแกนหน้า');
    var key = await unlockKey();
    var pin = new TextDecoder().decode(await w.crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(item.iv) }, key, unb64(item.ct)));
    w.sessionStorage.setItem(name, pin);
    w.sessionStorage.setItem(FROM_FACE + ':' + name, '1');
    return pin;
  }
  function forget(name) { var v = readVault(); if (v && v.items) { delete v.items[name]; writeVault(v); } }
  function disable() { w.localStorage.removeItem(VAULT); memKey = null; }

  /** หลังบ้านตอบ PIN ผิด: ลบจาก session; ถ้า PIN นั้นมาจากการสแกนหน้า (PIN ถูกเปลี่ยน) ลบที่เก็บไว้ด้วย */
  function drop(name) {
    if (w.sessionStorage.getItem(FROM_FACE + ':' + name)) forget(name);
    w.sessionStorage.removeItem(FROM_FACE + ':' + name);
    w.sessionStorage.removeItem(name);
  }

  // ---------- กล่องถาม PIN (แทน prompt) ----------
  var CSS = '.snpin-bg{position:fixed;inset:0;z-index:9999;background:rgba(10,22,36,.55);display:flex;align-items:flex-end;justify-content:center;font-family:Kanit,"Noto Sans Thai",sans-serif}' +
    '.snpin{width:100%;max-width:420px;background:#fff;color:#17283d;border-radius:22px 22px 0 0;padding:22px 20px calc(20px + env(safe-area-inset-bottom));box-shadow:0 -10px 40px rgba(0,0,0,.25)}' +
    '@media(min-width:600px){.snpin-bg{align-items:center}.snpin{border-radius:22px}}' +
    '.snpin h3{margin:0 0 14px;font-size:19px;font-weight:600}.snpin p{margin:0 0 12px;color:#59697c;font-size:14px;line-height:1.5}' +
    '.snpin button{font:inherit;border:0;border-radius:14px;width:100%;min-height:52px;font-size:17px;font-weight:600;cursor:pointer;margin-top:10px}' +
    '.snpin .face{background:#172f48;color:#fff2d4}.snpin .ok{background:linear-gradient(111deg,#c9944d,#f5d895 50%,#d6a35a);color:#2a1c12}.snpin .ghost{background:#f3efe8;color:#59697c}' +
    '.snpin input{font:inherit;width:100%;box-sizing:border-box;font-size:22px;letter-spacing:.3em;text-align:center;padding:12px;border:1px solid #d6d3cc;border-radius:14px}' +
    '.snpin .err{color:#aa433b;font-size:14px;min-height:20px;margin-top:8px}';
  function styleOnce() {
    if (w.document.getElementById('snpin-style')) return;
    var s = w.document.createElement('style'); s.id = 'snpin-style'; s.textContent = CSS; w.document.head.appendChild(s);
  }
  function el(tag, cls, text) { var e = w.document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  /**
   * PIN สำหรับ [name]: ใน session แล้ว → ใช้เลย ; ไม่งั้นเปิดกล่อง: ปุ่มสแกนหน้า (ถ้าเก็บไว้) + ช่องกรอก PIN
   * กรอก PIN เองแล้ว → เก็บไว้กับการสแกนหน้า (ถ้าเปิดใช้) เมื่อหลังบ้านรับ PIN นั้นครั้งแรก (ดู accepted)
   */
  var open = {};
  function get(name, label, force) {
    var have = w.sessionStorage.getItem(name);
    if (have && !force) return Promise.resolve(have);
    if (open[name]) return open[name];          // กล่องเดิมยังเปิดอยู่ (เช่น หน้ารีเฟรชเอง) → ไม่เปิดซ้อน
    open[name] = ask(name, label).then(function (pin) { delete open[name]; return pin; });
    return open[name];
  }
  function ask(name, label) {
    return new Promise(function (resolve) {
      styleOnce();
      var bg = el('div', 'snpin-bg'), box = el('div', 'snpin'); bg.appendChild(box);
      box.appendChild(el('h3', '', label || 'กรอก PIN แอดมิน'));
      var err = el('div', 'err');
      function done(pin) { bg.remove(); resolve(pin || ''); }
      if (has(name)) {
        var face = el('button', 'face', '🙂 สแกนหน้าเพื่อปลดล็อก');
        face.type = 'button';
        face.onclick = function () {
          err.textContent = '';
          unlock(name).then(done, function (e) { err.textContent = e && e.name === 'NotAllowedError' ? 'สแกนไม่ผ่านหรือยกเลิก — ลองอีกครั้ง หรือกรอก PIN' : (e && e.message) || 'สแกนไม่สำเร็จ'; });
        };
        box.appendChild(face);
        box.appendChild(el('p', '', 'หรือกรอก PIN'));
      }
      var input = el('input'); input.type = 'password'; input.inputMode = 'numeric'; input.autocomplete = 'off'; input.setAttribute('aria-label', 'PIN');
      box.appendChild(input);
      var ok = el('button', 'ok', 'ตกลง'); ok.type = 'button';
      ok.onclick = function () {
        var pin = (input.value || '').trim(); if (!pin) { err.textContent = 'ยังไม่ได้กรอก PIN'; return; }
        w.sessionStorage.setItem(name, pin); w.sessionStorage.removeItem(FROM_FACE + ':' + name);
        typed[name] = true; done(pin);
      };
      input.onkeydown = function (e) { if (e.key === 'Enter') ok.onclick(); };
      var cancel = el('button', 'ghost', 'ยกเลิก'); cancel.type = 'button'; cancel.onclick = function () { done(''); };
      box.appendChild(ok); box.appendChild(err); box.appendChild(cancel);
      w.document.body.appendChild(bg);
      if (!has(name)) setTimeout(function () { try { input.focus(); } catch (e) {} }, 50);
    });
  }

  var typed = {};
  /** หลังบ้านรับ PIN ที่เพิ่งกรอกแล้ว: ถ้าเปิดสแกนหน้าอยู่ เก็บ PIN นี้ไว้ (เข้ารหัส) ; ถ้ายังไม่เปิดและเครื่องรองรับ ชวนเปิด */
  function accepted(name) {
    if (!typed[name]) return;
    typed[name] = false;
    var pin = w.sessionStorage.getItem(name); if (!pin) return;
    if (enabled()) { if (memKey) save(name, pin).catch(function () {}); else offer(name, pin, true); }
    else if (supported() && !w.localStorage.getItem(DECLINED)) offer(name, pin, false);
  }
  /** กล่องชวน: ต้องให้ผู้ใช้แตะเอง (โทรศัพท์บังคับ) */
  function offer(name, pin, already) {
    styleOnce();
    var bg = el('div', 'snpin-bg'), box = el('div', 'snpin'); bg.appendChild(box);
    box.appendChild(el('h3', '', already ? 'เก็บ PIN นี้ไว้กับการสแกนหน้า?' : 'ครั้งหน้าใช้สแกนหน้าแทนกรอก PIN?'));
    box.appendChild(el('p', '', 'ใช้ Face ID / สแกนหน้า / ลายนิ้วมือของโทรศัพท์เครื่องนี้ PIN ถูกเข้ารหัสเก็บในเครื่องนี้เท่านั้น ข้อมูลใบหน้าไม่ถูกส่งออกไปไหน'));
    var err = el('div', 'err');
    var yes = el('button', 'face', '🙂 เปิดใช้สแกนหน้า'); yes.type = 'button';
    yes.onclick = function () {
      err.textContent = '';
      (already ? Promise.resolve() : enroll()).then(function () { return save(name, pin); })
        .then(function () { bg.remove(); toast('เปิดใช้แล้ว ครั้งหน้ากดสแกนหน้าแทนกรอก PIN'); },
          function (e) { if (!already && enabled() && !has(name)) disable(); err.textContent = e && e.name === 'NotAllowedError' ? 'ยกเลิกหรือสแกนไม่ผ่าน' : (e && e.message) || 'เปิดใช้ไม่สำเร็จ'; });
    };
    var no = el('button', 'ghost', 'ไม่ตอนนี้'); no.type = 'button';
    no.onclick = function () { if (!already) w.localStorage.setItem(DECLINED, '1'); bg.remove(); };
    box.appendChild(yes); box.appendChild(err); box.appendChild(no);
    w.document.body.appendChild(bg);
  }
  function toast(text) {
    styleOnce();
    var t = el('div', '', text);
    t.style.cssText = 'position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:10000;background:#172f48;color:#fff2d4;padding:10px 16px;border-radius:12px;font:15px Kanit,sans-serif;max-width:90%';
    w.document.body.appendChild(t); setTimeout(function () { t.remove(); }, 3000);
  }

  w.SNPin = { supported: supported, enabled: enabled, has: has, enroll: enroll, save: save, unlock: unlock, forget: forget, disable: disable,
    drop: drop, get: get, accepted: accepted, offer: offer, _reset: function () { memKey = null; typed = {}; open = {}; } };
})(window);
