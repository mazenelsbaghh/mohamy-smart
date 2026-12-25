"""Create a local deterministic source release without development settings or runtime data."""
import argparse
import gzip
import hashlib
import io
import json
from pathlib import Path
import subprocess
import tarfile

ROOT = Path(__file__).resolve().parent.parent
SCOPE = ['apps/admin-dashboard', 'apps/lawyer-dashboard', 'apps/landing', 'packages',
         'mohamy-smart-backend', '.dockerignore', 'package-lock.json', 'package.json',
         'turbo.json', 'tsconfig.base.json', 'docker-compose.prod.yml',
         'scripts/release_snapshot.py', 'scripts/backup.sh', 'scripts/preserve-uploads.sh',
         'scripts/create-app-db-login.sh', 'scripts/restore-backup.sh', 'docs/release-restore.md']
EXT = {'.cs', '.csproj', '.sln', '.json', '.ts', '.tsx', '.css', '.js', '.mjs',
       '.svg', '.png', '.ico', '.jpg', '.webp', '.html', '.traineddata', '.ttf',
       '.woff', '.woff2', '.conf', '.txt', '.yml'}


def inputs(source):
    if (source / '.git').exists():
        paths = subprocess.check_output(['git', 'ls-files', '-co', '--exclude-standard', '-z', '--', *SCOPE],
                                        cwd=source).decode().split('\0')
    else:
        paths = (str(p.relative_to(source)) for path in SCOPE
                 for p in ([source / path] if (source / path).is_file() else (source / path).rglob('*')))
    for name in sorted(set(paths)):
        path = Path(name)
        file = source / path
        if not file.is_file():
            continue
        if any(part in ('.local', '.git', '.next', 'Library', 'node_modules', 'bin', 'obj', 'out', 'dist',
                        'PublishProfiles', '.turbo', 'coverage', 'Logs') or part.startswith('.env') for part in path.parts):
            continue
        if path.name in ('launchSettings.json', 'eslint_report.txt') or (path.name == 'package-lock.json' and path.parent != Path('.')):
            continue
        if path.name.startswith('appsettings') and name != 'mohamy-smart-backend/Lawyer/appsettings.json':
            continue
        if path.suffix not in EXT and path.name not in ('Dockerfile', '.dockerignore') and name not in SCOPE:
            continue
        if file.is_symlink() or not file.resolve().is_relative_to(source):
            raise ValueError(name)
        data = file.read_bytes()
        if path.name == 'appsettings.json':
            config = json.loads(data)
            for field in ('SEED_ADMIN_EMAIL', 'SEED_ADMIN_PASSWORD'):
                config.pop(field, None)
            for section, fields in {
                'ConnectionStrings': ['SqlServer'], 'JWT': ['Key'], 'Sentry': ['Dsn'],
                'EmailSettings': ['SmtpUser', 'SmtpPassword'], 'SmsSettings': ['Username', 'Password'],
                'Paymob': ['APIKey', 'SecretKey', 'PublicKey', 'HMAC'],
                'GoogleVision': ['ApiKey'], 'Gemini': ['ApiKey']
            }.items():
                for field in fields:
                    config.get(section, {}).pop(field, None)
            data = json.dumps(config, ensure_ascii=False, indent=2).encode()
        yield name, data


def add(archive, name, data):
    info = tarfile.TarInfo(name)
    info.size = len(data)
    archive.addfile(info, io.BytesIO(data))


def pack(source, destination):
    manifest = {}
    destination.parent.mkdir(exist_ok=True, parents=True)
    with destination.open('xb') as file, gzip.GzipFile(filename='', mode='wb', fileobj=file, mtime=0) as stream:
        with tarfile.open(fileobj=stream, mode='w|') as archive:
            for name, data in inputs(source):
                manifest[name] = hashlib.sha256(data).hexdigest()
                add(archive, name, data)
            add(archive, 'MANIFEST.sha256', ''.join(f'{v}  {k}\n' for k,v in manifest.items()).encode())
    digest = hashlib.sha256(destination.read_bytes()).hexdigest()
    destination.with_suffix('.sha256').write_text(f'{digest}  {destination.name}\n')
    print(destination.name, len(manifest), digest)


if __name__ == '__main__':
    args = argparse.ArgumentParser()
    args.add_argument('archive', type=Path)
    args.add_argument('--source', type=Path, default=ROOT)
    options = args.parse_args()
    pack(options.source.resolve(), options.archive)
