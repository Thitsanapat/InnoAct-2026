'use strict';

const find = (id) => document.getElementById(id);
const {destinations, analyze, confirmation, clarificationFor, resolveFireAnswer, semanticDecision, dialChoices, examples, practiceCases} = globalThis.dispatchCore;
const access = globalThis.dispatchAccess;
const useServer = document.documentElement.dataset.transport === 'server';
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const AudioContextType = window.AudioContext || window.webkitAudioContext;
const player = new Audio();
const demoNumber = '100';
const keypad = document.querySelectorAll('[data-dial]');
const digitRows = ['123', '456', '789', '*0#'];
const state = {stage: 'idle', channel: 'voice', practice: null, route: null, source: null, question: null, landmark: '', report: '', heard: '', turn: 0, unclear: 0};
const canRecord = Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder && AudioContextType);
const hasLocalMic = useServer && canRecord
  ? fetch('/api/dispatch-capabilities').then((response) => response.json())
    .then((result) => result.local_transcription === true).catch(() => false)
  : Promise.resolve(false);

let audioContext;
let browserMode = false;
let micStream;
let capture;
let recognition;
let callId = 0;
let soundId = 0;
let timer;
let utterance;
let automatic = false;
let dialed = '';
let connecting = false;
let semanticWorker;
let semanticReady = false;
let semanticId = 0;
let semanticPending;
let relaySelection;

const copy = {
  idle: ['พร้อมโทร', 'โทรเข้ามาเล่าเหตุได้เลย', 'กดเริ่มสาย จากนั้นรอคำถามแล้วพูดตอบ'],
  relay: ['รอล่ามจำลอง', 'ให้ผู้ร่วมทดลองกดรับสายในบทล่ามภาษามือ', 'ใช้กล้องตัวอย่างหรือเล่นบทล่ามด้วยข้อความได้'],
  open: ['รอฟังเหตุ', 'เล่าได้เลยค่ะ เกิดอะไรขึ้น', 'บอกสั้น ๆ ว่าเกิดอะไรขึ้น ใช้เหตุสมมติเท่านั้น'],
  clarify: ['ขอถามเพิ่ม', '', 'พูดหรือพิมพ์ตอบ หรือกด 0 ให้เจ้าหน้าที่ช่วย'],
  review: ['ยืนยันปลายทาง', '', 'พูดว่า “ใช่” เพื่อไปต่อ หรือ “ไม่ใช่” เพื่อเล่าใหม่'],
  location: ['จุดเกิดเหตุ', 'เหตุอยู่ใกล้จุดสังเกตอะไรคะ', 'บอกจุดสังเกตสมมติ หรือพูดว่า “ไม่ทราบ” ก็ได้'],
  handoff: ['กำลังส่งสาย', 'กำลังจำลองการส่งสาย', 'กำลังส่งสรุปให้เจ้าหน้าที่ปลายทางจำลอง'],
  connected: ['รับสายแล้ว', 'เจ้าหน้าที่จำลองรับช่วงแล้วค่ะ', 'เมื่อพร้อม กดวางสายเพื่อจบการทดลอง']
};
const questions = {
  fire: ['clarifyfire', 'ตอนนี้ยังเห็นไฟหรือควันอยู่ไหมคะ ตอบว่าเห็น ไม่เห็น หรือไม่แน่ใจก็ได้ค่ะ'],
  details: ['clarifydetails', 'ค่อย ๆ เล่าได้ค่ะ ตอนนี้เกิดอะไรขึ้น และอยากให้ช่วยเรื่องอะไรคะ']
};
const textCopy = {
  idle: ['พร้อมเริ่ม', '', ''],
  open: ['รอข้อความ', 'พิมพ์ได้เลยค่ะ เกิดอะไรขึ้น', 'ใช้เหตุสมมติ หรือเลือกเรื่องด้วยแป้นกด'],
  clarify: ['ขอข้อมูลเพิ่ม', '', 'พิมพ์ตอบ หรือกด 0 ให้เจ้าหน้าที่ช่วย'],
  review: ['ยืนยันปลายทาง', '', 'พิมพ์ “ใช่” หรือ “ไม่ใช่” หรือใช้แป้นกด'],
  location: ['จุดเกิดเหตุ', 'เหตุอยู่ใกล้จุดสังเกตอะไรคะ', 'พิมพ์จุดสังเกตสมมติ หรือพิมพ์ “ไม่ทราบ”'],
  handoff: ['กำลังส่งเรื่อง', 'ส่งข้อมูลให้ปลายทางจำลองแล้ว', 'รอการตอบรับ'],
  connected: ['รับเรื่องแล้ว', 'เจ้าหน้าที่จำลองรับเรื่องแล้วค่ะ', 'กดจบเรื่องเมื่ออ่านคำตอบแล้ว']
};
const keypadTopics = {'1': 'การแพทย์', '2': 'เหตุด่วน', '3': 'ไฟไหม้', '4': 'ปัญหาสังคม', '0': 'ขอคนช่วย'};

