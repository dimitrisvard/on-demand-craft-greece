"""Texts, package and version of the add-in."""

import io
import json
import os
import re
import string
import tempfile
import unittest
import xml.etree.ElementTree as ET
import zipfile

from . import HERE
import build
from MicronsHubQuote.lib import handover, texts

FOLDER = os.path.join(HERE, '..', 'MicronsHubQuote')


def places(text):
    return {name for _, name, _, _ in string.Formatter().parse(text) if name}


class Texts(unittest.TestCase):
    def test_every_language_has_every_text_with_the_same_places(self):
        self.assertEqual(sorted(f[:-5] for f in os.listdir(os.path.join(FOLDER, 'lib', 'i18n'))), sorted(handover.LANGUAGES))
        english = texts.load('en')
        for lang in handover.LANGUAGES:
            t = texts.load(lang)
            self.assertEqual(list(t), list(english), lang)
            for key, value in t.items():
                self.assertTrue(value.strip(), (lang, key))
                self.assertEqual(places(value), places(english[key]), (lang, key))
                if lang != 'en' and len(english[key]) > 12:
                    self.assertNotEqual(value, english[key], (lang, key))
        self.assertEqual(texts.load('xx'), english)

    def test_every_text_is_used_and_every_used_text_exists(self):
        source = ''
        for folder in (FOLDER, os.path.join(FOLDER, 'lib')):
            for name in os.listdir(folder):
                if name.endswith('.py'):
                    with open(os.path.join(folder, name), encoding='utf-8') as f:
                        source += f.read()
        for key in texts.load('en'):
            self.assertRegex(source, "'{}'|'{}_' \\+".format(key, key.split('_')[0]))

    def test_sizes(self):
        self.assertEqual([texts.size_text(n) for n in (1, 40960, 1258291)], ['1 KB', '40 KB', '1.2 MB'])


class Package(unittest.TestCase):
    def names(self, data):
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            return z.namelist()

    def workshop(self, folder):
        with open(build.BEND_DATA, encoding='utf-8') as f:
            data = json.load(f)
        path = os.path.join(folder, 'bend-rules.json')
        with open(path, 'w', encoding='utf-8') as f:
            json.dump({**data, 'status': 'workshop'}, f)
        return path

    def test_the_same_bytes_every_time(self):
        self.assertEqual(build.package(), build.package())

    def test_what_is_in_it(self):
        names = self.names(build.package())
        self.assertEqual(names, sorted(names))
        for wanted in ('PackageContents.xml', 'Contents/MicronsHubQuote.py', 'Contents/MicronsHubQuote.manifest', 'Contents/help.html', 'Contents/lib/quote_command.py', 'Contents/lib/i18n/cs.json', 'Contents/resources/quote/32x32.svg'):
            self.assertIn('MicronsHubQuote.bundle/' + wanted, names)
        self.assertFalse([n for n in names if 'test' in n or 'pyc' in n or 'stub' in n])

    def test_bend_rules_only_with_values_of_the_workshop(self):
        example = {'name': 'MicronsHubQuote.bundle/Contents/lib/bend-rules.json'}['name']
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, 'example.json')
            with open(path, 'w', encoding='utf-8') as f:
                f.write('{"status": "example"}')
            self.assertNotIn(example, self.names(build.package(path)))
            self.assertNotIn(b'bend rules', build.contents(path)['Contents/help.html'])
            full = self.workshop(folder)
            self.assertIn(example, self.names(build.package(full)))
            self.assertIn(b'bend rules', build.contents(full)['Contents/help.html'])

    def test_package_contents_and_manifest(self):
        root = ET.fromstring(build.read(build.HERE, 'PackageContents.xml'))
        for name in ('SchemaVersion', 'AppVersion', 'Author', 'Name', 'Description', 'Icon', 'HelpFile', 'ProductCode', 'UpgradeCode'):
            self.assertTrue(root.get(name), name)
        files = build.contents()
        module = root.find('Components/ComponentEntry').get('ModuleName')
        for path in (root.get('Icon'), root.get('HelpFile'), module):
            self.assertIn(path[2:], files)
        manifest = json.loads(files['Contents/MicronsHubQuote.manifest'])
        self.assertEqual((manifest['type'], manifest['autodeskProduct'], manifest['version']), ('addin', 'Fusion360', build.version()))
        self.assertRegex(manifest['id'], re.compile('^[0-9a-f-]{36}$'))

    def test_only_our_address(self):
        for name, data in build.contents().items():
            for url in re.findall(rb'https?://[^\s"\'<)]+', data):
                self.assertTrue(url.startswith((b'https://www.micronshub.eu', b'http://www.w3.org/2000/svg')), (name, url))


if __name__ == '__main__':
    unittest.main()
