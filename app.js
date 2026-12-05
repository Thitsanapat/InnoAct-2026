'use strict';

const byId = (id) => document.getElementById(id);
const recognitionType = window.SpeechRecognition || window.webkitSpeechRecognition;
const stageLabels = {consent: 'เริ่มทดสอบ', purpose: 'เลือกเรื่องที่ต้องการ', confirm: 'ยืนยันข้อมูล',
  finished: 'จบการแจ้งเรื่อง', stopped: 'จบการทดลอง'};
const caseLabels = {pending: 'รอรับช่วง', accepted: 'กำลังดูแล', closed: 'ปิดเคสแล้ว'};
const inputLabels = {voice: 'เสียง', keypad: 'ปุ่มกด', text: 'ข้อความ'};
const useServer = document.documentElement.dataset.transport === 'server';
const keys = document.querySelectorAll('[data-key]');
let session;
let mode = 'voice';
let busy = false;
let listener;
let queueVersion;
let queueRequest = 0;

async function api(path, data) {
  if (!useServer) return window.carecallDemo(path, data);
  const options = data ? {method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(data)} : {};
  const response = await fetch(`/api/${path}`, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'ติดต่อระบบทดสอบไม่ได้');
  return result;
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function status(id, text = '') {
  const target = byId(id);
  target.textContent = text;
  target.hidden = !text;
}

function stopAudio() {
  if (listener) {
    const current = listener;
    listener = null;
    current.abort();
  }
  window.speechSynthesis?.cancel();
}

function syncControls() {
  document.querySelectorAll('.caller button, [data-scenario]').forEach((button) => { button.disabled = busy; });
  const activeOptions = mode === 'voice' ? (session?.options || []) : [];
  keys.forEach((button) => {
    const key = button.dataset.key;
    button.disabled = busy || (key === '9' ? !activeOptions.length :
      !activeOptions.some((option) => option.key === key));
  });
  byId('mic').disabled = busy || Boolean(listener) || !recognitionType;
  byId('speak').disabled = busy || !window.speechSynthesis;
}

function render(focus = false) {
  byId('start-screen').hidden = Boolean(session);
  byId('session-screen').hidden = !session;
  byId('idle-actions').hidden = Boolean(session);
  byId('active-actions').hidden = !session;
  byId('keypad').hidden = Boolean(session) && (mode === 'text' || session.options.length === 0);
  const stage = session?.stage;
  const stateText = session ? stageLabels[stage] : 'พร้อมโทร';
  byId('caller-status').replaceChildren(element('span', ''), document.createTextNode(stateText));
  if (!session) {
    byId('mode-controls').hidden = true;
    return;
  }

  const active = session.options.length > 0;
  byId('mode-controls').hidden = !active;
  byId('sound').hidden = !active || mode !== 'voice';
  byId('unclear').hidden = !active || stage === 'consent';
  byId('use-text').setAttribute('aria-pressed', String(mode === 'text'));
  byId('use-voice').setAttribute('aria-pressed', String(mode === 'voice'));
  byId('session-step').textContent = stateText;
  byId('prompt').textContent = session.prompt;
  status('notice', session.notice);
  status('case-number', session.case_id ? `หมายเลขเคส ${session.case_id}` : '');
  status('voice-message', active && mode === 'voice' ? (
    recognitionType ? 'ไมค์ใช้บริการถอดเสียงของเบราว์เซอร์ กรุณาพูดเฉพาะคำตอบของเคสสมมติ' :
      'เบราว์เซอร์นี้ไม่มีระบบถอดเสียง ใช้ปุ่มกดหรือข้อความได้') : '');
  byId('restart').textContent = active ? 'วางสาย' : 'กลับไปหน้าโทร';

  const choices = session.options.map((option) => {
    const button = element('button', '', 'answer');
    button.type = 'button';
    if (mode === 'voice') button.append(element('span', option.key, 'answer-key'));
    button.append(element('span', option.label));
    button.addEventListener('click', () => answer(mode === 'voice' ? 'keypad' : 'text', option.key));
    return button;
  });
  byId('answers').replaceChildren(...choices);
  syncControls();
  if (focus) byId('prompt').focus();
}

async function runCaller(work) {
  if (busy) return;
  busy = true;
  stopAudio();
  syncControls();
  status('caller-error');
  try {
    await work();
  } catch (error) {
    status('caller-error', error.message);
  } finally {
    busy = false;
    syncControls();
  }
}

function send(kind, value = '') {
  return api('answer', {id: session.id, revision: session.revision, kind, value});
}

async function start(selectedMode, scenario) {
  await runCaller(async () => {
    if (session?.options.length) await send('cancel');
    mode = selectedMode;
    session = await api('session', {mode});
    render(true);
    if (scenario) {
      session = await send(mode === 'text' ? 'text' : 'keypad', '1');
      if (scenario === 'normal') session = await send('text', '2');
      if (scenario === 'unclear') session = await send('unclear');
      render(true);
      if (scenario === 'emergency') status('notice', 'เลือก “จำลองเหตุฉุกเฉิน” เพื่อดูทางออกของเคสนี้');
    }
  });
}

async function answer(kind, value) {
  if (!session?.options.length) return;
  await runCaller(async () => {
    session = await send(kind, value);
    render(true);
    if (session.case_id) await refreshQueue();
  });
}

function changeMode(next) {
  stopAudio();
  mode = next;
  render();
}

function speak() {
  const synth = window.speechSynthesis;
  if (!synth || !session?.options.length) return;
  stopAudio();
  const thaiVoice = synth.getVoices().find((voice) => voice.lang.toLowerCase().startsWith('th'));
  if (!thaiVoice) {
    status('voice-message', 'ยังไม่พบเสียงภาษาไทยในเบราว์เซอร์หรือระบบปฏิบัติการ อ่านคำถามบนหน้าจอได้');
    byId('prompt').focus();
    return;
  }
  const choices = session.options.map((option) => `กด ${option.key} ${option.label}`).join(' ');
  const prompt = new SpeechSynthesisUtterance(`${session.prompt} ${choices}`);
  prompt.voice = thaiVoice;
  prompt.lang = 'th-TH';
  prompt.rate = 0.9;
  prompt.onerror = (event) => {
    if (!['interrupted', 'canceled'].includes(event.error)) {
      status('voice-message', 'เล่นเสียงไม่ได้ อ่านคำถามและเลือกคำตอบบนหน้าจอได้');
    }
  };
  synth.speak(prompt);
  syncControls();
}

function listen() {
  if (!recognitionType || listener || !session?.options.length) return;
  stopAudio();
  const current = new recognitionType();
  listener = current;
  current.lang = 'th-TH';
  current.interimResults = false;
  current.maxAlternatives = 1;
  status('voice-message', 'กำลังฟัง พูดคำตอบตามตัวเลือกบนหน้าจอ');
  current.onresult = (event) => {
    if (listener !== current) return;
    listener = null;
    const result = event.results[0][0];
    if (result.confidence < 0.55) answer('unclear');
    else answer('voice', result.transcript.slice(0, 300));
  };
  current.onerror = (event) => {
    if (listener !== current) return;
    listener = null;
    if (event.error === 'no-speech') answer('unclear');
    else status('voice-message', 'ไมค์หรือบริการถอดเสียงใช้งานไม่ได้ ลองปุ่มกดหรือข้อความ');
    syncControls();
  };
  current.onend = () => {
    if (listener !== current) return;
    listener = null;
    status('voice-message', 'หยุดฟังแล้ว กดไมค์อีกครั้งหรือเลือกคำตอบบนหน้าจอ');
    syncControls();
  };
  try {
    current.start();
  } catch {
    listener = null;
    status('voice-message', 'เริ่มไมค์ไม่ได้ ลองปุ่มกดหรือข้อความ');
  }
  syncControls();
}

function seconds(value) {
  return `${value} วินาที`;
}

function renderCase(item) {
  const li = element('li', '', 'case');
  li.dataset.route = item.route;
  li.dataset.status = item.status;
  const header = element('div', '', 'case-row');
  const title = element('div', '', 'case-head');
  title.append(element('span', item.id, 'case-id'), element('h3', item.topic));
  header.append(title, element('span', caseLabels[item.status], 'case-status'));
  const used = item.modes.map((input) => inputLabels[input]).join(' → ');
  const summary = [item.route_label, used, `รับเรื่อง ${seconds(item.duration)}`];
  if (item.corrections) summary.push(`แก้ไข ${item.corrections} ครั้ง`);
  if (item.wait !== null) summary.push(`รอรับช่วง ${seconds(item.wait)}`);
  const metadata = element('p', summary.filter(Boolean).join(' · '), 'case-meta');
  li.append(header, metadata);
  if (item.status !== 'closed') {
    const accept = item.status === 'pending';
    const button = element('button', accept ? 'รับช่วงเคส' : 'ปิดเคส', 'case-action');
    button.type = 'button';
    button.id = `action-${item.id}`;
    button.setAttribute('aria-label', `${button.textContent} ${item.id}`);
    button.addEventListener('click', async () => {
      button.disabled = true;
      status('queue-error');
      try {
        await api('case', {id: item.id, action: accept ? 'accept' : 'close'});
        await refreshQueue();
        (byId(button.id) || byId('desk-heading')).focus();
      } catch (error) {
        await refreshQueue();
        status('queue-error', error.message);
        button.disabled = false;
      }
    });
    li.append(button);
  }
  return li;
}

async function refreshQueue() {
  const requestNumber = ++queueRequest;
  try {
    const items = await api('queue');
    if (requestNumber !== queueRequest) return;
    const version = items.map((item) => `${item.id}/${item.status}`).join(',');
    status('queue-error');
    if (queueVersion === version) return;
    queueVersion = version;
    const focusedId = document.activeElement?.id;
    byId('queue').replaceChildren(...items.map(renderCase));
    if (focusedId?.startsWith('action-')) (byId(focusedId) || byId('desk-heading')).focus();
    byId('empty').hidden = items.length > 0;
    for (const name of Object.keys(caseLabels)) {
      byId(`${name}-count`).textContent = items.filter((item) => item.status === name).length;
    }
  } catch {
    if (requestNumber === queueRequest) status('queue-error', 'ติดต่อคิวทดสอบไม่ได้ ระบบจะลองใหม่');
  }
}

for (const button of document.querySelectorAll('[data-start]')) {
  button.addEventListener('click', () => start(button.dataset.start));
}
for (const button of document.querySelectorAll('[data-scenario]')) {
  const name = button.dataset.scenario;
  button.addEventListener('click', () => start(name === 'normal' ? 'text' : 'voice', name));
}
for (const button of keys) {
  const key = button.dataset.key;
  button.addEventListener('click', () => {
    if (key === '9') {
      if (window.speechSynthesis) speak();
      else byId('prompt').focus();
    } else {
      answer('keypad', key);
    }
  });
}
byId('use-voice').addEventListener('click', () => changeMode('voice'));
byId('use-text').addEventListener('click', () => changeMode('text'));
byId('speak').addEventListener('click', speak);
byId('mic').addEventListener('click', listen);
byId('unclear').addEventListener('click', () => answer('unclear'));
byId('desk-heading').tabIndex = -1;
byId('restart').addEventListener('click', () => runCaller(async () => {
  if (session?.options.length) await send('cancel');
  session = null;
  render();
  document.querySelector('[data-start="voice"]').focus();
}));

render();
syncControls();
refreshQueue();
window.setInterval(refreshQueue, 2500);
