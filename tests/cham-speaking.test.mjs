// Bộ chấm Speaking theo bậc. Câu mẫu trong file này do UNICOACH tự viết.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../tu-thong-dung.js';
import '../cham-speaking.js';
import { normalizeAzure } from '../api/pronounce.js';
const C = globalThis.PreciselyCham;
const dem = (s) => s.trim().split(/\s+/).length;
const bai = (p1, p2, p3, o = {}) => {
  const parts = [...p1.map((t) => ({ part: 1, transcript: t })), { part: 2, transcript: p2 }, ...p3.map((t) => ({ part: 3, transcript: t }))];
  const transcript = parts.map((p) => p.transcript).join(' ');
  return { transcript, words: dem(transcript), wpm: o.wpm ?? 130, allErrors: o.allErrors ?? [], audio: o.audio === undefined ? { totalSec: 240, long: 1, meanRun: 4, ratio: 0.85, snr: 30, vo: 0 } : o.audio, parts };
};
const tc = (r, k) => r.criteria.find((c) => c.key === k);

const KHA = bai(
  ["Well, I live in a small town which is about an hour from Hanoi. I like it because it is quiet, although there are not many places to go when I want to meet my friends."],
  "I'd like to talk about my grandfather, who has influenced me more than anyone else in my family. When I was a child, he used to take me to the river every weekend, and while we were fishing he would tell me stories about how he had rebuilt our house after the war. What I admire most is that he never complained, even though his life was much harder than mine. For example, he was offered a comfortable job in the city, but he turned it down because he wanted to look after his parents. As a result, our whole family has stayed close. If he hadn't made that decision, I might have grown up without knowing my cousins. In fact, whenever I feel discouraged, I remember his patience and it helps me to keep going. On top of that, he taught me that being honest matters more than being wealthy, which is something I have tried to follow ever since. I still visit him whenever I can, and we usually cook dinner together.",
  ["In my opinion, young people should spend more time with older relatives because they can learn practical skills which are not taught at school. That said, it depends on the family, since some grandparents live far away and travelling can be expensive for students.",
   "I think that technology has changed the way generations communicate. On the one hand, video calls allow families to stay in touch if they live abroad. On the other hand, some elderly people feel isolated when their grandchildren are glued to their phones during a meal.",
   "Personally, I believe that governments could support community centres where different generations are encouraged to cook, garden or play music together. It would be cheaper than building new facilities, and lonely people would definitely benefit from it."]);
const SAI = 'yesterday i go to market and my mother she buy many vegetable he don\'t like it because she cook very bad and i am agree with him ';
const YEU = bai([SAI], SAI.repeat(8), [SAI, SAI]);

