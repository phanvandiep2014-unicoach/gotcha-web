/* Precisely — "Nói lại câu này": so sánh LẦN ĐẦU và LẦN MỚI NHẤT khi đọc lại một câu luyện phát âm (21/12/2026).
 *
 * Quyền lợi gói Laureate (Phan chốt 19/12: nâng cấp trải nghiệm chấm là quyền lợi của gói cao nhất).
 * Lớp CỘNG THÊM, không sửa bundle đã minify (mocktest.js): nạp TRƯỚC mocktest.js.
 *   - Bọc window.fetch: mỗi kết quả /api/pronounce THẬT (ok, không phải demo) được ghi theo câu luyện (refText).
 *   - Theo dõi ô kết quả .pron-out (nằm sau nút .pron-btn[data-drill]): khi một câu đã có ≥ 2 lần chấm,
 *     gắn thêm khối so sánh vào dưới kết quả.
 *   - Laureate: thấy đủ (điểm phát âm, độ chính xác, trôi chảy, ngữ điệu; từ đã sửa được; từ còn yếu).
 *     Người khác: thấy MỘT dòng thay đổi điểm phát âm, phần chi tiết bị làm mờ, kèm lời mời lên Laureate.
 *   - Mỗi lần đọc lại vẫn trừ phút nói như cũ (một lần chấm = một lần gọi Azure). Lớp này không gọi thêm máy chấm.
 * Không lưu bản ghi âm; lịch sử điểm chỉ giữ trong bộ nhớ của trang (tải lại trang là bắt đầu lại).
 */
