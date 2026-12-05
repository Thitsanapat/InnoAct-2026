import argparse
import hashlib
import json
import os
import re
import threading
import unicodedata
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from time import monotonic
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4
from xml.etree import ElementTree as ET


WEB = Path(__file__).with_name('web')
DISCLAIMER = 'นี่คือการทดสอบด้วยข้อมูลสมมติ หากเกิดเหตุฉุกเฉินจริง ให้โทรหนึ่งหกหกเก้าโดยตรง'
MAX_CASES = 300
MAX_SESSIONS = 300
SESSION_LIFETIME = 30 * 60


@dataclass(frozen=True)
class Option:
    key: str
    label: str
    aliases: tuple[str, ...] = ()


@dataclass(frozen=True)
class Question:
    prompt: str
    options: tuple[Option, ...]


QUESTIONS = {
    'consent': Question('คุณพร้อมใช้ข้อมูลสมมติในการทดสอบหรือไม่', (
        Option('1', 'พร้อมเริ่มทดสอบ', ('พร้อม', 'ยินยอม')),
        Option('2', 'ยุติการทดสอบ', ('ยุติ', 'ไม่ยินยอม')),
    )),
    'purpose': Question('วันนี้คุณอยากให้ CareCall ช่วยเรื่องอะไร', (
        Option('1', 'จำลองเหตุฉุกเฉิน', ('เหตุฉุกเฉิน', 'ฉุกเฉิน')),
        Option('2', 'สอบถามช่องทางติดต่อหน่วยบริการ', ('หน่วยบริการ', 'ช่องทางติดต่อ')),
        Option('3', 'สอบถามเรื่องการนัดหมาย', ('นัดหมาย', 'เรื่องนัดหมาย')),
        Option('0', 'ขอเจ้าหน้าที่ช่วย', ('ขอเจ้าหน้าที่', 'เจ้าหน้าที่')),
    )),
    'confirm': Question('ข้อมูลที่ได้คือ “{topic}” ถูกต้องไหม', (
        Option('1', 'ถูกต้อง ส่งให้เจ้าหน้าที่', ('ถูกต้อง', 'ใช่', 'ยืนยัน')),
        Option('2', 'ขอเลือกใหม่', ('เลือกใหม่', 'ไม่ถูกต้อง', 'ไม่ใช่')),
        Option('0', 'ขอเจ้าหน้าที่ช่วย', ('ขอเจ้าหน้าที่', 'เจ้าหน้าที่')),
    )),
}

NUMBERS = {'0': 'ศูนย์', '1': 'หนึ่ง', '2': 'สอง', '3': 'สาม'}
ROUTE_LABELS = {
    'emergency': 'แจ้งเหตุฉุกเฉินในสถานการณ์จำลอง',
    'review': 'ต้องให้เจ้าหน้าที่สอบถามเพิ่มเติม',
    'service': 'สอบถามบริการหรือการนัดหมาย',
}
ROUTE_RESULTS = {
    'emergency': 'จบการจำลองเส้นทางฉุกเฉิน หากเป็นเหตุจริงให้โทร 1669 โดยตรง',
    'review': 'ส่งเข้าคิวเจ้าหน้าที่ทดสอบแล้ว เจ้าหน้าที่จะสอบถามรายละเอียดเพิ่มเติม',
    'service': 'ส่งเรื่องเข้าคิวเจ้าหน้าที่ทดสอบแล้ว',
}


class RequestError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def normalize(value):
    return ''.join(character for character in unicodedata.normalize('NFKC', value).casefold()
                   if character.isalnum() or unicodedata.category(character).startswith('M'))


def speech_option(options, value):
    spoken = normalize(value)
    for suffix in ('นะครับ', 'นะคะ', 'ครับ', 'ค่ะ', 'คะ'):
        if spoken.endswith(suffix):
            spoken = spoken[:-len(suffix)]
            break
    for option in options:
        number = NUMBERS[option.key]
        terms = (option.key, chr(0x0E50 + int(option.key)), number, f'กด{number}',
                 f'กด{option.key}', option.label, *option.aliases)
        if spoken and any(spoken == normalize(term) for term in terms):
            return option.key
    return None


