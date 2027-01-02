/* Precisely — bộ chấm Speaking theo BẬC QUYẾT ĐỊNH (31/12/2026). Mã đọc được, không minify.
 *
 * Thay hàm chấm cũ trong mocktest.js. Vì sao thay:
 *   - Bộ dò cũ không dò lỗi ngữ pháp nào, nên bài đủ dài luôn được 6.5 ngữ pháp dù sai liên tục.
 *   - Band phát âm cũ suy ra từ trôi chảy và ngữ pháp: một tiêu chí kéo tiêu chí khác (hiệu ứng hào quang).
 *   - Điểm cộng khi KHÔNG dò ra lỗi, không đo độ đa dạng của câu và từ.
 *
 * Cách chấm:
 *   1. Mỗi tiêu chí chấm riêng, chỉ bằng dấu hiệu của chính nó, và là band NGUYÊN.
 *   2. Đi từng bậc 4 → 5 → 6 → 7. Qua hết điều kiện của một bậc mới được lên. Thiếu dữ liệu = chưa qua.
 *      (Bảng mô tả công khai của IELTS yêu cầu đáp ứng đủ đặc điểm tích cực của mức được cho.)
 *   3. Đặc điểm chặn: không có câu phức → ngữ pháp tối đa 5; lỗi cơ bản lặp lại → tối đa 6.
 *   4. Phát âm chỉ có band khi đã nghe âm thanh. Chưa nghe thì để trống, không suy đoán.
 *   5. Band chung = trung bình các tiêu chí đã đo, làm tròn XUỐNG nửa band; ghi rõ là 3 hay 4 tiêu chí.
 *   6. Trần 7: chữ do trình duyệt nhận dạng không đủ căn cứ để cho 8 trở lên.
 *
 *   7. Âm thanh ồn (giọng nói hơn tiếng nền chưa tới 15 dB) hoặc bị vỡ tiếng thì không chấm phát âm và báo kém chắc chắn
 *      (mốc 15 dB theo Švec & Granqvist 2010, AJSLP 19: đó là mức tối thiểu cho đo giọng nói).
 *
 * NGƯỠNG CHƯA HIỆU CHUẨN với giám khảo. Đổi ngưỡng hoặc luật → đổi PHIEN_BAN và chạy lại tests/cham-speaking.test.mjs.
 */
