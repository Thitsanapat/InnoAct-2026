'use strict';

(() => {
  const find = (id) => document.getElementById(id);
  const modes = {
    voice: {description: 'ฟังคำถามแล้วพูดตอบ หรือใช้แป้นกดเลขระหว่างสาย', start: 'โทร'},
    sms: {title: 'SMS จำลอง', description: 'ส่งข้อความหรือกดเลข แล้วอ่านคำตอบในกล่องข้อความ',
      start: 'เปิด SMS', answer: 'ข้อความถึง CareCall', send: 'ส่ง SMS', actor: 'คุณ'},
    tty: {title: 'TTY จำลอง', description: 'ผลัดกันพิมพ์และอ่านข้อความสดในสายเดียวกัน',
      start: 'เริ่ม TTY', answer: 'ถึงตาคุณพิมพ์', send: 'ส่งข้อความ', actor: 'คุณ'},
    vrs: {title: 'VRS จำลอง', description: 'ลองกับเพื่อนที่รับบทล่ามภาษามือและพิมพ์ถ่ายทอดให้ CareCall',
      start: 'ขอล่าม', answer: 'ล่ามพิมพ์สิ่งที่ผู้ใช้สื่อ', send: 'ส่งคำถ่ายทอด', actor: 'ล่ามจำลอง'}
  };
  let mode = 'voice';
  let camera;
  let cameraRequest = 0;

  function resetCamera() {
    cameraRequest++;
    camera?.getTracks().forEach((track) => track.stop());
    camera = undefined;
    find('relay-preview').srcObject = null;
    find('relay-preview').hidden = true;
    find('relay-camera').disabled = false;
    find('relay-camera').setAttribute('aria-pressed', 'false');
    find('relay-camera').textContent = 'เปิดกล้องตัวอย่าง';
    find('relay-status').textContent = 'กล้องปิดอยู่';
  }

  async function toggleCamera() {
    if (camera) {
      resetCamera();
      return;
    }
    const button = find('relay-camera');
    const status = find('relay-status');
    const request = ++cameraRequest;
    button.disabled = true;
    status.textContent = 'กำลังขออนุญาตใช้กล้อง';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: 'user'}, audio: false});
      if (request !== cameraRequest) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      camera = stream;
      const preview = find('relay-preview');
      preview.srcObject = stream;
      preview.hidden = false;
      button.setAttribute('aria-pressed', 'true');
      button.textContent = 'ปิดกล้อง';
      status.textContent = 'ภาพกล้องอยู่บนเครื่องนี้';
    } catch {
      if (request === cameraRequest) status.textContent = 'เปิดกล้องไม่ได้ ลองบทล่ามด้วยข้อความได้';
    } finally {
      if (request === cameraRequest) button.disabled = false;
    }
  }

  function clear() {
    resetCamera();
    find('inbox-thread').replaceChildren();
  }

  function setMode(next) {
    mode = next;
    const selected = modes[mode];
    const voice = mode === 'voice';
    clear();
    for (const button of document.querySelectorAll('[data-channel]')) {
      button.setAttribute('aria-pressed', String(button.dataset.channel === mode));
    }
    find('channel-description').textContent = selected.description;
    find('call-title').textContent = {tty: 'เครื่อง TTY จำลอง', vrs: 'เครื่องวิดีโอจำลอง'}[mode] || 'โทรศัพท์ 2G จำลอง';
    find('lcd-channel').textContent = 'CARECALL · ' + (voice ? '2G' : mode.toUpperCase());
    find('channel-start-hint').textContent = voice ? 'กดเบอร์ทดลอง 100 แล้วกดโทร' : 'กดปุ่มสีเขียวเพื่อเริ่ม';
    find('call-start-label').textContent = selected.start;
    find('call-end-label').textContent = voice ? 'วางสาย' : 'จบเรื่อง';
    find('listen-again').textContent = voice ? 'ฟังซ้ำ' : 'อ่านซ้ำ';
    find('call-prompt').parentElement.setAttribute('aria-live', voice ? 'polite' : 'off');
    find('channel-inbox').hidden = voice;
    find('inbox-title').textContent = selected.title || '';
    find(voice ? 'manual-controls' : 'inbox-actions').append(find('answer-controls'));
    find('answer-label').textContent = selected.answer || 'พิมพ์แทนการพูด';
    find('send-answer').textContent = selected.send || 'ส่ง';
  }

  function update(stage, interactive) {
    const relayActive = mode === 'vrs' && (stage === 'relay' || interactive);
    find('relay-panel').hidden = !relayActive;
    find('relay-accept').hidden = stage !== 'relay';
    find('inbox-actions').hidden = !interactive;
    find('inbox-status').textContent = {
      idle: 'กดปุ่มสีเขียวเพื่อเริ่ม', relay: 'รอผู้ทดลองรับบทล่าม',
      handoff: 'ส่งข้อมูลเข้าเส้นทางจำลอง', connected: 'รับคำตอบแล้ว'
    }[stage] || ({tty: 'ถึงตาคุณพิมพ์', vrs: 'ล่ามอ่านคำตอบแล้วถ่ายทอดกลับให้ผู้ใช้'}[mode] || 'รอคำตอบ');
  }

  function append(text, outgoing = false) {
    if (mode === 'voice' || !text) return;
    const thread = find('inbox-thread');
    const item = document.createElement('li');
    item.className = outgoing ? 'outgoing' : 'incoming';
    const actor = document.createElement('strong');
    actor.textContent = outgoing ? modes[mode].actor : mode === 'vrs' ? 'CareCall ผ่านล่ามจำลอง' : 'CareCall';
    const message = document.createElement('span');
    message.textContent = text;
    item.append(actor, message);
    thread.append(item);
    thread.scrollTop = thread.scrollHeight;
  }

  find('relay-camera').addEventListener('click', toggleCamera);
  globalThis.dispatchAccess = {setMode, update, append, clear, resetCamera};
})();
