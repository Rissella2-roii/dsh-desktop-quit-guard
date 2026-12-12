#!/usr/bin/env python3
"""Patch the DeepSeek Harness Desktop shell so the window close button asks
between minimizing to the tray and quitting completely.

The shipped shell always hides the window to the system tray on close. A DSH
bundle runs in a separate child process and cannot intercept that, so this
script edits one function inside the packaged `resources/app.asar`
(`lib/main.js`) and repacks the archive. The inserted code reads
`<DSH_HOME>/desktop-quit-guard.json`, which the desktop-quit-guard bundle
writes from Settings -> General.

Modes:
  --check    (default) report whether the shell is patched
  --apply    back up app.asar and install the patched shell
  --restore  put the byte-for-byte backup back

The application must be closed for --apply/--restore.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import struct
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
SNIPPET = HERE / 'desktop-quit-guard.snippet.js'

MARKER = 'desktopQuitGuardClose(window, hide);'
OLD_CLOSE = '\t\t\tif (backgroundNotice === void 0) hide();\n\t\t\telse backgroundNotice.close(hide);\n'
NEW_CLOSE = '\t\t\tdesktopQuitGuardClose(window, hide);\n'
BLOCK_SIZE = 4194304


def default_asar() -> Path:
    executable = os.environ.get('DSH_NODE_EXECUTABLE', '').strip()
    if executable:
        candidate = Path(executable).resolve().parent / 'resources' / 'app.asar'
        if candidate.is_file():
            return candidate
    for candidate in candidate_asars():
        if candidate.is_file():
            return candidate
    raise SystemExit(
        'Cannot locate app.asar; pass --asar <path> or set DSH_NODE_EXECUTABLE.')


def candidate_asars() -> list[Path]:
    """Every plausible install location, most authoritative first."""
    candidates: list[Path] = []
    for install in registry_install_locations():
        candidates.append(install / 'resources' / 'app.asar')
    for root in (os.environ.get('LOCALAPPDATA', '').strip(),
                 os.environ.get('USERPROFILE', '').strip() + r'\AppData\Local'):
        if root:
            candidates.append(Path(root) / 'Programs' / 'DeepSeek Harness' / 'resources' / 'app.asar')
    user = os.environ.get('USERNAME', '').strip()
    if user:
        for drive in 'CDEFGH':
            candidates.append(Path(f'{drive}:') / 'Users' / user / 'AppData' / 'Local' / 'Programs'
                              / 'DeepSeek Harness' / 'resources' / 'app.asar')
    return candidates


def registry_install_locations() -> list[Path]:
    """Read the 'DeepSeek Harness' uninstall entries, which record the real install directory."""
    try:
        import winreg
    except ImportError:
        return []
    locations: list[Path] = []
    base = r'Software\Microsoft\Windows\CurrentVersion\Uninstall'
    views = [winreg.KEY_READ, winreg.KEY_READ | getattr(winreg, 'KEY_WOW64_32KEY', 0)]
    for hive in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
        for access in views:
            try:
                key = winreg.OpenKey(hive, base, 0, access)
            except OSError:
                continue
            try:
                for index in range(winreg.QueryInfoKey(key)[0]):
                    try:
                        sub = winreg.OpenKey(key, winreg.EnumKey(key, index))
                    except OSError:
                        continue
                    try:
                        display = winreg.QueryValueEx(sub, 'DisplayName')[0]
                        location = winreg.QueryValueEx(sub, 'InstallLocation')[0]
                    except OSError:
                        continue
                    if isinstance(display, str) and display.startswith('DeepSeek Harness') \
                            and isinstance(location, str) and location.strip():
                        path = Path(location.strip())
                        if path not in locations:
                            locations.append(path)
            finally:
                key.Close()
    return locations


def read_header(path: Path):
    with path.open('rb') as handle:
        head = handle.read(16)
        if len(head) < 16:
            raise SystemExit(f'{path} is too short to be an ASAR archive')
        reserved, header_size, payload_size, json_size = struct.unpack('<IIII', head)
        if reserved not in (4,):
            raise SystemExit(f'{path} does not look like an ASAR archive (reserved={reserved})')
        data = handle.read(json_size)
        if len(data) != json_size:
            raise SystemExit(f'{path} has a truncated ASAR header')
        header = json.loads(data.decode('utf-8'))
    # Data offsets are relative to 8 + header_size (the pickle header length).
    return header, header_size, payload_size, json_size


def walk(node, prefix=''):
    for name, entry in node.get('files', {}).items():
        path = prefix + name
        if 'files' in entry:
            yield from walk(entry, path + '/')
        else:
            yield path, entry


def is_stored(entry) -> bool:
    return not entry.get('unpacked') and 'link' not in entry


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def integrity(data: bytes) -> dict:
    blocks = [sha256(data[index:index + BLOCK_SIZE]) for index in range(0, max(len(data), 1), BLOCK_SIZE)]
    return {'algorithm': 'SHA256', 'hash': sha256(data), 'blockSize': BLOCK_SIZE, 'blocks': blocks}


def read_entry(handle, data_base: int, entry) -> bytes:
    handle.seek(data_base + int(entry['offset']))
    data = handle.read(int(entry['size']))
    if len(data) != int(entry['size']):
        raise SystemExit(f'archive is truncated at offset {entry["offset"]}')
    return data


def build_patched_main(original: bytes) -> bytes:
    text = original.decode('utf-8')
    if MARKER in text:
        raise SystemExit('app.asar already contains the quit guard; nothing to do')
    if text.count(OLD_CLOSE) != 1:
        raise SystemExit(
            'This Desktop shell version does not match the patch target '
            '(the window close handler was not found exactly once). '
            'No changes were made.')
    snippet = SNIPPET.read_text(encoding='utf-8')
    if 'desktopQuitGuardClose' not in snippet:
        raise SystemExit(f'{SNIPPET} does not contain the quit guard code')
    patched = text.replace(OLD_CLOSE, NEW_CLOSE)
    export = 'export {};\n'
    index = patched.rfind(export)
    if index < 0:
        raise SystemExit('This Desktop shell version has no trailing module export; refusing to patch')
    patched = patched[:index] + snippet + '\n' + patched[index:]
    if patched.count(MARKER) != 1:
        raise SystemExit('refusing to patch: the close handler replacement did not apply exactly once')
    return patched.encode('utf-8')


def check(asar: Path) -> int:
    header, header_size, payload_size, json_size = read_header(asar)
    base = 8 + header_size
    main_entry = dict(walk(header)).get('lib/main.js')
    if main_entry is None or not is_stored(main_entry):
        raise SystemExit('app.asar has no stored lib/main.js')
    with asar.open('rb') as handle:
        data = read_entry(handle, base, main_entry)
    patched = MARKER.encode('utf-8') in data
    backup = asar.with_name(asar.name + '.original')
    print(f'archive      {asar}')
    print(f'version      {read_version(asar)}')
    print(f'patched      {"yes" if patched else "no"}')
    print(f'backup       {backup if backup.exists() else "none"}')
    print(f'main.js      {len(data)} bytes')
    return 0


def read_version(asar: Path) -> str:
    try:
        header, header_size, _, _ = read_header(asar)
        base = 8 + header_size
        entry = dict(walk(header)).get('package.json')
        if entry is None or not is_stored(entry):
            return 'unknown'
        with asar.open('rb') as handle:
            manifest = json.loads(read_entry(handle, base, entry).decode('utf-8'))
        return f'{manifest.get("name", "?")} {manifest.get("version", "?")}'
    except Exception as error:  # noqa: BLE001 - a diagnostic only
        return f'unknown ({error})'


def apply_patch(asar: Path) -> int:
    backup = asar.with_name(asar.name + '.original')
    staging = asar.with_name(asar.name + '.new')
    source = asar
    header, header_size, payload_size, json_size = read_header(source)
    base = 8 + header_size
    entries = dict(walk(header))
    main_entry = entries.get('lib/main.js')
    if main_entry is None or not is_stored(main_entry):
        raise SystemExit('app.asar has no stored lib/main.js')

    with source.open('rb') as handle:
        original_main = read_entry(handle, base, main_entry)
    if MARKER.encode('utf-8') in original_main:
        # Rebuild an existing patch from the pristine backup so the inserted
        # code can be replaced (for example after its dialog changed).
        if not backup.is_file():
            raise SystemExit('app.asar is already patched and no original backup exists; cannot rebuild it')
        print(f'updating from   {backup}')
        source = backup
        header, header_size, _, _ = read_header(source)
        base = 8 + header_size
        entries = dict(walk(header))
        main_entry = entries.get('lib/main.js')
        if main_entry is None or not is_stored(main_entry):
            raise SystemExit('the original backup has no stored lib/main.js')
        with source.open('rb') as handle:
            original_main = read_entry(handle, base, main_entry)
        if MARKER.encode('utf-8') in original_main:
            raise SystemExit('the backup is already patched; cannot rebuild a clean shell')
    patched_main = build_patched_main(original_main)

    # Capture the original placement before any header mutation: data is read
    # from these offsets, while the header receives freshly packed ones.
    original_layout = [
        (path, int(entry['offset']), int(entry['size']))
        for path, entry in walk(header)
        if is_stored(entry)
    ]

    cursor = 0
    layout = []
    for path, entry in walk(header):
        if not is_stored(entry):
            continue
        size = len(patched_main) if path == 'lib/main.js' else int(entry['size'])
        entry['size'] = size
        entry['offset'] = str(cursor)
        layout.append(path)
        cursor += size

    main_entry['integrity'] = integrity(patched_main)
    header_json = json.dumps(header, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    pad = (4 - ((4 + len(header_json)) % 4)) % 4
    payload = 4 + len(header_json) + pad
    header_buf = struct.pack('<I', payload) + struct.pack('<I', len(header_json)) + header_json + b'\0' * pad
    new_header = struct.pack('<II', 4, len(header_buf)) + header_buf

    if staging.exists():
        staging.unlink()
    if not backup.exists():
        print(f'backing up      {backup}')
        shutil.copy2(asar, backup)
    elif source == asar:
        # A patched shell is rebuilt from its backup; an unpatched one is a new
        # original (for example after an application update), so refresh a
        # stale backup instead of keeping another version's shell.
        stale = backup.stat().st_size != asar.stat().st_size \
            or read_version(backup) != read_version(asar)
        if stale:
            print(f'refreshing      {backup} ({read_version(asar)})')
            shutil.copy2(asar, backup)
        else:
            print(f'backup exists   {backup}')
    else:
        print(f'backup exists   {backup}')

    old_offsets = {path: (offset, size) for path, offset, size in original_layout}
    with source.open('rb') as handle, staging.open('wb') as target:
        target.write(new_header)
        for path in layout:
            if path == 'lib/main.js':
                target.write(patched_main)
                continue
            offset, size = old_offsets[path]
            handle.seek(base + offset)
            data = handle.read(size)
            if len(data) != size:
                raise SystemExit(f'archive is truncated at offset {offset}')
            target.write(data)
        target.flush()
        os.fsync(target.fileno())

    verify(source, staging, original_main, patched_main)
    try:
        os.replace(staging, asar)
    except OSError as error:
        staging.unlink(missing_ok=True)
        raise SystemExit(
            f'Could not replace {asar}: {error}.\n'
            'Close DeepSeek Harness completely (right-click the tray icon -> Quit) '
            'and run this script again. No changes were made.') from error
    print(f'patched         {asar}')
    print(f'size            {asar.stat().st_size} bytes')
    print('done            restart DeepSeek Harness to use the quit dialog')
    return 0


def verify(original_path: Path, patched_path: Path, original_main: bytes, patched_main: bytes) -> None:
    old_header, old_header_size, _, _ = read_header(original_path)
    new_header, new_header_size, _, _ = read_header(patched_path)
    old_base = 8 + old_header_size
    new_base = 8 + new_header_size
    old_entries = dict(walk(old_header))
    new_entries = dict(walk(new_header))
    if set(old_entries) != set(new_entries):
        raise SystemExit('verification failed: the entry set changed')
    end = new_base
    with original_path.open('rb') as old, patched_path.open('rb') as new:
        for path, old_entry in old_entries.items():
            new_entry = new_entries[path]
            if not is_stored(old_entry):
                if new_entry != old_entry:
                    raise SystemExit(f'verification failed: unpacked entry changed: {path}')
                continue
            if path == 'lib/main.js':
                expected = patched_main
            else:
                expected = read_entry(old, old_base, old_entry)
            actual = read_entry(new, new_base, new_entry)
            if expected != actual:
                raise SystemExit(f'verification failed: content of {path} changed')
            end = max(end, new_base + int(new_entry['offset']) + int(new_entry['size']))
    expected_size = end
    actual_size = patched_path.stat().st_size
    if expected_size != actual_size:
        raise SystemExit(f'verification failed: archive size {actual_size} != expected {expected_size}')
    if original_main == patched_main:
        raise SystemExit('verification failed: main.js did not change')
    print('verified        every entry matches the original (except lib/main.js)')


def restore(asar: Path) -> int:
    backup = asar.with_name(asar.name + '.original')
    if not backup.exists():
        raise SystemExit(f'no backup at {backup}; nothing to restore')
    current = read_version(asar)
    original = read_version(backup)
    if current != original:
        raise SystemExit(
            f'the backup belongs to {original}, but this installation is {current}.\n'
            'The backup is stale (an update replaced the shell), so restoring it would '
            'install an older version. Leave the current app.asar alone; run the patch '
            'again if you want the quit guard on the new version.')
    try:
        os.replace(backup, asar)
    except OSError as error:
        raise SystemExit(
            f'Could not restore {asar}: {error}.\n'
            'Close DeepSeek Harness completely and run this script again.') from error
    print(f'restored        {asar}')
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--asar', type=Path, default=None, help='path to resources/app.asar')
    group = parser.add_mutually_exclusive_group()
    group.add_argument('--apply', action='store_true', help='install the patched shell')
    group.add_argument('--restore', action='store_true', help='restore the original shell from the backup')
    group.add_argument('--check', action='store_true', help='report the current state (default)')
    group.add_argument('--where', action='store_true', help='print the resolved resources/app.asar path')
    arguments = parser.parse_args()

    asar = arguments.asar or default_asar()
    if not asar.is_file():
        raise SystemExit(f'app.asar not found at {asar}')
    if arguments.where:
        print(asar)
        return 0
    if arguments.apply:
        print(f'archive         {asar}')
        return apply_patch(asar)
    if arguments.restore:
        return restore(asar)
    return check(asar)


if __name__ == '__main__':
    sys.exit(main())