(function (root) {
  'use strict';
  var PHIEN_BAN = 'speaking-bac@2026-12-31';
  var TRAN = 7;

  // ---------- đo ----------
  var tu = function (s) { return String(s || '').toLowerCase().replace(/[’‘]/g, "'").match(/[a-z]+(?:'[a-z]+)*/g) || []; };
  var dem = function (s, re) { return (s.match(re) || []).length; };
  var lam1 = function (x) { return Math.round(x * 10) / 10; };
  var so = function (x) { return String(lam1(x)).replace('.', ','); };
  var SNR_TOI_THIEU = 15, VO_TIENG = 0.01;
  var amKem = function (a) { return !a ? null : a.vo > VO_TIENG ? 'tiếng bị vỡ' : a.snr != null && a.snr < SNR_TOI_THIEU ? 'nơi nói quá ồn' : null; };

  // Đa dạng từ trên cửa sổ trượt 50 từ: không phụ thuộc độ dài bài như tỉ lệ từ khác nhau thông thường.
  function daDang(ws) {
    var W = 50; if (ws.length < W) return null;
    var t = 0, n = 0;
    for (var i = 0; i + W <= ws.length; i++) { t += new Set(ws.slice(i, i + W)).size / W; n++; }
    return t / n;
  }

  var thongDung = null;
  function laThongDung(w) {
    if (!thongDung) thongDung = new Set(root.PreciselyTuThongDung || []);
    if (thongDung.has(w)) return true;
    var g = w.replace(/'(s|re|ve|ll|d|m|t)$/, '');
    var thu = [g, g.replace(/s$/, ''), g.replace(/es$/, ''), g.replace(/ies$/, 'y'), g.replace(/ed$/, ''), g.replace(/d$/, ''), g.replace(/ing$/, ''), g.replace(/ing$/, 'e'), g.replace(/ly$/, ''), g.replace(/e?r$/, ''), g.replace(/er$/, 'e'), g.replace(/est$/, ''), g.replace(/ier$/, 'y'), g.replace(/(.)\1(ed|ing)$/, '$1')];
    return thu.some(function (x) { return thongDung.has(x); });
  }
  // Tên riêng không tính là từ ít gặp. Trình duyệt viết hoa tên riêng; đầu câu cũng viết hoa nên bỏ sót một ít.
  var DIA_DANH = new Set('hanoi vietnam vietnamese saigon danang hue haiphong hoalac dalat sapa facebook tiktok instagram youtube google ielts'.split(' '));
  function tuItGap(text) {
    if (!(root.PreciselyTuThongDung || []).length) return null;
    var hoa = new Set((String(text).match(/\b[A-Z][a-z]+/g) || []).map(function (x) { return x.toLowerCase(); }));
    var s = new Set();
    tu(text).forEach(function (w) { if (w.length > 3 && w.indexOf("'") < 0 && !hoa.has(w) && !DIA_DANH.has(w) && !laThongDung(w)) s.add(w); });
    return Array.from(s);
  }

  function lapLai(ws) {
    var n = 0, i = 0;
    var NHAN_MANH = { very: 1, really: 1, so: 1, no: 1, yes: 1, that: 1, had: 1 };
    while (i < ws.length) {
      var ok = false;
      for (var k = 3; k >= 1 && !ok; k--) {
        if (i + 2 * k > ws.length) continue;
        var a = ws.slice(i, i + k).join(' '), b = ws.slice(i + k, i + 2 * k).join(' ');
        if (a === b && !(k === 1 && NHAN_MANH[a])) { n++; i += k; ok = true; }
      }
      if (!ok) i++;
    }
    return n;
  }

  var NOI = ['because', 'so', 'but', 'although', 'though', 'however', 'for example', 'for instance', 'such as', 'on the other hand', 'on the one hand', 'on one hand', 'first of all', 'firstly', 'secondly', 'finally', 'also', 'besides', 'actually', "what's more", 'on top of that', 'as a result', 'that said', 'having said that', 'in fact', 'to be honest', 'overall', 'on balance', 'i mean', "i'd say", 'personally', 'whereas', 'while', 'as far as i know', 'in my opinion', 'for me', 'in addition', 'therefore', 'after that', 'and then', 'at first', 'in the end', 'especially', 'in particular', 'anyway', 'as for', 'mainly', 'plus', 'instead', 'otherwise'];
  var DEM = ['you know', 'basically', 'like i said', 'kind of', 'sort of', 'um', 'uh', 'er', 'erm', 'actually', 'so', 'i think', 'i mean', 'well'];
  function dauNoi(text, n) {
    var t = ' ' + tu(text).join(' ') + ' ';
    var co = NOI.filter(function (x) { return t.indexOf(' ' + x + ' ') >= 0; });
    var lamDung = DEM.map(function (x) { return { tu: x, lan: t.split(' ' + x + ' ').length - 1 }; })
      .filter(function (x) { return x.lan >= 4 && x.lan / n * 100 > (x.tu === 'so' ? 5 : 2.5); });
    return { co: co, lamDung: lamDung };
  }

  // Loại cấu trúc: đếm có mặt và số lần. Chỉ nhận mẫu khá chắc trên chữ không có dấu câu.
  var CAU_TRUC = [
    { key: 'ly_do', ten: 'mệnh đề lý do (because, since)', re: /\b(because(?! of)|since (i|we|they|he|she|it|there)\b)/g },
    { key: 'thoi_gian', ten: 'mệnh đề thời gian (when, while, until)', re: /\b(when|while|until|before|after|as soon as|whenever) (i|we|you|they|he|she|it|my|people|there)\b/g },
    { key: 'nhuong_bo', ten: 'nhượng bộ (although, even though)', re: /\b(although|even though|though|even if|despite|whereas)\b/g },
    { key: 'quan_he', ten: 'mệnh đề quan hệ (who, which, where)', re: /\b(?:[a-z]{3,}) (who|which|whose|where) (?!(?:is|are|do|does|did) (?:you|it|he|she|they)\b)[a-z']+/g },
    { key: 'danh_tu', ten: 'mệnh đề danh từ (that, what, whether, how)', re: /\b((think|believe|say|said|feel|know|realise|realize|hope|argue|argued|admit|concede|true|means?|sure|found|notice|heard|told me) that|whether|what (i|we|they|he|she|it|you|concerns|matters|makes|really)|how (i|we|they|he|she|it|much|many|to) [a-z']+)\b/g },
    { key: 'dieu_kien', ten: 'câu điều kiện (if, unless)', re: /\b((if|unless) [a-z']+ [a-z']+|had [a-z]+ (?:[a-z]+ ){0,2}[a-z]+(?:ed|en|ne) )/g },
    { key: 'bi_dong', ten: 'bị động', re: /\b(am|is|are|was|were|be|been|being)( [a-z]+ly)? (?!tired|interested|excited|bored|worried|married|supposed|used|scared|need|indeed)([a-z]{2,}ed|made|built|given|taken|known|seen|done|found|held|kept|sold|taught|written|spoken|driven|shown|sent|spent|lost|paid|put|left|told|born|cut|chosen|priced)\b/g },
    { key: 'hoan_thanh', ten: 'thì hoàn thành', re: /\b(have|has|had|i've|we've|they've|you've|he's|she's|it's)( [a-z]+ly| always| never| just| already| ever| also)? (been|gone|done|made|seen|had|become|taken|got|given|known|lived|worked|learned|learnt|studied|changed|helped|visited|tried|played|started|allowed|enabled|shifted|sprung|created|caused|soared|driven|evolved|reshaped|[a-z]{3,}ed)\b/g },
    { key: 'khuyet_thieu', ten: 'động từ khuyết thiếu nâng cao (would have, might be)', re: /\b(would|could|might|should|may) (not )?(have [a-z]+|be [a-z]+|[a-z]{3,})\b/g },
    { key: 'so_sanh', ten: 'so sánh', re: /\b((more|less) [a-z]+ than|[a-z]{3,}er than|the (most|least) [a-z]+|as [a-z]+ as|one of the [a-z]+est)\b/g },
    { key: 'ing_to', ten: 'động từ nguyên mẫu, V-ing làm bổ ngữ', re: /\b(enjoy|avoid|keep|mind|consider|spend [a-z]+|instead of|by|without|after|before) [a-z]{3,}ing\b|\b(allow|allowed|allows|enable|enabled|encourage|encouraged|help|helped|helps|want|wanted) (me|us|people|them|him|her|you|families|students|[a-z]+) to [a-z]+/g },
  ];
  var CAU_PHU = { ly_do: 1, thoi_gian: 1, nhuong_bo: 1, quan_he: 1, danh_tu: 1, dieu_kien: 1 };

  // Lỗi ngữ pháp cơ bản người Việt hay mắc. Ưu tiên CHÍNH XÁC hơn đủ: thà bỏ sót còn hơn báo oan.
  // `lech` = nhóm lỗi trong danh mục 42 mã. Mỗi luật có câu đúng tương ứng trong bài kiểm thử.
  var V_GOC = 'go|have|like|want|need|make|do|work|live|play|study|get|take|cook|teach|think|say|know|look|feel|give|buy|eat|watch|speak|help|come|love|try|learn|use|enjoy|run|write|read|tell|ask|seem|spend|become|start';
  var SAI = [
    { ma: 'GR-02', ten: 'Chia động từ với he, she, it', re: new RegExp("(?<!(?:let|make|makes|making|made|help|helped|see|saw|watch|hear|heard|does|did|do|can|will|would|could|should|might|may|must|if|that|suggest|and|or) )\\b(he|she|it) (always |usually |often |also |really |sometimes |never )?(" + V_GOC + ")\\b(?! (?:been|gone))", 'g'), sua: 'he/she/it + động từ thêm s (she cooks)' },
    { ma: 'GR-02', ten: "Dùng don't với he, she, it", re: /\b(he|she|it) (don't|do not|haven't got)\b/g, sua: "he/she/it doesn't" },
    { ma: 'GR-02', ten: 'Sai số ít, số nhiều của động từ be', re: /\b((?<!(?:of|the|with|for|about) )(they|we|you|people|children|students|many [a-z]+s) (is|was|has)|(he|she) (are|were not)|i (is|are|has))\b/g, sua: 'people are, they are, he is' },
    { ma: 'GR-02', ten: 'There is với danh từ số nhiều', re: /\bthere('s| is| was) (many|a lot of [a-z]+s|several|some [a-z]{3,}s|two|three|four|five)\b/g, sua: 'there are many…' },
    { ma: 'GR-01', ten: 'Quá khứ dùng động từ nguyên mẫu', re: new RegExp("\\b(yesterday|last (?:year|week|month|night|summer|weekend)|(?:two|three|four|five|ten) (?:years|days|months|weeks) ago) (i|we|he|she|they|my [a-z]+) (go|buy|have|see|eat|meet|make|take|come|visit|play|cook|watch|get|feel|is|are|am)\\b", 'g'), sua: 'yesterday I went' },
    { ma: 'GR-01', ten: "Didn't + động từ quá khứ", re: /\b(didn't|did not) (went|bought|had|saw|ate|met|made|took|came|got|felt|knew|thought|was|were|[a-z]{3,}(?:sted|nted|ked|yed|ved))\b/g, sua: "didn't go" },
    { ma: 'GR-01', ten: 'Hiện tại tiếp diễn với khoảng thời gian', re: /\b(i am|i'm|he is|he's|she is|she's|we are|we're|they are) [a-z]+ing (?:[a-z]+ ){0,4}(for (?:[a-z]+ )?(years|months|weeks)|since (i was|last|my childhood))\b/g, sua: 'I have been living here for ten years' },
    { ma: 'GR-07', ten: 'Very + động từ', re: /\b(i|we|they|he|she|people) very (like|love|want|enjoy|hate|need|appreciate|agree|likes|loves|wants)\b/g, sua: 'I really like' },
    { ma: 'GR-07', ten: 'Vị trí always, never', re: /\b(have|has) been (always|never|already|just)\b/g, sua: 'have always been' },
    { ma: 'GR-08', ten: 'Thiếu hoặc thừa động từ be', re: /\b((i am|i'm|we are|they are|you are) (agree|go|like|want|think|have|live|work|study|play|know)|(because|and|but) (is|are|was) (very|so|really|too|good|a|the)|(he|she|they|we) (very|so|really) (good|nice|kind|beautiful|happy|tired|busy|big|important))\b/g, sua: 'I agree; because it is very big; she is very kind' },
    { ma: 'GR-06', ten: 'Danh từ đếm được thiếu s', re: /\b(many|several|two|three|four|five|six|ten|these|those|a few) (thing|friend|people's|student|place|book|year|day|month|country|city|problem|reason|person|shop|car|house|way|kind|type|job|subject|hour|game|vegetable|teacher|language|time|animal|picture|movie|song)\b(?! (?:old|of|long|trip|flight|drive|course|journey|holiday|test))/g, sua: 'many friends, two years' },
    { ma: 'GR-06', ten: 'One of the + danh từ số ít', re: /\bone of (the|my) ([a-z]+est |most [a-z]+ |best |favourite |favorite )?(thing|friend|place|book|problem|reason|person|city|way|student|teacher|subject|hobby|country)\b/g, sua: 'one of my friends' },
    { ma: 'GR-06', ten: 'Danh từ không đếm được thêm s', re: /\b(informations|knowledges|advices|homeworks|equipments|furnitures|childrens|peoples)\b/g, sua: 'information, advice, children' },
    { ma: 'GR-06', ten: 'These kind of', re: /\b(these|those) (kind|type|sort) of\b/g, sua: 'these kinds of' },
    { ma: 'GR-10', ten: 'If + will hoặc would', re: /\bif (i|we|you|they|he|she|it|people) (will|would)( not)? (?!like\b|excuse\b)[a-z]+/g, sua: 'if I have money; if I had the chance' },
    { ma: 'GR-11', ten: 'So sánh kép', re: /\b(more (better|easier|bigger|cheaper|faster|worse|happier|smaller|higher|stronger|healthier|busier)|most (best|biggest|easiest))\b/g, sua: 'better, easier' },
    { ma: 'GR-12', ten: 'Lặp chủ ngữ', re: /\bmy (mother|father|mom|dad|friend|best friend|brother|sister|teacher|family|parents|grandmother|grandfather|boss) (he|she)\b|\bmy (family|parents) (they|it)\b/g, sua: 'my mother cooks (bỏ she)' },
    { ma: 'GR-05', ten: 'Động từ khuyết thiếu + to', re: /\b(can|must|should|could|will|would|might) to [a-z]+/g, sua: 'can speak (bỏ to)' },
    { ma: 'GR-05', ten: 'Thừa hoặc thiếu giới từ', re: /\b(discuss about|go to home|went to home|go to shopping|listen (music|english|songs|podcasts|the radio)|depend (the|my|your)|married with|contact with (me|him|her|them)|emphasi[sz]e on)\b/g, sua: 'discuss it, go home, listen to music' },
    { ma: 'GR-07', ten: 'Although đi cùng but', re: /\b(although|though) (?:[a-z']+ ){2,9}but\b/g, sua: 'chỉ dùng một trong hai: although hoặc but' },
    { ma: 'GR-03', ten: 'Thiếu mạo từ a, an', re: /\b(is|was|am|i'm|as|have|has|got|become|he's|she's) (very |really )?(good|big|small|beautiful|nice|great|important|difficult|interesting|famous) (job|city|house|place|person|student|teacher|friend|problem|car|book|idea|thing|day|example|country)\b/g, sua: 'a good job' },
    { ma: 'GR-03', ten: 'Every + danh từ số nhiều', re: /\b(every|each) (days|years|months|weeks|people|students|times)\b/g, sua: 'every day' },
  ];
  function loiNguPhap(text) {
    var t = tu(text).join(' ');
    var ra = [];
    SAI.forEach(function (l) {
      var m = t.match(l.re);
      if (m) ra.push({ ma: l.ma, ten: l.ten, lan: m.length, viDu: m[0].trim(), sua: l.sua });
    });
    return ra.sort(function (a, b) { return b.lan - a.lan; });
  }

  function cauTruc(text) {
    var t = tu(text).join(' ') + ' ';
    var co = CAU_TRUC.map(function (c) { return { key: c.key, ten: c.ten, lan: dem(t, c.re) }; }).filter(function (c) { return c.lan; });
    return { co: co, tong: co.reduce(function (a, c) { return a + c.lan; }, 0), phu: co.reduce(function (a, c) { return a + (CAU_PHU[c.key] ? c.lan : 0); }, 0) };
  }

  // ---------- đi bậc ----------
  // bac: [{band, dk: [{ten, dat, do, can, meo}]}]; dat = null nghĩa là chưa đo được.
  function diBac(bac) {
    var band = 4, qua = [], thieu = [];
    for (var i = 0; i < bac.length; i++) {
      var hong = bac[i].dk.filter(function (d) { return d.dat !== true; });
      if (hong.length) { thieu = hong; break; }
      band = bac[i].band; qua = bac[i].dk;
    }
    return { band: band, qua: qua, thieu: thieu, tiep: thieu.length ? bac[i].band : null };
  }
  function dk(ten, dat, giaTri, can, meo) { return { ten: ten, dat: dat, giaTri: giaTri, can: can, meo: meo }; }
  var it = function (x, nguong) { return x == null ? null : x >= nguong; };
  var nh = function (x, nguong) { return x == null ? null : x <= nguong; };

  function chamFC(d) {
    var a = d.audio, ph = a ? a.totalSec / 60 : 0;
    var dai = a && ph ? a.long / ph : null;
    var lam = d.noi.lamDung.map(function (x) { return '“' + x.tu + '” ' + x.lan + ' lần'; }).join(', ');
    var p = function (b, soTu) { var x = d.phan[b]; return x ? x.tb >= soTu : null; };
    var tbP = function (b) { return d.phan[b] ? Math.round(d.phan[b].tb) + ' từ/câu' : 'chưa đo'; };
    var tocDo = function (x) { return dk('Tốc độ nói', it(d.wpm, x), d.wpm + ' từ/phút', 'từ ' + x + ' từ/phút', 'Nói theo cụm 3–5 từ, đừng dừng giữa cụm.'); };
    var nghi = function (x) { return a ? dk('Khoảng lặng dài từ 2 giây', nh(dai, x), so(dai) + ' lần/phút', 'tối đa ' + x + ' lần/phút', 'Khi bí từ, nói vòng bằng từ dễ hơn thay vì dừng hẳn.') : null; };
    var bac = [
      { band: 5, dk: [dk('Nói đủ để hiểu ý', it(d.n, 90), d.n + ' từ', 'từ 90 từ', 'Trả lời mỗi câu ít nhất 3 câu.'), tocDo(80), nghi(6), dk('Từ nối khác nhau', it(d.noi.co.length, 2), d.noi.co.length + ' loại', 'từ 2 loại', 'Thêm because và for example vào mỗi câu trả lời.')] },
      { band: 6, dk: [dk('Nói dài ở Phần 2', d.phan[2] ? p(2, 110) : null, tbP(2), 'từ 110 từ', 'Kể theo bốn ý trên thẻ, mỗi ý hai câu.'), tocDo(100), nghi(3), dk('Từ nối khác nhau', it(d.noi.co.length, 4), d.noi.co.length + ' loại', 'từ 4 loại', 'Tập dùng on the other hand, as a result, in fact.'), dk('Lặp lại, nói lại', nh(d.lap100, 5), so(d.lap100) + '/100 từ', 'tối đa 5/100 từ', 'Nói xong cả cụm rồi mới sửa, đừng nhắc lại từ đầu câu.')] },
      { band: 7, dk: [a ? null : dk('Nghe được nhịp nói', null, 'không có âm thanh', 'cần ghi được âm thanh', 'Cho phép micro rồi thi lại.'), dk('Nói dài ở Phần 2', p(2, 170), tbP(2), 'từ 170 từ', 'Thêm một ví dụ cụ thể và cảm nghĩ cuối bài.'), dk('Phát triển ý ở Phần 3', p(3, 45), tbP(3), 'từ 45 từ/câu', 'Trả lời Phần 3 theo: ý kiến, lý do, ví dụ, ngoại lệ.'), tocDo(115), nghi(1), a ? dk('Nói liền mạch mỗi hơi', it(a.meanRun, 3), so(a.meanRun) + ' giây', 'từ 3 giây', 'Đọc to theo cụm, mỗi hơi một ý trọn vẹn.') : null, dk('Từ nối linh hoạt', it(d.noi.co.length, 7), d.noi.co.length + ' loại', 'từ 7 loại', 'Đổi cách mở câu: I’d say, what’s more, that said.'), dk('Không lạm dụng một từ đệm', d.noi.lamDung.length === 0, lam || 'không có', 'không từ nào lặp quá dày', 'Thay ' + (d.noi.lamDung[0] ? '“' + d.noi.lamDung[0].tu + '”' : 'từ đệm') + ' bằng một khoảng nghỉ ngắn.'), dk('Lặp lại, nói lại', nh(d.lap100, 2), so(d.lap100) + '/100 từ', 'tối đa 2/100 từ', 'Ghi âm và đếm số lần nhắc lại đầu câu.')] },
    ];
    return diBac(loc(bac));
  }
  function loc(bac) { return bac.map(function (b) { return { band: b.band, dk: b.dk.filter(Boolean) }; }); }

  function chamLR(d) {
    var ig = d.itGap ? d.itGap.length / d.n * 100 : null;
    var pt = function (x) { return x == null ? 'chưa đo' : Math.round(x * 100) + '%'; };
    var dd = function (x) { return dk('Từ không bị lặp (tính trên mỗi 50 từ)', it(d.mattr, x), pt(d.mattr), 'từ ' + Math.round(x * 100) + '%', 'Thay từ vừa dùng bằng cách nói khác, ví dụ this kind of place.'); };
    var gap = function (x) { return dk('Từ theo chủ đề, ít gặp hơn', it(ig, x), ig == null ? 'chưa đo' : so(ig) + '/100 từ', 'từ ' + x + '/100 từ', 'Học 3 cụm theo chủ đề rồi dùng ngay trong câu trả lời.'); };
    var loi = function (x) { return dk('Lỗi dùng từ dò được', nh(d.lx100, x), so(d.lx100) + '/100 từ', 'tối đa ' + x + '/100 từ', 'Sửa các cụm được đánh dấu ở phần từ vựng bên dưới.'); };
    return diBac([
      { band: 5, dk: [dd(0.62), gap(1), loi(6)] },
      { band: 6, dk: [dd(0.7), gap(2.5), loi(3)] },
      { band: 7, dk: [dd(0.73), gap(4), loi(1), dk('Không lặp từ quá chung', d.lapCoBan <= 1, d.lapCoBan ? d.lapCoBan + ' từ bị lặp' : 'không có', 'tối đa 1 từ', 'Thay good, very, thing bằng từ chính xác hơn.')] },
    ]);
  }

  function chamGRA(d) {
    var l = d.loi.reduce(function (a, x) { return a + x.lan; }, 0), l100 = l / d.n * 100;
    var lapLoi = d.loi.filter(function (x) { return x.lan >= 3; });
    var loai = d.cau.co.length, day = d.cau.phu / d.n * 100;
    var lo = function (x) { return dk('Lỗi cơ bản dò được', nh(l100, x), so(l100) + '/100 từ', 'tối đa ' + x + '/100 từ', d.loi[0] ? 'Sửa trước: ' + d.loi[0].ten.toLowerCase() + ' (' + d.loi[0].sua + ').' : ''); };
    var lc = function (x) { return dk('Loại cấu trúc câu', it(loai, x), loai + ' loại', 'từ ' + x + ' loại', 'Thêm một câu có which hoặc who, và một câu if.'); };
    var ra = diBac([
      { band: 5, dk: [lo(8), dk('Có câu phức', d.cau.phu >= 1, d.cau.phu + ' lần', 'ít nhất 1 lần', 'Nối hai câu ngắn bằng because hoặc when.')] },
      { band: 6, dk: [lo(3.5), lc(4), dk('Dùng câu phức thường xuyên', it(day, 1), so(day) + '/100 từ', 'từ 1/100 từ', 'Mỗi câu trả lời có ít nhất một mệnh đề phụ.')] },
      { band: 7, dk: [lo(1), lc(7), dk('Dùng câu phức thường xuyên', it(day, 2), so(day) + '/100 từ', 'từ 2/100 từ', 'Trộn câu ngắn và câu có mệnh đề phụ.'), dk('Không lỗi cơ bản nào lặp lại', lapLoi.length === 0, lapLoi.length ? lapLoi[0].ten + ' (' + lapLoi[0].lan + ' lần)' : 'không có', 'không lỗi nào từ 3 lần', lapLoi.length ? 'Sửa trước: ' + lapLoi[0].ten.toLowerCase() + ' (' + lapLoi[0].sua + ').' : '')] },
    ]);
    ra.loi100 = l100;
    if (!d.cau.phu && ra.band >= 5) ra.band = 5;
    return ra;
  }

  // Phát âm: chỉ chấm khi có kết quả thật từ âm thanh. Ngưỡng lấy theo bảng của LMS (server/ielts-speaking-azure.js).
  var GIAY_TOI_THIEU = 10;
  function chamPR(k, giay) {
    if (!k || !k.ok || k.mock || !(k.accuracy > 0) || !(giay >= GIAY_TOI_THIEU) || !(k.words || []).length) return null;
    var sai = (k.words || []).filter(function (w) { return w.error === 'Mispronunciation'; }).length / (giay / 60);
    var nd = k.prosody > 0 ? k.prosody : null;
    var ro = function (x) { return dk('Độ rõ của âm', it(k.accuracy, x), k.accuracy + '/100', 'từ ' + x, 'Luyện các âm yếu ở phần Luyện âm bên dưới.'); };
    var ng = function (x) { return dk('Nhịp và ngữ điệu', it(nd, x), nd == null ? 'chưa đo' : nd + '/100', 'từ ' + x, 'Nhấn từ mang nghĩa, lướt nhanh từ phụ.'); };
    var sa = function (x) { return dk('Từ phát âm sai', nh(sai, x), so(sai) + ' từ/phút', 'tối đa ' + x + ' từ/phút', 'Đọc lại từng từ cần sửa, chậm rồi nhanh dần.'); };
    return diBac([{ band: 5, dk: [ro(60), ng(50), sa(8)] }, { band: 6, dk: [ro(72), ng(65), sa(4)] }, { band: 7, dk: [ro(82), ng(75), sa(2)] }]);
  }

  // IELTS Speaking làm tròn XUỐNG nửa band: 5,25 → 5,0 và 4,75 → 4,5 (Nakatsuhara, Inoue & Taylor 2017,
  // IELTS Research Reports 2017/1, tr. 20). Khác quy tắc điểm chung bốn kỹ năng, vốn làm tròn .25 và .75 lên.
  function nuaBand(x) { return Math.floor(x * 2 + 1e-9) / 2; }
  // Nói ít thì không đủ căn cứ để cho band cao, dù từng chỉ số đẹp.
  function tranDoDai(n) { return n < 40 ? 4 : n < 150 ? 5 : n < 250 ? 6 : TRAN; }

  /** e: { transcript, wpm, words, allErrors, audio, parts:[{part,transcript}] }; phatAm: { kq, giay } hoặc null */
  function cham(e, phatAm) {
    var ws = tu(e.transcript), n = Math.max(e.words || ws.length, 1);
    var phan = {};
    (e.parts || []).forEach(function (p) {
      var x = phan[p.part] || (phan[p.part] = { cau: 0, tu: 0 });
      x.cau++; x.tu += tu(p.transcript).length; x.tb = x.tu / x.cau;
    });
    var lx = (e.allErrors || []).filter(function (x) { return /^LX/.test(x.code) && x.code !== 'LX-07' && x.code !== 'LX-08'; });
    var d = {
      n: n, wpm: e.wpm || 0, audio: e.audio || null, phan: phan, noi: dauNoi(e.transcript, n), lap100: lapLai(ws) / n * 100,
      mattr: daDang(ws), itGap: tuItGap(e.transcript), lx100: lx.reduce(function (a, x) { return a + x.count; }, 0) / n * 100,
      lapCoBan: (e.allErrors || []).filter(function (x) { return x.code === 'LX-07'; }).length,
      loi: loiNguPhap(e.transcript), cau: cauTruc(e.transcript),
    };
    var tran = tranDoDai(n);
    var pr = phatAm ? chamPR(phatAm.kq, phatAm.giay) : null;
    var tc = [
      { key: 'FC', name_vi: 'Trôi chảy và mạch lạc', name_en: 'Fluency & Coherence', kq: chamFC(d) },
      { key: 'LR', name_vi: 'Vốn từ vựng', name_en: 'Lexical Resource', kq: chamLR(d) },
      { key: 'GRA', name_vi: 'Ngữ pháp', name_en: 'Grammatical Range & Accuracy', kq: chamGRA(d) },
      { key: 'PR', name_vi: 'Phát âm', name_en: 'Pronunciation', kq: pr },
    ].map(function (c) {
      var k = c.kq;
      if (!k) return { key: c.key, name_vi: c.name_vi, name_en: c.name_en, band: null, qua: [], thieu: [], tiep: null };
      var b = Math.min(k.band, c.key === 'PR' ? TRAN : tran);
      return { key: c.key, name_vi: c.name_vi, name_en: c.name_en, band: b, bitran: b < k.band, tuSai: c.key === 'PR' ? Array.from(new Set(phatAm.kq.words.filter(function (w) { return w.error === 'Mispronunciation'; }).map(function (w) { return w.w; }))).slice(0, 8) : [], qua: k.qua, thieu: k.thieu, tiep: k.tiep };
    });
    var co = tc.filter(function (c) { return c.band != null; }), bs = co.map(function (c) { return c.band; });
    var overall = nuaBand(bs.reduce(function (a, b) { return a + b; }, 0) / bs.length);
    var co4 = co.length === 4, it250 = n < 250;
    var xem = [];
    if (it250) xem.push('bài nói ngắn (' + n + ' từ)');
    if (!e.audio) xem.push('không đo được nhịp nói');
    var kem = amKem(e.audio); if (kem) xem.push(kem);
    if (Math.max.apply(null, bs) - Math.min.apply(null, bs) >= 2) xem.push('các tiêu chí lệch nhau từ 2 band');
    var rong = !co4 || it250 || !e.audio || kem ? 1 : 0.5;
    // Một việc nên làm trước: tiêu chí thấp nhất còn đường lên, điều kiện đo được đầu tiên chưa đạt.
    var uu = co.filter(function (c) { return !c.bitran && c.thieu.some(function (x) { return x.dat === false && x.meo; }); }).sort(function (a, b) { return a.band - b.band; })[0];
    return {
      phienBan: PHIEN_BAN, overall: overall, low: Math.max(4, overall - rong), high: Math.min(TRAN + 0.5, overall + rong),
      criteria: tc, soTieuChi: co.length, canXem: xem, loi: d.loi, itGap: d.itGap || [], cauTruc: d.cau.co, tran: tran, thin: it250,
      viec: uu ? { tieuChi: uu.name_vi, dk: uu.thieu.filter(function (x) { return x.dat === false && x.meo; })[0], len: uu.tiep } : null,
    };
  }

  // Đưa lỗi ngữ pháp vào danh sách lỗi chung để thống kê theo 42 mã.
  function loiChoDanhMuc(text) {
    var g = {};
    loiNguPhap(text).forEach(function (x) { var y = g[x.ma] || (g[x.ma] = { code: x.ma, count: 0, before: x.viDu, after: x.sua, bandImpact: 0.5 }); y.count += x.lan; });
    return Object.keys(g).map(function (k) { return g[k]; });
  }

  // ---------- vẽ ----------
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function dong(d) {
    var k = d.dat === true ? '✓' : d.dat === false ? '✗' : '–';
    var loai = d.dat === true ? 'dat' : d.dat === false ? 'hong' : 'chua';
    var chu = d.dat === true ? 'Đạt' : d.dat === false ? 'Chưa đạt' : 'Chưa đo';
    return '<li class="cs-' + loai + '"><span class="cs-k" aria-label="' + chu + '">' + k + '</span><span><b>' + esc(d.ten) + ':</b> ' + esc(d.giaTri) + (d.dat === true ? '' : ' <span class="cs-can">(cần ' + esc(d.can.replace(/^cần /, '')) + ')</span>') + '</span></li>';
  }
  function theTieuChi(c, r, nutPR) {
    var dau = '<div class="crithead"><div class="critname">' + c.name_vi + '<span class="en2">' + c.name_en + '</span></div><div class="critband">' + (c.band == null ? '–' : (c.band === 4 && r.tran === 4 ? '≤4' : c.band)) + '</div></div>';
    if (c.band == null) return '<div class="crit" data-tc="' + c.key + '">' + dau + '<p class="cs-p">Chưa chấm, vì phát âm phải nghe âm thanh mới biết. Band chung hiện chỉ tính ba tiêu chí kia.</p>' + (nutPR || '') + '</div>';
    var h = '<div class="crit" data-tc="' + c.key + '">' + dau + '<div class="estbar"><div style="width:' + Math.round(c.band / 9 * 100) + '%"></div></div>';
    if (c.qua.length) h += '<details class="cs-d"><summary>Vì sao được ' + c.band + '</summary><ul class="cs-l">' + c.qua.map(dong).join('') + '</ul></details>';
    if (c.bitran) h += '<p class="cs-p">Bài nói quá ngắn nên chưa đủ căn cứ cho band cao hơn. Hãy nói dài hơn ở lần sau.</p>';
    else if (c.thieu.length) h += '<div class="planlab">Để lên ' + c.tiep + ', còn thiếu</div><ul class="cs-l">' + c.thieu.map(dong).join('') + '</ul>';
    else h += '<p class="cs-p">Đã qua mức cao nhất Precisely chấm được. Mức trên cần giáo viên nghe.</p>';
    if (c.key === 'GRA' && r.loi.length) h += '<div class="planlab">Lỗi tìm thấy trong bài</div><ul class="cs-l">' + r.loi.slice(0, 4).map(function (x) { return '<li><span class="cs-k">•</span><span><b>' + esc(x.ten) + '</b> (' + x.lan + ' lần): “' + esc(x.viDu) + '” → ' + esc(x.sua) + '</span></li>'; }).join('') + '</ul>';
    if (c.key === 'GRA') h += '<p class="cs-p cs-nho">Precisely chỉ nhận ra một số lỗi hay gặp. Không thấy lỗi ở đây chưa có nghĩa là bài không có lỗi.</p>';
    if (c.key === 'PR') h += (c.tuSai.length ? '<p class="cs-p">Từ cần đọc lại: ' + c.tuSai.map(esc).join(', ') + '.</p>' : '') + '<p class="cs-p cs-nho">Chấm từ một đoạn ngắn trong Phần 2, theo độ dễ hiểu, không chấm giọng vùng miền.</p>';
    if (c.key === 'LR' && r.itGap.length) h += '<p class="cs-p">Từ hay bạn đã dùng: ' + r.itGap.slice(0, 8).map(esc).join(', ') + '.</p>';
    return h + '</div>';
  }
  function ve(r, nutPR) {
    var f = function (x) { return x.toFixed(1).replace('.', ','); };
    return '<div class="lbl">BAND ƯỚC TÍNH · ESTIMATED BAND</div><div class="estbig">' + f(r.low) + '<span>–</span>' + f(r.high) + '</div>' +
      '<div class="estsub">Tính trên ' + r.soTieuChi + '/4 tiêu chí' + (r.soTieuChi < 4 ? ', chưa có phát âm' : '') + '</div>' +
      (r.viec ? '<div class="cs-viec"><b>Việc nên làm trước:</b> ' + esc(r.viec.dk.meo) + '<span class="cs-nho"> ' + esc(r.viec.tieuChi) + ', ' + esc(r.viec.dk.ten.toLowerCase()) + ': đang ' + esc(r.viec.dk.giaTri) + '.</span></div>' : '') +
      (r.canXem.length ? '<div class="estnote">Kết quả này kém chắc chắn hơn vì ' + r.canXem.map(esc).join('; ') + '. Nên nhờ giáo viên nghe lại.</div>' : '') +
      r.criteria.map(function (c) { return theTieuChi(c, r, nutPR); }).join('');
  }
  var CSS = '.cs-l{list-style:none;margin:6px 0 0;padding:0}.cs-l li{display:flex;gap:8px;padding:5px 0;font-size:.95rem;line-height:1.45}.cs-k{flex:0 0 16px;font-weight:700;text-align:center}.cs-dat .cs-k{color:var(--emerald)}.cs-hong .cs-k{color:var(--oxblood)}.cs-can{color:#6B5220}.cs-d summary{cursor:pointer;font-family:var(--fu);font-weight:600;font-size:.82rem;color:var(--sapphire);padding:8px 0}.cs-p{margin:8px 0 0;font-size:.95rem;line-height:1.5}.cs-nho{font-size:.88rem;color:#6B5220}.cs-viec{background:#fff;border-left:4px solid var(--emerald);border-radius:0 10px 10px 0;padding:12px 14px;margin:12px 0;line-height:1.5}.cs-viec .cs-nho{display:block;margin-top:4px}';

  /** Nối nút chấm phát âm từ chính bài nói. o: { e, box, clip, giay, doan, ge, fe, ye, pe, ue, we, xong } (hàm lấy từ mocktest.js) */
  function gan(o) {
    if (!document.getElementById('cs-css')) { var st = document.createElement('style'); st.id = 'cs-css'; st.textContent = CSS; document.head.appendChild(st); }
    var kem = amKem(o.doan);
    var nut = kem ? '<p class="cs-p cs-nho">Chưa chấm phát âm được vì ' + kem + '. Hãy ngồi gần micro hơn, ở chỗ yên tĩnh, rồi thi lại.</p>' : o.clip && o.giay < GIAY_TOI_THIEU ? '<p class="cs-p cs-nho">Phần 2 quá ngắn để chấm phát âm. Lần sau hãy nói ít nhất một phút.</p>' : o.clip ? '<div class="prondrill"><button class="pron-btn" id="csPhatAm">🎤 Chấm phát âm từ bài nói này</button><div class="pron-out" id="csPhatAmOut" aria-live="polite"></div><p class="cs-p cs-nho">Dùng ' + Math.round(o.giay) + ' giây trong Phần 2, trừ vào số phút nói của bạn.</p></div>' : '<p class="cs-p cs-nho">Lần này không có đoạn ghi âm để chấm. Cho phép micro rồi thi lại.</p>';
    o.box.innerHTML = ve(cham(o.e, null), nut);
    var b = document.getElementById('csPhatAm'), out = document.getElementById('csPhatAmOut');
    if (!b) return;
    b.addEventListener('click', function () {
      if (!o.ge()) {
        out.innerHTML = o.ye();
        out.querySelectorAll('[data-consent]').forEach(function (x) {
          x.addEventListener('click', function () {
            if (x.dataset.consent === 'yes') { o.fe(); out.innerHTML = ''; b.click(); }
            else out.innerHTML = '<div class="pronres">Không sao, ba tiêu chí kia vẫn giữ nguyên.</div>';
          });
        });
        return;
      }
      b.disabled = true; b.textContent = '⏳ Đang chấm…';
      var loi = function (m) { b.disabled = false; b.textContent = '🎤 Thử lại'; out.innerHTML = '<div class="pronres bad">' + m + '</div>'; };
      Promise.resolve(o.pe(o.clip, '')).then(function (k) {
        if (o.ue(k)) { b.disabled = false; b.textContent = '🎤 Chấm phát âm từ bài nói này'; out.innerHTML = o.we(k); return; }
        if (k && k.mock) return loi('Máy chấm phát âm chưa bật nên chưa có band phát âm.');
        var r = cham(o.e, { kq: k, giay: o.giay });
        if (r.criteria[3].band == null) return loi('Chưa nghe rõ đoạn này. Bạn thử lại hoặc thi lại ở nơi yên tĩnh hơn.');
        o.box.innerHTML = ve(r, '');
        o.xong(r);
        var pr = o.box.querySelector('[data-tc="PR"]'); if (pr) { pr.setAttribute('tabindex', '-1'); pr.focus(); }
      }).catch(function () { loi('Chưa chấm được. Bạn thử lại sau ít phút.'); });
    });
  }

  root.PreciselyCham = { PHIEN_BAN: PHIEN_BAN, cham: cham, chamPR: chamPR, amKem: amKem, loiNguPhap: loiNguPhap, loiChoDanhMuc: loiChoDanhMuc, cauTruc: cauTruc, lapLai: lapLai, nuaBand: nuaBand, ve: ve, gan: gan };
})(typeof window !== 'undefined' ? window : globalThis);
