"""Use a throw-away data folder so tests never touch your real database or videos."""
import os
import tempfile

os.environ.setdefault("RG_DATA_DIR", tempfile.mkdtemp(prefix="rg_test_"))