@dataclass
class Session:
    id: str
    mode: str
    created: float = field(default_factory=monotonic)
    revision: int = 0
    stage: str = 'consent'
    topic: str = ''
    notice: str = ''
    misses: int = 0
    corrections: int = 0
    inputs: list[str] = field(default_factory=list)
    case_id: str | None = None

    def view(self):
        question = QUESTIONS.get(self.stage)
        return {
            'id': self.id, 'mode': self.mode, 'revision': self.revision, 'stage': self.stage,
            'prompt': question.prompt.format(topic=self.topic) if question else self.notice,
            'options': [{'key': option.key, 'label': option.label} for option in question.options]
            if question else [],
            'notice': self.notice if question else '', 'case_id': self.case_id,
        }


@dataclass
class Case:
    id: str
    route: str
    topic: str
    modes: tuple[str, ...]
    corrections: int
    duration: int
    created: float = field(default_factory=monotonic)
    accepted: float | None = None
    closed: float | None = None

    @property
    def status(self):
        if self.closed is not None:
            return 'closed'
        if self.accepted is not None:
            return 'accepted'
        return 'pending'

    def view(self, now):
        return {
            'id': self.id, 'route': self.route, 'route_label': ROUTE_LABELS[self.route],
            'topic': self.topic, 'modes': list(self.modes), 'corrections': self.corrections,
            'duration': self.duration, 'status': self.status,
            'age': int(now - self.created),
            'wait': int(self.accepted - self.created) if self.accepted is not None else None,
        }


class CareCall:
    def __init__(self):
        self.lock = threading.RLock()
        self.sessions = {}
        self.cases = {}
        self.next_case = 1

    def start(self, mode, session_id=None):
        if mode not in ('voice', 'text', 'phone'):
            raise RequestError(400, 'ช่องทางไม่ถูกต้อง')
        with self.lock:
            cutoff = monotonic() - SESSION_LIFETIME
            for key, session in list(self.sessions.items()):
                if session.created < cutoff:
                    del self.sessions[key]
            if session_id in self.sessions:
                return self.sessions[session_id].view()
            if len(self.sessions) >= MAX_SESSIONS:
                raise RequestError(503, 'เซสชันทดสอบเต็ม กรุณารอสักครู่')
            session = Session(session_id or uuid4().hex, mode)
            self.sessions[session.id] = session
            return session.view()

    def submit(self, session_id, revision, kind, value):
        if type(revision) is not int or not isinstance(value, str) or len(value) > 300:
            raise RequestError(400, 'ข้อมูลคำตอบไม่ถูกต้อง')
        if kind not in ('keypad', 'text', 'voice', 'unclear', 'cancel'):
            raise RequestError(400, 'รูปแบบคำตอบไม่ถูกต้อง')
        with self.lock:
            session = self.sessions.get(session_id)
            if session is None or monotonic() - session.created > SESSION_LIFETIME:
                raise RequestError(404, 'หมดเวลาเซสชันทดสอบ กรุณาเริ่มใหม่')
            if revision != session.revision or session.stage not in QUESTIONS:
                return session.view()
            if kind == 'cancel':
                self.stop(session)
            else:
                self.advance(session, kind, value)
            session.revision += 1
            return session.view()

    def advance(self, session, kind, value):
        options = QUESTIONS[session.stage].options
        key = speech_option(options, value) if kind == 'voice' else value
        medium = 'voice' if kind == 'unclear' else kind
        if medium not in session.inputs:
            session.inputs.append(medium)
        if kind == 'unclear' or key not in {option.key for option in options}:
            session.misses += 1
            if session.misses >= 2 and session.stage != 'consent':
                self.finish(session, 'review', 'ระบบรับคำตอบไม่ชัดสองครั้ง')
            elif session.misses >= 2:
                self.stop(session)
            else:
                session.notice = 'ระบบรับคำตอบไม่ชัด ลองตอบอีกครั้ง หรือใช้ปุ่มกดหรือข้อความ'
            return

        session.notice = ''
        session.misses = 0
        if session.stage == 'consent':
            if key == '1':
                session.stage = 'purpose'
            else:
                self.stop(session)
        elif session.stage == 'purpose':
            choice = next(option for option in options if option.key == key)
            if key == '1':
                self.finish(session, 'emergency', choice.label)
            elif key == '0':
                self.finish(session, 'review', choice.label)
            else:
                session.topic = choice.label
                session.stage = 'confirm'
        elif key == '2':
            session.corrections += 1
            session.topic = ''
            session.stage = 'purpose'
        elif key == '0':
            self.finish(session, 'review', 'ผู้ใช้ขอให้เจ้าหน้าที่ตรวจสอบรายละเอียด')
        else:
            self.finish(session, 'service', session.topic)

    @staticmethod
    def stop(session):
        session.stage = 'stopped'
        session.notice = 'จบการทดสอบ ยังไม่มีเคสส่งให้เจ้าหน้าที่'
        session.topic = ''
        session.inputs.clear()

    def finish(self, session, route, topic):
        if len(self.cases) >= MAX_CASES:
            closed = next((key for key, case in self.cases.items() if case.closed is not None), None)
            if closed is None:
                raise RequestError(503, 'คิวทดสอบเต็ม กรุณาติดต่อเจ้าหน้าที่ทดสอบโดยตรง')
            del self.cases[closed]
        case_id = f'DEMO-{self.next_case:03}'
        self.next_case += 1
        self.cases[case_id] = Case(case_id, route, topic, tuple(session.inputs), session.corrections,
                                   int(monotonic() - session.created))
        session.case_id = case_id
        session.stage = 'finished'
        session.notice = ROUTE_RESULTS[route]

    def queue(self):
        with self.lock:
            now = monotonic()
            return [case.view(now) for case in reversed(self.cases.values())]

    def change_case(self, case_id, action):
        with self.lock:
            case = self.cases.get(case_id)
            if case is None:
                raise RequestError(404, 'ไม่พบเคสทดสอบ')
            now = monotonic()
            if action == 'accept' and case.status == 'pending':
                case.accepted = now
            elif action == 'close' and case.status == 'accepted':
                case.closed = now
            else:
                raise RequestError(409, 'สถานะเคสเปลี่ยนแล้ว กรุณาลองใหม่')
            return case.view(now)