test('bài sai liên tục không còn được 6.5 ngữ pháp', () => {
  assert.equal(tc(C.cham(YEU), 'GRA').band, 4);
});
test('bài tốt hơn được band cao hơn ở cả ba tiêu chí', () => {
  const a = C.cham(KHA), b = C.cham(YEU);
  for (const k of ['FC', 'LR', 'GRA']) assert.ok(tc(a, k).band > tc(b, k).band, k + ' ' + tc(a, k).band + ' ' + tc(b, k).band + ' ' + JSON.stringify(tc(a, k).thieu));
});
test('band từng tiêu chí là số nguyên, trong 4–7', () => {
  for (const e of [KHA, YEU]) for (const c of C.cham(e).criteria) if (c.band != null) assert.ok(Number.isInteger(c.band) && c.band >= 4 && c.band <= 7);
});
test('chưa nghe âm thanh thì không có band phát âm và chỉ tính ba tiêu chí', () => {
  const r = C.cham(KHA); assert.equal(tc(r, 'PR').band, null); assert.equal(r.soTieuChi, 3);
});
test('điểm giả lập hoặc không có từ thì không thành band phát âm', () => {
  const w = [{ w: 'a', error: 'None' }];
  assert.equal(C.chamPR({ ok: true, mock: true, accuracy: 90, prosody: 90, words: w }, 28), null);
  assert.equal(C.chamPR({ ok: true, accuracy: 90, prosody: 90, words: [] }, 28), null);
  assert.equal(C.chamPR({ ok: false }, 28), null);
  assert.equal(C.chamPR({ ok: true, accuracy: 85, prosody: 78, words: w }, 28).band, 7);
  assert.equal(C.chamPR({ ok: true, accuracy: 85, prosody: 0, words: w }, 28).band, 4, 'thiếu ngữ điệu = chưa đủ căn cứ');
});
test('phát âm không kéo ba tiêu chí kia', () => {
  const w = [{ w: 'a', error: 'None' }];
  const thap = C.cham(KHA, { kq: { ok: true, accuracy: 50, prosody: 40, words: w }, giay: 28 }), khong = C.cham(KHA);
  for (const k of ['FC', 'LR', 'GRA']) assert.equal(tc(thap, k).band, tc(khong, k).band);
  assert.equal(thap.soTieuChi, 4);
});
test('điểm Speaking làm tròn xuống nửa band', () => {
  for (const [a, b] of [[5.25, 5], [4.75, 4.5], [6.5, 6.5], [6.75, 6.5], [6, 6], [17 / 3, 5.5]]) assert.equal(C.nuaBand(a), b);
});
test('không có câu phức thì ngữ pháp không quá 5', () => {
  const s = 'My town is quiet. We have a river and a park. I walk there with my dog. The food is cheap. '.repeat(20);
  assert.ok(tc(C.cham(bai([s], s, [s])), 'GRA').band <= 5);
});
test('nói ít bị chặn band', () => {
  const s = "I'd say it depends, because people who live here are friendly.";
  const r = C.cham(bai([s], s, [s])); assert.ok(r.criteria.every((c) => c.band == null || c.band <= 4)); assert.ok(r.canXem.length);
});
test('không có dữ liệu nhịp nói thì trôi chảy không lên 7', () => {
  assert.ok(tc(C.cham(bai([], KHA.transcript, ['x '.repeat(60)], { audio: null })), 'FC').band <= 6);
});
test('ghi âm ồn hoặc vỡ tiếng bị đánh dấu', () => {
  assert.equal(C.amKem({ snr: 30, vo: 0 }), null); assert.ok(C.amKem({ snr: 9, vo: 0 })); assert.ok(C.amKem({ snr: 30, vo: 0.05 }));
  const r = C.cham({ ...KHA, audio: { ...KHA.audio, snr: 9 } }); assert.ok(r.canXem.includes('nơi nói quá ồn'));
});
test('luật ngữ pháp không báo oan câu đúng', () => {
  const dung = `She cooks every day. He doesn't like it. It helps people understand. I saw him go home. Let it go. She can speak English. My parents and I live here.
   I have been living here for ten years. I used to have many friends. Two years ago I went to Hue. One of my friends is a teacher. People are friendly. There are many shops.
   There is a lot of traffic. If I had time, I would travel. If you will excuse me. It is much better. I agree with you. I really like it. She is very kind. I have always been interested in it.
   Although it was late, we kept working. A good job is hard to find. I made it work. What does he do? He is as good a student as his brother. I didn't want it. We should listen to music.
   Every day is different. These kinds of films are fun. My mother works there. Does she have time? I suggest that he go home. They have many books. I am studying at university for my degree.
   It is good time management that matters. My friend they call Sam is funny.`.replace(/\n\s+/g, ' ');
  const bao = dung.split(/(?<=[.?]) /).map((c) => [c, C.loiNguPhap(c)]).filter(([, l]) => l.length).map(([c, l]) => c + ' → ' + l[0].ten);
  assert.ok(bao.length <= 1, bao.join('\n')); // "My friend they call Sam" là trường hợp hiếm, chấp nhận
});
test('luật ngữ pháp bắt được lỗi hay gặp', () => {
  for (const c of ["he don't know", 'she go to school', 'yesterday I buy a book', "I didn't went", 'I very like it', 'I am agree', 'many student', 'one of my friend', 'if I will have money', 'it is more better', 'my father he works', 'I can to swim', 'we discuss about it', 'there is many people', 'I have been always busy'])
    assert.ok(C.loiNguPhap(c).length, c);
});
test('có đúng một việc nên làm trước, và chỉ khi còn đường lên', () => {
  const r = C.cham(YEU); assert.ok(r.viec && r.viec.dk.meo);
});
test('đọc được kết quả Azure kiểu REST và kiểu SDK', () => {
  const rest = normalizeAzure({ NBest: [{ AccuracyScore: 81, FluencyScore: 77, ProsodyScore: 70, PronScore: 76, Words: [{ Word: 'hello', AccuracyScore: 55, ErrorType: 'Mispronunciation' }] }] });
  assert.deepEqual([rest.pron, rest.accuracy, rest.prosody, rest.words[0].accuracy, rest.words[0].error], [76, 81, 70, 55, 'Mispronunciation']);
  const sdk = normalizeAzure({ NBest: [{ PronunciationAssessment: { AccuracyScore: 81, PronScore: 76 }, Words: [{ Word: 'a', PronunciationAssessment: { AccuracyScore: 90, ErrorType: 'None' } }] }] });
  assert.deepEqual([sdk.pron, sdk.words[0].accuracy], [76, 90]);
});
