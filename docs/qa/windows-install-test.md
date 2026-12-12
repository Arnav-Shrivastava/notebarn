# Windows install test (to be run by a person)

**Status: not run** on a clean profile. Use a published release (or any build of it downloaded **with a web browser**, so Windows marks it as from the internet) on a Windows account that has never had Notebarn, once on Windows 10 and once on Windows 11. A virtual machine is fine.

Write down: your name, the date, the Windows edition and version (`winver`), and whether Smart App Control is on (Windows Security, App and browser control).

## Installer

1. Download `Notebarn_<version>_x64-setup.exe` and `SHA256SUMS` in Edge. Note anything Edge says about keeping the file, and the clicks needed to keep it.
2. Run `certutil -hashfile <file> SHA256` and compare with `SHA256SUMS`.
3. Follow [INSTALL.md](../../INSTALL.md#installer) word for word. Write down every dialog that differs from it.
4. Open Notebarn, create a page, close it, open it again.
5. Settings, About, turn on update checks, **Check now**.
6. Uninstall from Windows Settings. Check the program folder is gone and `%APPDATA%\Notebarn` is still there.

## Portable zip

1. Download the zip, check it, and follow [INSTALL.md](../../INSTALL.md#portable-zip).
2. Note whether SmartScreen appeared (it depends on how the zip was extracted).
3. Open, create a page, close, open again.

## Results

| Date | Who | Windows version | Smart App Control | Edge warning and clicks | Installer: what appeared | Portable: what appeared | Result |
|---|---|---|---|---|---|---|---|
|  |  |  |  |  |  |  |  |
