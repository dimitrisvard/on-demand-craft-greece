"""The add-in in a stand-in for Fusion: start, the question before anything is sent, upload, browser, bend rules."""

import glob
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest import mock

from . import HERE
import adsk.core
import adsk.fusion
from MicronsHubQuote import MicronsHubQuote as addin
from MicronsHubQuote.lib import bend_command, bend_rules, handover, quote_command

TOKEN = 'T' * 43
OK, CANCEL, YES, NO = 0, 1, 2, 3
WORKSHOP = {'schema': 1, 'status': 'workshop', 'rules': [
    {'material': 'S235', 'thickness_mm': 2, 'inside_radius_mm': 1.5, 'k_factor': 0.4, 'standard': True},
    {'material': 'S235', 'thickness_mm': 2, 'inside_radius_mm': 3, 'k_factor': 0.45, 'standard': False},
    {'material': 'S235', 'thickness_mm': 1, 'inside_radius_mm': 1, 'k_factor': 0.38, 'standard': True},
    {'material': '1.4301', 'thickness_mm': 1, 'inside_radius_mm': 1, 'k_factor': 0.42, 'standard': True},
]}


class InFusion(unittest.TestCase):
    language = 3

    def setUp(self):
        self.app = adsk.core.new_app(self.language)
        self.ui = self.app.userInterface
        self.design = self.app.activeProduct = adsk.fusion.Design()
        addin.run(None)
        self.addCleanup(addin.stop, None)

    def press(self, command_id):
        command = adsk.core.Command()
        self.ui.commandDefinitions.itemById(command_id).commandCreated.fire(adsk.core.Args(command=command))
        return command


class Start(InFusion):
    def test_only_the_quote_button_while_the_values_are_an_example(self):
        self.assertEqual(list(self.ui.commandDefinitions.items), [addin.QUOTE_ID])
        self.assertEqual(list(self.ui.allToolbarPanels.itemById(addin.PANEL).controls.items), [addin.QUOTE_ID])
        self.assertEqual((self.app.events, self.ui.messages), ({}, []))
        self.assertTrue(os.path.exists(os.path.join(os.path.dirname(addin.__file__), self.ui.commandDefinitions.itemById(addin.QUOTE_ID).resources, '16x16.svg')))

    def test_start_loads_no_library_for_the_network(self):
        code = ('import sys; sys.path[:0] = {!r}; import adsk.core; before = set(sys.modules); adsk.core.new_app(); from MicronsHubQuote import MicronsHubQuote as a; a.run(None);'
                'print(sorted(m for m in set(sys.modules) - before if m.startswith(("urllib", "http", "ssl", "socket", "MicronsHubQuote"))))').format([os.path.join(HERE, 'stub'), os.path.dirname(HERE)])
        out = subprocess.run([sys.executable, '-B', '-c', code], capture_output=True, text=True, check=True).stdout
        self.assertEqual(out.strip(), "['MicronsHubQuote', 'MicronsHubQuote.MicronsHubQuote']")

    def test_stop_removes_everything_and_start_works_again(self):
        self.press(addin.QUOTE_ID)
        addin.stop(None)
        self.assertEqual((self.ui.commandDefinitions.items, self.ui.allToolbarPanels.itemById(addin.PANEL).controls.items, self.app.events), ({}, {}, {}))
        addin.run(None)
        addin.run(None)  # Fusion ended without stop()
        self.press(addin.QUOTE_ID)
        self.assertEqual(len(self.app.events), 2)