function silent() {
  return state.channel !== 'voice';
}

function destination() {
  return state.practice || destinations[state.route];
}

function interactive() {
  return ['open', 'clarify', 'review', 'location'].includes(state.stage);
}

function activity(label, listening = false) {
  const target = find('activity');
  target.textContent = label;
  target.dataset.listening = String(listening);
}

function message(text = '') {
  const target = find('dispatch-error');
  target.textContent = text;
  target.hidden = !text;
}

function loadSemantics() {
  if (semanticWorker) return;
  const button = find('load-semantics');
  const status = find('semantic-status');
  let loadTimeout;
  const unavailable = () => {
    clearTimeout(loadTimeout);
    semanticPending?.finish(null);
    semanticWorker?.terminate();
    semanticWorker = undefined;
    semanticReady = false;
    status.textContent = 'โหลดไม่สำเร็จ เดโมปกติยังเล่นได้';
    button.disabled = false;
  };
  try {
    const worker = new Worker('./dispatch-semantic-worker.js?v=2', {type: 'module'});
    semanticWorker = worker;
    button.disabled = true;
    status.textContent = 'กำลังโหลดโมเดล ระหว่างนี้โทรได้เลย';
    loadTimeout = setTimeout(unavailable, 150000);
    worker.onerror = unavailable;
    worker.onmessage = ({data}) => {
      if (semanticWorker !== worker) return;
      if (data.type === 'ready') {
        clearTimeout(loadTimeout);
        semanticReady = true;
        status.textContent = 'โมเดลอ่านความหมายพร้อมแล้ว';
      } else if (data.type === 'unavailable') {
        unavailable();
      } else if (data.type === 'result' && semanticPending?.id === data.id) {
        semanticPending.finish(data.scores);
      }
    };
  } catch {
    unavailable();
  }
}

function scoreSemantics(text) {
  semanticPending?.finish(null);
  const id = ++semanticId;
  return new Promise((resolve) => {
    const finish = (scores) => {
      clearTimeout(deadline);
      if (semanticPending?.id === id) semanticPending = undefined;
      resolve(scores);
    };
    const deadline = setTimeout(() => finish(null), 3500);
    semanticPending = {id, finish};
    semanticWorker.postMessage({id, text});
  });
}

function stopSound() {
  soundId++;
  player.onended = null;
  player.pause();
  window.speechSynthesis?.cancel();
  utterance = undefined;
}