STATIC = {
    '/': ('index.html', 'text/html'), '/app.js': ('app.js', 'text/javascript'),
    '/demo.js': ('demo.js', 'text/javascript'),
    '/styles.css': ('styles.css', 'text/css'),
    '/dispatch.html': ('dispatch.html', 'text/html'), '/dispatch.js': ('dispatch.js', 'text/javascript'),
    '/dispatch-core.js': ('dispatch-core.js', 'text/javascript'), '/dispatch.css': ('dispatch.css', 'text/css'),
    '/dispatch-access.js': ('dispatch-access.js', 'text/javascript'),
    '/dispatch-model.js': ('dispatch-model.js', 'text/javascript'),
    '/dispatch-semantic-worker.js': ('dispatch-semantic-worker.js', 'text/javascript'),
    '/dispatch-semantic-head.json': ('dispatch-semantic-head.json', 'application/json'),
}
AUDIO_TYPES = {'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/wav', 'audio/wave'}


class DemoHandler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def respond(self, status, body, content_type):
        self.send_response(status)
        if content_type.startswith(('text/', 'application/')):
            content_type += '; charset=utf-8'
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'")
        self.end_headers()
        self.wfile.write(body)

    def json(self, status, value):
        self.respond(status, json.dumps(value, ensure_ascii=False).encode(), 'application/json')

    def read_binary(self, max_bytes):
        try:
            length = int(self.headers.get('Content-Length', '0'))
        except ValueError as error:
            raise RequestError(400, 'ขนาดคำขอไม่ถูกต้อง') from error
        if not 0 < length <= max_bytes:
            raise RequestError(400, 'ขนาดคำขอไม่ถูกต้อง')
        return self.rfile.read(length)

    def read_body(self, max_bytes):
        return self.read_binary(max_bytes).decode('utf-8')

    def local_request(self):
        port = self.server.server_port
        hosts = {f'127.0.0.1:{port}', f'localhost:{port}'}
        host = self.headers.get('Host')
        origin = self.headers.get('Origin')
        return host in hosts and (origin is None or origin == f'http://{host}')

    def do_GET(self):
        if not self.local_request():
            return self.json(403, {'error': 'เปิดเดโมผ่าน localhost เท่านั้น'})
        path = urlsplit(self.path).path
        if path == '/api/queue':
            return self.json(200, self.server.app.queue())
        if path == '/api/dispatch-capabilities':
            return self.json(200, {'local_transcription': getattr(self.server, 'transcriber', None) is not None})
        if re.fullmatch(r'/dispatch-audio/[a-z]+\.wav', path):
            audio = WEB / path.lstrip('/')
            if audio.is_file():
                return self.respond(200, audio.read_bytes(), 'audio/wav')
        if path in STATIC:
            name, content_type = STATIC[path]
            body = (WEB / name).read_bytes()
            if content_type == 'text/html':
                body = body.replace(b'data-transport="browser"', b'data-transport="server"', 1)
            return self.respond(200, body, content_type)
        self.json(404, {'error': 'ไม่พบหน้าที่ขอ'})

    def do_POST(self):
        if not self.local_request():
            return self.json(403, {'error': 'เปิดเดโมผ่าน localhost เท่านั้น'})
        try:
            if self.path == '/api/dispatch-transcribe':
                return self.transcribe()
            if self.headers.get_content_type() != 'application/json':
                raise RequestError(415, 'รองรับเฉพาะคำขอ JSON')
            data = json.loads(self.read_body(4096))
            if not isinstance(data, dict):
                raise RequestError(400, 'คำขอไม่ถูกต้อง')
            app = self.server.app
            if self.path == '/api/session' and data.get('mode') in ('voice', 'text'):
                return self.json(201, app.start(data['mode']))
            if self.path == '/api/answer' and isinstance(data.get('id'), str):
                return self.json(200, app.submit(data['id'], data.get('revision'),
                                                 data.get('kind'), data.get('value', '')))
            if self.path == '/api/case' and isinstance(data.get('id'), str):
                return self.json(200, app.change_case(data['id'], data.get('action')))
            raise RequestError(400, 'คำขอไม่ถูกต้อง')
        except (UnicodeError, ValueError):
            self.json(400, {'error': 'คำขอไม่ถูกต้อง'})
        except RequestError as error:
            self.json(error.status, {'error': str(error)})

    def transcribe(self):
        engine = getattr(self.server, 'transcriber', None)
        if engine is None:
            raise RequestError(503, 'ยังไม่ได้เปิดตัวถอดเสียงในเครื่อง')
        if self.headers.get_content_type() not in AUDIO_TYPES:
            raise RequestError(415, 'ไม่รองรับชนิดไฟล์เสียงนี้')
        audio = self.read_binary(1_500_000)
        try:
            transcript = engine.transcribe(audio, stage=self.headers.get('X-CareCall-Turn', ''))
        except (ValueError, RuntimeError, OSError) as error:
            raise RequestError(422, 'อ่านเสียงชุดนี้ไม่ได้ ลองพูดใหม่หรือพิมพ์ตอบ') from error
        self.json(200, {'text': transcript})


