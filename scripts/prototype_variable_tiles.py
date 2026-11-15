r"""第五轮变量格子原型。运行：.venv\Scripts\python.exe scripts/prototype_variable_tiles.py。"""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
import argparse
import threading
import webbrowser

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / 'web'


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(WEB), **kwargs)

    def do_GET(self):
        if urlsplit(self.path).path in ('/', '/index.html'):
            page = (WEB / 'index.html').read_text(encoding='utf-8')
            page = page.replace('src="app.js"', 'src="features/data/variable-tiles.prototype.js"')
            page = page.replace('</head>', '<link rel="stylesheet" href="features/data/variable-tiles.prototype.css"></head>')
            body = page.encode('utf-8')
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        else:
            super().do_GET()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='数组空间设计原型；Ctrl+C 停止，无后台进程。')
    parser.add_argument('--port', type=int, default=8880)
    parser.add_argument('--no-open', action='store_true')
    args = parser.parse_args()
    server = ThreadingHTTPServer(('127.0.0.1', args.port), Handler)
    url = f'http://127.0.0.1:{server.server_port}/?prototype=variable-tiles&version=1&layout=A'
    print(url, flush=True)
    if not args.no_open:
        threading.Timer(.4, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
