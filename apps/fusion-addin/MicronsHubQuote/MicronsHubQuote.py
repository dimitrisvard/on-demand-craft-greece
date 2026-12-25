"""Microns Hub add-in for Autodesk Fusion (roadmap WP 10.6): "Get a quote" and "Add bend rules".

Fusion calls run() at start and stop() at the end. run() defines the buttons and connects one event for each, nothing
else: no network, no file but one short list of words, no other library. The work of a command is in ./lib and is loaded
when its button is pressed (Autodesk asks for less than 0.005 seconds at start).

Rules
  - Nothing is sent before the user confirmed a dialog that names every file, its size and the address (lib/quote_command.py).
  - "Add bend rules" exists only when the package holds approved values: build.py leaves lib/bend-rules.json out while the
    values are an example.
  - The buttons go into the Add-Ins panel Fusion already has; no panel of our own.
"""

import json
import os

import adsk.core

PANEL = 'SolidScriptsAddinsPanel'
QUOTE_ID = 'micronsHubGetQuote'
BEND_ID = 'micronsHubAddBendRules'
_HERE = os.path.dirname(os.path.abspath(__file__))
BEND_FILE = os.path.join(_HERE, 'lib', 'bend-rules.json')

# Fusion's own languages for which we have texts (adsk.core.UserLanguages); every other one gets English.
FUSION_LANGUAGES = {2: 'cs', 4: 'fr', 5: 'de', 6: 'hu', 7: 'it', 10: 'pl', 11: 'pt', 13: 'es'}

# Fusion keeps no reference to a handler: without this list they are collected and the buttons do nothing.
_handlers = []
_quote = None  # lib.quote_command once it is loaded


def _language(app):
    try:
        return FUSION_LANGUAGES.get(int(app.preferences.generalPreferences.userLanguage), 'en')
    except Exception:  # a wrong guess is only a wrong language
        return 'en'


def _texts(lang):
    with open(os.path.join(_HERE, 'lib', 'i18n', lang + '.json'), encoding='utf-8') as f:
        return json.load(f)


class _Created(adsk.core.CommandCreatedEventHandler):
    """The button was pressed: loads the command and lets it build its dialog."""

    def __init__(self, open_command):
        super().__init__()
        self._open = open_command

    def notify(self, args):
        app = adsk.core.Application.get()
        try:
            self._open(app, args.command, _language(app))
        except Exception:
            app.userInterface.messageBox(_texts(_language(app))['err_off'], 'Microns Hub')


def _open_quote(app, command, lang):
    global _quote
    from .lib import quote_command
    _quote = quote_command
    quote_command.open_dialog(app, command, lang)


def _open_bend(app, command, lang):
    from .lib import bend_command
    bend_command.open_dialog(app, command, lang, BEND_FILE)


def _commands():
    commands = [(QUOTE_ID, 'quote', _open_quote)]
    if os.path.exists(BEND_FILE):
        commands.append((BEND_ID, 'bend', _open_bend))
    return commands


def _remove(ui):
    panel = ui.allToolbarPanels.itemById(PANEL)
    for command_id in (QUOTE_ID, BEND_ID):
        for item in (panel and panel.controls.itemById(command_id), ui.commandDefinitions.itemById(command_id)):
            if item:
                item.deleteMe()


def run(context):
    app = adsk.core.Application.get()
    ui = app.userInterface
    texts = _texts(_language(app))
    _remove(ui)  # left over when Fusion ended without stop()
    panel = ui.allToolbarPanels.itemById(PANEL)
    for command_id, name, open_command in _commands():
        definition = ui.commandDefinitions.addButtonDefinition(command_id, texts['cmd_' + name], texts['tip_' + name], './resources/' + name)
        handler = _Created(open_command)
        definition.commandCreated.add(handler)
        _handlers.append(handler)
        if panel:
            panel.controls.addCommand(definition)


def stop(context):
    app = adsk.core.Application.get()
    _remove(app.userInterface)
    _handlers.clear()
    if _quote:
        _quote.close(app)