function playTones(pitches, duration, volume) {
  if (!AudioContextType) return;
  try {
    audioContext ??= new AudioContextType();
    audioContext.resume().catch(() => {});
    const output = audioContext.createGain();
    const start = audioContext.currentTime;
    output.gain.setValueAtTime(0.001, start);
    output.gain.linearRampToValueAtTime(volume, start + 0.015);
    output.gain.setValueAtTime(volume, start + duration - 0.03);
    output.gain.linearRampToValueAtTime(0, start + duration - 0.01);
    output.connect(audioContext.destination);
    for (const pitch of pitches) {
      const oscillator = audioContext.createOscillator();
      oscillator.frequency.value = pitch;
      oscillator.connect(output);
      oscillator.start(start);
      oscillator.stop(start + duration);
    }
  } catch {
    // The call can continue if the optional opening tone cannot play.
  }
}

function startAudio() {
  playTones([400, 450], 0.55, 0.03);
}

function updateDialpad() {
  const idle = state.stage === 'idle';
  find('dial-display').hidden = !idle;
  find('in-call-display').hidden = idle;
  find('dialed-number').textContent = dialed || demoNumber;
  find('dialed-number').setAttribute('aria-label', 'หมายเลข ' + (dialed || demoNumber));
  find('dial-hint').textContent = silent() ? 'ปลายทางข้อความทดลอง' : connecting ? 'กำลังโทรเข้า CareCall…' : 'กดเลข หรือกดปุ่มโทรได้เลย';
  find('call-start').disabled = !idle || connecting;
  find('call-end').disabled = idle && !connecting;
  find('dial-clear').hidden = !idle;
  find('dial-clear').disabled = !dialed || connecting;
  find('listen-again').hidden = idle;
  find('listen-again').disabled = !interactive();
  const clarifyKeys = state.question?.kind === 'fire' ? '0129' : '09';
  const activeKeys = {open: '012349', clarify: clarifyKeys, review: '0129', location: '29'}[state.stage] || '';
  for (const key of keypad) {
    const digit = key.dataset.dial;
    key.disabled = connecting || (idle ? !/\d/.test(digit) : !activeKeys.includes(digit));
  }
}

function keypress(digit) {
  if (connecting) return;
  const row = digitRows.findIndex((keys) => keys.includes(digit));
  if (row < 0) return;
  if (state.stage === 'idle' && (!/\d/.test(digit) || dialed.length >= 8)) return;
  if (!silent()) playTones([[697, 770, 852, 941][row], [1209, 1336, 1477][digitRows[row].indexOf(digit)]], 0.095, 0.022);
  if (state.stage === 'idle') {
    dialed += digit;
    message();
    updateDialpad();
  } else if (digit === '9' && interactive()) {
    replay();
  } else if (state.stage === 'open' && dialChoices[digit]) {
    state.report = 'เลือก ' + keypadTopics[digit] + ' ด้วยแป้นกด';
    access.append(state.report, true);
    selectRoute(dialChoices[digit]);
  } else if (state.stage === 'clarify') {
    if (digit === '0') { access.append('ขอคนช่วย', true); selectRoute('human', 'guard'); }
    else if (state.question.kind === 'fire' && (digit === '1' || digit === '2')) {
      receive(digit === '1' ? 'เห็น' : 'ไม่เห็นไฟหรือควัน');
    }
  } else if (state.stage === 'review') {
    if (digit === '1') { access.append('ใช่ ไปต่อ', true); go('location'); }
    else if (digit === '2') { access.append('ขอเล่าใหม่', true); reopen(); }
    else if (digit === '0') { access.append('ขอคนช่วย', true); selectRoute('human'); }
  } else if (state.stage === 'location' && digit === '2') {
    access.append('ไม่ทราบจุดสังเกต', true);
    transfer('');
  }
}

function say(clip, fallback, after, delay = 0) {
  stopSound();
  const current = soundId;
  activity('CareCall กำลังพูด');
  const finish = () => {
    if (current === soundId) after?.();
  };
  const play = () => {
    if (current !== soundId) return;
    player.src = './dispatch-audio/' + clip + '.wav';
    player.onended = finish;
    player.play().catch(() => {
      if (current !== soundId) return;
      const synth = window.speechSynthesis;
      const thai = synth?.getVoices().find((voice) => voice.lang.toLowerCase().startsWith('th'));
      if (!thai) {
        message('เปิดเสียงไม่ได้ อ่านคำถามบนหน้าจอแล้วตอบได้');
        finish();
        return;
      }
      utterance = new SpeechSynthesisUtterance(fallback);
      utterance.voice = thai;
      utterance.lang = 'th-TH';
      utterance.onend = finish;
      utterance.onerror = finish;
      synth.speak(utterance);
    });
  };
  if (delay) setTimeout(play, delay);
  else play();
}

