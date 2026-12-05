'use strict';

// GitHub Pages runs the synthetic call and queue inside the current tab.
(() => {
  const menus = {
    consent: [['1', 'พร้อมเริ่มทดสอบ', 'พร้อม', 'ยินยอม'], ['2', 'ยุติการทดสอบ', 'ยุติ', 'ไม่ยินยอม']],
    purpose: [['1', 'จำลองเหตุฉุกเฉิน', 'เหตุฉุกเฉิน', 'ฉุกเฉิน'],
      ['2', 'สอบถามช่องทางติดต่อหน่วยบริการ', 'หน่วยบริการ', 'ช่องทางติดต่อ'],
      ['3', 'สอบถามเรื่องการนัดหมาย', 'นัดหมาย', 'เรื่องนัดหมาย'],
      ['0', 'ขอเจ้าหน้าที่ช่วย', 'ขอเจ้าหน้าที่', 'เจ้าหน้าที่']],
    confirm: [['1', 'ถูกต้อง ส่งให้เจ้าหน้าที่', 'ถูกต้อง', 'ใช่', 'ยืนยัน'],
      ['2', 'ขอเลือกใหม่', 'เลือกใหม่', 'ไม่ถูกต้อง', 'ไม่ใช่'],
      ['0', 'ขอเจ้าหน้าที่ช่วย', 'ขอเจ้าหน้าที่', 'เจ้าหน้าที่']]
  };
  const routes = {
    emergency: ['แจ้งเหตุฉุกเฉินในสถานการณ์จำลอง', 'จบการจำลองเส้นทางฉุกเฉิน หากเป็นเหตุจริงให้โทร 1669 โดยตรง'],
    review: ['ต้องให้เจ้าหน้าที่สอบถามเพิ่มเติม', 'ส่งเข้าคิวเจ้าหน้าที่ทดสอบแล้ว เจ้าหน้าที่จะสอบถามรายละเอียดเพิ่มเติม'],
    service: ['สอบถามบริการหรือการนัดหมาย', 'ส่งเรื่องเข้าคิวเจ้าหน้าที่ทดสอบแล้ว']
  };
  const numbers = ['ศูนย์', 'หนึ่ง', 'สอง', 'สาม'];
  const sessions = new Map();
  const cases = new Map();
  let sessionCount = 0;
  let caseCount = 0;
  const now = () => performance.now();
  const secondsSince = (start) => Math.floor((now() - start) / 1000);

  function view(session) {
    const prompts = {
      consent: 'คุณพร้อมใช้ข้อมูลสมมติในการทดสอบหรือไม่',
      purpose: 'วันนี้คุณอยากให้ CareCall ช่วยเรื่องอะไร',
      confirm: `ข้อมูลที่ได้คือ “${session.topic}” ถูกต้องไหม`
    };
    return {id: session.id, revision: session.revision, stage: session.stage, case_id: session.caseId,
      options: (menus[session.stage] || []).map(([key, label]) => ({key, label})),
      prompt: prompts[session.stage] || session.notice,
      notice: prompts[session.stage] ? session.notice : ''};
  }

  function spokenKey(options, value) {
    const normalize = (text) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
    const spoken = normalize(value).replace(/(?:นะครับ|นะคะ|ครับ|ค่ะ|คะ)$/u, '');
    return options.find(([digit, ...aliases]) => [digit, String.fromCharCode(0x0e50 + Number(digit)),
      numbers[digit], `กด${digit}`, `กด${numbers[digit]}`, ...aliases].some((alias) => normalize(alias) === spoken))?.[0];
  }

  function finish(session, route, topic) {
    const id = `DEMO-${String(++caseCount).padStart(3, '0')}`;
    const [routeLabel, notice] = routes[route];
    cases.set(id, {id, route, route_label: routeLabel, topic, modes: [...session.modes],
      corrections: session.corrections, status: 'pending', created: now(),
      duration: secondsSince(session.created), wait: null});
    session.caseId = id;
    session.stage = 'finished';
    session.notice = notice;
  }

  function stop(session) {
    session.stage = 'stopped';
    session.notice = 'จบการทดสอบ ยังไม่มีเคสส่งให้เจ้าหน้าที่';
  }

  function advance(session, {kind, value}) {
    if (kind === 'cancel') return stop(session);
    const options = menus[session.stage];
    const digit = kind === 'voice' ? spokenKey(options, value) : value;
    const selected = kind === 'unclear' ? null : options.find(([key]) => key === digit);
    session.modes.add(kind === 'unclear' ? 'voice' : kind);
    if (!selected) {
      if (++session.misses < 2) {
        session.notice = 'ระบบรับคำตอบไม่ชัด ลองตอบอีกครั้ง หรือใช้ปุ่มกดหรือข้อความ';
      } else if (session.stage === 'consent') {
        stop(session);
      } else {
        finish(session, 'review', 'ระบบรับคำตอบไม่ชัดสองครั้ง');
      }
      return;
    }
    session.misses = 0;
    session.notice = '';
    if (session.stage === 'consent') {
      if (digit === '1') session.stage = 'purpose';
      else stop(session);
    } else if (session.stage === 'purpose') {
      if (digit === '1') finish(session, 'emergency', selected[1]);
      else if (digit === '0') finish(session, 'review', selected[1]);
      else {
        session.topic = selected[1];
        session.stage = 'confirm';
      }
    } else if (digit === '2') {
      session.corrections++;
      session.stage = 'purpose';
    } else if (digit === '0') {
      finish(session, 'review', 'ผู้ใช้ขอให้เจ้าหน้าที่ตรวจสอบรายละเอียด');
    } else {
      finish(session, 'service', session.topic);
    }
  }

  window.carecallDemo = function carecallDemo(path, data) {
    if (path === 'queue') return [...cases.values()].reverse();
    if (path === 'session') {
      const id = `session-${++sessionCount}`;
      const session = {id, revision: 0, stage: 'consent', notice: '', caseId: null,
        created: now(), corrections: 0, misses: 0, modes: new Set()};
      sessions.set(id, session);
      return view(session);
    }
    if (path === 'answer') {
      const session = sessions.get(data.id);
      if (!session) throw new Error('ไม่พบสายทดลอง กรุณาเริ่มใหม่');
      if (session.revision === data.revision && menus[session.stage]) {
        advance(session, data);
        session.revision++;
      }
      return view(session);
    }
    if (path === 'case') {
      const item = cases.get(data.id);
      if (item && data.action === 'accept' && item.status === 'pending') {
        item.status = 'accepted';
        item.wait = secondsSince(item.created);
      } else if (item && data.action === 'close' && item.status === 'accepted') {
        item.status = 'closed';
      } else {
        throw new Error('สถานะเคสเปลี่ยนแล้ว กรุณาลองใหม่');
      }
      return item;
    }
    throw new Error('ไม่พบคำขอในเดโม');
  };
})();
