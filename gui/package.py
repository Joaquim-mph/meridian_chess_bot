"""Build an offline macOS bundle. Only IDs discovered in the compiled worker are exposed."""
import hashlib
import json
from pathlib import Path
import plistlib
import shutil
import subprocess
import tempfile

# Never overwrite a mapped Mach-O executable or assembly in place. macOS
# can invalidate its code signature, even when copying identical bytes.
staging=tempfile.TemporaryDirectory(dir='build')
destination=Path('build/Meridian.app')
bundle=Path(staging.name)/destination.name
app=bundle/'Contents'
res=app/'Resources'
worker=res/'worker'
worker.mkdir(parents=True,exist_ok=True)
(app/'MacOS').mkdir(exist_ok=True)
shutil.copy2('build/app',app/'MacOS/Meridian')
shutil.copy2('build/meridian',res/'meridian')
shutil.copy2('build/Meridian.icns',res/'Meridian.icns')
shutil.copy2('build/challenge/LICENSE',res/'Chess-Challenge-LICENSE')
if shutil.which('dotnet'):
    shutil.copytree("build/worker",worker,dirs_exist_ok=True)
    launcher=shutil.which('dotnet')
    (worker/'dotnet.path').write_text(launcher)
else:
    (worker/'dotnet.path').unlink(missing_ok=True)
    for file in ['runtime.path','host','Chess-Challenge.dll']:
        shutil.copy2('build/'+file,worker/file)
    launcher=worker/'host'

compiled=subprocess.check_output([launcher,worker/'Chess-Challenge.dll','--list'],text=True).splitlines()
sources={p.stem[4:] for p in Path('../Bots').glob('Bot_*.cs')}
if set(compiled)!=sources or len(compiled)!=len(sources):
    raise ValueError('Player catalog mismatch: '+str(sources.symmetric_difference(compiled)))
meta={row['BotID'][4:]:row for row in json.loads(Path('../BotMetaData.json').read_text())}
order=[row.split(' | ')[0][4:] for row in Path('../Swiss/Results.txt').read_text().splitlines()]
def version(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()[:12]

players=[]
for id in sorted(sources,key=lambda n:(order.index(n) if n in order else 9999,int(n))):
    row=meta.get(id,{})
    players.append(dict(id=id,name=row.get('BotName') or 'Bot '+id,author=row.get('AuthorName') or 'Bot '+id,
                        version=version(f'build/players/Bot_{id}.cs')))

def web(name):
    return (Path('gui/web')/name).read_text()
chess=Path('gui/vendor/chess.js').read_text().replace('export const ','const ')
meridian=dict(id='meridian',name='Meridian',author='Built-in UCI engine',version=version(res/'meridian'))
script='const MERIDIAN='+json.dumps(meridian)+';\n'
script+='const BOTS='+json.dumps(players).replace('<','\\u003c')+';\n'
script+='const {Chess,SQUARES}=(()=>{\n'+chess+'\nreturn {Chess,SQUARES}})();\n'
rules=script+web('game.js')+'\n'
(res/'tournament.js').write_text(rules+'const engines=[MERIDIAN,...BOTS];\n'+Path('gui/tournament.js').read_text())
script=rules+'\n'.join(web(name+'.js') for name in ('art','sound','app','tournaments'))
page=web('index.html').replace('/* STYLE */',web('style.css')+web('tournaments.css')).replace('/* SCRIPT */',script)
(res/'index.html').write_text(page)
with (app/'Info.plist').open('wb') as f:
    plistlib.dump(dict(CFBundleName='Meridian',CFBundleIdentifier='local.chess.meridian',
        CFBundleVersion='1',CFBundleExecutable='Meridian',CFBundlePackageType='APPL',CFBundleIconFile='Meridian.icns',
        NSHighResolutionCapable=True,LSMinimumSystemVersion='13.0'),f)
# Seal the completed local bundle, including Info.plist and its offline page.
subprocess.run(['codesign','--force','--sign','-',bundle],check=True)
subprocess.run(['codesign','--verify','--strict',bundle],check=True)
old=Path(staging.name)/'previous'
if destination.exists():
    destination.rename(old)
try:
    bundle.rename(destination)
except OSError:
    if old.exists():
        old.rename(destination)
    raise
staging.cleanup()
print('Packaged Meridian and',len(players),'challenge players.')
