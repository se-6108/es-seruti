import type { AnomalyGuide } from '../types/seruti';

export interface OfficialSerutiGuideSeed {
  anomalyCode: string;
  anomalyCategory: string;
  validationRule: string;
  explanation: string;
  repairInstruction: string;
}

/**
 * Built-in Official SERUTI 2026 Anomaly Dictionary (Q1–Q21)
 * Sourced directly from "Daftar Anomali SERUTI Triwulan IV 2026 — Validasi & Instruksi"
 * enriched with exact block/question references from VSERUTI26.INTI.
 */
export const OFFICIAL_SERUTI_GUIDES: OfficialSerutiGuideSeed[] = [
  {
    anomalyCode: 'Q1',
    anomalyCategory: 'Blok IV.2.A · Perumahan (R406)',
    validationRule: 'R406a, R406b, R406c, dan R406d wajib terisi salah satu',
    explanation:
      'Perkiraan sewa rumah kosong. Sesuai VSERUTI26.INTI Blok IV.2.A R406, setiap rumah tangga wajib memiliki isian pada salah satu rincian R406a (milik sendiri/bebas sewa), R406b (kontrak), R406c (sewa), atau R406d (dinas/lainnya) sesuai status R405.',
    repairInstruction:
      'Isikan perkiraan sewa rumah per bulan (sebulan terakhir pada kolom 3) sesuai status penguasaan bangunan tempat tinggal di R405.',
  },
  {
    anomalyCode: 'Q2',
    anomalyCategory: 'Blok IV.2.A · Perumahan (R406)',
    validationRule: 'R406a, R406b, R406c, dan R406d < 100.000',
    explanation:
      'Perkiraan sewa rumah terlalu rendah (di bawah Rp100.000/bulan pada salah satu rincian R406a–R406d).',
    repairInstruction:
      'Cek kembali perkiraan sewa rumah yang nilainya di bawah Rp100.000/bulan. Pastikan tidak salah satuan (kurang nol) dan sesuai harga pasar sewa setempat.',
  },
  {
    anomalyCode: 'Q3',
    anomalyCategory: 'Blok IV.2.A · Listrik (R408)',
    validationRule: 'R408 = 0',
    explanation:
      'Tidak ada pengeluaran listrik (R408: PLN, non-PLN, termasuk biaya bahan bakar generator sebulan terakhir bernilai 0).',
    repairInstruction:
      'Pengeluaran listrik per bulan harus ada. Periksa kembali tagihan/token listrik PLN, non-PLN, atau biaya BBM genset rumah tangga; jika memang tidak memakai listrik sama sekali, jelaskan kondisi lapangan di Blok Catatan.',
  },
  {
    anomalyCode: 'Q4',
    anomalyCategory: 'Blok IV.2.A · Bahan Bakar Memasak (R410–R411)',
    validationRule: 'R410 dan R411 = 0',
    explanation:
      'Tidak ada pengeluaran bahan bakar memasak baik pada R410 (Gas: LPG, gas kota, biogas) maupun R411 (Bahan bakar lainnya: minyak tanah, kayu bakar, arang, dsb).',
    repairInstruction:
      'Cek kembali apakah rumah tangga (ruta) sama sekali tidak menggunakan bahan bakar? Jika memakai kayu bakar hasil mencari sendiri/pemberian, tetap perhitungkan perkiraan nilainya; jika benar tidak memasak sama sekali, berikan catatan.',
  },
  {
    anomalyCode: 'Q5',
    anomalyCategory: 'Blok IV.2.A · Furnitur & Peralatan (R414)',
    validationRule: 'R414 = 0',
    explanation:
      'Pengeluaran furnitur, peralatan, dan barang pecah belah (R414: meja, mesin cuci, AC, sprei, gorden, piring, wajan, sapu, servis AC, dsb) bernilai 0.',
    repairInstruction:
      'Cek kembali utamanya pengeluaran rutin harian (obat nyamuk, korek, pembersih lantai, sapu, barang pecah belah, dsb) selama tiga bulan terakhir.',
  },
  {
    anomalyCode: 'Q6',
    anomalyCategory: 'Blok IV.2.A · Pembersih Rumah (R415)',
    validationRule: 'R415 = 0',
    explanation:
      'Pengeluaran bahan pembersih dan pemeliharaan rumah (R415: deterjen, sabun cuci, karbol, dsb) sebulan terakhir bernilai 0.',
    repairInstruction:
      'Pengeluaran produk pembersih (deterjen, sabun cuci, karbol, dsb) sebulan terakhir belum ada. Konfirmasi ulang ke responden dan lengkapi isian R415.',
  },
  {
    anomalyCode: 'Q7',
    anomalyCategory: 'Blok IV.2.A · Perawatan Diri (R438)',
    validationRule: 'R438 = 0',
    explanation:
      'Pengeluaran produk perawatan diri, kosmetik, dan kecantikan (R438: sabun mandi, pasta gigi/odol, sampo, parfum, dsb) sebulan terakhir bernilai 0.',
    repairInstruction:
      'Pengeluaran produk perawatan diri sebulan yang lalu belum terisi (sabun mandi, odol, sampo, parfum). Cek ulang wawancara dan lengkapi R438.',
  },
  {
    anomalyCode: 'Q8',
    anomalyCategory: 'Blok IV.2.A & Blok V · Rumah Bebas Sewa (R405=4)',
    validationRule: 'INTI R.405 = 4 dan R504.2K4 < (R406a.K3*3)',
    explanation:
      'Pengecekan konsistensi rumah bebas sewa (R405 = 4). Nilai Transfer Diterima dari Rumah Tangga Lain berupa Barang/Jasa (R504 no. 2 kolom 4) lebih kecil dari 3 kali perkiraan sewa sebulan (R406a kolom 3 × 3).',
    repairInstruction:
      'Cek kembali konsistensi dengan R504 (Transfer Berjalan Diterima dari Rumah Tangga Lain bentuk Barang/Jasa, R504.2 Kolom 4). Minimal isian di R504.2K4 harus sama atau lebih besar dari 3 × R406a sebulan.',
  },
  {
    anomalyCode: 'Q9',
    anomalyCategory: 'Blok IV.2.A & Blok V · Rumah Dinas (R405=5)',
    validationRule: 'INTI R.406 = 5 dan R501.K6 < (R406d.K3*3)',
    explanation:
      'Pengecekan konsistensi rumah dinas (R405 = 5 / perkiraan sewa di R406d). Upah/gaji dalam Bentuk Barang/Jasa (R501 kolom 6: rumah dinas, kendaraan dinas, dsb) lebih kecil dari 3 kali perkiraan sewa rumah dinas sebulan (R406d kolom 3 × 3).',
    repairInstruction:
      'Cek kembali konsistensi dengan Rincian 501 Kolom 6 (Upah/gaji dalam Bentuk Barang/Jasa) atau R504 bila berlaku. Minimal nilainya harus sama atau lebih besar dari 3 × perkiraan sewa rumah dinas di R406d.',
  },
  {
    anomalyCode: 'Q10',
    anomalyCategory: 'Blok V · Aset Bangunan Tempat Tinggal (R505)',
    validationRule: 'INTI R405=1 dan R.505.6K3 atau R505.7K3 < 5.000.000',
    explanation:
      'Nilai aset bangunan tempat tinggal diragukan. Status rumah milik sendiri (R405 = 1), tetapi Nilai Seluruh Aset Bangunan saat pendataan (R505.6 Kolom 3) atau Nilai Pembelian/Perolehan (R505.7 Kolom 3) kurang dari Rp5.000.000.',
    repairInstruction:
      'Cek isian nilai aset bangunan tempat tinggal pada R505.6K3 dan R505.7K3, berpotensi salah entri (terlalu rendah / kurang digit nol).',
  },
  {
    anomalyCode: 'Q11',
    anomalyCategory: 'Blok V · Aset Bangunan & Lahan Milik Sendiri (R505.6)',
    validationRule: 'R505.6. K3 dan K6 = 0 jika R405=1',
    explanation:
      'Aset bangunan tempat tinggal (R505.6 Kolom 3) dan lahan (R505.6 Kolom 6) rumah milik sendiri (R405 = 1) keduanya bernilai 0.',
    repairInstruction:
      'Tidak boleh 0 keduanya. Jika salah satu 0 boleh tetapi wajib dijelaskan di Blok Catatan. Jika milik sendiri (R405 = 1), aset bangunan (K3) dan lahan (K6) harus terisi.',
  },
  {
    anomalyCode: 'Q12',
    anomalyCategory: 'Blok V · Aset Tempat Tinggal (R505.6 & R505.7 K3)',
    validationRule: 'R505.7 K3 = 0 tapi R505.6 K3 > 0',
    explanation:
      'Aset tempat tinggal (Kolom 3): Nilai seluruh aset saat pendataan ada (R505.6 K3 > 0), tetapi Nilai Pembelian/Perolehan aset (R505.7 K3) kosong/0.',
    repairInstruction:
      'Nilai seluruh aset ada tetapi tidak ada nilai perolehan. Isikan perkiraan nilai pembelian/perolehan aset tempat tinggal pada saat dimiliki/dibeli/diterima di R505.7 Kolom 3.',
  },
  {
    anomalyCode: 'Q13',
    anomalyCategory: 'Blok V · Aset Bangunan Usaha (R505.6 & R505.7 K4)',
    validationRule: 'R505.7 K4 = 0 tapi R505.6 K4 > 0',
    explanation:
      'Aset bangunan bukan tempat tinggal untuk usaha (toko, warung, bengkel, dsb · Kolom 4): nilai total saat pendataan ada (R505.6 K4 > 0), tetapi nilai perolehan (R505.7 K4) tidak ada.',
    repairInstruction:
      'Nilai seluruh aset ada tetapi tidak ada nilai perolehan. Lengkapi R505.7 Kolom 4 dengan nilai perolehan saat bangunan usaha dimiliki/dibeli/diterima.',
  },
  {
    anomalyCode: 'Q14',
    anomalyCategory: 'Blok V · Aset Non-Bangunan Usaha (R505.6 & R505.7 K5)',
    validationRule: 'R505.7 K5 = 0 tapi R505.6 K5 > 0',
    explanation:
      'Aset non-bangunan untuk usaha rumah tangga (kendaraan usaha, mesin, peralatan, tanaman/hewan menghasilkan berulang · Kolom 5): nilai total ada (R505.6 K5 > 0), tetapi nilai perolehan (R505.7 K5) tidak ada.',
    repairInstruction:
      'Nilai seluruh aset ada tetapi tidak ada nilai perolehan. Lengkapi R505.7 Kolom 5 sesuai nilai perolehan aset non-bangunan usaha tersebut.',
  },
  {
    anomalyCode: 'Q15',
    anomalyCategory: 'Blok VI · Posisi Akhir Aset Keuangan (R601)',
    validationRule: 'R601 = 0',
    explanation:
      'Posisi akhir aset uang tunai (R601: uang tunai di dompet, brankas, e-money/e-wallet pada saat pencacahan) kosong/0.',
    repairInstruction:
      'Perkirakan nilai uang tunai yang dimiliki rumah tangga (termasuk di dompet, simpanan rumah, atau saldo e-money/e-wallet) pada saat pencacahan di R601.',
  },
  {
    anomalyCode: 'Q16',
    anomalyCategory: 'Blok III & Blok IV.2.B · Pendidikan (R306, R307, R456)',
    validationRule: 'Umur >4 & <25 dan Ijasah < 22 tapi r456=0',
    explanation:
      'Terdapat ART usia sekolah (Blok III Kolom 6 / r306 berumur 5–24 tahun dengan ijazah tertinggi Kolom 7 / r307 < 22 [belum S1/Profesi/S2/S3]), tetapi pengeluaran pendidikan tiga bulan terakhir (Blok IV.2.B R456 [457–462]) bernilai 0.',
    repairInstruction:
      'Cek kembali pengeluaran untuk biaya pendidikan (R456: pra sekolah R457, SD R458, SMP R459, SMA R460, Perguruan Tinggi R461, kursus/bimbel R462) baik Total maupun Out of Pocket. Jika memang tidak ada ART bersekolah atau gratis penuh tanpa biaya, tulis penjelasan di Blok Catatan.',
  },
  {
    anomalyCode: 'Q17',
    anomalyCategory: 'Blok IV.2.A · Transportasi (R417)',
    validationRule: 'r417 = 0',
    explanation:
      'Tidak ada pengeluaran biaya transportasi (R417 = jumlah R418 pembelian kendaraan, R419 BBM, R420 pemeliharaan, R421 tol/parkir, R422–R424 angkutan darat/air/udara, R425 ongkir).',
    repairInstruction:
      'Cek komposisi sampel, jangan sampai di satu Blok Sensus (BS) yang sama semua ruta r417 = 0. Periksa kembali BBM kendaraan, ongkos ojek/angkutan, atau ongkir belanja online.',
  },
  {
    anomalyCode: 'Q18',
    anomalyCategory: 'Blok IV.2.A · Komunikasi (R426)',
    validationRule: 'r426 = 0',
    explanation:
      'Tidak ada pengeluaran biaya komunikasi (R426 = jumlah R427 alat komunikasi, R428 pulsa/paket data/internet, R429 TV kabel/streaming).',
    repairInstruction:
      'Cek komposisi sampel, jangan sampai di satu Blok Sensus (BS) yang sama semua ruta r426 = 0. Pastikan pengeluaran pulsa, kuota internet, atau Wi-Fi sudah ditanyakan.',
  },
  {
    anomalyCode: 'Q19',
    anomalyCategory: 'Blok IV.2.A · Administrasi & Jasa Keuangan (R441)',
    validationRule: 'r441 = 0',
    explanation:
      'Tidak ada pengeluaran administrasi dan jasa lembaga keuangan (R441: biaya bulanan bank, biaya transfer antar bank, biaya admin top-up e-wallet, dsb).',
    repairInstruction:
      'Cek komposisi sampel! Jangan sampai di satu Kabupaten yang sama semua ruta r441 = 0.\nCatatan: Lebih dari 50% sampel kosong. Pastikan apakah petugas lupa mengisi atau lupa menanyakan biaya admin bank/transfer/top-up.',
  },
  {
    anomalyCode: 'Q20',
    anomalyCategory: 'Blok IV.2.A · Kendaraan & BBM (R418, R419, R420)',
    validationRule: 'R419 dan R420 = 0 tapi R418 > 0',
    explanation:
      'Ada pembelian kendaraan (R418 > 0: sepeda motor, mobil, sepeda, perahu motor, dsb), tetapi pengeluaran BBM kendaraan (R419) dan pemeliharaan/pelumas/suku cadang (R420) keduanya bernilai 0.',
    repairInstruction:
      'Cek kembali, ada pembelian kendaraan (R418 > 0) tetapi tidak ada pengeluaran untuk BBM (R419) dan biaya pemeliharaan (R420). Jika kendaraan yang dibeli berupa sepeda non-BBM atau baru dibeli tanpa biaya perawatan, berikan catatan jelas.',
  },
  {
    anomalyCode: 'Q21',
    anomalyCategory: 'Blok IV.3 · Persepsi Kondisi Ekonomi (R470a & R470b)',
    validationRule: 'INTI blok IV.3 R.470a berkode 5 tapi R.470b tidak ada yang berkode 1',
    explanation:
      'Pendapatan rumah tangga pada triwulan ini tidak dapat memenuhi konsumsi rumah tangga (R470a = 5), tetapi seluruh sumber pendanaan di R470b (i. sisa simpanan, ii. kredit/pinjaman, iii. menjual aset) tidak ada satu pun yang berkode 1 (Ya).',
    repairInstruction:
      'Jika pendapatan rumah tangga pada triwulan ini menurun/tidak memenuhi konsumsi (R470a = 5), minimal ada 1 isian pada R470b (i, ii, atau iii) untuk sumber pendanaan yang berkode 1 (Ya).',
  },
];

