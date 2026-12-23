"""End-to-end unit tests for Excel/CSV export routes (blocks & point measurements X/Y/Z)."""
from __future__ import annotations

import csv
import importlib
import io
import json
import os
import shutil
import sys
import tempfile
import types
import unittest
from unittest.mock import patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))


def _install_shims_if_needed() -> list[str]:
    """Installs lightweight Flask & openpyxl shims only when absent in container."""
    added: list[str] = []

    if 'flask' not in sys.modules:
        try:
            import flask  # noqa: F401
        except ImportError:
            flask_mod = types.ModuleType('flask')

            class _Request:
                def __init__(self):
                    self.json = {}
                    self.is_json = True
                    self.args = {}
                    self.files = {}
                    self.form = {}

                def get_json(self, silent: bool = False):
                    return self.json

            req_obj = _Request()

            class _Response:
                def __init__(self, payload=None, status_code: int = 200, bytes_data: bytes | None = None, mimetype: str = ''):
                    self._payload = payload
                    self.status_code = status_code
                    self._bytes = bytes_data
                    self.mimetype = mimetype

                def get_json(self):
                    return self._payload

                def get_data(self) -> bytes:
                    if self._bytes is not None:
                        return self._bytes
                    return json.dumps(self._payload).encode('utf-8')

            class _Blueprint:
                def __init__(self, name: str, import_name: str):
                    self.name = name
                    self.routes: dict[str, object] = {}

                def route(self, rule: str, methods=None):
                    def deco(fn):
                        self.routes[rule] = fn
                        return fn
                    return deco

            def jsonify(obj):
                return _Response(payload=obj, status_code=200, mimetype='application/json')

            def send_file(path_or_buf, mimetype: str = '', as_attachment: bool = False, download_name: str = ''):
                if isinstance(path_or_buf, (str, bytes, os.PathLike)):
                    with open(path_or_buf, 'rb') as f:
                        data = f.read()
                else:
                    pos = path_or_buf.tell()
                    path_or_buf.seek(0)
                    data = path_or_buf.read()
                    path_or_buf.seek(pos)
                return _Response(bytes_data=data, status_code=200, mimetype=mimetype)

            class _Flask:
                def __init__(self, import_name: str, static_folder=None):
                    self.blueprints = []

                def register_blueprint(self, bp):
                    self.blueprints.append(bp)

            flask_mod.Blueprint = _Blueprint
            flask_mod.Flask = _Flask
            flask_mod.jsonify = jsonify
            flask_mod.request = req_obj
            flask_mod.send_file = send_file
            sys.modules['flask'] = flask_mod
            added.append('flask')

    if 'flask_cors' not in sys.modules:
        try:
            import flask_cors  # noqa: F401
        except ImportError:
            cors_mod = types.ModuleType('flask_cors')
            cors_mod.CORS = lambda *a, **kw: None
            sys.modules['flask_cors'] = cors_mod
            added.append('flask_cors')

    if 'openpyxl' not in sys.modules:
        try:
            import openpyxl  # noqa: F401
        except ImportError:
            openpyxl_mod = types.ModuleType('openpyxl')
            styles_mod = types.ModuleType('openpyxl.styles')

            class _Font:
                def __init__(self, **kw):
                    self.kw = kw

            class _PatternFill:
                def __init__(self, *a, **kw):
                    self.kw = kw

            class _Cell:
                def __init__(self, value, col_idx: int):
                    self.value = value
                    self.column_letter = chr(64 + min(26, max(1, col_idx)))
                    self.font = None
                    self.fill = None

            class _AutoFilter:
                ref = None

            class _ColDim:
                width = 12

            class _Worksheet:
                def __init__(self, title: str = 'Sheet'):
                    self.title = title
                    self.rows: list[list[_Cell]] = []
                    self.freeze_panes = None
                    self.auto_filter = _AutoFilter()
                    self.column_dimensions: dict[str, _ColDim] = {}

                @property
                def max_row(self) -> int:
                    return len(self.rows)

                @property
                def max_column(self) -> int:
                    return max((len(r) for r in self.rows), default=0)

                @property
                def dimensions(self) -> str:
                    return f'A1:{chr(64 + max(1, self.max_column))}{max(1, self.max_row)}'

                def append(self, values):
                    row = [_Cell(v, i + 1) for i, v in enumerate(values)]
                    self.rows.append(row)
                    for c in row:
                        self.column_dimensions.setdefault(c.column_letter, _ColDim())

                @property
                def columns(self):
                    if not self.rows:
                        return []
                    cols = []
                    for ci in range(self.max_column):
                        cols.append([r[ci] if ci < len(r) else _Cell('', ci + 1) for r in self.rows])
                    return cols

                def raw_rows(self) -> list[list[object]]:
                    return [[c.value for c in r] for r in self.rows]

                def __getitem__(self, key):
                    if isinstance(key, int):
                        return self.rows[key - 1]
                    if key == 'A':
                        return [r[0] for r in self.rows if r]
                    return []

            class _Workbook:
                def __init__(self):
                    self._sheets = [_Worksheet('Sheet')]

                @property
                def active(self):
                    return self._sheets[0]

                @property
                def sheetnames(self):
                    return [s.title for s in self._sheets]

                def create_sheet(self, title: str = 'Sheet'):
                    ws = _Worksheet(title)
                    self._sheets.append(ws)
                    return ws

                def __getitem__(self, name: str):
                    for s in self._sheets:
                        if s.title == name:
                            return s
                    raise KeyError(name)

                def save(self, target):
                    payload = json.dumps({
                        'sheets': {s.title: s.raw_rows() for s in self._sheets}
                    }).encode('utf-8')
                    if isinstance(target, (str, bytes, os.PathLike)):
                        with open(target, 'wb') as f:
                            f.write(payload)
                    else:
                        target.write(payload)

            def _load_workbook_from_bytes(raw: bytes):
                if raw.startswith(b'PK'):
                    raise RuntimeError('Real openpyxl required for binary zip xlsx')
                data = json.loads(raw.decode('utf-8'))
                wb = _Workbook()
                wb._sheets = []
                for name, rlist in data['sheets'].items():
                    ws = wb.create_sheet(name)
                    for r in rlist:
                        ws.append(r)
                return wb

            styles_mod.Font = _Font
            styles_mod.PatternFill = _PatternFill
            openpyxl_mod.Workbook = _Workbook
            openpyxl_mod._load_shim_bytes = _load_workbook_from_bytes
            sys.modules['openpyxl'] = openpyxl_mod
            sys.modules['openpyxl.styles'] = styles_mod
            added.extend(['openpyxl', 'openpyxl.styles'])

    return added


