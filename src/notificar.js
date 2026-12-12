import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

// Notificación del sistema. En tests: QACH_NOTIFICAR=0 y QACH_NOTIF_ARCHIVO para registrar.
export function notificar(titulo, mensaje, env = process.env) {
  if (env.QACH_NOTIF_ARCHIVO) fs.appendFileSync(env.QACH_NOTIF_ARCHIVO, `${titulo} | ${mensaje}\n`);
  if (env.QACH_NOTIFICAR === '0') return;
  try {
    if (process.platform === 'darwin') {
      spawnSync('osascript', ['-e', `display notification ${JSON.stringify(mensaje)} with title ${JSON.stringify(titulo)}`], { timeout: 5000 });
    } else if (process.platform === 'linux') {
      spawnSync('notify-send', [titulo, mensaje], { timeout: 5000 });
    } else if (process.platform === 'win32') {
      const ps = `[void][System.Reflection.Assembly]::LoadWithPartialName('System.Windows.Forms');$n=New-Object System.Windows.Forms.NotifyIcon;$n.Icon=[System.Drawing.SystemIcons]::Information;$n.Visible=$true;$n.ShowBalloonTip(8000,'${titulo.replace(/'/g, "''")}','${mensaje.replace(/'/g, "''")}','Info');Start-Sleep 8`;
      spawnSync('powershell', ['-NoProfile', '-Command', ps], { timeout: 12000 });
    }
  } catch {
    // Una notificación que falla no debe romper el supervisor.
  }
}
