"""Keep select_tag.py --watch running until stage 1 is finished and every film is tagged.

If the tagger crashes (native crashes in GPU/vision libraries happen occasionally on Windows),
it is restarted; finished films are skipped, so only the film in progress is redone.
"""
import pathlib
import subprocess
import sys
import time

HERE = pathlib.Path(__file__).resolve().parent
for attempt in range(1, 11):
    code = subprocess.run([sys.executable, "-I", "-X", "faulthandler", str(HERE / "select_tag.py"), "--watch"]).returncode
    if code == 0:
        print(time.strftime("%H:%M:%S"), "tagger finished cleanly", flush=True)
        sys.exit(0)
    print(time.strftime("%H:%M:%S"), f"tagger exited with code {code}; restart {attempt}/10", flush=True)
    time.sleep(5)
print("tagger kept crashing; stopping", flush=True)
sys.exit(1)
