"""Command "Get a quote from Microns Hub" (roadmap WP 10.6).

    1  dialog      the user picks a component (or a body: its component) and the language of texts and quote page
    2  export      STEP, and DXF when the component has a flat pattern, into a new folder that is deleted at once
    3  question    names of the files, sizes, address, what is in the component. No: nothing was sent, nothing is kept
    4  upload      in a second thread, so Fusion stays usable; ./handover.py
    5  browser     the quote form opens with the files; or a clear message and, if wanted, the empty quote form

Rules
  - Fusion's functions are called in the main thread only: the second thread knows bytes and names, and reports back with a
    custom event that carries only the random id of its job. An event of another job is ignored: after stop and run an old
    upload may still end while a new one is on its way.
  - Step 2 runs after the command has ended (first custom event), so no command of Fusion is open while the user reads.
  - Fusion exports a whole component as STEP, never a single body. The question says so.
  - The files leave the disk before the question is shown; after that they are in memory only.
"""

import html
import os
import shutil
import tempfile
import threading
import uuid
import webbrowser

import adsk.core
import adsk.fusion

from . import handover, texts

EXPORT_EVENT = 'MicronsHubQuoteExport'
DONE_EVENT = 'MicronsHubQuoteDone'
TITLE = 'Microns Hub'

_handlers = []
_events_ready = False
_job = None


class _Job:
    """One part on its way."""

    def __init__(self, component, picked_body, lang):
        self.id = uuid.uuid4().hex
        self.component = component
        self.picked_body = picked_body
        self.lang = lang
        self.texts = texts.load(lang)
        self.files = []
        self.token = None
        self.error = None


class _Handler:
    """Turns a function into the handler class an event wants, and never lets an error reach Fusion."""

    @staticmethod
    def make(base, function):
        class Handler(base):
            def notify(self, args):
                try:
                    function(args)
                except Exception:
                    _finish_with(_job, 'err_export')
        handler = Handler()
        _handlers.append(handler)
        return handler


def component_of(entity):
    """(component, True when a body was picked)"""
    body = adsk.fusion.BRepBody.cast(entity)
    if body:
        return body.parentComponent, True
    occurrence = adsk.fusion.Occurrence.cast(entity)
    return (occurrence.component if occurrence else adsk.fusion.Component.cast(entity)), False


def open_dialog(app, command, lang):
    _connect_events(app)
    t = texts.load(lang)
    inputs = command.commandInputs
    select = inputs.addSelectionInput('part', t['select'], t['select_tip'])
    for kind in ('Occurrences', 'RootComponents', 'SolidBodies'):
        select.addSelectionFilter(kind)
    select.setSelectionLimits(1, 1)
    # Fusion itself has no Dutch, Swedish, Danish, Finnish and Norwegian: the user can choose here.
    choice = inputs.addDropDownCommandInput('language', t['language'], adsk.core.DropDownStyles.TextListDropDownStyle)
    for code in handover.LANGUAGES:
        choice.listItems.add(texts.load(code)['language_name'], code == lang)
    privacy = '<a href="{}{}">{}</a>'.format(handover.ADDRESS, t['privacy_path'], html.escape(t['privacy']))
    inputs.addTextBoxCommandInput('info', '', '{} {}'.format(html.escape(t['info']), privacy), 5, True)

    def execute(args):
        global _job
        if _job is not None:  # an upload is still running
            app.userInterface.messageBox(t['sending'], TITLE)
            return
        component, picked_body = component_of(select.selection(0).entity)
        _job = _Job(component, picked_body, handover.LANGUAGES[choice.selectedItem.index])
        app.fireCustomEvent(EXPORT_EVENT, _job.id)

    command.execute.add(_Handler.make(adsk.core.CommandEventHandler, execute))


def _connect_events(app):
    global _events_ready
    if _events_ready:
        return
    for name, function in ((EXPORT_EVENT, lambda args: _export_and_ask(app, _job_of(args))), (DONE_EVENT, lambda args: _done(app, _job_of(args)))):
        app.unregisterCustomEvent(name)
        app.registerCustomEvent(name).add(_Handler.make(adsk.core.CustomEventHandler, function))
    _events_ready = True


def _job_of(args):
    """The job on its way when the event belongs to it, else None."""
    return _job if _job is not None and args.additionalInfo == _job.id else None


def close(app):
    """The add-in stops: an upload that is still running ends without a browser window."""
    global _events_ready, _job
    for name in (EXPORT_EVENT, DONE_EVENT):
        app.unregisterCustomEvent(name)
    if _job is not None:
        _busy(app.userInterface, None)
    _handlers.clear()
    _events_ready, _job = False, None


