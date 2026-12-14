// Chấm chi tiết (giám khảo AI): kiểm tra phần quy tắc, endpoint ở chế độ giả lập và phần xử lý âm
// thanh phía trình duyệt. Không gọi Azure hay Claude thật: không tốn tiền, không cần key.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import {
  toHalf, ieltsOverall, azureBand, sanitizeAnswers, finalizeReport, mockRawReport,
  buildUserContent, REPORT_SCHEMA, SYSTEM_PROMPT, ERROR_CODES, LIMITS,
} from "../api/_lib/examiner-rules.js";
import { normalizeAssessment, mockChunk } from "../api/_lib/azure-speech.js";
import { wavSeconds } from "../api/_lib/quota-rules.js";

delete process.env.ANTHROPIC_API_KEY; delete process.env.AZURE_SPEECH_KEY; delete process.env.DATABASE_URL;

let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log("ok -", name); };

const words = (k) => Array.from({ length: k }, (_, i) => "word" + (i % 97)).join(" ");
const ans = (o = {}) => ({ part: 1, question: "Do you like music?", transcript: words(o.words ?? 120), source: o.source ?? "azure",
  durationSec: 40, fluency: { words: o.words ?? 120, wpm: 130 }, pron: o.pron === undefined ? { pron: 72, accuracy: 70, fluency: 75, prosody: 68, seconds: 40 } : o.pron });
const rawWith = (b, extra = {}) => ({
  criteria: Object.fromEntries(["FC", "LR", "GRA", "P"].map((k) => [k, { band: b[k], evidence: [{ answer: 1, time: "00:05", quote: "x", kind: "issue", note_vi: "n" }, { answer: 9, time: "00:05", quote: "bad", kind: "issue", note_vi: "" }], summary_vi: "s", why_not_higher_vi: "w", next_step_vi: "n" }])),
  errors: [{ code: "GR-03", answer: 1, time: "0:07", quote: "q", correction: "c", explain_vi: "e" }, { code: "ZZ-99", answer: 1, time: "bad", quote: "q", correction: "c", explain_vi: "e" }],
  parts: [{ part: 1, comment_vi: "p1" }, { part: 7, comment_vi: "x" }],
  model_answers: [{ answer: 1, target_band: 6.3, text: "m", what_changed_vi: "w" }],
  summary_vi: "tóm tắt", caveats_vi: "", ...extra,
});

