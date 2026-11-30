"""Entry point used by the desktop shortcut.

.pyw so that on Windows it runs with pythonw (no console window).
On macOS/Linux the launchers call it with python3 directly.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from ghant.__main__ import main  # noqa: E402

if __name__ == "__main__":
    main()
