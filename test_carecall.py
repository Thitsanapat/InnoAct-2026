import json
import threading
import unittest
from contextlib import contextmanager
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from xml.etree import ElementTree as ET

from carecall import CareCall, RequestError, VoiceHandler, make_server


@contextmanager
def running(app, handler=None):
    server = make_server(0, app, handler) if handler else make_server(0, app)
    if handler:
        class TestValidator:
            def validate(self, url, fields, signature):
                return url.startswith('https://test.example/voice/') and signature == 'approved-for-test'

        server.public_origin = 'https://test.example'
        server.validator = TestValidator()
    with server:
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            yield f'http://127.0.0.1:{server.server_port}'
        finally:
            server.shutdown()
            worker.join()


class CareCallTest(unittest.TestCase):
    def setUp(self):
        self.app = CareCall()
        self.session = self.app.start('voice')

    def answer(self, value='', kind='keypad'):
        self.session = self.app.submit(self.session['id'], self.session['revision'], kind, value)
        return self.session

    def test_never_create_case_without_consent(self):
        self.answer('ฉุกเฉิน', 'voice')
        self.assertEqual(self.session['stage'], 'consent')
        self.answer(kind='unclear')
        self.assertEqual(self.session['stage'], 'stopped')
        self.assertEqual(self.app.queue(), [])

    def test_unclear_speech_routes_to_human_and_never_emits_a_triage_result(self):
        self.answer('1')
        self.answer('ไม่ฉุกเฉิน แต่อยากโทรหาเจ้าหน้าที่', 'voice')
        self.assertEqual(self.session['stage'], 'purpose')
        self.answer(kind='unclear')
        [case] = self.app.queue()
        self.assertEqual(case['route'], 'review')
        self.assertEqual(case['modes'], ['keypad', 'voice'])
        self.assertNotIn('ไม่ฉุกเฉิน', json.dumps(case, ensure_ascii=False))

    def test_channel_switch_correction_handoff_and_duplicate_submission(self):
        self.answer('1')
        self.answer('หน่วยบริการค่ะ', 'voice')
        self.assertEqual(self.session['stage'], 'confirm')
        self.answer('2', 'text')
        self.answer('3', 'text')
        prior = self.session['revision']
        completed = self.answer('1', 'text')
        retried = self.app.submit(completed['id'], prior, 'text', '1')
        self.assertEqual(retried['case_id'], completed['case_id'])
        [case] = self.app.queue()
        self.assertEqual(case['modes'], ['keypad', 'voice', 'text'])
        self.assertEqual(case['topic'], 'สอบถามเรื่องการนัดหมาย')
        self.assertEqual(case['corrections'], 1)
        with self.assertRaises(RequestError):
            self.app.change_case(case['id'], 'close')
        self.assertEqual(self.app.change_case(case['id'], 'accept')['status'], 'accepted')
        self.assertEqual(self.app.change_case(case['id'], 'close')['status'], 'closed')

    def test_emergency_menu_bypasses_confirmation(self):
        self.answer('1')
        self.answer('ฉุกเฉินครับ', 'voice')
        self.assertEqual(self.session['stage'], 'finished')
        self.assertIn('1669', self.session['prompt'])
        self.assertEqual(self.app.queue()[0]['route'], 'emergency')

    def test_cancel_discards_unconfirmed_case(self):
        self.answer('1')
        self.answer('2')
        self.answer(kind='cancel')
        self.assertEqual(self.session['stage'], 'stopped')
        self.assertEqual(self.app.queue(), [])

    def test_http_serves_demo_and_rejects_cross_origin_requests(self):
        with running(self.app) as origin:
            with urlopen(origin, timeout=3) as response:
                self.assertIn('CareCall AI', response.read().decode())
            with urlopen(origin + '/api/queue', timeout=3) as response:
                self.assertEqual(json.load(response), [])
            request = Request(origin + '/api/session', data=b'{"mode":"text"}', headers={
                'Origin': 'https://test.example', 'Content-Type': 'application/json'})
            with self.assertRaises(HTTPError) as fail:
                urlopen(request, timeout=3)
            self.assertEqual(fail.exception.code, 403)

    def test_voice_webhook_turns_and_retry(self):
        with running(self.app, VoiceHandler) as origin:
            def call(path, signature='approved-for-test', **fields):
                data = urlencode({'CallSid': 'CA' + 'a' * 32, **fields}).encode()
                headers = {'Content-Type': 'application/x-www-form-urlencoded', 'X-Twilio-Signature': signature}
                with urlopen(Request(origin + path, data, headers), timeout=3) as response:
                    return ET.fromstring(response.read())

            with self.assertRaises(HTTPError) as fail:
                call('/voice/start', signature='invalid')
            self.assertEqual(fail.exception.code, 403)
            with self.assertRaises(HTTPError) as fail:
                urlopen(origin + '/api/queue', timeout=3)
            self.assertEqual(fail.exception.code, 404)
            consent = call('/voice/start').find('Gather')
            self.assertEqual(consent.get('input'), 'dtmf')
            purpose = call(consent.get('action'), Digits='1').find('Gather')
            self.assertEqual(purpose.get('input'), 'dtmf speech')
            self.assertEqual(purpose.get('language'), 'th-TH')
            confirmation = call(purpose.get('action'), SpeechResult='หน่วยบริการ',
                                Confidence='0.9').find('Gather')
            self.assertIsNotNone(call(confirmation.get('action'), Digits='1').find('Hangup'))
            self.assertIsNotNone(call(confirmation.get('action'), Digits='1').find('Hangup'))
            [case] = self.app.queue()
            self.assertEqual(case['route'], 'service')
            self.assertEqual(case['modes'], ['keypad', 'voice'])


if __name__ == '__main__':
    unittest.main()
