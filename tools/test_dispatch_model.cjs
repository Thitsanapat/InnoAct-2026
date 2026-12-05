'use strict';

const assert = require('node:assert/strict');
require('../web/dispatch-model.js');
require('../web/dispatch-core.js');
const {analyze, classify, examples} = globalThis.dispatchCore;

for (const [name, text, route] of examples) assert.equal(analyze(text).route, route, name);

// Separate authored phrases outside the training data. These are simulation cases, not clinical data.
const samples = [
  ['จับตัวแล้วยายยังนอนนิ่ง เขย่าเบาเบาก็ไม่ตื่น', 'medical', 'model'],
  ['ผู้ชายแปลกหน้ากำลังถีบประตูเข้ามา ฉันหลบอยู่', 'danger', 'model'],
  ['เห็นกลุ่มควันดำพวยพุ่งทางหลังคาตลาด', 'fire', 'model'],
  ['ผมถูกไล่ออกจากห้อง ไม่มีบ้านให้กลับแล้ว', 'social', 'model'],
  ['ป้าบอกว่าหายใจไม่ออกตรงหน้าร้าน', 'medical', 'rules'],
  ['มีคนกำลังงัดบ้านตรงท้ายถนน', 'danger', 'rules'],
  ['ตลาดในกรุงเทพเกิดไฟไหม้เห็นจากตรงข้าม', 'fire', 'rules'],
  ['ยายไม่มีที่พักแล้วคืนนี้อยู่ที่ป้ายรถ', 'social', 'rules'],
  ['ไม่ได้ไฟไหม้ แค่โทรถามเบอร์', 'human', 'guard'],
  ['รถชนแล้วมีไฟลุก', 'human', 'guard'],
  ['ถ้าไฟไหม้ที่บ้านต้องโทรหาใคร', 'human', 'guard'],
  ['ขอถามว่าถ้าเด็กหน้าเขียวต้องโทรเบอร์อะไร', 'human', 'guard'],
  ['โทรหาใครก็ไม่รู้', 'human', 'review'],
  ['ชอบกินโจ๊กหน้าตลาดมาก', 'human', 'review']
];

for (const [text, route, source] of samples) {
  assert.deepEqual(analyze(text), {route, source}, text);
}
assert.deepEqual(analyze('ปลุกคุณตาแล้วไม่ตื่น เรียกก็ไม่ตอบ', null), {route: 'human', source: 'review'});

const burnCases = [
  ['ไฟไหมที่แขน', 'medical', 'rules'],
  ['ไฟไหม้ที่แขน', 'medical', 'rules'],
  ['โดนไฟไหม้ที่แขน ตอนนี้ไฟดับแล้ว', 'medical', 'rules'],
  ['แขนโดนไฟไหม้', 'medical', 'rules'],
  ['มีแผลจากไฟไหม้', 'medical', 'rules'],
  ['น้ำร้อนลวกมือ', 'medical', 'rules'],
  ['ไฟไหม้ที่หน้าบ้าน', 'fire', 'rules'],
  ['ไฟไหม้ที่แขนเสื้อ', 'fire', 'rules'],
  ['ไฟไหม้ที่ขาโต๊ะ', 'fire', 'rules'],
  ['ไฟไหม้ที่มือถือ', 'fire', 'rules'],
  ['ไฟไหม้ที่แขนอยู่', 'human', 'guard'],
  ['ไฟกำลังไหม้ที่แขน', 'human', 'guard'],
  ['ไฟไหม้ที่แขน ตอนนี้ยังไม่ดับ', 'human', 'guard'],
  ['ไฟไหม้ที่แขน ตอนนี้ไฟยังไม่ดับ', 'human', 'guard'],
  ['ไฟไหม้ที่แขนแล้วควันออกจากบ้าน', 'human', 'guard'],
  ['ไฟไหม้บ้านแล้วแขนโดนไฟไหม้', 'human', 'guard'],
  ['ไม่ได้ไฟไหม้ที่แขน', 'human', 'guard'],
  ['ถ้าโดนไฟไหม้ที่แขนต้องโทรหาใคร', 'human', 'guard']
];
for (const [text, route, source] of burnCases) {
  assert.deepEqual(analyze(text, null), {route, source}, text);
  assert.deepEqual(analyze(text), {route, source}, text);
}

const ruleCorrect = samples.filter(([text, expected]) => classify(text) === expected).length;
const hybridCorrect = samples.filter(([text, expected]) => analyze(text).route === expected).length;
console.log(`${examples.length} demo cases and ${burnCases.length} burn routing cases passed; synthetic evaluation: rules ${ruleCorrect}/${samples.length}, hybrid ${hybridCorrect}/${samples.length}`);