const RULE_PREFIX_REGEX = /^\[Rule:\s*([^\]]+)\]\s*/i;

export function encodeGuideExplanation(
  validationRule: string,
  explanation: string
): string {
  const cleanRule = validationRule.trim();
  const cleanExp = explanation.trim();
  if (!cleanRule) return cleanExp;
  const stripped = cleanExp.replace(RULE_PREFIX_REGEX, '').trim();
  return `[Rule: ${cleanRule}] ${stripped}`;
}

export function parseGuideExplanation(rawExplanation: string): {
  validationRule: string;
  explanation: string;
} {
  const raw = String(rawExplanation || '').trim();
  const match = raw.match(RULE_PREFIX_REGEX);
  if (!match) {
    return { validationRule: '', explanation: raw };
  }
  return {
    validationRule: match[1].trim(),
    explanation: raw.slice(match[0].length).trim(),
  };
}

/**
 * Merges Firestore guides (admin-edited/uploaded for the active quarter)
 * with the built-in official Q1–Q21 SERUTI 2026 baseline so guidance is NEVER empty.
 */
export function mergeWithOfficialSerutiGuides(
  quarterId: string,
  storedGuides: AnomalyGuide[]
): AnomalyGuide[] {
  const byCode = new Map<string, AnomalyGuide>();

  for (const seed of OFFICIAL_SERUTI_GUIDES) {
    const codeKey = seed.anomalyCode.toUpperCase();
    byCode.set(codeKey, {
      id: `builtin_${codeKey}`,
      quarterId: quarterId || 'builtin',
      anomalyCode: codeKey,
      anomalyCategory: seed.anomalyCategory,
      anomalyExplanation: encodeGuideExplanation(
        seed.validationRule,
        seed.explanation
      ),
      repairInstruction: seed.repairInstruction,
      priority: 'Sedang',
      createdAt: null,
      updatedAt: null,
    });
  }

  // Firestore entries override built-in seeds and include any custom codes (e.g., Q22+)
  for (const g of storedGuides) {
    const codeKey = (g.anomalyCode || '').trim().toUpperCase();
    if (!codeKey) continue;
    byCode.set(codeKey, g);
  }

  return Array.from(byCode.values()).sort((a, b) =>
    a.anomalyCode.localeCompare(b.anomalyCode, 'id', { numeric: true })
  );
}