await t("toHalf: làm tròn 0.5 và kẹp 1–9", () => {
  assert.equal(toHalf(6.3), 6.5); assert.equal(toHalf(6.2), 6); assert.equal(toHalf(12), 9); assert.equal(toHalf(-1), 1); assert.equal(toHalf("x"), null);
});
await t("band tổng theo quy tắc IELTS (.25 lên .5, .75 lên số nguyên)", () => {
  assert.equal(ieltsOverall([6, 6, 6, 6.5]), 6);
  assert.equal(ieltsOverall([6, 6, 6.5, 6.5]), 6.5);
  assert.equal(ieltsOverall([6.5, 6.5, 7, 7]), 7);
  assert.equal(ieltsOverall([7, 7, 7, 6.5]), 7);
  assert.equal(ieltsOverall([5, 5.5, 6, 6]), 5.5);
});
await t("azureBand khớp bảng của /api/pronounce", () => {
  assert.equal(azureBand(92), 8); assert.equal(azureBand(70), 6.5); assert.equal(azureBand(50), 5); assert.equal(azureBand(10), 4);
});
await t("sanitizeAnswers: bỏ trường lạ, cắt độ dài, tối đa 8 câu", () => {
  const a = sanitizeAnswers(Array.from({ length: 12 }, () => ({ part: 9, transcript: "x".repeat(9000), source: "hack", evil: 1 })));
  assert.equal(a.length, LIMITS.answers); assert.equal(a[0].part, 3); assert.equal(a[0].source, "browser");
  assert.equal(a[0].transcript.length, LIMITS.transcriptChars); assert.equal(a[0].evil, undefined);
  assert.deepEqual(sanitizeAnswers("nope"), []);
});
await t("finalize: P bị kẹp trong ±1 band so với Azure", () => {
  const A = sanitizeAnswers([ans(), ans(), ans()]);   // Azure 72 → 6.5
  const r = finalizeReport(rawWith({ FC: 7, LR: 7, GRA: 7, P: 9 }), A);
  assert.equal(r.criteria.P.band, 7.5); assert.ok(r.adjustments.some((x) => x.includes("Azure")));
  assert.equal(finalizeReport(rawWith({ FC: 7, LR: 7, GRA: 7, P: 4 }), A).criteria.P.band, 5.5);
});
await t("finalize: không có âm thanh thì P tối đa 6.5 và ghi chưa nghe", () => {
  const A = sanitizeAnswers([ans({ pron: null, source: "browser" }), ans({ pron: null, source: "browser" })]);
  const r = finalizeReport(rawWith({ FC: 7, LR: 7, GRA: 7, P: 8 }), A);
  assert.equal(r.criteria.P.band, 6.5); assert.equal(r.criteria.P.heard, false);
});
await t("finalize: nói dưới 40 từ thì mọi band tối đa 4.0", () => {
  const r = finalizeReport(rawWith({ FC: 7, LR: 7, GRA: 7, P: 7 }), sanitizeAnswers([ans({ words: 20 })]));
  assert.ok(Object.values(r.criteria).every((c) => c.band <= 4)); assert.equal(r.overall, 4);
});
await t("finalize: bài ngắn (<150 từ) thì FC, LR tối đa 5.5", () => {
  const r = finalizeReport(rawWith({ FC: 7, LR: 7, GRA: 7, P: 7 }), sanitizeAnswers([ans({ words: 100 })]));
  assert.equal(r.criteria.FC.band, 5.5); assert.equal(r.criteria.LR.band, 5.5); assert.equal(r.criteria.GRA.band, 7);
});
await t("finalize: bỏ trích dẫn trỏ tới câu không có, mã lỗi lạ thành OTHER, giờ sai bị xoá", () => {
  const r = finalizeReport(rawWith({ FC: 6, LR: 6, GRA: 6, P: 6 }), sanitizeAnswers([ans(), ans()]));
  assert.equal(r.criteria.FC.evidence.length, 1);
  assert.equal(r.errors[1].code, "OTHER"); assert.equal(r.errors[1].time, "");
  assert.equal(r.parts.length, 1); assert.equal(r.model_answers[0].target_band, 6.5);
});
await t("schema: mọi object đóng (additionalProperties:false) và required đủ", () => {
  const walk = (s) => {
    if (s.type === "object") {
      assert.equal(s.additionalProperties, false);
      assert.deepEqual([...s.required].sort(), Object.keys(s.properties).sort());
      Object.values(s.properties).forEach(walk);
    }
    if (s.type === "array") walk(s.items);
    for (const bad of ["minimum", "maximum", "minLength", "maxLength", "pattern"]) assert.ok(!(bad in s), bad);
  };
  walk(REPORT_SCHEMA);
});
await t("prompt có đủ 42 mã lỗi; nội dung gửi Claude có số đo và dữ liệu Azure", () => {
  assert.equal(ERROR_CODES.length, 42);
  for (const [c] of ERROR_CODES) assert.ok(SYSTEM_PROMPT.includes(c), c);
  const u = buildUserContent(sanitizeAnswers([ans(), ans({ pron: null, source: "browser" })]));
  assert.match(u, /Answer 1 · Part 1/); assert.match(u, /source: browser/); assert.match(u, /Reference band/); assert.match(u, /not assessed/);
});
await t("Azure: chuẩn hoá từ, mốc giây, âm yếu (≥2 lần)", () => {
  const j = { RecognitionStatus: "Success", NBest: [{ PronunciationAssessment: { AccuracyScore: 80, FluencyScore: 70, ProsodyScore: 60, CompletenessScore: 100, PronScore: 74.6 },
    Words: [{ Word: "think", Offset: 5000000, Duration: 4000000, PronunciationAssessment: { AccuracyScore: 40, ErrorType: "Mispronunciation" }, Phonemes: [{ Phoneme: "θ", PronunciationAssessment: { AccuracyScore: 20 } }] },
      { Word: "thing", Offset: 10000000, Duration: 3000000, PronunciationAssessment: { AccuracyScore: 60, ErrorType: "None" }, Phonemes: [{ Phoneme: "θ", PronunciationAssessment: { AccuracyScore: 40 } }, { Phoneme: "ŋ", PronunciationAssessment: { AccuracyScore: 10 } }] }] }] };
  const r = normalizeAssessment(j);
  assert.equal(r.scores.pron, 75); assert.deepEqual(r.words[0], { w: "think", start: 0.5, end: 0.9, acc: 40, err: "Mispronunciation" });
  assert.deepEqual(r.weakPhonemes, [{ p: "θ", acc: 30, n: 2 }]);
  assert.equal(mockChunk("a b c", 3).mock, true);
});