(function (root) {
  'use strict';
  var MAX_LUOT = 10;
  var WR = 'https://writeright.unicoach.vn';

  // ---------- phần thuần (kiểm thử được trong Node) ----------
  function soSanh(dau, moi) {
    var chiSo = [['pron', 'Phát âm'], ['accuracy', 'Độ chính xác'], ['fluency', 'Độ trôi chảy'], ['prosody', 'Ngữ điệu']].map(function (k) {
      var a = Math.round(Number(dau[k[0]]) || 0), b = Math.round(Number(moi[k[0]]) || 0);
      return { key: k[0], label: k[1], truoc: a, sau: b, doi: b - a };
    });
    var yeu = function (w) { return (Number(w.accuracy) || 0) < 60 || (w.error && w.error !== 'None'); };
    var tuTruoc = {};
    (dau.words || []).forEach(function (w) { tuTruoc[String(w.w).toLowerCase()] = w; });
    var daSua = [], conYeu = [];
    (moi.words || []).forEach(function (w) {
      var k = String(w.w).toLowerCase(), t = tuTruoc[k];
      if (t && yeu(t) && !yeu(w)) daSua.push(w.w);
      else if (yeu(w)) conYeu.push(w.w);
    });
    return { chiSo: chiSo, daSua: daSua.slice(0, 8), conYeu: conYeu.slice(0, 8), tienBo: chiSo[0].doi };
  }
  function dau(n) { return n > 0 ? '+' + n : String(n); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function khoiLaureate(lich) {
    var s = soSanh(lich[0], lich[lich.length - 1]);
    var dong = s.chiSo.map(function (c) {
      var mau = c.doi > 0 ? 'nl-up' : c.doi < 0 ? 'nl-down' : 'nl-same';
      return '<tr><th scope="row">' + c.label + '</th><td>' + c.truoc + '</td><td>' + c.sau + '</td><td class="' + mau + '">' + dau(c.doi) + '</td></tr>';
    }).join('');
    var loi = s.tienBo > 0 ? 'Phát âm tăng ' + s.tienBo + ' điểm so với lần đầu. Giữ nhịp này!'
      : s.tienBo === 0 ? 'Điểm phát âm chưa đổi. Nghe lại câu mẫu, chú ý các từ tô đỏ rồi đọc lại.'
      : 'Lần này thấp hơn lần đầu. Đọc chậm hơn một chút, rõ từng âm cuối.';
    return '<div class="noilai" role="group" aria-label="So sánh lần đầu và lần mới nhất">' +
      '<div class="nl-head"><b>So với lần đầu</b> <span class="nl-badge">Laureate</span> <span class="nl-n">Lần 1 → lần ' + lich.length + '</span></div>' +
      '<table class="nl-tab"><thead><tr><th scope="col">Tiêu chí</th><th scope="col">Lần 1</th><th scope="col">Lần ' + lich.length + '</th><th scope="col">Thay đổi</th></tr></thead><tbody>' + dong + '</tbody></table>' +
      (s.daSua.length ? '<div class="nl-ok">✓ Đã sửa được: ' + s.daSua.map(esc).join(', ') + '</div>' : '') +
      (s.conYeu.length ? '<div class="nl-bad">Còn cần luyện: ' + s.conYeu.map(esc).join(', ') + '</div>' : '') +
      '<div class="nl-note">' + loi + ' Điểm do máy chấm Azure đưa ra, chỉ để tự luyện.</div></div>';
  }
  function khoiMoi(lich, info) {
    var s = soSanh(lich[0], lich[lich.length - 1]);
    var plan = info && info.enrolled ? 'laureate_hv' : 'laureate_monthly';
    return '<div class="noilai nl-lock" role="group" aria-label="So sánh lần đầu và lần mới nhất">' +
      '<div class="nl-head"><b>So với lần đầu:</b> phát âm ' + s.chiSo[0].truoc + ' → ' + s.chiSo[0].sau + ' (' + dau(s.tienBo) + ')</div>' +
      '<div class="nl-blur" aria-hidden="true"><table class="nl-tab"><tbody><tr><th>Độ chính xác</th><td>··</td><td>··</td></tr><tr><th>Độ trôi chảy</th><td>··</td><td>··</td></tr><tr><th>Từ đã sửa được</th><td>···</td><td></td></tr></tbody></table></div>' +
      '<div class="nl-up-cta">Xem đủ tiêu chí, từ đã sửa được và từ còn yếu ở gói <b>Laureate</b>' + (info && info.enrolled ? ' (học viên UNICOACH: 99.000đ/tháng)' : '') + '. ' +
      '<a class="nl-link" href="' + WR + '/pricing?plan=' + plan + '" target="_blank" rel="noopener">Xem gói Laureate</a></div></div>';
  }

  var api = { soSanh: soSanh, khoiLaureate: khoiLaureate, khoiMoi: khoiMoi };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  // ---------- phần trình duyệt ----------
  var win = root, doc = root.document;
  var lichSu = {};             // refText → [kết quả]
  var thongTin = null;          // Promise { laureate, enrolled }
  function track(name, data) { try { if (win.va) win.va('event', { name: name, data: data || {} }); } catch (e) { /* bỏ qua */ } }
  function layThongTin() {
    if (!thongTin) thongTin = win.fetch('/api/quota', { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; })
      .then(function (j) { return { laureate: j.laureate === true, enrolled: j.enrolled === true }; });
    return thongTin;
  }

  var css = doc.createElement('style');
  css.textContent =
    '.noilai{margin-top:8px;border:1px solid var(--gold-dark,#8a6d2b);border-radius:10px;padding:10px 12px;background:var(--ivory,#fbf8f1);font-size:.9rem}' +
    '.nl-head{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:6px}' +
    '.nl-badge{font-size:.72rem;background:var(--sapphire,#11183A);color:var(--gold-light,#E7CE8E);border-radius:10px;padding:1px 8px}' +
    '.nl-n{color:var(--gold-dark,#7a5f22);font-size:.8rem}' +
    '.nl-tab{border-collapse:collapse;width:100%;font-size:.88rem}.nl-tab th,.nl-tab td{padding:3px 6px;border-bottom:1px solid #e6dcc4;text-align:left}' +
    '.nl-tab td{text-align:right}.nl-up{color:#1E6B45;font-weight:700}.nl-down{color:#8B1E2B;font-weight:700}.nl-same{color:#5c4a22}' +
    '.nl-ok{margin-top:6px;color:#1E6B45}.nl-bad{margin-top:4px;color:#8B1E2B}.nl-note{margin-top:6px;font-size:.82rem;color:#5c4a22}' +
    '.nl-blur{filter:blur(3px);user-select:none;pointer-events:none;margin:4px 0}' +
    '.nl-up-cta{font-size:.86rem}.nl-link{color:var(--sapphire,#11183A);font-weight:700;text-decoration:underline}';
  (doc.head || doc.documentElement).appendChild(css);

  // 1. Ghi điểm mỗi lần chấm
  var goc = win.fetch;
  if (typeof goc === 'function') {
    win.fetch = function (url, opt) {
      var p = goc.apply(this, arguments);
      try {
        if (String(url).indexOf('/api/pronounce') !== -1 && opt && opt.method === 'POST') {
          var ref = ''; try { ref = JSON.parse(opt.body).refText || ''; } catch (e) { /* bỏ qua */ }
          p.then(function (r) { return r.clone().json(); }).then(function (j) {
            if (!j || !j.ok || j.mock || !ref) return;
            var l = lichSu[ref] = lichSu[ref] || [];
            l.push({ pron: j.pron, accuracy: j.accuracy, fluency: j.fluency, prosody: j.prosody, words: j.words || [] });
            if (l.length > MAX_LUOT) l.splice(1, 1);     // giữ lần đầu
            veLai(ref);
          }).catch(function () { /* bỏ qua */ });
        }
      } catch (e) { /* bỏ qua */ }
      return p;
    };
  }

  // 2. Gắn khối so sánh vào dưới kết quả mới (mocktest.js đặt innerHTML cho ô .pron-out sau khi chấm)
  function oCua(ref) {
    var bs = doc.querySelectorAll('.pron-btn');
    for (var i = 0; i < bs.length; i++) if ((bs[i].getAttribute('data-drill') || '') === ref) return bs[i].nextElementSibling;
    return null;
  }
  function veLai(ref) {
    var l = lichSu[ref];
    if (!l || l.length < 2) return;
    layThongTin().then(function (info) {
      var o = oCua(ref);
      if (!o || !o.querySelector('.pronres') || o.querySelector('.noilai')) return;
      o.insertAdjacentHTML('beforeend', info.laureate ? khoiLaureate(l) : khoiMoi(l, info));
      track(info.laureate ? 'noilai_compare' : 'upsell_view', { where: 'precisely_noilai', lan: l.length });
    });
  }
  // Kết quả đôi khi được vẽ SAU khi fetch xong: theo dõi thay đổi để gắn lại
  try {
    new MutationObserver(function (ms) {
      ms.forEach(function (m) {
        var o = m.target && m.target.classList && m.target.classList.contains('pron-out') ? m.target : null;
        if (!o) return;
        var b = o.previousElementSibling, ref = b && b.getAttribute('data-drill');
        if (ref && lichSu[ref] && lichSu[ref].length >= 2 && !o.querySelector('.noilai')) veLai(ref);
      });
    }).observe(doc.documentElement, { childList: true, subtree: true });
  } catch (e) { /* trình duyệt cũ: chỉ dựa vào veLai sau fetch */ }
  win.__preciselyNoiLai = { lichSu: lichSu };
})(typeof window !== 'undefined' ? window : this);
