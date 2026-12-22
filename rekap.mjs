#!/usr/bin/env node
// rekap.mjs — tarik data presensi dari Supabase ke folder lokal.
//
// Pemakaian:
//   node rekap.mjs            -> tarik data, tulis data/presensi.jsonl + data/rekap.csv
//   node rekap.mjs --watch    -> ulangi tiap 30 detik (Ctrl+C untuk berhenti)
//
// Butuh file .env.local berisi:
//   SUPABASE_URL=https://<project>.supabase.co
//   SUPABASE_SERVICE_KEY=<service_role key>
//
// service_role key bersifat RAHASIA (bisa baca & hapus semua data).
// Jangan pernah commit file .env.local atau membagikan key ini.

import { readFile, appendFile, writeFile, mkdir, access } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, 'data');
const JSONL_PATH = join(DATA_DIR, 'presensi.jsonl');
const CSV_PATH = join(DATA_DIR, 'rekap.csv');
const ENV_PATH = join(__dirname, '.env.local');

async function loadEnv() {
  if (!existsSync(ENV_PATH)) {
    throw new Error(
      `File .env.local tidak ditemukan di ${ENV_PATH}\n` +
        `Buat file itu berisi SUPABASE_URL dan SUPABASE_SERVICE_KEY.`
    );
  }
  const text = await readFile(ENV_PATH, 'utf8');
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    env[m[1]] = v;
  }
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) {
    throw new Error('.env.local harus berisi SUPABASE_URL dan SUPABASE_SERVICE_KEY.');
  }
  return env;
}