function playStage(delay = 0) {
  if (state.stage === 'idle') return;
  const turn = state.turn;
  const done = () => {
    if (turn !== state.turn) return;
    if (state.stage === 'handoff') {
      timer = setTimeout(() => { if (turn === state.turn) go('connected'); }, 250);
    } else if (interactive() && automatic && state.unclear < 2) {
      const cue = soundId;
      setTimeout(() => { if (turn === state.turn && cue === soundId) listen(); }, 260);
    } else {
      activity(state.stage === 'connected' ? 'จบการสนทนา' : 'รอคำตอบ');
    }
  };
  if (silent()) {
    access.append(find('call-prompt').textContent);
    if (state.stage === 'handoff') {
      timer = setTimeout(done, 450);
    } else {
      activity(state.stage === 'connected' ? 'จบการสนทนา' : state.stage === 'relay' ? 'รอล่าม' : 'รอคำตอบ');
    }
    return;
  }
  if (state.stage === 'review') {
    say(state.practice?.clip || state.route, find('call-prompt').textContent, done, delay);
  } else if (state.stage === 'clarify') {
    const [clip, prompt] = questions[state.question.kind];
    say(clip, prompt, done, delay);
  } else {
    say(state.stage, copy[state.stage][1], done, delay);
  }
}

function makeButton(label, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'dispatch-choice';
  button.textContent = label;
  button.addEventListener('click', action);
  return button;
}

function displayRoute() {
  const summary = find('route-summary');
  const label = document.createElement('p');
  summary.replaceChildren();
  if (!state.route) {
    label.className = 'route-empty';
    label.textContent = 'ปลายทางจะแสดงเมื่อเข้าใจเหตุแล้ว';
    summary.append(label);
  } else {
    const {name, number} = destination();
    const heading = document.createElement('p');
    heading.className = 'route-name';
    heading.textContent = number ? name + ' · ' + number : name;
    label.className = 'route-state';
    label.textContent = {review: 'รอผู้โทรยืนยันปลายทาง', location: 'ยืนยันปลายทางแล้ว',
      handoff: 'กำลังส่งสายไปปลายทางทดสอบ', connected: 'ปลายทางทดสอบรับสายแล้ว'}[state.stage];
    const source = document.createElement('p');
    source.className = 'route-state';
    if (state.practice) source.dataset.practice = state.practice.clip;
    source.textContent = {model: 'โมเดลภาษาไทยเสนอ · กฎตรวจปลายทาง', rules: 'เลือกจากกฎรับแจ้งเหตุ',
      semantic: 'โมเดลอ่านความหมายเสนอ · กฎตรวจปลายทาง',
      practice: state.practice ? 'ระดับในฉากสมมติ · ' + state.practice.level : '',
      clarified: 'ใช้คำตอบเพิ่มเติมตรวจปลายทาง',
      guard: 'กฎส่งให้คนช่วยตรวจเหตุที่กำกวม', review: 'ข้อมูลยังไม่ชัด ขอให้เจ้าหน้าที่ช่วย'}[state.source] || '';
    summary.append(heading, label, source);
  }
  find('location-detail').textContent = state.landmark || 'ยังไม่มีจุดสังเกต';
  find('case-detail').textContent = state.report || 'ยังไม่มีข้อมูล';
}