class Quote(InFusion):
    def setUp(self):
        super().setUp()
        self.sent, self.opened, self.answer = [], [], TOKEN
        self.main = threading.get_ident()

        def send(files):
            self.sent.append((files, threading.get_ident()))
            if isinstance(self.answer, Exception):
                raise self.answer
            return self.answer
        for patch in (mock.patch.object(handover, 'send', send), mock.patch.object(quote_command.webbrowser, 'open', lambda url: self.opened.append((url, threading.get_ident())) or True)):
            patch.start()
            self.addCleanup(patch.stop)
        self.folders = set(self.temporary())

    @staticmethod
    def temporary():
        return glob.glob(os.path.join(tempfile.gettempdir(), 'micronshub-*'))

    def choose(self, entity, *answers, language=None):
        self.ui.answers = list(answers)
        command = self.press(addin.QUOTE_ID)
        inputs = command.commandInputs.inputs
        inputs['part'].entity = entity
        if language:
            inputs['language'].listItems.selected = handover.LANGUAGES.index(language)
        command.execute.fire()
        return inputs

    def finish(self):
        """Runs the events and waits for the second thread."""
        self.app.pump()
        for thread in threading.enumerate():
            if thread is not threading.current_thread() and thread.daemon:
                thread.join(5)
        self.app.pump()

    def bracket(self, **more):
        return adsk.fusion.Component('Halter 3', self.design, **{'flat': object(), **more})

    def test_dialog(self):
        inputs = self.choose(self.bracket())
        self.assertEqual((inputs['part'].filters, inputs['part'].limits), (['Occurrences', 'RootComponents', 'SolidBodies'], (1, 1)))
        self.assertEqual(len(inputs['language'].listItems.names), 14)
        self.assertIn('<a href="https://www.micronshub.eu/en/privacy-policy">', inputs['info'].text)

    def test_nothing_is_sent_before_the_click_and_cancel_sends_nothing(self):
        self.choose(self.bracket(), CANCEL)
        self.assertEqual((self.ui.messages, self.sent), ([], []))
        self.finish()
        box = self.ui.messages[0]
        self.assertEqual(box.buttons, adsk.core.MessageBoxButtonTypes.OKCancelButtonType)
        for text in ('Halter 3.step, 1 KB', 'Halter 3.dxf, 1 KB', 'Component: Halter 3 (bodies: 1, components inside: 0)', 'https://www.micronshub.eu', 'after one day'):
            self.assertIn(text, box.text)
        self.assertEqual((len(self.ui.messages), self.sent, self.opened, set(self.temporary())), (1, [], [], self.folders))

    def test_ok_sends_the_files_and_opens_the_form_in_the_chosen_language(self):
        self.choose(adsk.fusion.Occurrence(self.bracket()), OK, language='sv')
        self.finish()
        ((files, thread),) = self.sent
        content = self.design.exportManager.content
        self.assertEqual(files, [('Halter 3.step', content['step']), ('Halter 3.dxf', content['dxf'])])
        self.assertNotEqual(thread, self.main)
        self.assertEqual(self.opened, [('https://www.micronshub.eu/sv/addin-handover#' + TOKEN, self.main)])
        self.assertIn('Skicka filerna nu?', self.ui.messages[0].text)
        self.assertEqual((len(self.ui.messages), set(self.temporary())), (1, self.folders))
        self.assertEqual(self.ui.busy, ['Din detalj skickas till Microns Hub', None])
        self.assertEqual(self.design.exportManager.made[1].units, adsk.fusion.DistanceUnits.MillimeterDistanceUnits)
        # And once more, without a flat pattern.
        self.choose(self.bracket(flat=None), OK)
        self.finish()
        self.assertEqual([name for name, _ in self.sent[1][0]], ['Halter 3.step'])

    def test_a_body_of_several_says_that_the_component_is_sent(self):
        for bodies, said in ((1, False), (2, True)):
            component = self.bracket(bodies=bodies)
            self.choose(component.bRepBodies.item(0), CANCEL)
            self.finish()
            self.assertEqual('whole component' in self.ui.messages[-1].text, said)

    def test_a_name_cannot_change_what_the_question_shows(self):
        component = self.bracket()
        component.name = '<b>x</b><!--'
        self.choose(component, CANCEL)
        self.finish()
        self.assertNotRegex(self.ui.messages[0].text, '[<>]')

    def test_errors_are_said_and_offer_the_normal_form(self):
        self.answer = handover.HandoverError('err_offline')
        self.choose(self.bracket(), OK, NO)
        self.finish()
        self.assertIn('no connection to www.micronshub.eu', self.ui.messages[1].text)
        self.assertEqual(self.opened, [])
        self.answer = RuntimeError('x')
        self.choose(self.bracket(), OK, YES, language='de')
        self.finish()
        self.assertEqual(self.opened, [('https://www.micronshub.eu/de/angebot', self.main)])
        self.assertEqual(set(self.temporary()), self.folders)

    def test_an_export_that_fails_or_is_too_large_sends_nothing(self):
        for step, text in ((None, 'could not export'), (b'x' * (handover.MAX_BYTES + 1), 'larger than 20 MB')):
            self.design.exportManager.content['step'] = step
            self.choose(self.bracket(), NO)
            self.finish()
            self.assertIn(text, self.ui.messages[-1].text)
        self.choose(self.bracket(bodies=0))
        self.finish()
        self.assertIn('no solid body', self.ui.messages[-1].text)
        self.assertEqual((self.sent, set(self.temporary())), ([], self.folders))

    def test_stop_during_an_upload_opens_nothing(self):
        stopped = threading.Event()
        with mock.patch.object(handover, 'send', lambda files: stopped.wait(60) and TOKEN):
            self.choose(self.bracket(), OK)
            self.app.pump()
            addin.stop(None)
            stopped.set()
            self.finish()
        self.assertEqual((self.opened, self.ui.busy[-1]), ([], None))

    def test_an_upload_from_before_the_stop_does_not_end_the_new_one(self):
        old, new = threading.Event(), threading.Event()
        for wait, token in ((old, 'O' * 43), (new, 'N' * 43)):
            with mock.patch.object(handover, 'send', lambda files, wait=wait, token=token: wait.wait(60) and token):
                self.choose(self.bracket(), OK)
                self.app.pump()
            if wait is old:
                addin.stop(None)
                addin.run(None)
        old.set()
        while not self.app.queue:
            time.sleep(0.01)
        self.app.pump()
        self.assertEqual(self.opened, [])
        new.set()
        self.finish()
        self.assertEqual([url for url, _ in self.opened], ['https://www.micronshub.eu/en/addin-handover#' + 'N' * 43])
        self.assertEqual(len(self.ui.messages), 2)

    def test_a_second_part_waits_for_the_first(self):
        first = threading.Event()
        with mock.patch.object(handover, 'send', lambda files: first.wait(60) and TOKEN):
            self.choose(self.bracket(), OK)
            self.app.pump()
            self.choose(self.bracket())
            self.assertEqual(self.ui.messages[-1].text, 'Sending your part to Microns Hub')
            first.set()
            self.finish()
        self.assertEqual(len(self.opened), 1)