// --- endpoint ở chế độ giả lập (không key) ---
const mkRes = () => { const r = { code: 200, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; } }; return r; };
const mkReq = (body) => ({ method: "POST", headers: { host: "precisely.test", origin: "https://precisely.test" }, body, socket: {} });

await t("/api/speaking-grade không có key Claude: trả báo cáo giả lập, gắn mock", async () => {
  const { default: h } = await import("../api/_lib/speaking-grade.js");
  const res = mkRes(); await h(mkReq({ answers: [ans(), ans({ part: 2 })] }), res);
  assert.equal(res.body.ok, true); assert.equal(res.body.mock, true); assert.ok(res.body.report.overall >= 1);
  const r2 = mkRes(); await h({ ...mkReq({ answers: [ans()] }), headers: { host: "a.test", origin: "https://evil.test" } }, r2); assert.equal(r2.code, 403);
  const r3 = mkRes(); await h(mkReq({ answers: [] }), r3); assert.equal(r3.code, 400);
});
await t("/api/speaking-chunk không có key Azure: trả dữ liệu giả lập, từ chối đoạn quá 30 s", async () => {
  const { default: h } = await import("../api/_lib/speaking-chunk.js");
  const wav = (sec) => { const b = Buffer.alloc(44 + sec * 32000); b.write("RIFF", 0); b.writeUInt32LE(32000, 28); return b.toString("base64"); };
  const res = mkRes(); await h(mkReq({ audio: wav(5), hintText: "I like music a lot" }), res);
  assert.equal(res.body.ok, true); assert.equal(res.body.mock, true); assert.equal(res.body.words.length, 5);
  const r2 = mkRes(); await h(mkReq({ audio: wav(31) }), r2); assert.equal(r2.code, 413);
});
await t("gọi Claude: đúng tham số, xử lý từ chối và JSON hỏng mà không bịa điểm", async () => {
  const ex = await import("../api/_lib/examiner.js");
  let seen;
  const fake = (msg) => ({ beta: { messages: { stream: (p) => { seen = p; return { finalMessage: async () => msg }; } } } });
  ex._setClientForTest(fake({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(mockRawReport(sanitizeAnswers([ans()]))) }], usage: { input_tokens: 1, output_tokens: 2 } }));
  const ok = await ex.gradeWithClaude(sanitizeAnswers([ans()]));
  assert.equal(seen.model, "claude-opus-5-5"); assert.equal(seen.output_config.format.type, "json_schema");
  assert.equal(seen.fallbacks, "default"); assert.ok(!("thinking" in seen)); assert.ok(ok.raw.criteria.FC);
  ex._setClientForTest(fake({ stop_reason: "refusal", content: [] }));
  await assert.rejects(ex.gradeWithClaude(sanitizeAnswers([ans()])), (e) => e.code === "refusal");
  ex._setClientForTest(fake({ stop_reason: "end_turn", content: [{ type: "text", text: "{oops" }] }));
  await assert.rejects(ex.gradeWithClaude(sanitizeAnswers([ans()])), (e) => e.code === "bad_output");
});

// --- phần trình duyệt (examiner.js) ---
const win = { btoa: (s) => Buffer.from(s, "binary").toString("base64") };
new Function("window", "globalThis", readFileSync(new URL("../examiner.js", import.meta.url), "utf8"))(win, win);
const C = win.PreciselyExaminer._core;