function render() {
  const [status, title, hint] = (silent() && textCopy[state.stage]) || copy[state.stage];
  const practice = state.practice;
  find('stage-label').textContent = status;
  let prompt = title;
  if (state.stage === 'review') {
    prompt = practice ? 'ฉากสมมติ ' + practice.level + ' ส่งเรื่องไปที่' + practice.name + ' ใช่ไหมคะ'
      : 'ขอทวนค่ะ ปลายทางคือ ' + destination().name + ' ใช่ไหมคะ';
  } else if (state.stage === 'clarify') {
    prompt = questions[state.question.kind][1];
  } else if (state.stage === 'connected' && practice) {
    prompt = practice.next;
  }
  find('call-prompt').textContent = prompt;
  find('call-notice').textContent = hint;
  find('heard').hidden = !state.heard;
  find('heard').textContent = state.heard ? (silent() ? 'ข้อความ “' : 'ได้ยินว่า “') + state.heard + '”' : '';
  updateDialpad();
  find('manual-controls').hidden = silent() || !interactive();
  access.update(state.stage, interactive());
  const buttons = find('call-options');
  buttons.replaceChildren();
  if (state.stage === 'open') {
    for (const key of ['1', '2', '3', '4', '0']) {
      buttons.append(makeButton(key + ' ' + keypadTopics[key], () => keypress(key)));
    }
  } else if (state.stage === 'clarify') {
    if (state.question.kind === 'fire') {
      buttons.append(makeButton('1 ยังเห็น', () => receive('เห็น')),
        makeButton('2 ไม่เห็น', () => receive('ไม่เห็นไฟหรือควัน')));
    }
    buttons.append(makeButton('0 ขอคนช่วย', () => keypress('0')));
  } else if (state.stage === 'review') {
    buttons.append(makeButton('1 ใช่ ไปต่อ', () => keypress('1')), makeButton('2 เล่าใหม่', () => keypress('2')),
      makeButton('0 ขอคนช่วย', () => keypress('0')));
  } else if (state.stage === 'location') {
    buttons.append(makeButton('2 ข้ามจุดสังเกต', () => keypress('2')));
  }
  displayRoute();
}

function stopListening() {
  if (capture) {
    const active = capture;
    capture = undefined;
    clearInterval(active.monitor);
    active.source.disconnect();
    if (active.recorder.state === 'recording') active.recorder.stop();
  }
  if (recognition) {
    const active = recognition;
    recognition = undefined;
    active.abort();
  }
}

function releaseMic() {
  stopListening();
  micStream?.getTracks().forEach((track) => track.stop());
  micStream = undefined;
  browserMode = false;
  automatic = false;
}

function go(stage, delay = 0) {
  const focusAnswer = silent() && find('answer-controls').contains(document.activeElement);
  clearTimeout(timer);
  stopListening();
  stopSound();
  state.turn++;
  state.unclear = 0;
  state.stage = stage;
  find('typed-answer').value = '';
  message();
  render();
  if (focusAnswer) (interactive() ? find('typed-answer') : find('call-end')).focus({preventScroll: true});
  if (stage === 'idle') {
    activity('ยังไม่ได้โทร');
    return;
  }
  if (stage === 'handoff') {
    releaseMic();
    access.resetCamera();
  }
  playStage(delay);
}

function reopen() {
  state.practice = null;
  state.route = null;
  state.source = null;
  state.landmark = '';
  state.heard = '';
  state.report = '';
  state.question = null;
  go('open');
}

function selectRoute(route, source = null, delay = 0) {
  if (source !== 'practice') state.practice = null;
  state.route = route;
  state.source = source;
  state.question = null;
  go('review', delay);
}

async function handleReport(text, canAsk = true, delay = 0) {
  let decision = analyze(text);
  let kind = clarificationFor(text, decision);
  if (!delay && semanticReady && text.length >= 10 && decision.source === 'review' && kind !== 'fire') {
    const turn = state.turn;
    activity('กำลังตีความข้อความ');
    decision = semanticDecision(await scoreSemantics(text), decision);
    if (turn !== state.turn) return;
    kind = clarificationFor(text, decision);
  }
  if (canAsk && kind) {
    state.question = {kind, text, initialDecision: decision};
    go('clarify', delay);
  } else if (kind === 'fire') {
    selectRoute('human', 'guard', delay);
  } else {
    selectRoute(decision.route, decision.source, delay);
  }
}