def make_server(port, app, handler=DemoHandler):
    server = ThreadingHTTPServer(('127.0.0.1', port), handler)
    server.app = app
    return server


def voice_xml(session, start=False):
    def say(parent, words):
        ET.SubElement(parent, 'Say', {'voice': 'Google.th-TH-Standard-A', 'language': 'th-TH'}).text = words

    response = ET.Element('Response')
    if start:
        say(response, DISCLAIMER)
    if session['options']:
        audio = session['stage'] != 'consent'
        settings = {
            'input': 'dtmf speech' if audio else 'dtmf',
            'action': f'/voice/answer?step={session["revision"]}', 'method': 'POST',
            'timeout': '7', 'numDigits': '1', 'actionOnEmptyResult': 'true',
        }
        if audio:
            settings.update(language='th-TH', speechModel='experimental_conversations', speechTimeout='2')
        gather = ET.SubElement(response, 'Gather', settings)
        choices = ' '.join(f'กด{NUMBERS[item["key"]]} {item["label"]}' for item in session['options'])
        retry = 'รับคำตอบไม่ชัด กรุณากดปุ่มตามตัวเลือก' if session['notice'] else ''
        say(gather, ' '.join(part for part in (retry, session['prompt'], choices) if part))
    else:
        say(response, session['prompt'].replace('1669', 'หนึ่งหกหกเก้า'))
        ET.SubElement(response, 'Hangup')
    return ET.tostring(response, encoding='utf-8', xml_declaration=True)


