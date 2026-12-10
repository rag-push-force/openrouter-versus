import os
import urllib.request
import urllib.error
from http.server import HTTPServer, SimpleHTTPRequestHandler

def load_env():
    env_path = ".env"
    if os.path.exists(env_path):
        with open(env_path) as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, v = line.split("=", 1)
                    os.environ[k.strip()] = v.strip().strip('"').strip("'")

load_env()
API_KEY = os.environ.get("OPENROUTER_API_KEY", "")

class OpenRouterProxyHandler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.startswith("/api/v1/"):
            target_url = "https://openrouter.ai" + self.path
            req = urllib.request.Request(target_url)
            req.add_header("User-Agent", "OpenRouter-CostLens/1.0")
            if API_KEY:
                req.add_header("Authorization", f"Bearer {API_KEY}")
            try:
                with urllib.request.urlopen(req, timeout=15) as resp:
                    data = resp.read()
                    self.send_response(resp.status)
                    self.send_header("Content-Type", "application/json")
                    self.end_headers()
                    self.wfile.write(data)
            except urllib.error.HTTPError as e:
                self.send_response(e.code)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(e.read())
            except Exception as e:
                self.send_response(500)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(f'{{"error": "{str(e)}"}}'.encode())
        else:
            super().do_GET()

print(f"Serving on http://localhost:8000 (API Key loaded: {'Yes' if API_KEY else 'No'})")
HTTPServer(("0.0.0.0", 8000), OpenRouterProxyHandler).serve_forever()