function transfer(landmark) {
  state.landmark = landmark;
  state.heard = '';
  go('handoff');
}

function retry(text) {
  state.unclear++;
  if (silent()) {
    access.append(text);
    activity('รอข้อความ');
    return;
  }
  message(text);
  if (state.unclear >= 2) {
    activity('พักการฟัง');
    say('pause', 'ยังได้ยินไม่ชัดค่ะ กดฟังคำถามอีกครั้งเพื่อเริ่มฟังใหม่', () => activity('พักการฟัง'));
    return;
  }
  say('retry', 'ยังฟังไม่ชัดค่ะ ลองพูดอีกครั้งได้เลยนะคะ', () => {
    if (automatic && interactive()) listen();
    else activity('รอคำตอบ');
  });
}

function receive(text) {
  if (!interactive()) return;
  text = text.trim().slice(0, 180);
  if (!text) {
    retry(silent() ? 'พิมพ์ข้อความหรือเลือกปุ่มตอบได้เลยค่ะ' : 'ยังฟังไม่ชัด ลองพูดอีกครั้ง');
    return;
  }
  access.append(text, true);
  if (state.stage === 'open') {
    state.heard = text;
    state.report = text;
    handleReport(text);
  } else if (state.stage === 'clarify') {
    const question = state.question;
    state.heard = text;
    state.report = (question.text + ' / ' + text).slice(0, 360);
    if (question.kind === 'fire') {
      const decision = resolveFireAnswer(text, question.initialDecision, question.text);
      if (decision) selectRoute(decision.route, decision.source);
      else if (state.unclear) selectRoute('human', 'guard');
      else {
        question.text += ' ' + text;
        retry('ยังไม่ชัดว่ามีไฟหรือควันไหม ลองตอบอีกครั้งได้เลย');
      }
    } else {
      handleReport(question.text + ' ' + text, false);
    }
  } else if (state.stage === 'review') {
    const result = confirmation(text);
    if (result === 'yes') go('location');
    else if (result === 'no') reopen();
    else retry(silent() ? 'พิมพ์ว่า “ใช่” หรือ “ไม่ใช่”' : 'ยังไม่แน่ใจ ลองพูดว่า “ใช่” หรือ “ไม่ใช่”');
  } else if (state.stage === 'location') {
    const skip = /^(?:ไม่ทราบ|ไม่รู้|ไม่มี|ข้าม)(?:ตำแหน่ง|จุดสังเกต|ครับ|ค่ะ|คะ|จ้ะ|จ้า)*$/u.test(text.replace(/\s+/gu, ''));
    transfer(skip ? '' : text);
  }
}

function watchSilence(active, analyser) {
  const samples = new Float32Array(analyser.fftSize);
  const started = performance.now();
  let lastVoice = 0;
  let loudFrames = 0;
  return setInterval(() => {
    if (capture !== active || active.recorder.state !== 'recording') return;
    const time = performance.now();
    analyser.getFloatTimeDomainData(samples);
    let total = 0;
    for (const sample of samples) total += sample * sample;
    if (Math.sqrt(total / samples.length) >= 0.011) {
      if (++loudFrames >= 2) {
        lastVoice = time;
        active.detectedVoice = true;
      }
    } else {
      loudFrames = 0;
    }
    const noSpeech = !lastVoice && time - started >= 10000;
    const endOfSpeech = lastVoice && time - lastVoice >= 1250;
    if (noSpeech || endOfSpeech || time - started >= 14900) active.recorder.stop();
  }, 75);
}

