"""adsk.core, as far as the add-in uses it. Application.get() gives one program per test (new_app())."""


class CommandCreatedEventHandler:
    pass


class CommandEventHandler:
    pass


class CustomEventHandler:
    pass


class DropDownStyles:
    TextListDropDownStyle = 1


class MessageBoxButtonTypes:
    OKButtonType, OKCancelButtonType, YesNoButtonType = 0, 1, 3


class MessageBoxIconTypes:
    NoIconIconType, QuestionIconType, InformationIconType, WarningIconType = 0, 1, 2, 3


class DialogResults:
    DialogOK, DialogCancel, DialogYes, DialogNo = 0, 1, 2, 3


class Event:
    def __init__(self):
        self.handlers = []

    def add(self, handler):
        self.handlers.append(handler)
        return True

    def fire(self, args=None):
        for handler in list(self.handlers):
            handler.notify(args)


class Args:
    def __init__(self, **fields):
        self.__dict__.update(fields)


class Named:
    """A collection with itemById and items that can be deleted."""

    def __init__(self):
        self.items = {}

    def itemById(self, key):
        return self.items.get(key)

    def put(self, key, item):
        self.items[key] = item
        item.deleteMe = lambda: self.items.pop(key, None) is not None
        return item


class Command:
    def __init__(self):
        self.commandInputs = CommandInputs()
        self.execute = Event()


class ListItems:
    def __init__(self):
        self.names, self.selected = [], None

    def add(self, name, selected, icon=''):
        self.names.append(name)
        if selected:
            self.selected = len(self.names) - 1


class CommandInputs:
    def __init__(self):
        self.inputs = {}

    def addSelectionInput(self, key, name, prompt):
        box = Args(filters=[], limits=None, entity=None)
        box.addSelectionFilter = box.filters.append
        box.setSelectionLimits = lambda low, high: setattr(box, 'limits', (low, high))
        box.selection = lambda i: Args(entity=box.entity)
        self.inputs[key] = box
        return box

    def addDropDownCommandInput(self, key, name, style):
        items = ListItems()

        class DropDown:
            listItems = items

            @property
            def selectedItem(self):
                return Args(index=items.selected) if items.selected is not None else None
        self.inputs[key] = DropDown()
        return self.inputs[key]

    def addTextBoxCommandInput(self, key, name, text, rows, read_only):
        self.inputs[key] = Args(text=text, read_only=read_only)
        return self.inputs[key]


class UserInterface:
    def __init__(self):
        self.commandDefinitions = Named()
        self.commandDefinitions.addButtonDefinition = self._button
        self.allToolbarPanels = Named()
        panel = self.allToolbarPanels.put('SolidScriptsAddinsPanel', Args(controls=Named()))
        panel.controls.addCommand = lambda definition: panel.controls.put(definition.id, Args(definition=definition))
        self.messages, self.answers, self.busy = [], [], []
        self.progressBar = Args(showBusy=self.busy.append, hide=lambda: self.busy.append(None))

    def _button(self, key, name, tip, resources):
        if self.commandDefinitions.itemById(key):
            raise RuntimeError('a command with this id exists')
        return self.commandDefinitions.put(key, Args(id=key, name=name, tip=tip, resources=resources, commandCreated=Event()))

    def messageBox(self, text, title='', buttons=0, icon=0):
        self.messages.append(Args(text=text, title=title, buttons=buttons))
        return self.answers.pop(0) if self.answers else DialogResults.DialogOK


class Application:
    current = None

    def __init__(self, language=3):
        self.userInterface = UserInterface()
        self.preferences = Args(generalPreferences=Args(userLanguage=language))
        self.activeProduct = None
        self.events, self.queue = {}, []

    @staticmethod
    def get():
        return Application.current

    def registerCustomEvent(self, name):
        if name in self.events:
            raise RuntimeError('the event exists')
        self.events[name] = Event()
        return self.events[name]

    def unregisterCustomEvent(self, name):
        return self.events.pop(name, None) is not None

    def fireCustomEvent(self, name, info=''):
        """Fusion runs the handlers later, in its main thread: a test does it with pump()."""
        if name not in self.events:
            return False
        self.queue.append((name, info))
        return True

    def pump(self):
        while self.queue:
            name, info = self.queue.pop(0)
            if name in self.events:
                self.events[name].fire(Args(additionalInfo=info))


def new_app(language=3):
    Application.current = Application(language)
    return Application.current
