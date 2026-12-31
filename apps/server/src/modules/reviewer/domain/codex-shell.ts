/**
 * Codex trên Windows chạy lệnh bằng Windows PowerShell 5.1: `Get-Content` không có `-Encoding` đọc file UTF-8 theo bảng mã
 * cũ của máy, nên tiếng Việt hiện thành "GÃ¡n" và model báo nhầm là file nguồn hỏng.
 */
const WINDOWS_NOTE = `

Reading files on this machine: commands run in Windows PowerShell, which does not read UTF-8 by default. Always pass the encoding: \`Get-Content -Encoding UTF8 <file>\` (also for Select-String). Before git or any other program that prints file content, run \`[Console]::OutputEncoding = [Text.Encoding]::UTF8;\` in the same command. If text looks garbled ("Ã", "áº", "�"), your command read it with the wrong encoding: read it again as above, and never report it as a defect of the file unless it is still garbled then.`;

export const withShellNotes = (system: string, platform: string) => (platform === "win32" ? system + WINDOWS_NOTE : system);