function listenLocal() {
  const turn = state.turn;
  const chunks = [];
  try {
    const source = audioContext.createMediaStreamSource(micStream);
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 1024;
    const recorder = new MediaRecorder(micStream);
    const active = {recorder, source, detectedVoice: false, monitor: null};
    capture = active;
    source.connect(analyser);
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    recorder.onstop = async () => {
      clearInterval(active.monitor);
      source.disconnect();
      if (capture !== active || turn !== state.turn) return;
      capture = undefined;
      if (!active.detectedVoice || chunks.length === 0) {
        receive('');
        return;
      }
      activity('กำลังถอดเสียง');
      try {
        const audio = new Blob(chunks, {type: recorder.mimeType || 'audio/webm'});
        const response = await fetch('/api/dispatch-transcribe', {
          method: 'POST', headers: {'X-CareCall-Turn': state.stage}, body: audio
        });
        const result = await response.json();
        if (turn !== state.turn) return;
        if (!response.ok) throw Error(result.error);
        receive(result.text);
      } catch (error) {
        if (turn !== state.turn) return;
        activity('พักการฟัง');
        message(error.message || 'ถอดเสียงไม่ได้ ลองฟังคำถามอีกครั้งหรือพิมพ์ตอบ');
      }
    };
    recorder.start();
    active.monitor = watchSilence(active, analyser);
    activity('กำลังฟัง พูดได้เลย', true);
  } catch {
    releaseMic();
    activity('รอคำตอบ');
    message('เปิดการบันทึกเสียงไม่สำเร็จ ใช้ปุ่มหรือพิมพ์ตอบได้');
  }
}

function listenBrowser() {
  const active = new Recognition();
  recognition = active;
  active.lang = 'th-TH';
  active.interimResults = false;
  active.onresult = (event) => {
    if (recognition !== active) return;
    recognition = undefined;
    const result = event.results[0][0];
    receive(result.confidence >= 0.4 ? result.transcript : '');
  };
  active.onerror = (event) => {
    if (recognition !== active) return;
    recognition = undefined;
    if (event.error === 'no-speech') receive('');
    else {
      releaseMic();
      activity('รอคำตอบ');
      message('เบราว์เซอร์ถอดเสียงไม่สำเร็จ ใช้ปุ่มหรือพิมพ์ตอบได้');
    }
  };
  active.onend = () => {
    if (recognition !== active) return;
    recognition = undefined;
    receive('');
  };
  try {
    active.start();
    activity('กำลังฟัง พูดได้เลย', true);
  } catch {
    releaseMic();
    activity('รอคำตอบ');
    message('เริ่มไมค์ไม่ได้ ใช้ปุ่มหรือพิมพ์ตอบได้');
  }
}

function listen() {
  if (!automatic || !interactive() || capture || recognition) return;
  if (micStream) listenLocal();
  else if (browserMode) listenBrowser();
}

function beginCall(example, practice, delay = 0) {
  state.route = null;
  state.source = null;
  state.question = null;
  state.landmark = '';
  state.report = example;
  state.heard = example;
  state.practice = practice;
  access.append(example, true);
  if (practice) selectRoute(practice.route, 'practice', delay);
  else if (example) handleReport(example, true, delay);
  else go('open', delay);
}