def export_files(component):
    """[(name, bytes)] of a component: STEP, then DXF. HandoverError when Fusion cannot make them."""
    manager = component.parentDesign.exportManager
    folder = tempfile.mkdtemp(prefix='micronshub-')
    try:
        wanted = [('step', manager.createSTEPExportOptions(os.path.join(folder, 'part.step'), component))]
        flat = component.flatPattern
        if flat:
            options = manager.createDXFFlatPatternExportOptions(os.path.join(folder, 'part.dxf'), flat)
            options.units = adsk.fusion.DistanceUnits.MillimeterDistanceUnits
            wanted.append(('dxf', options))
        files = []
        for ext, options in wanted:
            path = os.path.join(folder, 'part.' + ext)
            if not manager.execute(options) or not os.path.exists(path):
                raise handover.HandoverError('err_export')
            with open(path, 'rb') as f:
                files.append((handover.clean_name(component.name, ext), f.read()))
        return files
    finally:
        shutil.rmtree(folder, ignore_errors=True)


def question(job):
    """The text the user confirms: everything that leaves the computer, and where it goes."""
    t = job.texts
    c = job.component
    # A message box may read a name with < and > as markup and then show something else.
    name = c.name.replace('<', '_').replace('>', '_')
    lines = [t['confirm_files']]
    lines += ['- {}, {}'.format(file_name, texts.size_text(len(data))) for file_name, data in job.files]
    lines += ['', t['confirm_component'].format(name=name, bodies=c.bRepBodies.count, children=c.allOccurrences.count)]
    if job.picked_body and (c.bRepBodies.count > 1 or c.allOccurrences.count > 0):
        lines.append(t['confirm_whole'])
    lines += [t['confirm_address'].format(address=handover.ADDRESS), '', t['confirm_deleted'], '', t['confirm_question']]
    return '\n'.join(lines)


def _export_and_ask(app, job):
    if job is None:
        return
    ui = app.userInterface
    if job.component.bRepBodies.count + job.component.allOccurrences.count == 0:
        return _finish_with(job, 'err_empty', offer_form=False)
    try:
        job.files = export_files(job.component)
    except Exception:
        return _finish_with(job, 'err_export')
    if sum(len(data) for _, data in job.files) > handover.MAX_BYTES:
        return _finish_with(job, 'err_too_large')
    answer = ui.messageBox(question(job), job.texts['confirm_title'], adsk.core.MessageBoxButtonTypes.OKCancelButtonType, adsk.core.MessageBoxIconTypes.QuestionIconType)
    if answer != adsk.core.DialogResults.DialogOK:
        return _forget()
    _busy(ui, job.texts['sending'])
    threading.Thread(target=_upload, args=(app, job), daemon=True).start()


def _upload(app, job):
    """Second thread: no Fusion here but fireCustomEvent, which is made for it."""
    try:
        job.token = handover.send(job.files)
    except handover.HandoverError as error:
        job.error = error.text
    except Exception:
        job.error = 'err_offline'
    job.files = []
    app.fireCustomEvent(DONE_EVENT, job.id)


def _done(app, job):
    if job is None:
        return
    _busy(app.userInterface, None)
    if job.error:
        return _finish_with(job, job.error)
    _forget()
    if not _browse(handover.page_url(job.lang, job.token)):
        app.userInterface.messageBox(job.texts['err_browser'], TITLE)


def _busy(ui, text):
    """Shows the busy bar with a text, or hides it. Only a sign of life, so an error in it changes nothing."""
    try:
        if text:
            ui.progressBar.showBusy(text)
        else:
            ui.progressBar.hide()
    except Exception:
        pass


def _browse(url):
    try:
        return webbrowser.open(url)
    except Exception:
        return False


def _forget():
    global _job
    _job = None


def _finish_with(job, text, offer_form=True):
    """Says what went wrong and offers the quote form of the website."""
    _forget()
    if job is None:
        return
    ui = adsk.core.Application.get().userInterface
    message = job.texts[text].format(host=handover.HOST, limit=handover.MAX_BYTES // 1048576)
    if not offer_form:
        ui.messageBox(message, TITLE)
    elif ui.messageBox(message + '\n\n' + job.texts['ask_form'], TITLE, adsk.core.MessageBoxButtonTypes.YesNoButtonType, adsk.core.MessageBoxIconTypes.WarningIconType) == adsk.core.DialogResults.DialogYes:
        _browse(handover.ADDRESS + job.texts['quote_path'])