class VoiceHandler(DemoHandler):
    def do_GET(self):
        self.json(404, {'error': 'Voice webhook only'})

    def do_POST(self):
        url = urlsplit(self.path)
        if url.path not in ('/voice/start', '/voice/answer') or not self.path.startswith('/voice/'):
            return self.json(404, {'error': 'Voice webhook only'})
        try:
            if self.headers.get_content_type() != 'application/x-www-form-urlencoded':
                raise RequestError(415, 'Expected provider form data')
            raw = parse_qs(self.read_body(16_384), keep_blank_values=True, max_num_fields=100)
            if any(len(values) != 1 for values in raw.values()):
                raise RequestError(400, 'Unexpected duplicate form field')
            fields = {key: values[0] for key, values in raw.items()}
            signature = self.headers.get('X-Twilio-Signature', '')
            public_url = self.server.public_origin + self.path
            if not signature or not self.server.validator.validate(public_url, fields, signature):
                raise RequestError(403, 'Invalid webhook signature')
            sid = fields.get('CallSid', '')
            if not re.fullmatch(r'CA[0-9a-fA-F]{32}', sid):
                raise RequestError(400, 'Invalid call ID')
            call = hashlib.sha256(sid.encode()).hexdigest()
            app = self.server.app
            start = url.path == '/voice/start'
            if start:
                session = app.start('phone', call)
            else:
                step = int(parse_qs(url.query, max_num_fields=4).get('step', ['-1'])[0])
                kind, value = self.voice_answer(fields)
                session = app.submit(call, step, kind, value)
            self.respond(200, voice_xml(session, start), 'application/xml')
        except (UnicodeError, ValueError):
            self.json(400, {'error': 'Invalid voice request'})
        except RequestError as error:
            if error.status == 503:
                ended = {'options': [], 'prompt': str(error)}
                self.respond(200, voice_xml(ended), 'application/xml')
            else:
                self.json(error.status, {'error': str(error)})

    @staticmethod
    def voice_answer(fields):
        if fields.get('Digits'):
            return 'keypad', fields['Digits']
        if fields.get('SpeechResult') and float(fields.get('Confidence') or 0) >= 0.55:
            return 'voice', fields['SpeechResult'][:300]
        return 'unclear', ''


def create_phone_server(port, app):
    token = os.environ.get('CARECALL_TWILIO_AUTH_TOKEN', '')
    public = os.environ.get('CARECALL_VOICE_PUBLIC_ORIGIN', '').rstrip('/')
    origin = urlsplit(public)
    if (not token or origin.scheme != 'https' or not origin.hostname or origin.username or origin.password
            or origin.path or origin.query or origin.fragment):
        raise ValueError('Set CARECALL_TWILIO_AUTH_TOKEN and CARECALL_VOICE_PUBLIC_ORIGIN (https origin only).')
    try:
        from twilio.request_validator import RequestValidator
    except ImportError as error:
        raise ImportError('The optional voice listener requires the Twilio SDK: python -m pip install twilio') from error
    server = make_server(port, app, VoiceHandler)
    server.public_origin = public
    server.validator = RequestValidator(token)
    return server


def main():
    parser = argparse.ArgumentParser(description='CareCall local prototype. Use synthetic cases only.')
    parser.add_argument('--port', type=int, default=8765, help='local demo port (default: 8765)')
    parser.add_argument('--whisper-model', type=Path, help='path to an optional downloaded Whisper model for local Thai speech')
    parser.add_argument('--phone-port', type=int, help='optional loopback port for Twilio Voice. Use a test number '
                        'and forward only /voice/start and /voice/answer over HTTPS to this listener')
    args = parser.parse_args()
    app = CareCall()
    transcriber = None
    if args.whisper_model:
        from dispatch_voice import LocalTranscriber
        try:
            transcriber = LocalTranscriber(args.whisper_model)
        except (ImportError, ValueError, RuntimeError) as error:
            parser.error(str(error))
    phone = None
    if args.phone_port is not None:
        try:
            phone = create_phone_server(args.phone_port, app)
        except (ImportError, ValueError) as error:
            parser.error(str(error))
    with make_server(args.port, app) as demo:
        demo.transcriber = transcriber
        if phone:
            threading.Thread(target=phone.serve_forever, daemon=True).start()
            print(f'Voice webhook listener: 127.0.0.1:{phone.server_port}', flush=True)
        print(f'CareCall: http://127.0.0.1:{demo.server_port}', flush=True)
        try:
            demo.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            if phone:
                phone.shutdown()
                phone.server_close()


if __name__ == '__main__':
    main()