async function startCall(example = '', practice = null) {
  if (!example && (connecting || state.stage !== 'idle')) return;
  if (!example && dialed && dialed !== demoNumber) {
    message('เดโมใช้เบอร์ 100 เท่านั้น ลบเลขแล้วลองใหม่ได้');
    return;
  }
  const id = ++callId;
  state.turn++;
  clearTimeout(timer);
  releaseMic();
  stopSound();
  if (silent()) {
    connecting = false;
    access.clear();
    if (state.channel === 'vrs') {
      state.route = null;
      state.source = null;
      state.practice = null;
      state.question = null;
      state.report = '';
      state.landmark = '';
      state.heard = '';
      relaySelection = {example, practice};
      go('relay');
    } else {
      beginCall(example, practice);
    }
    find('channel-inbox').scrollIntoView({block: 'nearest'});
    return;
  }
  startAudio();
  connecting = true;
  updateDialpad();
  message();
  activity('กำลังเปิดไมค์');
  let permissionError = false;
  try {
    if (await hasLocalMic) {
      const stream = await navigator.mediaDevices.getUserMedia({audio: {
        echoCancellation: true, noiseSuppression: true, autoGainControl: true
      }});
      if (id !== callId) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      micStream = stream;
      automatic = true;
    } else if (id === callId && Recognition) {
      browserMode = true;
      automatic = true;
    }
  } catch {
    permissionError = true;
  } finally {
    if (id === callId) connecting = false;
  }
  if (id !== callId) return;
  beginCall(example, practice, 620);
  if (permissionError) message('ยังไม่ได้อนุญาตไมค์ วางสายแล้วเริ่มใหม่ หรือใช้ปุ่มและข้อความ');
  else if (!automatic) message('เครื่องนี้ไม่มีการถอดเสียง ใช้ปุ่มหรือพิมพ์ตอบได้');
  else if (browserMode) message('เบราว์เซอร์อาจส่งเสียงไปประมวลผล ใช้เฉพาะข้อมูลสมมติ');
}

function replay() {
  if (!interactive()) return;
  stopListening();
  state.turn++;
  state.unclear = 0;
  playStage();
}

function fillExamples() {
  function card(label, text, target, practice = null) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'example-card';
    if (practice) button.dataset.practice = practice.clip;
    const title = document.createElement('strong');
    title.textContent = 'ลองเคส ' + label;
    const description = document.createElement('small');
    description.textContent = '“' + text + '”';
    button.append(title, description);
    button.addEventListener('click', () => {
      startCall(text, practice);
      if (!silent()) find('call-title').scrollIntoView({block: 'start'});
    });
    find(target).append(button);
  }
  for (const [label, text] of examples) card(label, text, 'dispatch-examples');
  for (const practice of practiceCases) card(practice.level, practice.text, 'practice-examples', practice);
}

function endCall() {
  callId++;
  connecting = false;
  dialed = '';
  releaseMic();
  access.clear();
  relaySelection = null;
  state.practice = null;
  state.route = null;
  state.source = null;
  state.question = null;
  state.landmark = '';
  state.report = '';
  state.heard = '';
  go('idle');
}

for (const button of document.querySelectorAll('[data-channel]')) {
  button.addEventListener('click', () => {
    if (state.channel === button.dataset.channel) return;
    state.channel = button.dataset.channel;
    access.setMode(state.channel);
    endCall();
  });
}

find('relay-accept').addEventListener('click', () => {
  if (state.stage !== 'relay' || !relaySelection) return;
  const {example, practice} = relaySelection;
  relaySelection = null;
  access.append('ผู้ร่วมทดลองรับบทล่ามแล้ว');
  beginCall(example, practice);
  if (interactive()) find('typed-answer').focus({preventScroll: true});
});

find('call-start').addEventListener('click', () => startCall());
find('load-semantics').addEventListener('click', loadSemantics);
find('listen-again').addEventListener('click', replay);
find('dial-clear').addEventListener('click', () => {
  dialed = dialed.slice(0, -1);
  message();
  updateDialpad();
});
for (const key of keypad) key.addEventListener('click', () => keypress(key.dataset.dial));
find('call-end').addEventListener('click', () => {
  endCall();
  find('call-start').focus();
});
find('text-form').addEventListener('submit', (event) => {
  event.preventDefault();
  stopListening();
  stopSound();
  state.turn++;
  receive(find('typed-answer').value);
});
window.addEventListener('pagehide', endCall);
const initialMode = new URLSearchParams(location.search).get('channel');
if (['sms', 'tty', 'vrs'].includes(initialMode)) state.channel = initialMode;
access.setMode(state.channel);
fillExamples();
render();