class _FakeRequest:
    """Minimal request stand-in for direct route-handler calls outside a Flask context."""

    def __init__(self, payload: dict):
        self.json = payload
        self.is_json = True
        self.args: dict = {}
        self.files: dict = {}
        self.form: dict = {}
        self.method = 'POST'

    def get_json(self, silent: bool = False, force: bool = False):
        return self.json


def make_fake_request(payload: dict) -> _FakeRequest:
    return _FakeRequest(payload)


def _read_xlsx_sheets(raw_or_path) -> dict[str, list[list[object]]]:
    if isinstance(raw_or_path, (str, os.PathLike)):
        with open(raw_or_path, 'rb') as f:
            raw = f.read()
    else:
        raw = raw_or_path
    import openpyxl
    if hasattr(openpyxl, '_load_shim_bytes'):
        wb = openpyxl._load_shim_bytes(raw)
        return {name: wb[name].raw_rows() for name in wb.sheetnames}
    wb = openpyxl.load_workbook(io.BytesIO(raw), data_only=True)
    return {
        name: [list(r) for r in wb[name].iter_rows(values_only=True)]
        for name in wb.sheetnames
    }


class TestExcelExports(unittest.TestCase):
    _added_shims: list[str] = []

    @classmethod
    def setUpClass(cls):
        cls._added_shims = _install_shims_if_needed()
        # Import routes cleanly after ensuring flask is importable
        import backend.routes.cad as cad_routes
        cls.cad_routes = importlib.reload(cad_routes)
        import flask
        cls.flask = flask
        has_real_flask = hasattr(flask, 'Flask') and hasattr(flask.Flask, 'test_request_context')
        cls._test_app = flask.Flask(__name__) if has_real_flask else None

    @classmethod
    def tearDownClass(cls):
        for name in cls._added_shims:
            sys.modules.pop(name, None)

    def setUp(self):
        self.temp_dir = tempfile.mkdtemp()

    def tearDown(self):
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def _call_route(self, handler, payload: dict):
        def _normalize(resp):
            if isinstance(resp, tuple):
                r, status = resp
                r.status_code = status
                resp = r
            if getattr(resp, 'direct_passthrough', False):
                resp.direct_passthrough = False
                resp.get_data()
            return resp

        if self._test_app is not None:
            with self._test_app.test_request_context(json=payload):
                return _normalize(handler())
        with patch.object(self.cad_routes, 'request', make_fake_request(payload)):
            return _normalize(handler())

    def test_export_to_excel_points_csv_and_xlsx(self):
        point_rows = [
            {
                'handle': 'P10',
                'layer': 'TOPO_PTS',
                'point': 'PT-1',
                'X': '100.250',
                'Y': '200.500',
                'Z': '12.300',
                'distance': '0.000',
                'segmentType': 'Line',
                'bulge': '0.0000',
                'radius': '',
            },
            {
                'handle': 'P11',
                'layer': 'TOPO_PTS',
                'point': 'PT-2',
                'position': {'x': 110.5, 'y': 205.75, 'z': 13.0},
                'distance': '11.520',
                'segmentType': 'Arc',
                'bulge': '0.2500',
                'radius': '25.000',
            },
        ]
        csv_path = os.path.join(self.temp_dir, 'pts.csv')
        res_csv = self._call_route(
            self.cad_routes.api_export_to_excel,
            {'data': point_rows, 'filepath': csv_path},
        ).get_json()
        self.assertTrue(res_csv['success'])
        self.assertEqual(res_csv['rows'], 2)

        with open(csv_path, 'r', encoding='utf-8-sig') as f:
            parsed = list(csv.reader(f, delimiter=';'))
        self.assertEqual(parsed[0][:6], ['Handle', 'Calque', 'Point', 'X', 'Y', 'Z'])
        self.assertEqual(parsed[1][:6], ['P10', 'TOPO_PTS', 'PT-1', '100.25', '200.5', '12.3'])
        self.assertEqual(parsed[2][:6], ['P11', 'TOPO_PTS', 'PT-2', '110.5', '205.75', '13.0'])

        xlsx_path = os.path.join(self.temp_dir, 'pts.xlsx')
        res_xlsx = self._call_route(
            self.cad_routes.api_export_to_excel,
            {'data': point_rows, 'filepath': xlsx_path},
        ).get_json()
        self.assertTrue(res_xlsx['success'])
        sheets = _read_xlsx_sheets(xlsx_path)
        self.assertIn('Points_Mesures', sheets)
        self.assertEqual(sheets['Points_Mesures'][1][3:6], [100.25, 200.5, 12.3])
        self.assertEqual(sheets['Points_Mesures'][2][3:6], [110.5, 205.75, 13.0])

    def test_export_to_excel_blocks_resolves_xyz_from_cad(self):
        block_rows = [
            {'name': 'VANNE', 'count': 2, 'type': 'Static'},
            {'name': '=REGARD', 'count': 1, 'type': 'Dynamic'},
        ]

        def fake_proxy(route, payload=None, **kwargs):
            if route == 'cad/get_block_insertion_points':
                return [
                    {'handle': '1A', 'name': 'VANNE', 'layer': 'VRD', 'type': 'Static', 'x': 10.5, 'y': 20.25, 'z': 1.5},
                    {'handle': '1B', 'name': 'VANNE', 'layer': 'VRD', 'type': 'Static', 'x': 30.0, 'y': 40.0, 'z': 2.0},
                ]
            if route == 'cad/get_block_details':
                return {
                    'type': 'Dynamic',
                    'instances': [
                        {'handle': '2C', 'layer': 'EP', 'x': 55.5, 'y': 66.5, 'z': 0.0},
                    ],
                }
            return {}

        xlsx_path = os.path.join(self.temp_dir, 'blocks.xlsx')
        with patch.object(self.cad_routes, 'cad_proxy', side_effect=fake_proxy):
            res = self._call_route(
                self.cad_routes.api_export_to_excel,
                {'data': block_rows, 'filepath': xlsx_path, 'activeFile': 'plan.dwg'},
            ).get_json()

        self.assertTrue(res['success'])
        sheets = _read_xlsx_sheets(xlsx_path)
        self.assertEqual(sheets['Blocs'][0], ['Nom du bloc', 'Quantité', 'Type', 'X', 'Y', 'Z'])
        self.assertEqual(sheets['Blocs'][1], ['VANNE', 2, 'Static', 10.5, 20.25, 1.5])
        self.assertEqual(sheets['Blocs'][2], ["'=REGARD", 1, 'Dynamic', 55.5, 66.5, 0.0])
        self.assertIn('Occurrences_XYZ', sheets)
        self.assertEqual(len(sheets['Occurrences_XYZ']) - 1, 3)

    def test_export_blocks_xlsx_and_block_instances_xlsx(self):
        blocks_path = os.path.join(self.temp_dir, 'inventory.xlsx')
        rows = [
            {'name': 'ARBRE', 'type': 'Static', 'count': 2, 'isUsed': True, 'isXRef': False, 'path': ''},
        ]

        def fake_proxy(route, payload=None, **kwargs):
            if route == 'cad/get_block_insertion_points':
                return [
                    {'handle': '0xA1', 'name': 'ARBRE', 'layer': 'ESP_VERT', 'x': 123.4, 'y': 567.8, 'z': 5.0},
                    {'handle': 'A2', 'name': 'ARBRE', 'layer': 'ESP_VERT', 'x': 130.0, 'y': 570.0, 'z': 5.0},
                ]
            return {}

        with patch.object(self.cad_routes, 'cad_proxy', side_effect=fake_proxy):
            res = self._call_route(
                self.cad_routes.api_export_blocks_xlsx,
                {'rows': rows, 'savePath': blocks_path, 'activeFile': 'site.dwg'},
            ).get_json()
        self.assertTrue(res['success'])
        self.assertEqual(res['instancesExported'], 2)
        sheets = _read_xlsx_sheets(blocks_path)
        self.assertEqual(sheets['Blocs'][0], ['Nom du bloc', 'Type', 'Instances', 'Utilisé', 'XRef', 'X', 'Y', 'Z', 'Chemin'])
        self.assertEqual(sheets['Blocs'][1][5:8], [123.4, 567.8, 5.0])
        self.assertEqual(len(sheets['Occurrences_XYZ']) - 1, 2)

        inst_path = os.path.join(self.temp_dir, 'instances.xlsx')
        with patch.object(self.cad_routes, 'cad_proxy', side_effect=fake_proxy):
            res_inst = self._call_route(
                self.cad_routes.api_export_block_instances_xlsx,
                {
                    'blockName': 'ARBRE',
                    'rows': [{'handle': 'A1', 'layer': 'ESP_VERT'}],
                    'savePath': inst_path,
                    'activeFile': 'site.dwg',
                },
            ).get_json()
        self.assertTrue(res_inst['success'])
        inst_sheets = _read_xlsx_sheets(inst_path)
        self.assertEqual(inst_sheets['Occurrences'][1][3:6], [123.4, 567.8, 5.0])

    def test_export_counter_xlsx_and_counter_excel(self):
        def fake_proxy(route, payload=None, **kwargs):
            if route == 'cad/get_block_insertion_points':
                return [
                    {'handle': 'B1', 'name': 'LAMPE', 'layer': 'ECL', 'type': 'Static', 'x': 42.0, 'y': 84.0, 'z': 3.5},
                ]
            return {}

        with patch.object(self.cad_routes, 'cad_proxy', side_effect=fake_proxy):
            resp = self._call_route(
                self.cad_routes.api_export_counter_xlsx,
                {'rows': [{'name': 'LAMPE', 'count': 1, 'type': 'Static'}], 'activeFile': 'elec.dwg'},
            )
        sheets = _read_xlsx_sheets(resp.get_data())
        self.assertEqual(sheets['Comptage'][0], ['Nom du bloc', 'Quantité', 'Type', 'X', 'Y', 'Z'])
        self.assertEqual(sheets['Comptage'][1], ['LAMPE', 1, 'Static', 42.0, 84.0, 3.5])
        self.assertEqual(sheets['Occurrences_XYZ'][1][4:7], [42.0, 84.0, 3.5])

        counter_csv = os.path.join(self.temp_dir, 'counts.csv')
        with patch.object(self.cad_routes, 'cad_proxy', side_effect=fake_proxy):
            res_c = self._call_route(
                self.cad_routes.api_export_counter_excel,
                {
                    'data': [{'name': 'LAMPE', 'count': 1, 'type': 'Static'}],
                    'settings': {'title': 'Comptage'},
                    'savePath': counter_csv,
                },
            ).get_json()
        self.assertTrue(res_c['success'])
        with open(counter_csv, 'r', encoding='utf-8-sig') as f:
            parsed = list(csv.reader(f, delimiter=';'))
        self.assertEqual(parsed[2], ['Nom du Bloc', 'Quantité', 'Type', 'X', 'Y', 'Z'])
        self.assertEqual(parsed[3], ['LAMPE', '1', 'Static', '42.0', '84.0', '3.5'])

    def test_export_excel_all_blocks_and_coordinates_with_dbpoint(self):
        def fake_proxy(route, payload=None, **kwargs):
            if route == 'cad/fetch_layers':
                return [{'name': '0', 'color': '7'}]
            if route == 'cad/scan_blocks':
                return [{'name': 'POTEAU', 'count': 1, 'type': 'Static'}]
            if route == 'cad/get_block_insertion_points':
                return [{'handle': 'C1', 'name': 'POTEAU', 'layer': 'TOPO', 'x': 15.0, 'y': 25.0, 'z': 1.2}]
            if route == 'cad/get_polylines':
                return {
                    'items': [
                        {'handle': 'PL1', 'layer': 'VOIE', 'vertex': 1, 'x': 0.0, 'y': 0.0, 'z': 0.0, 'closed': False, 'length': 10.0},
                        {'handle': 'PL1', 'layer': 'VOIE', 'vertex': 2, 'x': 10.0, 'y': 0.0, 'z': 0.0, 'closed': False, 'length': 10.0},
                    ]
                }
            if route == 'cad/query_batch_objects':
                return {
                    'items': [
                        {'handle': 'PT9', 'entityType': 'DBPoint', 'layer': 'TOPO_Z', 'x': 500.5, 'y': 600.25, 'z': 18.75},
                    ]
                }
            return {}

        with patch.object(self.cad_routes, 'cad_proxy', side_effect=fake_proxy):
            resp = self._call_route(
                self.cad_routes.api_export_excel,
                {'type': 'all', 'format': 'xlsx'},
            )
        sheets = _read_xlsx_sheets(resp.get_data())
        self.assertIn('blocks', sheets)
        self.assertIn('blocks_coordinates', sheets)
        self.assertIn('coordinates', sheets)

        blk_headers = sheets['blocks'][0]
        self.assertIn('X', blk_headers)
        self.assertEqual(sheets['blocks'][1][blk_headers.index('X')], 15.0)
        self.assertEqual(sheets['blocks'][1][blk_headers.index('Y')], 25.0)
        self.assertEqual(sheets['blocks'][1][blk_headers.index('Z')], 1.2)

        bc_headers = sheets['blocks_coordinates'][0]
        self.assertEqual(sheets['blocks_coordinates'][1][bc_headers.index('X')], 15.0)

        coord_rows = sheets['coordinates']
        self.assertEqual(len(coord_rows) - 1, 3)  # 2 polyline vertices + 1 DBPoint
        ch = coord_rows[0]
        self.assertEqual(coord_rows[3][ch.index('Type')], 'DBPoint')
        self.assertEqual(coord_rows[3][ch.index('X')], 500.5)
        self.assertEqual(coord_rows[3][ch.index('Y')], 600.25)
        self.assertEqual(coord_rows[3][ch.index('Z')], 18.75)


if __name__ == '__main__':
    unittest.main()
