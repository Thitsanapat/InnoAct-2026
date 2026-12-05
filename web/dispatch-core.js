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
    medical: /ไม่หายใจ|ไม่รู้สึกตัว|หมดสติ|หายใจไม่ออก|สำลัก|หกล้ม|ล้มลง|แน่นหน้าอก|เจ็บหน้าอก|เลือดออก|บาดเจ็บ|ชัก|รถชน/u,
    danger: /กำลังถูกทำร้าย|กำลังทำร้าย|กำลังโดนทำร้าย|บุกรุก|ขู่จะทำร้าย|มีคนถือมีด|ถูกปล้น|โดนปล้น|ยิงกัน|งัดบ้าน|แจ้งตำรวจ/u,
    fire: /ไฟไหม้|เพลิงไหม้|ควันออกจาก|ควันเต็ม|ไฟลุก/u,
    social: /ไม่มีที่นอน|ไม่มีที่อยู่|ไร้ที่พึ่ง|ไร้บ้าน|ถูกทอดทิ้ง|ไม่มีใครดูแล|ไม่มีที่พัก|หาที่พัก|ขอความช่วยเหลือทางสังคม/u
  };
  const dialChoices = Object.freeze({'1': 'medical', '2': 'danger', '3': 'fire', '4': 'social', '0': 'human'});

  function classify(text) {
    const compact = text.normalize('NFKC').replace(/\s+/gu, '');
    const matches = Object.entries(words).filter(([, regex]) => {
      const found = regex.exec(compact);
      if (!found) return false;
      const before = compact.slice(Math.max(0, found.index - 10), found.index);
      return !/(ไม่|ไม่ได้|ไม่ใช่|ไม่มี|ไม่เคย|ยังไม่|หายจาก)$/u.test(before);
    }).map(([route]) => route);
    return matches.length === 1 ? matches[0] : 'human';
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
    ['มีหลายเหตุพร้อมกัน', 'รถชนแล้วมีไฟลุก ไม่รู้ต้องโทรหาใคร', 'human'],
    ['กลัวโทรไปรบกวน', 'มีเรื่องอยากขอความช่วยเหลือ แต่กลัวโทรไปรบกวน', 'human']
  ];

  root.dispatchCore = {destinations, classify, confirmation, dialChoices, examples};
})(globalThis);
