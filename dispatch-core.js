'use strict';

((root) => {
  const destinations = {
    medical: {name: 'การแพทย์ฉุกเฉิน', number: '1669'},
    danger: {name: 'ตำรวจรับแจ้งเหตุด่วนเหตุร้าย', number: '191'},
    fire: {name: 'หน่วยดับเพลิง กทม.', number: '199'},
    social: {name: 'ศูนย์ช่วยเหลือสังคม', number: '1300'},
    human: {name: 'เจ้าหน้าที่ช่วยเลือกหน่วยงาน', number: null}
  };
  const words = {
    medical: /ไม่หายใจ|ไม่รู้สึกตัว|หมดสติ|หายใจไม่ออก|สำลัก|หกล้ม|ล้มลง|แน่นหน้าอก|เจ็บหน้าอก|เลือดออก|บาดเจ็บ|ชัก|รถชน|แผลไหม้|น้ำร้อนลวก/u,
    danger: /กำลังถูกทำร้าย|กำลังทำร้าย|กำลังโดนทำร้าย|บุกรุก|ขู่จะทำร้าย|มีคนถือมีด|ถูกปล้น|โดนปล้น|ยิงกัน|งัดบ้าน|แจ้งตำรวจ/u,
    fire: /ไฟไหม้|เพลิงไหม้|ควันออกจาก|ควันเต็ม|ไฟ(?:ยัง|กำลัง)?ลุก|ไฟยังไม่ดับ|ดับไฟไม่ได้/u,
    social: /ไม่มีที่นอน|ไม่มีที่อยู่|ไร้ที่พึ่ง|ไร้บ้าน|ถูกทอดทิ้ง|ไม่มีใครดูแล|ไม่มีที่พัก|หาที่พัก|ขอความช่วยเหลือทางสังคม/u
  };
  const burnBodyPart = /(?:ต้นแขน|ท่อนแขน|แขน|ข้อมือ|มือ(?!ถือ)|นิ้ว(?:มือ|เท้า)?|ต้นขา|ขา|เท้า|ใบหน้า|ผิวหนัง)(?!เสื้อ|กางเกง|จับ|(?:ของ)?(?:โต๊ะ|เก้าอี้|เตียง))/u;
  const fireBurn = new RegExp(
    (`(?:ไฟ(กำลัง)?ไหม้?(?:ที่|ตรง|บริเวณ)?${burnBodyPart.source}|${burnBodyPart.source}(?:โดน|ถูก)ไฟไหม้?)` +
     `((?:ตอนนี้)?ยัง(?:ลุก|ไหม้|ไม่ดับ|ดับไม่ได้)|กำลัง(?:ลุก|ไหม้)|อยู่(?!ที่|แถว))?|แผล(?:จาก)?ไฟไหม้?`)
      .normalize('NFKC'), 'gu');
  const dialChoices = Object.freeze({'1': 'medical', '2': 'danger', '3': 'fire', '4': 'social', '0': 'human'});
  const hypothetical = /^(ถ้า|กรณีที่|ขอถามว่า|ขอเบอร์|เบอร์อะไร)|แค่สอบถาม|ไม่มีเหตุจริง|ไม่ได้เห็นเหตุจริงแค่(?:อ่าน|ดู)ข่าว/u;
  const uncertainFire = /เหมือน(?:ว่า|จะ)?(?:ยัง)?(?:มี)?(?:ไฟไหม้|ไฟลุก|ควัน)|ไม่(?:รู้|แน่ใจ)ว่า(?:ตอนนี้)?(?:ยัง)?(?:มี)?(?:ไฟ|ควัน)/u;
  const visibleFire = /(?:เห็น|มี)(?:เปลวไฟ|ไฟลุก|ไฟไหม้|ควัน)|ไฟยัง(?:ลุก|ไหม้|ไม่ดับ)|ควันยัง(?:ลอย|ออก|ไม่หาย)/u;
  const noFireAnswer = /ไม่มี(?:ไฟ|ควัน)(?:หรือควัน)?|ไม่เห็น(?:ไฟ|ควัน)(?:หรือควัน)?|ไฟดับแล้ว|ควันหายแล้ว/gu;

  function ruleDetails(text) {
    // Keep separate fire reports and retain both signals if the burn phrase describes an active fire.
    const compact = text.normalize('NFKC').replace(/\s+/gu, '')
      .replace(fireBurn, (_, activePrefix, activeSuffix) => activePrefix || activeSuffix ? 'บาดเจ็บไฟลุก' : 'บาดเจ็บ');
    const matches = [];
    let negation = false;
    for (const [route, regex] of Object.entries(words)) {
      for (const found of compact.matchAll(new RegExp(regex.source.normalize('NFKC'), 'gu'))) {
        const before = compact.slice(Math.max(0, found.index - 18), found.index);
        if (/(ไม่|ไม่ได้|ไม่ใช่|ไม่มี|ไม่เคย|ยังไม่|หายจาก|ไม่ได้เกิด|ไม่ได้มี)$/u.test(before)) {
          negation = true;
        } else if (!matches.includes(route)) {
          matches.push(route);
        }
      }
    }
    return {matches, negation};
  }

  function classify(text) {
    const {matches, negation} = ruleDetails(text);
    return !negation && matches.length === 1 ? matches[0] : 'human';
  }

  function modelScores(text, model) {
    const chars = Array.from(text.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{M}\p{N}]/gu, ''));
    const features = new Set();
    for (const size of model.sizes) {
      for (let index = 0; index + size <= chars.length; index++) {
        features.add(chars.slice(index, index + size).join(''));
      }
    }
    const scores = model.labels.map(() => 0);
    let sumSquares = 0;
    let matched = 0;
    for (const feature of features) {
      const weights = model.coefficients[feature];
      if (!Array.isArray(weights)) continue;
      sumSquares += weights[0];
      matched++;
      scores.forEach((_, index) => { scores[index] += weights[index + 1]; });
    }
    const norm = Math.sqrt(sumSquares) || 1;
    const ranked = scores.map((score, index) => ({route: model.labels[index], score: score / norm}))
      .sort((first, second) => second.score - first.score);
    return {ranked, matched};
  }

  // The model may only suggest one of the existing demo routes, after the rule checks.
  function analyze(text, model = root.careCallTextModel) {
    const clean = text.normalize('NFKC').trim();
    const compact = clean.replace(/\s+/gu, '');
    if (hypothetical.test(compact)) {
      return {route: 'human', source: 'guard'};
    }
    const {matches, negation} = ruleDetails(clean);
    if (negation || matches.length > 1) return {route: 'human', source: 'guard'};
    if (matches.length === 1) return {route: matches[0], source: 'rules'};
    if (!model || compact.length < 10) {
      return {route: 'human', source: 'review'};
    }
    const {ranked: [first, second], matched} = modelScores(clean, model);
    if (matched < 8 || !Object.hasOwn(destinations, first.route) || first.route === 'human' ||
        first.score < 0.25 || first.score - second.score < 0.055) {
      return {route: 'human', source: 'review'};
    }
    return {route: first.route, source: 'model'};
  }

  function clarificationFor(text, decision) {
    const compact = text.normalize('NFKC').replace(/\s+/gu, '');
    if (hypothetical.test(compact)) return null;
    if (uncertainFire.test(compact) || (/กลิ่นไหม้/u.test(compact) && !visibleFire.test(compact.replace(noFireAnswer, '')))) {
      return 'fire';
    }
    return decision.source === 'review' ? 'details' : null;
  }

  function resolveFireAnswer(text, initialDecision, report) {
    const compact = text.normalize('NFKC').replace(/[\s.!?,]+/gu, '');
    const handoff = {route: 'human', source: 'guard'};
    if (/ไม่(?:รู้|แน่ใจ|ทราบ)|เหมือน|อาจจะ|มองไม่เห็น/u.test(compact)) return handoff;
    const reply = confirmation(text);
    const remainder = compact.replace(noFireAnswer, '');
    const no = reply === 'no' || remainder !== compact || /^(?:ไม่เห็น|ไม่มีแล้ว)(?:ครับ|ค่ะ|คะ)?$/u.test(compact);
    const yes = reply === 'yes' || visibleFire.test(remainder) || /^(?:เห็น|ยังมี|ยังเห็น)(?:ไฟ|ควัน)?(?:ครับ|ค่ะ|คะ|จ้ะ)?$/u.test(remainder);
    const rule = ruleDetails(remainder);
    const reported = ruleDetails(report);
    const injuries = reported.matches.includes('medical') ||
      /(?:แขน|มือ|ขา|เท้า|ผิวหนัง).{0,10}พอง/u.test(report.replace(/\s+/gu, ''));
    const injured = initialDecision.route === 'medical' || injuries || rule.matches.includes('medical');
    if (rule.negation || /ไม่มี(?:คน|ใคร|ผู้)บาดเจ็บ/u.test(remainder) ||
        [...reported.matches, ...rule.matches].some((route) => route !== 'medical' && route !== 'fire')) return handoff;
    if (!yes && !no) return null;
    if (yes && !no && !injured) return {route: 'fire', source: 'clarified'};
    if (no && !yes && injured) return {route: 'medical', source: 'clarified'};
    return handoff;
  }

  function semanticDecision(scores, baseline) {
    if (!scores || baseline.source !== 'review') return baseline;
    const [first, second] = Object.entries(scores).filter(([route, score]) =>
      Object.hasOwn(destinations, route) && Number.isFinite(score)).sort((a, b) => b[1] - a[1]);
    if (!first || !second || first[0] === 'human' || first[1] < 0.50 || first[1] - second[1] < 0.14) {
      return baseline;
    }
    return {route: first[0], source: 'semantic'};
  }

  function confirmation(text) {
    const value = text.normalize('NFKC').replace(/[\s.!?,]+/gu, '')
      .replace(/(?:นะครับ|นะคะ|ครับ|ค่ะ|คะ|จ้ะ|จ้า|ครับผม)$/u, '');
    if (['ใช่', 'ถูกต้อง', 'ยืนยัน', 'ใช่แล้ว', 'ใช่ใช่', 'ถูก', 'ส่งได้เลย', 'ถูกแล้ว'].includes(value)) return 'yes';
    if (['ไม่ใช่', 'ไม่ถูกต้อง', 'ขอแก้ไข', 'ขอเล่าใหม่', 'ไม่ถูก', 'ยังไม่ใช่', 'ไม่'].includes(value)) return 'no';
    return null;
  }

  const examples = [
    ['ผู้สูงอายุล้ม', 'คุณตาล้มลงค่ะ ตอนนี้ไม่รู้สึกตัว', 'medical'],
    ['เจ็บหน้าอก', 'คุณแม่เจ็บหน้าอกและหายใจไม่ออก', 'medical'],
    ['รถชน', 'เห็นรถชน มีคนบาดเจ็บอยู่ข้างถนน', 'medical'],
    ['มีคนงัดบ้าน', 'มีคนกำลังงัดบ้าน กลัวเขาเข้ามา', 'danger'],
    ['ถูกขู่ทำร้าย', 'มีคนถือมีดกำลังขู่จะทำร้าย', 'danger'],
    ['โดนปล้น', 'โดนปล้นที่ปากซอย ไม่รู้ต้องแจ้งที่ไหน', 'danger'],
    ['ควันจากบ้าน', 'เห็นควันออกจากบ้านข้าง ๆ', 'fire'],
    ['ไฟลุกในร้าน', 'ไฟลุกในร้านที่กรุงเทพฯ ช่วยด้วยค่ะ', 'fire'],
    ['ไม่มีที่พักคืนนี้', 'คืนนี้ไม่มีที่พัก ขอความช่วยเหลือหน่อยค่ะ', 'social'],
    ['ผู้สูงอายุไร้ที่พึ่ง', 'พบผู้สูงอายุไม่มีที่อยู่ ไม่มีใครดูแล', 'social'],
    ['ปลุกแล้วไม่ตื่น', 'ปลุกคุณตาแล้วไม่ตื่น เรียกก็ไม่ตอบ', 'medical'],
    ['มีหลายเหตุพร้อมกัน', 'รถชนแล้วมีไฟลุก ไม่รู้ต้องโทรหาใคร', 'human'],
    ['กลัวโทรไปรบกวน', 'มีเรื่องอยากขอความช่วยเหลือ แต่กลัวโทรไปรบกวน', 'human'],
    ['ได้กลิ่นไหม้ แต่ยังไม่เห็นต้นเหตุ', 'ได้กลิ่นไหม้จากครัว แต่ยังไม่แน่ใจว่ามีไฟลุก', 'human', 'fire']
  ];

  // These outcomes belong to the named rehearsal scenes only. Free-form reports use the ordinary routing flow.
  const practiceCases = [
    {level: 'เร่งด่วนสูง', text: 'คุณตาในฉากทรุดลง เรียกแล้วไม่ตอบ', route: 'medical', clip: 'practicered',
      name: 'ทีมฉุกเฉินจำลอง', next: 'ทีมฉุกเฉินจำลองรับเรื่องเพื่อประเมินต่อ'},
    {level: 'ประเมินภายในวันนี้', text: 'ผู้ป่วยในฉากต้องการให้คลินิกประเมินอาการวันนี้', route: 'human', clip: 'practiceamber',
      name: 'คลินิกจำลอง', next: 'คลินิกจำลองรับคำขอประเมินภายในวันนี้'},
    {level: 'ทบทวนการดูแลที่บ้าน', text: 'ผู้ป่วยในฉากอยากทบทวนแผนดูแลที่ได้รับจากคลินิก', route: 'human', clip: 'practicegreen',
      name: 'ทีมดูแลจำลอง', next: 'ทีมดูแลจำลองรับคำขอทบทวนแผนดูแลที่บ้าน'}
  ];

  root.dispatchCore = {destinations, classify, analyze, confirmation, clarificationFor, resolveFireAnswer, semanticDecision, dialChoices, examples, practiceCases};
})(globalThis);
