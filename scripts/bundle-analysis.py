"""Assemble and sign the complete macOS application using shared bundle logic."""
from pathlib import Path
import subprocess,sys
from runtime_bundle import assemble,smoke,native_smoke
ROOT=Path(__file__).resolve().parents[1];app=ROOT/'.nsh/out/SongStep.app'
resources=assemble(ROOT,app,'macos',Path(sys.base_prefix))
magics={b'\xcf\xfa\xed\xfe',b'\xce\xfa\xed\xfe',b'\xfe\xed\xfa\xcf',b'\xca\xfe\xba\xbe',b'\xbe\xba\xfe\xca'}
count=0
for name in ('beat-runtime','separation-runtime'):
 for path in (resources/name).rglob('*'):
  if not path.is_file() or path.is_symlink():continue
  with path.open('rb') as f:magic=f.read(4)
  if magic in magics:subprocess.run(['codesign','--force','--sign','-',str(path)],check=True,capture_output=True);count+=1
subprocess.run(['codesign','--force','--deep','--sign','-',str(app)],check=True)
subprocess.run(['codesign','--verify','--deep','--strict',str(app)],check=True)
smoke(app,'macos')
native_smoke(app/'Contents/MacOS/SongStep')
print(f'Packaged complete model runtimes ({count} native binaries signed): {app}')
