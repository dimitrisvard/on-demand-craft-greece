"""adsk.fusion, as far as the add-in uses it. Lengths are centimetres, as in the real API."""


class _Kind:
    @classmethod
    def cast(cls, entity):
        return entity if isinstance(entity, cls) else None


class DistanceUnits:
    MillimeterDistanceUnits, CentimeterDistanceUnits = 0, 1


class Collection:
    def __init__(self, items=()):
        self.list = list(items)

    @property
    def count(self):
        return len(self.list)

    def item(self, i):
        return self.list[i]


class Component(_Kind):
    def __init__(self, name, design, bodies=1, children=0, flat=None):
        self.name, self.parentDesign, self.flatPattern = name, design, flat
        self.bRepBodies = Collection(BRepBody(self) for _ in range(bodies))
        self.allOccurrences = Collection(range(children))


class BRepBody(_Kind):
    def __init__(self, component):
        self.parentComponent = component


class Occurrence(_Kind):
    def __init__(self, component):
        self.component = component


class ExportManager:
    """Writes what `content` holds for a file ending; None: the export fails."""

    def __init__(self):
        self.content = {'step': b'ISO-10303-21;\nEND-ISO-10303-21;\n', 'dxf': b'  0\nSECTION\n  0\nEOF\n'}
        self.made = []

    def createSTEPExportOptions(self, filename, geometry=None):
        if not isinstance(geometry, Component):
            raise RuntimeError('geometry must be a component')
        return self._options('step', filename)

    def createDXFFlatPatternExportOptions(self, filename, flat_pattern):
        return self._options('dxf', filename)

    @staticmethod
    def _options(kind, filename):
        options = type('Options', (), {})()
        options.kind, options.filename, options.units = kind, filename, None
        return options

    def execute(self, options):
        self.made.append(options)
        if self.content[options.kind] is None:
            return False
        with open(options.filename, 'wb') as f:
            f.write(self.content[options.kind])
        return True


class Value:
    def __init__(self, value):
        self.value = value


class SheetMetalRule:
    def __init__(self, rules, name, units, thickness, radius, k_factor):
        self._rules, self.name, self.units, self.kFactor = rules, name, units, k_factor
        self.thickness, self.bendRadius = Value(thickness), Value(radius)

    def deleteMe(self):
        self._rules.list.remove(self)
        return True


class SheetMetalRules(Collection):
    def add(self, name, units='mm', thickness=0.1, radius=0.1, k_factor=0.44):
        self.list.append(SheetMetalRule(self, name, units, thickness, radius, k_factor))
        return self.list[-1]

    def itemByName(self, name):
        return next((r for r in self.list if r.name == name), None)

    def addByCopy(self, rule, name):
        if self.itemByName(name):
            raise RuntimeError('the name exists')
        return self.add(name, rule.units, rule.thickness.value, rule.bendRadius.value, rule.kFactor)


class Design(_Kind):
    def __init__(self):
        self.exportManager = ExportManager()
        self.librarySheetMetalRules = SheetMetalRules()
