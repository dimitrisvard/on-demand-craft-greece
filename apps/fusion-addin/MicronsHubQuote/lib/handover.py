"""Sends the files of one part to www.micronshub.eu (roadmap WP 10.6). Plain Python, no Fusion.

    clean_name(name, ext)       a file name without folders and signs a file system or a header does not take
    files_header(files)         header X-Handover-Files, the form of workers/shared/src/business/addin-handover.ts
    send(files)                 the token of the upload; HandoverError with the name of a text otherwise
    page_url(lang, token)       the address the browser opens

Rules
  - The host is fixed below and the connection is HTTPS with the certificate and the host name checked. There is no switch
    to turn that off. A redirect is refused: it could lead to another host.
  - The first request asks only whether the service is on and carries nothing of the design; the files follow in the second.
  - The answer is read up to a small size, and only a token of the known form is used.
  - The proxy of the computer (system settings) is used, as a browser does.
"""

import base64
import json
import os
import re
import ssl
import unicodedata
import urllib.error
import urllib.request

HOST = 'www.micronshub.eu'
ADDRESS = 'https://' + HOST
API_PATH = '/api/addin-handover'
VERSION = '1.0.0'
MAX_BYTES = 20 * 1024 * 1024
NAME_MAX = 120
TOKEN_RE = re.compile(r'[A-Za-z0-9_-]{43}')
LANGUAGES = ('en', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'sv', 'da', 'fi', 'nb', 'hu', 'cs')
TIMEOUT_SECONDS = 180
ANSWER_MAX = 4096
# Where macOS keeps its certificates as a file; the Python inside another program often does not find any.
MAC_CERTIFICATES = '/etc/ssl/cert.pem'

# Answer of the server -> text of ./i18n
_ERRORS = {'ip_limit': 'err_limit', 'day_limit': 'err_limit', 'payload_too_large': 'err_too_large', 'content_not_accepted': 'err_refused', 'invalid_request': 'err_refused'}


class HandoverError(Exception):
    """`text` is a key of the i18n files."""

    def __init__(self, text):
        super().__init__(text)
        self.text = text


def clean_name(name, ext):
    kept = ''.join('_' if unicodedata.category(c)[0] == 'C' or unicodedata.category(c) in ('Zl', 'Zp') or c in '\\/:*?"<>|' else c
                   for c in unicodedata.normalize('NFC', str(name)))
    return (kept.strip(' .')[:NAME_MAX - len(ext) - 1].strip() or 'part') + '.' + ext


def files_header(files):
    """files: [(name, bytes)]"""
    listed = json.dumps([{'name': name, 'size': len(data)} for name, data in files], ensure_ascii=False, separators=(',', ':'))
    return base64.urlsafe_b64encode(listed.encode('utf-8')).decode('ascii').rstrip('=')


def tls_context():
    context = ssl.create_default_context()
    if context.cert_store_stats()['x509_ca'] == 0 and os.path.exists(MAC_CERTIFICATES):
        context.load_verify_locations(cafile=MAC_CERTIFICATES)
    return context


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _opener():
    return urllib.request.build_opener(urllib.request.HTTPSHandler(context=tls_context()), _NoRedirect())


def _request(opener, path, method, data=None, headers=None):
    request = urllib.request.Request(ADDRESS + path, data=data, method=method, headers=dict({'User-Agent': 'MicronsHubFusionAddin/' + VERSION, 'X-Microns-Addin': '1'}, **(headers or {})))
    try:
        with opener.open(request, timeout=TIMEOUT_SECONDS) as answer:
            return answer.status, answer.read(ANSWER_MAX), answer.headers
    except urllib.error.HTTPError as error:
        with error:
            return error.code, error.read(ANSWER_MAX), error.headers
    except urllib.error.URLError as error:
        raise HandoverError('err_tls' if isinstance(error.reason, ssl.SSLError) else 'err_offline') from None
    except ssl.SSLError:
        raise HandoverError('err_tls') from None
    except Exception:  # a connection that ends in the middle, a timeout, an answer that is no HTTP
        raise HandoverError('err_offline') from None


def _json(body):
    try:
        value = json.loads(body.decode('utf-8'))
    except ValueError:
        return {}
    return value if isinstance(value, dict) else {}


def send(files, opener=None):
    if sum(len(data) for _, data in files) > MAX_BYTES:
        raise HandoverError('err_too_large')
    opener = opener or _opener()
    status, _, headers = _request(opener, '/en/addin-handover', 'HEAD')
    if status >= 500 or status == 429:
        raise HandoverError('err_busy')
    # Another page can answer with 200 at an address that does not exist; only ours has this header.
    if status != 200 or headers.get('X-Microns-Addin') != '1':
        raise HandoverError('err_off')
    status, body, _ = _request(opener, API_PATH, 'POST', b''.join(data for _, data in files), {'Content-Type': 'application/octet-stream', 'X-Handover-Files': files_header(files)})
    answer = _json(body)
    if status == 200:
        token = answer.get('token')
        if isinstance(token, str) and TOKEN_RE.fullmatch(token):
            return token
        raise HandoverError('err_busy')
    if status == 404:
        raise HandoverError('err_off')
    raise HandoverError(_ERRORS.get(answer.get('error'), 'err_too_large' if status == 413 else 'err_busy'))


def page_url(lang, token):
    if lang not in LANGUAGES or not TOKEN_RE.fullmatch(token):
        raise ValueError('page_url')
    # After '#': a browser does not send this part to any server.
    return '{}/{}/addin-handover#{}'.format(ADDRESS, lang, token)
