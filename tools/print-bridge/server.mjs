#!/usr/bin/env node
/**
 * ShopiQ local print bridge.
 *
 * Runs on the Windows computer that has the thermal printer driver installed
 * and exposes a tiny localhost HTTP API used by the billing website for direct
 * ESC/POS printing.
 *
 * Usage:
 *   node tools/print-bridge/server.mjs
 * Environment variables (all optional):
 *   BRIDGE_PORT=9100
 *   BRIDGE_HOST=127.0.0.1
 *   BRIDGE_TOKEN=<optional shared secret, sent as x-bridge-token header>
 *   BRIDGE_ALLOWED_ORIGINS=https://your-deployed-site.example,http://localhost:5173
 *   BRIDGE_ALLOW_ANY=1   (allow any website origin - use only on a trusted LAN)
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCRIPT_PATH = path.join(__dirname, 'send-raw.ps1');

const PORT = Number(process.env.BRIDGE_PORT) || 9100;
const HOST = process.env.BRIDGE_HOST || '127.0.0.1';
const TOKEN = process.env.BRIDGE_TOKEN || '';
const ALLOW_ANY = process.env.BRIDGE_ALLOW_ANY === '1';
const ALLOWED_ORIGINS = new Set(
  (process.env.BRIDGE_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);
const DEFAULT_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
];
for (const origin of DEFAULT_ORIGINS) ALLOWED_ORIGINS.add(origin);

function isOriginAllowed(origin) {
  if (!origin) return true;
  if (ALLOW_ANY) return true;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const u = new URL(origin);
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return true;
  } catch {
    return false;
  }
  return false;
}

function applyCors(req, res) {
  const origin = req.headers.origin;
  if (origin && isOriginAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,x-bridge-token');
}

function tokenOk(req) {
  if (!TOKEN) return true;
  const supplied = String(req.headers['x-bridge-token'] || '');
  const a = Buffer.from(TOKEN);
  const b = Buffer.from(supplied);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function listWindowsPrinters() {
  if (process.platform !== 'win32') return [];
  try {
    const result = spawnSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', 'Get-Printer | Select-Object -ExpandProperty Name'],
      { encoding: 'utf8', timeout: 6000, windowsHide: true },
    );
    if (result.status !== 0) return [];
    return String(result.stdout || '')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}

function readBody(req, limitBytes = 3 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > limitBytes) {
        reject(new Error('Request body too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function runPowerShell(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT_PATH, ...args],
      { windowsHide: true },
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      stdout += d.toString();
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(stdout.trim());
      else reject(new Error((stderr || stdout || `PowerShell exited with code ${code}`).trim()));
    });
  });
}

function sendNetwork(host, port, data) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    const done = (err) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) reject(err);
      else resolve();
    };
    socket.setTimeout(8000, () => done(new Error('Timed out connecting to network printer.')));
    socket.on('error', (err) => done(err));
    socket.on('connect', () => {
      socket.write(data, () => {
        socket.end();
      });
    });
    socket.on('close', () => done());
  });
}

async function handlePrint(body) {
  if (!body || typeof body !== 'object') throw new Error('Invalid request body.');
  const transport = String(body.transport || 'windows');
  const base64 = String(body.dataBase64 || '');
  if (!base64) throw new Error('Missing dataBase64 payload.');
  let data;
  try {
    data = Buffer.from(base64, 'base64');
  } catch {
    throw new Error('dataBase64 is not valid base64.');
  }
  if (data.length === 0) throw new Error('Empty print payload.');
  if (data.length > 2 * 1024 * 1024) throw new Error('Print payload exceeds 2 MB limit.');

  if (transport === 'network') {
    const host = String(body.host || '').trim();
    const port = Number(body.port) || 9100;
    if (!host) throw new Error('Network printer host is required.');
    await sendNetwork(host, port, data);
    return {
      ok: true,
      status: 'submitted',
      bytes: data.length,
      message: `Raw ESC/POS data sent to network printer ${host}:${port}. No printer acknowledgement available — check paper output.`,
    };
  }

  if (process.platform !== 'win32') {
    throw new Error('Windows printer/serial transport is only supported on Windows.');
  }

  const tempFile = path.join(os.tmpdir(), `shoipq-print-${process.pid}-${Date.now()}.bin`);
  fs.writeFileSync(tempFile, data);
  try {
    if (transport === 'windows') {
      const printerName = String(body.printerName || '').trim();
      if (!printerName) throw new Error('Windows printer name is required.');
      await runPowerShell([
        '-Mode',
        'windows',
        '-PrinterName',
        printerName,
        '-FilePath',
        tempFile,
      ]);
      return {
        ok: true,
        status: 'submitted',
        bytes: data.length,
        message: `Raw ESC/POS data accepted by the Windows print spooler for "${printerName}". Spooler acceptance does not confirm physical printing — check paper output.`,
      };
    }
    if (transport === 'serial') {
      const comPort = String(body.comPort || '').trim();
      const baudRate = Number(body.baudRate) || 9600;
      if (!comPort) throw new Error('COM port is required for serial transport.');
      await runPowerShell([
        '-Mode',
        'serial',
        '-ComPort',
        comPort,
        '-BaudRate',
        String(baudRate),
        '-FilePath',
        tempFile,
      ]);
      return {
        ok: true,
        status: 'submitted',
        bytes: data.length,
        message: `Raw ESC/POS data written to ${comPort} at ${baudRate} baud. Serial write does not confirm physical printing — check paper output.`,
      };
    }
    throw new Error(`Unsupported transport: ${transport}`);
  } finally {
    try {
      fs.unlinkSync(tempFile);
    } catch {
      // Ignore temp cleanup errors
    }
  }
}

const server = http.createServer(async (req, res) => {
  applyCors(req, res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (!isOriginAllowed(req.headers.origin)) {
    sendJson(res, 403, { ok: false, error: 'Origin not allowed. Set BRIDGE_ALLOWED_ORIGINS.' });
    return;
  }
  if (!tokenOk(req)) {
    sendJson(res, 401, { ok: false, error: 'Invalid bridge token.' });
    return;
  }
  try {
    if (req.method === 'GET' && url.pathname === '/health') {
      sendJson(res, 200, {
        ok: true,
        service: 'shoipq-print-bridge',
        platform: process.platform,
        printers: listWindowsPrinters(),
      });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/printers') {
      sendJson(res, 200, { ok: true, printers: listWindowsPrinters() });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/print') {
      const raw = await readBody(req);
      let body;
      try {
        body = JSON.parse(raw.toString('utf8'));
      } catch {
        throw new Error('Invalid JSON body.');
      }
      const result = await handlePrint(body);
      sendJson(res, 200, result);
      return;
    }
    sendJson(res, 404, { ok: false, error: 'Not found.' });
  } catch (err) {
    sendJson(res, 500, {
      ok: false,
      error: err instanceof Error ? err.message : 'Print bridge error.',
    });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`ShopiQ print bridge listening on http://${HOST}:${PORT}`);
  console.log('Keep this window open while using Direct Thermal Print.');
});
