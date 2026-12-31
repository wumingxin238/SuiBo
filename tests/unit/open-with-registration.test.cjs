'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const nsis = fs.readFileSync(path.join(ROOT, 'build', 'installer.nsh'), 'utf8');
const EXTENSIONS = [
  '.mp3', '.m4a', '.aac', '.flac', '.wav', '.ogg', '.oga', '.opus',
  '.mp4', '.m4v', '.webm', '.mov', '.mkv', '.ogv'
];

function section(name, nextName) {
  const start = nsis.indexOf(`!macro ${name}`);
  assert.ok(start >= 0, `missing macro ${name}`);
  const end = nextName ? nsis.indexOf(`!macro ${nextName}`, start) : nsis.length;
  assert.ok(end > start, `missing section after ${name}`);
  return nsis.slice(start, end);
}

test('Open With uses a per-user Applications entry, ProgID, and supported types', () => {
  const install = section('customInstall', 'customUnInstall');
  const applications = 'Software\\Classes\\Applications\\随播.exe';
  const progId = 'Software\\Classes\\SuiBo.MediaFile';

  for (const [key, value] of [
    [applications, 'FriendlyAppName'],
    [applications, 'ApplicationName'],
    [applications, 'DefaultIcon'],
    [applications + '\\shell\\open\\command', ''],
    [progId, ''],
    [progId + '\\DefaultIcon', ''],
    [progId + '\\shell\\open\\command', '']
  ]) {
    assert.ok(
      install.includes(`WriteRegStr HKCU "${key}" "${value}"`),
      `missing Open With registration value: ${key} / ${value || '(default)'}`
    );
  }
  assert.match(install, /WriteRegStr HKCU "Software\\Classes\\Applications\\随播\.exe\\shell\\open\\command" "" "\$1"/);
  assert.match(install, /StrCpy \$1 '\$\\"\$INSTDIR\\随播\.exe\$\\" \$\\"%1\$\\"'/);
});

test('every existing media extension is advertised as an Open With candidate', () => {
  const install = section('customInstall', 'customUnInstall');
  const uninstall = section('customUnInstall');
  const write = section('SuiBoWriteOpenWithType', 'SuiBoDeleteOpenWithType');
  const remove = section('SuiBoDeleteOpenWithType', 'customInstall');

  assert.match(write, /Applications\\随播\.exe\\SupportedTypes" "\$\{EXT\}" ""/);
  assert.match(write, /Software\\Classes\\\$\{EXT\}\\OpenWithProgids" "SuiBo\.MediaFile" ""/);
  assert.match(remove, /DeleteRegValue HKCU "Software\\Classes\\Applications\\随播\.exe\\SupportedTypes" "\$\{EXT\}"/);
  assert.match(remove, /DeleteRegValue HKCU "Software\\Classes\\\$\{EXT\}\\OpenWithProgids" "SuiBo\.MediaFile"/);
  assert.ok(!remove.includes('DeleteRegKey'), 'uninstall must only remove our values from shared extension lists');

  for (const ext of EXTENSIONS) {
    assert.equal(install.split(`!insertmacro SuiBoWriteOpenWithType "${ext}"`).length - 1, 1, `install ${ext}`);
    assert.equal(uninstall.split(`!insertmacro SuiBoDeleteOpenWithType "${ext}"`).length - 1, 1, `uninstall ${ext}`);
  }
});

test('Open With registration never chooses or deletes a default file handler', () => {
  const install = section('customInstall', 'customUnInstall');
  const uninstall = section('customUnInstall');
  const write = section('SuiBoWriteOpenWithType', 'SuiBoDeleteOpenWithType');
  const remove = section('SuiBoDeleteOpenWithType', 'customInstall');

  assert.ok(!write.includes('WriteRegStr HKCU "Software\\Classes\\${EXT}" ""'), 'must not set an extension default ProgID');
  assert.ok(!write.includes('UserChoice'), 'must not touch UserChoice');
  assert.ok(!install.includes('SetValue'), 'must not advertise or set itself as the default');
  assert.ok(!uninstall.includes('DeleteRegKey HKCU "Software\\Classes\\.'), 'must not delete any extension key');
  assert.ok(remove.includes('DeleteRegValue HKCU "Software\\Classes\\Applications\\随播.exe\\SupportedTypes" "${EXT}"'));
  assert.ok(uninstall.includes('DeleteRegKey HKCU "Software\\Classes\\Applications\\随播.exe"'));
  assert.ok(uninstall.includes('DeleteRegKey HKCU "Software\\Classes\\SuiBo.MediaFile"'));
});