class German(InFusion):
    language = 5

    def test_buttons_and_first_choice_follow_the_language_of_fusion(self):
        self.assertEqual(self.ui.commandDefinitions.itemById(addin.QUOTE_ID).name, 'Angebot von Microns Hub anfordern')
        self.assertEqual(self.press(addin.QUOTE_ID).commandInputs.inputs['language'].selectedItem.index, handover.LANGUAGES.index('de'))


class Bend(InFusion):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = os.path.join(folder.name, 'bend-rules.json')
        self.write(WORKSHOP)
        patch = mock.patch.object(addin, 'BEND_FILE', self.path)
        patch.start()
        self.addCleanup(patch.stop)
        super().setUp()
        self.rules = self.design.librarySheetMetalRules
        self.rules.add('Inch rule', 'inch', 0.3, 0.3)
        self.rules.add('My steel', 'mm', 0.25, 0.25, 0.44)

    def write(self, data):
        with open(self.path, 'w', encoding='utf-8') as f:
            json.dump(data, f)

    def state(self):
        return {r.name: (r.units, r.thickness.value, r.bendRadius.value, r.kFactor) for r in self.rules.list}

    def go(self, material='S235'):
        command = self.press(addin.BEND_ID)
        items = command.commandInputs.inputs['material'].listItems
        items.selected = items.names.index(material) if material in items.names else None
        command.execute.fire()
        return self.ui.messages[-1].text

    def test_millimetres_become_centimetres(self):
        self.assertEqual([bend_rules.cm(v) for v in (2, 1.5, 10, 0.5)], [0.2, 0.15, 1.0, 0.05])

    def test_adds_the_standard_rules_of_one_material_and_changes_no_other(self):
        before = self.state()
        self.assertEqual(self.go(), 'Rules added: 2')
        added = {k: v for k, v in self.state().items() if k not in before}
        # 2 mm are 0.2 in the API, 1.5 mm are 0.15.
        self.assertEqual(added, {'Microns Hub S235 1 mm R1': ('mm', 0.1, 0.1, 0.38), 'Microns Hub S235 2 mm R1.5': ('mm', 0.2, 0.15, 0.4)})
        self.assertEqual({k: self.state()[k] for k in before}, before)

    def test_a_rule_that_exists_stays_as_the_user_left_it(self):
        mine = self.rules.add('Microns Hub S235 1 mm R1', 'mm', 0.9, 0.9, 0.3)
        self.assertEqual(self.go(), 'Rules added: 1\nAlready there and not changed: 1')
        self.assertEqual((mine.thickness.value, mine.bendRadius.value, mine.kFactor), (0.9, 0.9, 0.3))
        self.assertEqual(self.go(), 'Rules added: 0\nAlready there and not changed: 2')

    def test_a_copy_that_does_not_take_our_values_is_removed_again(self):
        before = self.state()
        copy = self.rules.addByCopy

        class Fixed:
            value = property(lambda self: 0.7, lambda self, v: None)

        # The first rule of two fails, then the second: the one that was complete goes as well.
        for bad in ('1 mm', '2 mm'):
            def broken(rule, name):
                made = copy(rule, name)
                if bad in name:
                    made.bendRadius = Fixed()
                return made
            self.rules.addByCopy = broken
            self.assertEqual(self.go(), 'The rules could not be added.')
            self.assertEqual(self.state(), before)

    def test_needs_a_rule_in_millimetres(self):
        self.rules.list = self.rules.list[:1]
        self.assertIn('no sheet metal rule in millimetres', self.go())

    def test_example_values_never_reach_a_library(self):
        before = self.state()
        for change in ({'status': 'example'}, {'schema': 2}, {'rules': []}):
            self.write({**WORKSHOP, **change})
            self.assertIsNone(bend_rules.load(self.path))
            self.assertEqual(self.go(), 'The rules could not be added.')
        self.assertEqual(self.state(), before)


if __name__ == '__main__':
    unittest.main()
