import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { execFile, execFileSync } from 'node:child_process';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

interface SavedMic {
  id: string;
  name: string;
}

const SCRIPT_PATH = path.resolve(process.cwd(), 'scripts', 'win-mic-switch.ps1');

function runMicScript(args: string[]): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT_PATH, ...args],
      { encoding: 'utf8', windowsHide: true, timeout: 10000 },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error(stderr || err.message));
          return;
        }
        try {
          resolve(JSON.parse(stdout.trim() || '{}'));
        } catch {
          resolve({ ok: false, error: 'Invalid JSON from PowerShell script', raw: stdout });
        }
      }
    );
  });
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 16_384) {
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

// 로컬 Windows 환경에서 브라우저가 선택한 마이크를 OS 기본 녹음 장치와 동기화하고,
// 탭/서버 종료 시 원래 기본 마이크로 자동 복원하는 Vite 플러그인
function windowsMicSyncPlugin(): Plugin {
  let originalDefaultMic: SavedMic | null = null;
  let exitHooksRegistered = false;

  const restoreSyncOnExit = () => {
    if (process.platform !== 'win32' || !originalDefaultMic) return;
    const targetId = originalDefaultMic.id;
    originalDefaultMic = null;
    try {
      execFileSync(
        'powershell',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT_PATH, '-Action', 'restore', '-DeviceId', targetId],
        { windowsHide: true, timeout: 5000 }
      );
    } catch {
      // 종료 시점 복원 실패는 무시
    }
  };

  const attachMiddleware = (middlewares: { use: (fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void }) => {
    if (!exitHooksRegistered && process.platform === 'win32') {
      exitHooksRegistered = true;
      process.on('SIGINT', () => {
        restoreSyncOnExit();
        process.exit(0);
      });
      process.on('SIGTERM', () => {
        restoreSyncOnExit();
        process.exit(0);
      });
      process.on('exit', restoreSyncOnExit);
    }

    middlewares.use(async (req, res, next) => {
      const url = req.url?.split('?')[0];
      if (!url || !url.startsWith('/api/mic/')) {
        next();
        return;
      }

      if (process.platform !== 'win32') {
        sendJson(res, 200, { ok: false, unsupported: true });
        return;
      }

      try {
        if (url === '/api/mic/status' && req.method === 'GET') {
          const result = await runMicScript(['-Action', 'list']);
          sendJson(res, 200, {
            ...result,
            originalDefaultMic,
          });
          return;
        }

        if (url === '/api/mic/set-default' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const label = typeof body.label === 'string' ? body.label.trim() : '';
          if (!label) {
            sendJson(res, 400, { ok: false, error: 'label is required' });
            return;
          }

          const result = await runMicScript(['-Action', 'set', '-Label', label]);
          // 최초 변경 시 원래 Windows 기본 마이크를 기억해 두고, 종료 시 자동 복원
          if (
            result.ok &&
            result.switched &&
            !originalDefaultMic &&
            typeof result.previousId === 'string' &&
            result.previousId
          ) {
            originalDefaultMic = {
              id: result.previousId,
              name: typeof result.previousName === 'string' ? result.previousName : '',
            };
          }

          sendJson(res, 200, {
            ...result,
            originalDefaultMic,
          });
          return;
        }

        if (url === '/api/mic/restore-default' && req.method === 'POST') {
          if (!originalDefaultMic) {
            sendJson(res, 200, { ok: true, restored: false });
            return;
          }
          const target = originalDefaultMic;
          const result = await runMicScript(['-Action', 'restore', '-DeviceId', target.id]);
          if (result.ok) {
            originalDefaultMic = null;
          }
          sendJson(res, 200, {
            ...result,
            restored: Boolean(result.ok),
            restoredName: target.name,
          });
          return;
        }

        next();
      } catch (err) {
        sendJson(res, 500, {
          ok: false,
          error: err instanceof Error ? err.message : 'Unknown error',
        });
      }
    });
  };

  return {
    name: 'windows-mic-sync',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), windowsMicSyncPlugin()],
});
