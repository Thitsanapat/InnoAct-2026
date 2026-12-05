'use strict';

const assert = require('node:assert/strict');
require('../web/dispatch-model.js');
require('../web/dispatch-core.js');
const {analyze, classify, clarificationFor, resolveFireAnswer, semanticDecision, examples} = globalThis.dispatchCore;

for (const [name, text, route, question] of examples) {
  const decision = analyze(text);
  if (question) assert.equal(clarificationFor(text, decision), question, name);
  else assert.equal(decision.route, route, name);
}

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

const dialogue = [
  ['ได้กลิ่นไหม้จากครัว', 'เห็นควันดำครับ', 'fire'],
  ['ได้กลิ่นไหม้จากครัว', 'ไม่เห็นค่ะ', 'human'],
  ['ได้กลิ่นไหม้จากครัว', 'ไฟดับแล้วแต่ยังมีควัน', 'human'],
  ['ได้กลิ่นไหม้แต่ไม่เห็นควัน', 'ไม่แน่ใจเลย', 'human'],
  ['มีคนบุกรุก แล้วเหมือนมีควันตรงครัว', 'เห็นควันดำครับ', 'human'],
  ['แขนแม่พองแล้วเหมือนมีควันอยู่ในครัว', 'ไม่เห็นควันแล้วค่ะ', 'medical'],
  ['โดนไฟไหม้ที่แขน แต่ยังไม่แน่ใจว่ามีไฟลุก', 'เห็นไฟลุกอยู่', 'human'],
  ['แขนแม่พองแล้วเหมือนมีควันอยู่ในครัว', 'มองไม่เห็น ไม่แน่ใจค่ะ', 'human'],
  ['โดนไฟไหม้ที่แขน แต่ยังไม่แน่ใจว่ามีไฟลุก', 'ไฟดับแล้ว ไม่มีคนบาดเจ็บ', 'human']
];
for (const [report, reply, expected] of dialogue) {
  const decision = analyze(report);
  assert.equal(clarificationFor(report, decision), 'fire', report);
  assert.equal(resolveFireAnswer(reply, decision, report).route, expected, reply);
}
assert.equal(clarificationFor('ถ้าได้กลิ่นไหม้จะโทรที่ไหน', analyze('ถ้าได้กลิ่นไหม้จะโทรที่ไหน')), null);
const unclearFire = 'ได้กลิ่นไหม้จากครัว';
assert.equal(resolveFireAnswer('เห็นคนสีดำค่ะ', analyze(unclearFire), unclearFire), null);
assert.deepEqual(analyze('ไม่ได้เห็นเหตุจริง แค่อ่านข่าวรถชน'), {route: 'human', source: 'guard'});
assert.equal(clarificationFor('โทรหาใครก็ไม่รู้', analyze('โทรหาใครก็ไม่รู้')), 'details');
const uncertain = {route: 'human', source: 'review'};
assert.deepEqual(semanticDecision({medical: 0.65, fire: 0.28}, uncertain), {route: 'medical', source: 'semantic'});
assert.equal(semanticDecision({medical: 0.65, fire: 0.58}, uncertain), uncertain);
const guarded = {route: 'human', source: 'guard'};
assert.equal(semanticDecision({medical: 0.9, fire: 0.04}, guarded), guarded);

if (process.argv[2]) {
  const results = require('node:fs').readFileSync(process.argv[2], 'utf8');
  let baselineCorrect = 0;
  let enhancedCorrect = 0;
  let wrongSuggestions = 0;
  const benchmark = JSON.parse(results);
  for (const {text, expected, scores} of benchmark) {
    const baseline = analyze(text);
    const initialQuestion = clarificationFor(text, baseline);
    const enhanced = initialQuestion === 'fire' ? baseline : semanticDecision(scores, baseline);
    const baselineRoute = initialQuestion === 'fire' ? 'human' : baseline.route;
    const enhancedRoute = initialQuestion === 'fire' ? 'human' : enhanced.route;
    baselineCorrect += Number(baselineRoute === expected);
    enhancedCorrect += Number(enhancedRoute === expected);
    wrongSuggestions += Number(enhanced.source === 'semantic' && enhancedRoute !== expected);
  }
  console.log(`Semantic evaluation: ${baselineCorrect}/${benchmark.length} baseline, ${enhancedCorrect}/${benchmark.length} with E5, ${wrongSuggestions} incorrect E5 suggestions`);
}

const ruleCorrect = samples.filter(([text, expected]) => classify(text) === expected).length;
const hybridCorrect = samples.filter(([text, expected]) => analyze(text).route === expected).length;
console.log(`${examples.length} demo cases, ${burnCases.length} burn cases and ${dialogue.length} clarification dialogues passed; synthetic evaluation: rules ${ruleCorrect}/${samples.length}, hybrid ${hybridCorrect}/${samples.length}`);