await t("take: 48 kHz → 16 kHz Int16", () => {
  const f = new Float32Array(4096).fill(0.5); const o = C.take(f, 48000);
  assert.equal(o.length, 1365); assert.equal(o[10], Math.round(0.5 * 32767));
  assert.equal(C.take(new Float32Array([2, -2]), 16000)[0], 32767);
});
await t("planChunks: mỗi đoạn ≤28 s, cắt tại chỗ im lặng", () => {
  const R = C.RATE, pcm = new Int16Array(70 * R).fill(8000);
  pcm.fill(0, 20 * R, 20 * R + 4000);          // im lặng ở giây 20
  const plan = C.planChunks(pcm);
  assert.ok(plan.every(([a, b]) => b - a <= 28 * R));
  assert.ok(Math.abs(plan[0][1] - 20 * R) < R * 0.25, "cắt gần giây 20");
  assert.equal(plan[plan.length - 1][1], pcm.length);
  assert.deepEqual(C.planChunks(new Int16Array(10 * R)), [[0, 10 * R]]);
});
await t("wavBytes: máy chủ đọc đúng độ dài", () => {
  const b = Buffer.from(C.wavBytes(new Int16Array(16000 * 3)));
  assert.equal(b.toString("ascii", 0, 4), "RIFF"); assert.equal(Math.round(wavSeconds(b)), 3);
});
await t("analyse: mốc [mm:ss], dừng giữa cụm và ở cuối ý, từ đệm, lặp", () => {
  const W = (w, s, e) => ({ w, start: s, end: e });
  let ws = [W("I", 0, .2), W("really", .3, .7), W("um", 1.6, 1.8), W("like", 2.0, 2.3), W("music", 2.4, 2.9), W("because", 5.2, 5.6), W("it", 11.0, 11.1), W("it", 11.2, 11.3), W("relaxes", 11.4, 12)];
  ws = C.alignDisplay(ws, "I really, um, like music. Because it it relaxes.");
  const r = C.analyse(ws, 12);
  assert.match(r.annotated, /^\[00:00\] I really, \(0\.9s\) um,/);
  assert.match(r.annotated, /\(2\.3s\) Because/); assert.match(r.annotated, /\[00:11\]/);
  assert.equal(r.fluency.pauses, 3); assert.equal(r.fluency.longPauses, 2);
  assert.equal(r.fluency.midClausePauses, 1);   // "because" → "it": giữa cụm
  assert.equal(r.fluency.fillers, 1); assert.equal(r.fluency.repeats, 1); assert.equal(r.fluency.wpm, 45);
});
await t("mm:ss đi hai chiều", () => { assert.equal(C.mmss(75), "01:15"); assert.equal(C.fromMmss("01:15"), 75); assert.equal(C.fromMmss("x"), null); });

await t("báo cáo: hiện mốc nghe lại, thoát ký tự HTML, giả lập có cảnh báo", () => {
  const raw = mockRawReport(sanitizeAnswers([ans()]));
  raw.summary_vi = "<img src=x onerror=alert(1)>";
  const rep = finalizeReport(raw, sanitizeAnswers([ans(), ans()]));
  const html = C.renderReport(rep, { mock: true, notes: [], weakWords: [{ answer: 1, t: "00:04", w: "think", acc: 40 }], fluencyRows: ["<tr><td>1</td></tr>"], questions: ["Q1"] });
  assert.ok(!html.includes("<img")); assert.match(html, /&lt;img/);
  assert.match(html, /data-a="1" data-t="00:03"/); assert.match(html, /bản giả lập/); assert.match(html, /không phải điểm thi chính thức/);
});

await t("/api/pronounce chuyển đúng sang chấm chi tiết theo mode (≤12 function)", async () => {
  const { default: h } = await import("../api/pronounce.js");
  const res = mkRes(); await h({ ...mkReq({ answers: [ans()] }), query: { mode: "grade" } }, res);
  assert.equal(res.body.mock, true); assert.ok(res.body.report);
  const v = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  assert.ok(v.rewrites.some((r) => r.source === "/api/speaking-grade" && r.destination === "/api/pronounce?mode=grade"));
});

console.log(`\n${n} kiểm tra đạt`);