async function fetchAll(env) {
  const url = `${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/presensi?select=*&order=created_at.asc`;
  const res = await fetch(url, {
    headers: {
      apikey: env.SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Supabase ${res.status}: ${body.slice(0, 300)}`);
  }
  return res.json();
}

async function readExistingRows() {
  if (!existsSync(JSONL_PATH)) return new Map();
  const text = await readFile(JSONL_PATH, 'utf8');
  const map = new Map();
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      if (obj.id) map.set(obj.id, obj);
    } catch {
      /* baris rusak: abaikan */
    }
  }
  return map;
}

// Apakah baris di server berbeda dari salinan JSONL (mis. nama SK/SM diedit admin)?
function berubah(lama, baru) {
  return JSON.stringify(lama) !== JSON.stringify(baru);
}

// Hari sesi di rundown: sesi 1–3 di Hari 1 (21 Des), sesi 4–6 di Hari 2 (22 Des).
function hariSesi(rec) {
  const id = Number(rec.session_id);
  if (id >= 1 && id <= 3) return 1;
  if (id >= 4 && id <= 6) return 2;
  return null;
}

// Hari pengisian berdasarkan created_at (WITA).
function hariInput(iso) {
  try {
    const d = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Makassar', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date(iso));
    if (d === '2026-12-21') return 1;
    if (d === '2026-12-22') return 2;
    return null;
  } catch {
    return null;
  }
}

function csvCell(v) {
  const s = v == null ? '' : String(v);
  return `"${s.replace(/"/g, '""')}"`;
}

function formatWita(iso) {
  try {
    return new Date(iso).toLocaleString('id-ID', { timeZone: 'Asia/Makassar' }) + ' WITA';
  } catch {
    return iso;
  }
}

async function tarik() {
  const env = await loadEnv();
  await mkdir(DATA_DIR, { recursive: true });

  const rows = await fetchAll(env);
  const existing = await readExistingRows();

  // Baris baru -> append. Baris yang diedit admin (mis. nama SK/SM) -> append versi terbaru
  // (JSONL bersifat append-only; pembaca harus pakai baris terakhir per id).
  const fresh = rows.filter((r) => !existing.has(r.id));
  const edited = rows.filter((r) => existing.has(r.id) && berubah(existing.get(r.id), r));
  if (fresh.length || edited.length) {
    const lines = [...fresh, ...edited].map((r) => JSON.stringify(r)).join('\n') + '\n';
    await appendFile(JSONL_PATH, lines, 'utf8');
  }

  // Tulis CSV lengkap (semua data terbaru)
  const headers = [
    'Waktu Input', 'Hari Input', 'Sesi', 'Hari Sesi', 'Nama Materi', 'Nama SK/SM', 'Target Peserta',
    'Hadir Bersama', 'Hadir Mandiri', 'Telat', 'Izin', 'Sakit', 'Tanpa Keterangan', 'Keterangan', 'Signature Pengisi',
  ];
  const csvRows = rows.map((r) => {
    const hIn = hariInput(r.created_at);
    const hSesi = hariSesi(r);
    return [
      csvCell(formatWita(r.created_at)),
      csvCell(hIn ? `Hari ${hIn}` : ''),
      csvCell(r.session_code),
      csvCell(hSesi ? `Hari ${hSesi}` : ''),
      csvCell(r.session_title),
      csvCell(r.nama_lembaga),
      r.target, r.hadir_bersama || 0, r.hadir_mandiri || 0, r.telat, r.izin, r.sakit || 0, r.alpa,
      csvCell(r.keterangan || ''),
      csvCell(r.signature),
    ].join(',');
  });
  const csv = '\uFEFF' + [headers.join(','), ...csvRows].join('\n') + '\n';
  await writeFile(CSV_PATH, csv, 'utf8');

  // Ringkasan
  console.log(`\n[${new Date().toLocaleString('id-ID', { timeZone: 'Asia/Makassar' })} WITA]`);
  console.log(`Total laporan : ${rows.length}  (baru: ${fresh.length}, diperbarui: ${edited.length})`);
  console.log(`  -> ${JSONL_PATH}`);
  console.log(`  -> ${CSV_PATH}`);

  const bySession = {};
  for (const r of rows) {
    const hIn = hariInput(r.created_at);
    const k = `${r.session_code || `Sesi ${r.session_id}`} • input Hari ${hIn ?? '?'}`;
    bySession[k] = bySession[k] || { bersama: 0, mandiri: 0, telat: 0, izin: 0, sakit: 0, alpa: 0, laporan: 0 };
    bySession[k].bersama += r.hadir_bersama || 0;
    bySession[k].mandiri += r.hadir_mandiri || 0;
    bySession[k].telat += r.telat;
    bySession[k].izin += r.izin;
    bySession[k].sakit += r.sakit || 0;
    bySession[k].alpa += r.alpa;
    bySession[k].laporan += 1;
  }
  console.log('\nRekap per sesi:');
  for (const [k, v] of Object.entries(bySession)) {
    console.log(`  ${k}: ${v.laporan} laporan | hadir bersama ${v.bersama}, mandiri ${v.mandiri} | telat ${v.telat}, izin ${v.izin}, sakit ${v.sakit}, alpa ${v.alpa}`);
  }

  // Tandai duplikat (lembaga sama di sesi sama)
  const seen = new Map();
  const dup = [];
  for (const r of rows) {
    const key = `${r.session_id}::${String(r.nama_lembaga).trim().toLowerCase()}`;
    if (seen.has(key)) dup.push(r);
    else seen.set(key, r);
  }
  if (dup.length) {
    console.log(`\nPerhatian: ${dup.length} laporan ganda (SK/SM sama di sesi sama):`);
    for (const r of dup) {
      console.log(`  - ${r.nama_lembaga} (${r.session_code}) @ ${formatWita(r.created_at)}`);
    }
  }
}

async function main() {
  const watch = process.argv.includes('--watch');
  if (!watch) {
    await tarik();
    return;
  }
  console.log('Mode --watch: mengecek data tiap 30 detik. Ctrl+C untuk berhenti.');
  await tarik();
  setInterval(() => {
    tarik().catch((e) => console.error('Gagal menarik:', e.message));
  }, 30_000);
}

main().catch((e) => {
  console.error('ERROR:', e.message);
  process.exit(1);
});
