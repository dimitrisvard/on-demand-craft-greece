"""lib/handover.py: names, header, connection and answers. No request leaves the computer."""

import io
import json
import os
import socket
import ssl
import threading
import unittest
import urllib.error
import urllib.request
from email.message import Message
from http.server import BaseHTTPRequestHandler, HTTPServer
from unittest import mock

from . import HERE
from MicronsHubQuote.lib import handover

TOKEN = 'T' * 43
FILES = [('a.step', b'STEP'), ('a.dxf', b'DX')]


def headers(on=True):
    h = Message()
    if on:
        h['X-Microns-Addin'] = '1'
    return h


class Opener:
    """Answers in order: (status, body) or an exception. Keeps the requests."""

    def __init__(self, *answers, page=(200, b'', True)):
        self.answers, self.requests = [page, *answers], []

    def open(self, request, timeout=None):
        self.requests.append(request)
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        status, body = answer[0], answer[1] if isinstance(answer[1], bytes) else json.dumps(answer[1]).encode()
        if status >= 300:
            raise urllib.error.HTTPError(request.full_url, status, '', headers(False), io.BytesIO(body))
        reply = io.BytesIO(body)
        reply.status, reply.headers = status, headers(len(answer) < 3 or answer[2])
        return reply


class Names(unittest.TestCase):
    def test_shared_example(self):
        with open(os.path.join(HERE, 'handover-vector.json'), encoding='utf-8') as f:
            vector = json.load(f)
        self.assertEqual(handover.files_header([(f['name'], b'x' * f['size']) for f in vector['files']]), vector['header'])

    def test_clean_name(self):
        for given, wanted in (('Halter Gr\u00f6\u00dfe v3', 'Halter Gr\u00f6\u00dfe v3.step'), ('..\\a/b:c<d>', '_a_b_c_d_.step'), ('x\u202ey\n', 'x_y_.step'), (' ', 'part.step'), ('...', 'part.step')):
            self.assertEqual(handover.clean_name(given, 'step'), wanted)
        self.assertEqual(len(handover.clean_name('x' * 500, 'step')), handover.NAME_MAX)


class Connection(unittest.TestCase):
    def test_certificate_and_host_are_checked(self):
        context = handover.tls_context()
        self.assertEqual((context.verify_mode, context.check_hostname), (ssl.CERT_REQUIRED, True))
        self.assertEqual(handover.ADDRESS, 'https://www.micronshub.eu')

    def test_mac_certificates_are_used_when_python_finds_none(self):
        empty = mock.Mock()
        empty.cert_store_stats.return_value = {'x509_ca': 0}
        with mock.patch.object(ssl, 'create_default_context', return_value=empty), mock.patch.object(os.path, 'exists', return_value=True):
            handover.tls_context()
        empty.load_verify_locations.assert_called_once_with(cafile='/etc/ssl/cert.pem')

    def test_nothing_in_the_sources_turns_the_checks_off(self):
        folder = os.path.dirname(handover.__file__)
        for name in os.listdir(folder):
            if name.endswith('.py'):
                with open(os.path.join(folder, name), encoding='utf-8') as f:
                    text = f.read()
                for bad in ('CERT_NONE', '_create_unverified', 'check_hostname =', 'verify_mode =', 'http://'):
                    self.assertNotIn(bad, text, name)

    def test_a_redirect_is_not_followed(self):
        seen = []

        class Server(BaseHTTPRequestHandler):
            def do_HEAD(self):
                seen.append(self.path)
                self.send_response(302)
                self.send_header('Location', '/elsewhere')
                self.end_headers()

            def log_message(self, *args):
                pass

        server = HTTPServer(('127.0.0.1', 0), Server)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), handover._NoRedirect())
            with mock.patch.object(handover, 'ADDRESS', 'http://127.0.0.1:{}'.format(server.server_port)), self.assertRaises(handover.HandoverError) as caught:
                handover.send(FILES, opener)
        finally:
            server.shutdown()
            server.server_close()
        self.assertEqual((caught.exception.text, seen), ('err_off', ['/en/addin-handover']))


class Send(unittest.TestCase):
    def test_asks_first_then_sends_the_files_once(self):
        opener = Opener((200, {'token': TOKEN, 'expires_in': 3600}))
        self.assertEqual(handover.send(FILES, opener), TOKEN)
        page, upload = opener.requests
        self.assertEqual((page.method, page.full_url, page.data), ('HEAD', 'https://www.micronshub.eu/en/addin-handover', None))
        self.assertNotIn('X-handover-files', page.headers)
        self.assertEqual((upload.method, upload.full_url, upload.data), ('POST', 'https://www.micronshub.eu/api/addin-handover', b'STEPDX'))
        self.assertEqual((upload.headers['X-handover-files'], upload.headers['X-microns-addin']), (handover.files_header(FILES), '1'))

    def fails(self, text, *answers, **more):
        opener = Opener(*answers, **more)
        with self.assertRaises(handover.HandoverError) as caught:
            handover.send(FILES, opener)
        self.assertEqual(caught.exception.text, text)
        return opener

    def test_switched_off_no_file_is_sent(self):
        for page in ((404, b''), (200, b'<html>', False), (403, b'')):
            self.assertEqual(len(self.fails('err_off', page=page).requests), 1)
        for page in ((503, b''), (429, b'')):
            self.assertEqual(len(self.fails('err_busy', page=page).requests), 1)

    def test_answers_become_texts(self):
        for status, body, text in (
            (429, {'error': 'ip_limit'}, 'err_limit'), (503, {'error': 'day_limit'}, 'err_limit'), (429, {'error': 'rate_limited'}, 'err_busy'),
            (413, b'<html>', 'err_too_large'), (413, {'error': 'payload_too_large'}, 'err_too_large'), (415, {'error': 'content_not_accepted'}, 'err_refused'),
            (404, b'', 'err_off'), (500, b'', 'err_busy'), (403, b'[1]', 'err_busy'), (200, b'{', 'err_busy'), (200, {'token': 'x'}, 'err_busy'), (200, {'token': TOKEN + '\n'}, 'err_busy'),
        ):
            self.fails(text, (status, body))

    def test_no_connection(self):
        self.fails('err_offline', page=urllib.error.URLError(socket.gaierror()))
        self.fails('err_tls', page=urllib.error.URLError(ssl.SSLCertVerificationError()))
        self.fails('err_tls', ssl.SSLError())
        self.fails('err_offline', TimeoutError())
        self.fails('err_offline', ConnectionResetError())

    def test_too_large_asks_nobody(self):
        opener = Opener()
        with self.assertRaises(handover.HandoverError) as caught:
            handover.send([('a.step', b'x' * (handover.MAX_BYTES + 1))], opener)
        self.assertEqual((caught.exception.text, opener.requests), ('err_too_large', []))

    def test_page_url(self):
        self.assertEqual(handover.page_url('de', TOKEN), 'https://www.micronshub.eu/de/addin-handover#' + TOKEN)
        for lang, token in (('xx', TOKEN), ('de', TOKEN + '&x'), ('de', 'x')):
            with self.assertRaises(ValueError):
                handover.page_url(lang, token)


if __name__ == '__main__':
    unittest.main()
