# SPDX-License-Identifier: MIT
"""Serve only the reviewed inventory on a private Linux loopback interface."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from hashlib import file_digest
from pathlib import Path
import sys, shutil
def sha(p):
    with p.open('rb') as f:
        return file_digest(f, 'sha256').hexdigest()
manifest=Path('SHA256SUMS')
if sha(manifest)!=sys.argv[1]:
    raise SystemExit('Inventory mismatch')
paths={}
for line in manifest.read_text().splitlines():
    digest,name=line.split('  ',1)
    f=Path('web')/name
    if not f.resolve().is_relative_to(Path('web').resolve()) or sha(f)!=digest:
        raise SystemExit('File mismatch')
    paths['/'+name]=f
class Local(BaseHTTPRequestHandler):
    def do_HEAD(self):
        self.do_GET()
    def do_GET(self):
        if self.headers.get('Host')!=host or self.headers.get('Sec-Fetch-Site') not in ('same-origin','none',None):
            return self.send_error(403)
        # Only listed paths are served. A folder serves its listed index.html.
        f=paths.get(self.path)
        if not f and self.path.endswith('/'):
            f=paths.get(self.path+'index.html')
        if not f:
            if self.path+'/index.html' not in paths:
                return self.send_error(404)
            # Add the slash so relative links resolve inside the folder.
            self.send_response(301)
            self.send_header('Location',self.path+'/')
            self.send_header('Content-Length','0')
        else:
            self.send_response(200)
            self.send_header('Content-Type',{'.mjs':'text/javascript','.css':'text/css','.html':'text/html','.txt':'text/plain','.gz':'application/gzip'}.get(f.suffix,'application/octet-stream'))
            self.send_header('Content-Length',str(f.stat().st_size))
        self.send_header('Cache-Control','no-store')
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        self.send_header('X-Frame-Options','DENY')
        self.end_headers()
        if f and self.command=='GET':
            with f.open('rb') as src:
                shutil.copyfileobj(src,self.wfile)
with ThreadingHTTPServer(('127.0.0.1',0),Local) as server:
    host='127.0.0.1:'+str(server.server_port)
    print('http://'+host+'/c-foundry/',flush=True)
    try: server.serve_forever()
    except KeyboardInterrupt: pass
