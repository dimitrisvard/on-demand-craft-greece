"""Command "Add Microns Hub bend rules" (roadmap WP 10.6): adds sheet metal rules to the user's library.

Rules
  - Only adds. A name that exists is left as it is and counted; no rule of the user is changed or deleted.
  - Fusion makes a rule only as a copy of another one (SheetMetalRules.addByCopy), and its unit cannot be changed later:
    the source is a library rule in millimetres. Gaps and reliefs stay as in that rule; the dialog says so.
  - Each value is read back. When one rule does not hold our values, all rules added by this click are deleted again, and
    only those: "could not be added" then means that the library is as it was.
  - Nothing is sent and no website is asked.
"""

import html

import adsk.core
import adsk.fusion

from . import bend_rules, texts

TITLE = 'Microns Hub'
_handlers = []


def source_rule(library):
    """A rule in millimetres to copy; one of our own is as good as any."""
    for i in range(library.count):
        rule = library.item(i)
        if str(rule.units).lower() in ('mm', 'millimeter', 'millimeters'):
            return rule
    return None


def add_rules(library, planned):
    """(added, already there). Raises when a rule could not be made; then none is added."""
    source = source_rule(library)
    if source is None:
        raise LookupError('no rule in millimetres')
    made, kept = [], 0
    try:
        for want in planned:
            if library.itemByName(want['name']):
                kept += 1
                continue
            rule = library.addByCopy(source, want['name'])
            made.append(rule)
            # The thickness first: gaps and reliefs of many rules are formulas of it.
            rule.thickness.value = want['thickness']
            rule.bendRadius.value = want['radius']
            rule.kFactor = want['k_factor']
            for got, expected in ((rule.thickness.value, want['thickness']), (rule.bendRadius.value, want['radius']), (rule.kFactor, want['k_factor'])):
                if abs(got - expected) > 1e-6:
                    raise ValueError('value not taken')
    except Exception:
        for rule in made:
            try:
                rule.deleteMe()
            except Exception:  # the others go all the same
                pass
        raise
    return len(made), kept


def open_dialog(app, command, lang, path):
    t = texts.load(lang)
    ui = app.userInterface
    rules = bend_rules.load(path)
    names = bend_rules.materials(rules) if rules else []
    inputs = command.commandInputs
    choice = inputs.addDropDownCommandInput('material', t['material'], adsk.core.DropDownStyles.TextListDropDownStyle)
    for i, name in enumerate(names):
        choice.listItems.add(name, i == 0)
    inputs.addTextBoxCommandInput('info', '', html.escape(t['bend_info']), 5, True)

    class Execute(adsk.core.CommandEventHandler):
        def notify(self, args):
            try:
                design = adsk.fusion.Design.cast(app.activeProduct)
                if not design or not names:
                    raise ValueError('no design or no rules')
                added, kept = add_rules(design.librarySheetMetalRules, bend_rules.plan(rules, names[choice.selectedItem.index]))
                message = t['bend_added'].format(n=added) + ('\n' + t['bend_kept'].format(n=kept) if kept else '')
            except LookupError:
                message = t['bend_none']
            except Exception:
                message = t['bend_failed']
            ui.messageBox(message, TITLE)

    handler = Execute()
    command.execute.add(handler)
    _handlers[:] = [handler]
