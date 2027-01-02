// Kiểm thử phần thuần của noi-lai.js ("nói lại câu", Laureate). Chạy: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const src = fs.readFileSync(new URL("../noi-lai.js", import.meta.url), "utf8");
const mod = { exports: {} };
vm.runInNewContext(src, { module: mod });
const { soSanh, khoiLaureate, khoiMoi } = mod.exports;

const lan1 = { pron: 62, accuracy: 60, fluency: 70, prosody: 55, words: [
  { w: "think", accuracy: 40, error: "Mispronunciation" }, { w: "three", accuracy: 50, error: "None" }, { w: "things", accuracy: 85, error: "None" }] };
const lan2 = { pron: 74, accuracy: 72, fluency: 68, prosody: 60, words: [
  { w: "think", accuracy: 82, error: "None" }, { w: "three", accuracy: 45, error: "Mispronunciation" }, { w: "things", accuracy: 90, error: "None" }] };

test("so sánh: thay đổi từng tiêu chí, từ đã sửa và từ còn yếu", () => {
  const s = JSON.parse(JSON.stringify(soSanh(lan1, lan2)));   // mảng tạo trong vm khác realm
  assert.deepEqual(s.chiSo.map(c => c.doi), [12, 12, -2, 5]);
  assert.deepEqual(s.daSua, ["think"]);
  assert.deepEqual(s.conYeu, ["three"]);
  assert.equal(s.tienBo, 12);
});
test("Laureate thấy bảng đủ 4 tiêu chí và danh sách từ", () => {
  const h = khoiLaureate([lan1, { ...lan1 }, lan2]);
  assert.match(h, /Lần 1 → lần 3/);
  assert.match(h, /Phát âm tăng 12 điểm/);
  assert.match(h, /Đã sửa được: think/);
  assert.match(h, /Còn cần luyện: three/);
  assert.match(h, /-2/);
});
test("người chưa có Laureate: chỉ một dòng phát âm, phần còn lại làm mờ, link đúng gói", () => {
  const h = khoiMoi([lan1, lan2], { enrolled: false });
  assert.match(h, /phát âm 62 → 74 \(\+12\)/);
  assert.doesNotMatch(h, /think/);
  assert.match(h, /plan=laureate_monthly/);
  const hv = khoiMoi([lan1, lan2], { enrolled: true });
  assert.match(hv, /plan=laureate_hv/);
  assert.match(hv, /99\.000đ/);
});
test("từ có ký tự HTML được thoát", () => {
  const x = { ...lan2, words: [{ w: "<b>", accuracy: 10, error: "None" }] };
  assert.doesNotMatch(khoiLaureate([lan1, x]), /<b><\/div>|Còn cần luyện: <b>/);
});
