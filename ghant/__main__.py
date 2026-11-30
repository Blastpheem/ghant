import argparse

from . import __version__
from .server import run


def main() -> None:
    ap = argparse.ArgumentParser(prog="ghant", description="Ghant - local Gantt chart app")
    ap.add_argument("--no-browser", action="store_true", help="don't open a browser window")
    ap.add_argument("--port", type=int, default=8765, help="preferred local port (default 8765)")
    ap.add_argument("--stay-open", action="store_true",
                    help="keep running after the browser tab is closed")
    ap.add_argument("--version", action="version", version=f"Ghant {__version__}")
    a = ap.parse_args()
    run(open_browser=not a.no_browser, port=a.port, auto_exit=not a.stay_open)


if __name__ == "__main__":
    main()
