/* Precisely · Chấm chi tiết như giám khảo (bản thử nghiệm).
 *
 * File viết tay, không qua bundler (mã nguồn TS của mocktest.js đã mất, nên phần mới để riêng ở đây
 * cho dễ đọc). mocktest.js chỉ gọi vào ba chỗ:
 *   - PrVAD gọi PreciselyExaminer.take(buffer, sampleRate) để giữ âm thanh 16 kHz trong bộ nhớ;
 *   - ct() gọi PreciselyExaminer.mount(el, answers, quickEstimate) ở màn kết quả.
 * Âm thanh chỉ rời máy khi học viên bấm "Chấm chi tiết" sau khi đồng ý.
 *
 * Luồng: mỗi câu trả lời → cắt đoạn ≤28 s tại chỗ im lặng nhất → /api/speaking-chunk (Azure nghe và
 * chấm phát âm) → ghép lời và mốc thời gian → đo độ trôi chảy → /api/speaking-grade (Claude chấm theo
 * band descriptors) → vẽ báo cáo. Lỗi ở bất kỳ bước nào: giữ bảng ước tính nhanh có sẵn bên dưới.
 */
(function (root) {
  "use strict";

  var RATE = 16000;
  var CONSENT_KEY = "precisely.examiner.consent.v1";
  var FILLERS = { um: 1, uh: 1, er: 1, erm: 1, ah: 1, hmm: 1, mm: 1, uhm: 1 };
  // Từ hay mở đầu một ý/mệnh đề: dừng ngay trước chúng là dừng ở ranh giới ý, không phải giữa cụm.
  var CLAUSE_START = { and: 1, but: 1, so: 1, because: 1, which: 1, when: 1, then: 1, well: 1, actually: 1, also: 1, however: 1, if: 1, although: 1, while: 1, or: 1, i: 1, we: 1, it: 1, they: 1, my: 1, this: 1, that: 1, there: 1, firstly: 1, secondly: 1, finally: 1 };

  // ---------------------------------------------------------------------------------------------
  // Phần thuần (test được bằng node): âm thanh, cắt đoạn, WAV, độ trôi chảy, bản chép có mốc giờ
  // ---------------------------------------------------------------------------------------------

  /** Một buffer Float32 ở tần số bất kỳ → Int16 16 kHz (trung bình khối, đủ cho nhận dạng giọng nói). */
  function take(f32, rate) {
    if (!f32 || !f32.length) return new Int16Array(0);
    var ratio = (rate || 48000) / RATE;
    var n = Math.max(1, Math.round(f32.length / ratio));
    var out = new Int16Array(n);
    for (var i = 0; i < n; i++) {
      var a = Math.floor(i * ratio), b = Math.min(f32.length, Math.max(a + 1, Math.floor((i + 1) * ratio)));
      var s = 0;
      for (var j = a; j < b; j++) s += f32[j];
      var v = s / (b - a);
      out[i] = v >= 1 ? 32767 : v <= -1 ? -32768 : Math.round(v * 32767);
    }
    return out;
  }

  function concat(chunks) {
    var len = 0, i;
    for (i = 0; i < chunks.length; i++) len += chunks[i].length;
    var out = new Int16Array(len), o = 0;
    for (i = 0; i < chunks.length; i++) { out.set(chunks[i], o); o += chunks[i].length; }
    return out;
  }

  /**
   * Cắt một câu trả lời thành các đoạn ≤ maxSec. Mỗi điểm cắt nằm trong [minSec, maxSec] tính từ đầu
   * đoạn, tại khung 100 ms yên nhất, để không cắt ngang một từ. Trả [[start, end], ...] theo mẫu.
   */
  function planChunks(pcm, maxSec, minSec) {
    maxSec = maxSec || 28; minSec = minSec || 12;
    var total = pcm.length, frame = RATE / 10, out = [], start = 0;
    while (total - start > maxSec * RATE) {
      var lo = start + minSec * RATE, hi = start + maxSec * RATE - frame, best = hi, bestE = Infinity;
      for (var f = lo; f <= hi; f += frame) {
        var e = 0;
        for (var k = f; k < f + frame; k++) e += pcm[k] * pcm[k];
        if (e < bestE) { bestE = e; best = f; }
      }
      var cut = best + frame / 2;
      out.push([start, cut]);
      start = cut;
    }
    if (total - start > RATE * 0.3) out.push([start, total]);
    return out;
  }

  /** Int16 16 kHz mono → WAV (Uint8Array). */
  function wavBytes(pcm) {
    var buf = new ArrayBuffer(44 + pcm.length * 2), dv = new DataView(buf);
    function str(o, s) { for (var i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); }
    str(0, "RIFF"); dv.setUint32(4, 36 + pcm.length * 2, true); str(8, "WAVE"); str(12, "fmt ");
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, RATE, true); dv.setUint32(28, RATE * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    str(36, "data"); dv.setUint32(40, pcm.length * 2, true);
    for (var i = 0; i < pcm.length; i++) dv.setInt16(44 + i * 2, pcm[i], true);
    return new Uint8Array(buf);
  }

  function b64(bytes) {
    if (typeof Buffer !== "undefined" && !root.btoa) return Buffer.from(bytes).toString("base64");
    var s = "", step = 0x8000;
    for (var i = 0; i < bytes.length; i += step) s += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    return root.btoa(s);
  }

  function mmss(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    var m = Math.floor(sec / 60), s = sec % 60;
    return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
  }
  function fromMmss(t) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(t || ""));
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  }
  var bare = function (w) { return String(w || "").toLowerCase().replace(/[^a-z']/g, ""); };

  /**
   * Gắn dấu câu của bản Display vào từng từ (Azure chấm theo bản lexical không dấu). Chỉ gắn khi số
   * từ hai bản khớp nhau; không khớp thì để trống, phần đo dừng sẽ dùng danh sách từ mở đầu ý.
   */
  function alignDisplay(words, display) {
    var toks = String(display || "").split(/\s+/).filter(Boolean);
    if (toks.length !== words.length) return words;
    return words.map(function (w, i) {
      var t = toks[i];
      return Object.assign({}, w, { shown: t, endsIdea: /[.,?!;:]["')]?$/.test(t) });
    });
  }

  /**
   * Từ có mốc thời gian (giây, tính từ đầu câu trả lời) → bản chép có [mm:ss] mỗi ~10 s và "(1.4s)"
   * trước mỗi chỗ dừng ≥0.5 s, cùng các số đo trôi chảy.
   */
  function analyse(words, durationSec) {
    var parts = [], nextMark = 0, pauses = 0, longPauses = 0, mid = 0, fillers = 0, repeats = 0, speak = 0;
    for (var i = 0; i < words.length; i++) {
      var w = words[i], prev = words[i - 1];
      if (w.start != null && w.start >= nextMark) { parts.push("[" + mmss(w.start) + "]"); nextMark = Math.floor(w.start / 10) * 10 + 10; }
      if (prev && w.start != null && prev.end != null) {
        var gap = w.start - prev.end;
        if (gap >= 0.5) {
          pauses++; if (gap >= 2) longPauses++;
          var atBoundary = prev.endsIdea || (!("endsIdea" in prev) && CLAUSE_START[bare(w.w)]);
          if (!atBoundary) mid++;
          parts.push("(" + gap.toFixed(1) + "s)");
        }
      }
      if (w.start != null && w.end != null) speak += Math.max(0, w.end - w.start);
      if (FILLERS[bare(w.w)]) fillers++;
      if (prev && bare(prev.w) && bare(prev.w) === bare(w.w)) repeats++;
      parts.push(w.shown || w.w);
    }
    var n = words.length, dur = durationSec || (n ? words[n - 1].end : 0) || 0;
    return {
      annotated: parts.join(" "),
      fluency: {
        words: n,
        wpm: dur > 0 ? Math.round(n / (dur / 60)) : null,
        articulationWpm: speak > 1 ? Math.round(n / (speak / 60)) : null,
        pauses: pauses, longPauses: longPauses, midClausePauses: mid,
        meanRunWords: +(n / (pauses + 1)).toFixed(1),
        fillers: fillers, repeats: repeats,
      },
    };
  }

  /** Câu không có âm thanh Azure: dùng bản chép của trình duyệt và số đo dừng của PrVAD. */
  function analyseBrowser(transcript, durationSec, vad) {
    var toks = String(transcript || "").split(/\s+/).filter(Boolean), n = toks.length, rep = 0, fil = 0;
    for (var i = 0; i < n; i++) { if (FILLERS[bare(toks[i])]) fil++; if (i && bare(toks[i]) === bare(toks[i - 1])) rep++; }
    var p = vad && vad.pauses != null ? vad.pauses : null;
    return {
      annotated: n ? "[00:00] " + toks.join(" ") : "",
      fluency: {
        words: n,
        wpm: durationSec > 0 ? Math.round(n / (durationSec / 60)) : null,
        articulationWpm: vad && vad.speakSec > 1 ? Math.round(n / (vad.speakSec / 60)) : null,
        pauses: p, longPauses: vad && vad.long != null ? vad.long : null, midClausePauses: null,
        meanRunWords: p != null ? +(n / (p + 1)).toFixed(1) : null,
        fillers: fil, repeats: rep,
      },
    };
  }

  /** Điểm phát âm của các đoạn → một câu trả lời (trọng số theo số giây). */
  function mergePron(chunks, words) {
    var sec = 0, acc = { pron: 0, accuracy: 0, fluency: 0, prosody: 0 }, phon = {};
    chunks.forEach(function (c) {
      if (!c.scores || c.scores.pron == null) return;
      var s = c.seconds || 1; sec += s;
      ["pron", "accuracy", "fluency", "prosody"].forEach(function (k) { acc[k] += (c.scores[k] != null ? c.scores[k] : c.scores.pron) * s; });
      (c.weakPhonemes || []).forEach(function (p) { var e = phon[p.p] || { s: 0, n: 0 }; e.s += p.acc * (p.n || 1); e.n += p.n || 1; phon[p.p] = e; });
    });
    if (!sec) return null;
    var weakWords = words.filter(function (w) { return w.acc != null && w.acc < 70; })
      .sort(function (a, b) { return a.acc - b.acc; }).slice(0, 8)
      .map(function (w) { return { w: w.w, t: mmss(w.start), acc: w.acc, err: w.err }; });
    var weakPhonemes = Object.keys(phon).map(function (p) { return { p: p, acc: Math.round(phon[p].s / phon[p].n), n: phon[p].n }; })
      .sort(function (a, b) { return a.acc - b.acc; }).slice(0, 6);
    return {
      pron: Math.round(acc.pron / sec), accuracy: Math.round(acc.accuracy / sec),
      fluency: Math.round(acc.fluency / sec), prosody: Math.round(acc.prosody / sec),
      seconds: Math.round(sec), weakWords: weakWords, weakPhonemes: weakPhonemes,
    };
  }

  // ---------------------------------------------------------------------------------------------
  // Mạng
  // ---------------------------------------------------------------------------------------------

  function postJson(url, body) {
    return fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j.httpStatus = r.status; return j; }); });
  }

  /**
   * Nghe một câu trả lời. state.stopAudio = true sau khi hết hạn mức phút nói: các câu sau dùng bản
   * chép của trình duyệt. Trả { source, words, pron, chunks, mock }.
   */
  function listenAnswer(ans, state) {
    var pcm = ans.pcm16;
    if (!pcm || pcm.length < RATE || state.stopAudio) return Promise.resolve({ source: "browser" });
    var plan = planChunks(pcm), words = [], chunks = [], mock = false, i = 0;
    function next() {
      if (i >= plan.length) return Promise.resolve();
      var seg = plan[i++], offset = seg[0] / RATE;
      var hint = i === 1 ? ans.transcript : "";
      return postJson("/api/speaking-chunk", { audio: b64(wavBytes(pcm.subarray(seg[0], seg[1]))), hintText: hint }).then(function (r) {
        if (r.httpStatus === 429) { state.stopAudio = true; state.quotaMessage = r.message || "Đã hết phút chấm phát âm."; throw new Error("quota"); }
        if (!r.ok) throw new Error(r.reason || "chunk_failed");
        if (r.mock) mock = true;
        var ws = alignDisplay(r.words || [], r.text).map(function (w) {
          return Object.assign({}, w, { start: w.start != null ? +(w.start + offset).toFixed(2) : null, end: w.end != null ? +(w.end + offset).toFixed(2) : null });
        });
        words = words.concat(ws);
        chunks.push(r);
        return next();
      });
    }
    return next().then(function () {
      if (!words.length) return { source: "browser" };
      return { source: "azure", words: words, chunks: chunks, pron: mergePron(chunks, words), mock: mock };
    }).catch(function (e) {
      if (e && e.message !== "quota") state.failures = (state.failures || 0) + 1;
      return { source: "browser" };
    });
  }

  // ---------------------------------------------------------------------------------------------
  // Giao diện
  // ---------------------------------------------------------------------------------------------

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }

  var CSS = ".px-exam{margin:18px 0;padding:16px;border:1px solid rgba(127,127,127,.3);border-radius:12px}" +
    ".px-exam h3{margin:0 0 6px}.px-exam .px-dim{opacity:.7;font-size:.9em}.px-exam .px-consent{display:flex;gap:8px;align-items:flex-start;margin:10px 0}" +
    ".px-exam .px-over{font-size:2.2em;font-weight:700}.px-exam .px-crit{border-top:1px solid rgba(127,127,127,.25);padding:10px 0}" +
    ".px-exam .px-crithead{display:flex;justify-content:space-between;font-weight:600}.px-exam .px-ev{margin:6px 0 6px 0;padding-left:0;list-style:none}" +
    ".px-exam .px-ev li{margin:4px 0}.px-exam .px-ev .px-s{color:#2e7d32}.px-exam .px-ev .px-i{color:#c62828}" +
    ".px-exam .px-t{font-family:monospace;border:1px solid rgba(127,127,127,.4);border-radius:6px;padding:0 5px;margin-right:4px;cursor:pointer;background:none;color:inherit}" +
    ".px-exam table{width:100%;border-collapse:collapse;font-size:.92em}.px-exam td,.px-exam th{border-bottom:1px solid rgba(127,127,127,.2);padding:5px;text-align:left;vertical-align:top}" +
    ".px-exam .px-q{font-style:italic}.px-exam .px-model{white-space:pre-wrap;background:rgba(127,127,127,.08);padding:8px;border-radius:8px}" +
    ".px-exam .px-warn{background:rgba(255,193,7,.15);padding:8px;border-radius:8px;margin:8px 0}.px-exam .px-prog{margin:8px 0}";

  function ensureCss() {
    if (document.getElementById("px-exam-css")) return;
    var st = document.createElement("style"); st.id = "px-exam-css"; st.textContent = CSS; document.head.appendChild(st);
  }

  var CRIT_NAMES = {
    FC: "Độ trôi chảy & mạch lạc", LR: "Vốn từ vựng", GRA: "Ngữ pháp: độ đa dạng & chính xác", P: "Phát âm",
  };
  var CRIT_EN = { FC: "Fluency & Coherence", LR: "Lexical Resource", GRA: "Grammatical Range & Accuracy", P: "Pronunciation" };

  function timeBtn(answer, time) {
    if (!time) return "";
    return '<button type="button" class="px-t" data-a="' + esc(answer) + '" data-t="' + esc(time) + '" title="Nghe lại đoạn này">▶ ' +
      "C" + esc(answer) + " " + esc(time) + "</button>";
  }

  function renderReport(rep, ctx) {
    var c = rep.criteria, h = [];
    h.push('<div class="px-dim">ĐIỂM CHẤM CHI TIẾT · AI EXAMINER</div>');
    h.push('<div class="px-over">' + (rep.overall != null ? rep.overall.toFixed(1) : "–") + '</div>');
    h.push("<p>" + esc(rep.summary_vi) + "</p>");
    if (ctx.mock) h.push('<div class="px-warn">Đây là bản giả lập để xem giao diện: máy chủ chưa bật Azure hoặc Claude, điểm chưa phải điểm chấm thật.</div>');
    if (ctx.notes.length) h.push('<div class="px-warn">' + ctx.notes.map(esc).join("<br>") + "</div>");
    ["FC", "LR", "GRA", "P"].forEach(function (k) {
      var x = c[k]; if (!x) return;
      h.push('<div class="px-crit"><div class="px-crithead"><span>' + CRIT_NAMES[k] + ' <span class="px-dim">· ' + CRIT_EN[k] +
        (k === "P" && !x.heard ? " · chưa nghe âm thanh, ước tính gián tiếp" : "") + "</span></span><span>" + x.band.toFixed(1) + "</span></div>");
      h.push("<div>" + esc(x.summary_vi) + "</div>");
      if (x.evidence.length) {
        h.push('<ul class="px-ev">' + x.evidence.map(function (e) {
          return '<li><span class="' + (e.kind === "strength" ? "px-s" : "px-i") + '">' + (e.kind === "strength" ? "✓" : "✗") + "</span> " +
            timeBtn(e.answer, e.time) + '<span class="px-q">“' + esc(e.quote) + "”</span> " + esc(e.note_vi) + "</li>";
        }).join("") + "</ul>");
      }
      if (x.why_not_higher_vi) h.push("<div><b>Vì sao chưa lên " + Math.min(9, x.band + 0.5).toFixed(1) + ":</b> " + esc(x.why_not_higher_vi) + "</div>");
      if (x.next_step_vi) h.push("<div><b>Bài tập tiếp theo:</b> " + esc(x.next_step_vi) + "</div>");
      h.push("</div>");
    });
    if (ctx.fluencyRows.length) {
      h.push("<h3>Nhịp nói từng câu</h3><table><tr><th>Câu</th><th>Tốc độ</th><th>Dừng ≥0.5s</th><th>Dừng giữa cụm</th><th>Từ đệm</th><th>Lặp/sửa</th></tr>" +
        ctx.fluencyRows.join("") + "</table>");
      h.push('<div class="px-dim">Tốc độ tự nhiên khi thi khoảng 120–150 từ/phút. Dừng ở cuối ý là bình thường; dừng giữa một cụm từ cho thấy đang tìm từ.</div>');
    }
    if (rep.errors.length) {
      h.push("<h3>Lỗi cần sửa</h3><table><tr><th>Mã</th><th>Bạn nói</th><th>Nên nói</th><th>Giải thích</th></tr>" + rep.errors.map(function (e) {
        return "<tr><td>" + esc(e.code) + "</td><td>" + timeBtn(e.answer, e.time) + '<span class="px-q">' + esc(e.quote) + "</span></td><td>" + esc(e.correction) + "</td><td>" + esc(e.explain_vi) + "</td></tr>";
      }).join("") + "</table>");
    }
    if (ctx.weakWords.length) {
      h.push("<h3>Từ phát âm chưa rõ</h3><div>" + ctx.weakWords.map(function (w) {
        return timeBtn(w.answer, w.t) + "<b>" + esc(w.w) + "</b> " + esc(w.acc) + "/100";
      }).join(" · ") + "</div>");
    }
    if (rep.parts.length) {
      h.push("<h3>Nhận xét theo Part</h3>" + rep.parts.map(function (p) { return "<p><b>Part " + p.part + ":</b> " + esc(p.comment_vi) + "</p>"; }).join(""));
    }
    if (rep.model_answers.length) {
      h.push("<h3>Câu trả lời mẫu cao hơn một band</h3>" + rep.model_answers.map(function (m) {
        var q = ctx.questions[m.answer - 1] || "";
        return "<p><b>Câu " + m.answer + (m.target_band ? " · band " + m.target_band.toFixed(1) : "") + ":</b> " + esc(q) + '</p><div class="px-model">' + esc(m.text) +
          "</div><p>" + esc(m.what_changed_vi) + "</p>";
      }).join(""));
    }
    if (rep.caveats_vi) h.push('<p class="px-dim">' + esc(rep.caveats_vi) + "</p>");
    h.push('<p class="px-dim">Điểm do AI ước tính theo mô tả band công khai của IELTS, không phải điểm thi chính thức. Bảng ước tính nhanh bên dưới chỉ để tham khảo.</p>');
    return h.join("");
  }

  /** Nghe lại: mỗi câu trả lời thành một WAV trong máy, phát từ mốc giây. Không tải lên đâu cả. */
  function makePlayer(answers) {
    var urls = {}, audio = null;
    return function (answerNo, time) {
      var a = answers[answerNo - 1], sec = fromMmss(time);
      if (!a || !a.pcm16 || sec == null) return;
      if (!urls[answerNo]) urls[answerNo] = URL.createObjectURL(new Blob([wavBytes(a.pcm16)], { type: "audio/wav" }));
      if (audio) audio.pause();
      audio = new Audio(urls[answerNo]);
      audio.addEventListener("loadedmetadata", function () { audio.currentTime = Math.max(0, sec - 1); audio.play().catch(function () {}); }, { once: true });
      setTimeout(function () { if (audio) audio.pause(); }, 9000);
    };
  }

  function mount(el, rawAnswers, quick) {
    if (!el || !root.fetch) return;
    ensureCss();
    var answers = (rawAnswers || []).map(function (m) {
      var pcm = m.audio && m.audio.pcm ? concat(m.audio.pcm) : null;
      return { part: m.part, question: m.prompt || "", transcript: String(m.transcript || "").trim(), durationSec: m.durationSec || 0, vad: m.audio, pcm16: pcm };
    }).filter(function (a) { return a.transcript || (a.pcm16 && a.pcm16.length > RATE); });
    if (!answers.length) return;
    var hasAudio = answers.some(function (a) { return a.pcm16 && a.pcm16.length > RATE; });
    var agreed = false;
    try { agreed = root.localStorage.getItem(CONSENT_KEY) === "1"; } catch (e) {}

    el.innerHTML = '<section class="px-exam"><h3>Chấm chi tiết như giám khảo <span class="px-dim">· thử nghiệm</span></h3>' +
      "<p>Giám khảo AI nghe lại toàn bài, chấm 4 tiêu chí IELTS theo mô tả band, trích đúng câu bạn nói kèm mốc thời gian, chỉ lỗi và viết câu mẫu cao hơn một band. Mất khoảng 1–2 phút.</p>" +
      '<label class="px-consent"><input type="checkbox" id="pxAgree"' + (agreed ? " checked" : "") + "> <span>" +
      (hasAudio ? "Mình đồng ý gửi bản ghi âm bài thi này tới Microsoft Azure để nghe và chấm phát âm, và gửi bản chép lời tới Anthropic (Claude) để chấm theo tiêu chí. " : "Mình đồng ý gửi bản chép lời bài thi này tới Anthropic (Claude) để chấm theo tiêu chí. ") +
      "Precisely không lưu bản ghi âm. Nếu bạn dưới 18 tuổi, hãy hỏi bố mẹ trước nhé.</span></label>" +
      '<button class="btn-primary" id="pxGo"' + (agreed ? "" : " disabled") + ">Chấm chi tiết →</button>" +
      '<div class="px-prog" id="pxProg"></div><div id="pxOut"></div></section>';
    var box = el.querySelector(".px-exam"), go = el.querySelector("#pxGo"), prog = el.querySelector("#pxProg"), out = el.querySelector("#pxOut");
    el.querySelector("#pxAgree").addEventListener("change", function (ev) {
      go.disabled = !ev.target.checked;
      try { ev.target.checked ? root.localStorage.setItem(CONSENT_KEY, "1") : root.localStorage.removeItem(CONSENT_KEY); } catch (e) {}
    });
    var play = makePlayer(answers);
    box.addEventListener("click", function (ev) {
      var b = ev.target.closest && ev.target.closest(".px-t");
      if (b) play(Number(b.getAttribute("data-a")), b.getAttribute("data-t"));
    });

    go.addEventListener("click", function () {
      go.disabled = true; out.innerHTML = "";
      var state = {}, results = [], idx = 0;
      function listenNext() {
        if (idx >= answers.length) return Promise.resolve();
        var a = answers[idx];
        prog.textContent = "Đang nghe câu " + (idx + 1) + "/" + answers.length + "…";
        return listenAnswer(a, state).then(function (r) { results[idx++] = r; return listenNext(); });
      }
      listenNext().then(function () {
        prog.textContent = "Giám khảo đang chấm… (có thể mất 1–2 phút, đừng đóng trang)";
        var payload = answers.map(function (a, i) {
          var r = results[i] || { source: "browser" };
          var an = r.source === "azure" ? analyse(r.words, a.durationSec) : analyseBrowser(a.transcript, a.durationSec, a.vad);
          return { part: a.part, question: a.question, transcript: r.source === "azure" ? r.words.map(function (w) { return w.shown || w.w; }).join(" ") : a.transcript,
            annotated: an.annotated, source: r.source, durationSec: a.durationSec, fluency: an.fluency, pron: r.pron || null };
        });
        return postJson("/api/speaking-grade", { answers: payload }).then(function (g) { return { g: g, payload: payload }; });
      }).then(function (x) {
        var g = x.g, payload = x.payload;
        prog.textContent = "";
        if (!g.ok) {
          out.innerHTML = '<div class="px-warn">' + esc(g.message || "Chưa chấm được bài này.") + " Bảng ước tính nhanh bên dưới vẫn dùng được.</div>";
          go.disabled = false; go.textContent = "Thử chấm lại →";
          return;
        }
        var notes = [];
        if (state.quotaMessage) notes.push(state.quotaMessage + " Các câu còn lại được chấm từ bản chép của trình duyệt, nên phần phát âm của các câu đó chưa được nghe.");
        if (state.failures) notes.push("Có " + state.failures + " câu máy nghe bị lỗi, đã dùng bản chép của trình duyệt cho các câu đó.");
        if (!payload.some(function (p) { return p.source === "azure"; })) notes.push("Bài này chưa được nghe bằng máy chấm phát âm, nên điểm phát âm chỉ là ước tính gián tiếp.");
        var weakWords = [];
        results.forEach(function (r, i) { if (r && r.pron) r.pron.weakWords.slice(0, 3).forEach(function (w) { weakWords.push(Object.assign({ answer: i + 1 }, w)); }); });
        var fluencyRows = payload.map(function (p, i) {
          var f = p.fluency;
          return "<tr><td>" + (i + 1) + " · P" + p.part + "</td><td>" + (f.wpm != null ? f.wpm + " từ/phút" : "–") + "</td><td>" + (f.pauses != null ? f.pauses + (f.longPauses ? " (" + f.longPauses + " dài)" : "") : "–") +
            "</td><td>" + (f.midClausePauses != null ? f.midClausePauses : "–") + "</td><td>" + f.fillers + "</td><td>" + f.repeats + "</td></tr>";
        });
        out.innerHTML = renderReport(g.report, {
          mock: g.mock || results.some(function (r) { return r && r.mock; }),
          notes: notes, weakWords: weakWords.slice(0, 10), fluencyRows: fluencyRows,
          questions: answers.map(function (a) { return a.question; }),
        });
        go.style.display = "none";
        el.querySelector(".px-consent").style.display = "none";
        try { root.localStorage.setItem("precisely.examiner.last.v1", JSON.stringify({ overall: g.report.overall, day: new Date().toISOString().slice(0, 10), quick: quick && quick.overall })); } catch (e) {}
      }).catch(function () {
        prog.textContent = "";
        out.innerHTML = '<div class="px-warn">Mạng bị gián đoạn nên chưa chấm được. Bảng ước tính nhanh bên dưới vẫn dùng được.</div>';
        go.disabled = false; go.textContent = "Thử chấm lại →";
      });
    });
  }

  root.PreciselyExaminer = {
    take: take, mount: mount,
    _core: { take: take, concat: concat, planChunks: planChunks, wavBytes: wavBytes, analyse: analyse, analyseBrowser: analyseBrowser,
      alignDisplay: alignDisplay, mergePron: mergePron, mmss: mmss, fromMmss: fromMmss, renderReport: renderReport, RATE: RATE },
  };
})(typeof window !== "undefined" ? window : globalThis);
