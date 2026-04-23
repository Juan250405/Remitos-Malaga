'use strict';

const express    = require('express');
const cors       = require('cors');
const { google } = require('googleapis');
const path       = require('path');
const fs         = require('fs');

const PORT     = 3000;
const SHEET_ID = '1ZZbcYNviSUX8rbyBEVlbBRbDZf9-VbMNiZmELWas1lQ';

// Colores
const COLOR_SEPARADOR = { red: 1,     green: 0.851, blue: 0.400 }; // #FFD966 dorado
const COLOR_AMARILLO  = { red: 1, green: 1, blue: 0.0 }; // amarillo planilla
const COLOR_BLANCO    = { red: 1,     green: 1,     blue: 1     }; // blanco puro

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname)));

// ── Autenticación ─────────────────────────────────────────
const credentials = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'credentials.json'), 'utf8')
);

const auth = new google.auth.GoogleAuth({
  credentials,
  scopes: ['https://www.googleapis.com/auth/spreadsheets'],
});

async function getSheets() {
  const client = await auth.getClient();
  return google.sheets({ version: 'v4', auth: client });
}

// ── Busca la hoja "Pedidos" ───────────────────────────────
async function findPedidosSheet(sheets) {
  const meta = await sheets.spreadsheets.get({ spreadsheetId: SHEET_ID });
  const sheet = meta.data.sheets.find(s =>
    s.properties.title.toLowerCase().includes('pedidos')
  );
  if (!sheet) {
    const names = meta.data.sheets.map(s => `"${s.properties.title}"`).join(', ');
    throw new Error(`No se encontró hoja "Pedidos". Hojas disponibles: ${names}`);
  }
  return {
    title:   sheet.properties.title,
    sheetId: sheet.properties.sheetId,
  };
}

// ── Última fila con datos y último cod ────────────────────
async function getLastRowInfo(sheets, sheetTitle) {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SHEET_ID,
    range:         `${sheetTitle}!A:A`,
  });
  const values = res.data.values || [];
  let lastRow = 0;
  let lastCod = 0;
  values.forEach((row, i) => {
    if (row[0] !== undefined && String(row[0]).trim() !== '') {
      lastRow = i + 1;
      const n = parseInt(row[0], 10);
      if (!isNaN(n)) lastCod = n;
    }
  });
  return { lastRow, lastCod };
}

// ── Request de color por columnas específicas ─────────────
function colorRequest(sheetId, startRow, endRow, startCol, endCol, color) {
  return {
    repeatCell: {
      range: {
        sheetId,
        startRowIndex:    startRow,
        endRowIndex:      endRow,
        startColumnIndex: startCol,
        endColumnIndex:   endCol,
      },
      cell: {
        userEnteredFormat: { backgroundColor: color },
      },
      fields: 'userEnteredFormat.backgroundColor',
    },
  };
}

// ── POST /api/registrar-remito ────────────────────────────
app.post('/api/registrar-remito', async (req, res) => {
  const { date, clientName, items } = req.body;

  if (!clientName || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ ok: false, error: 'Datos incompletos' });
  }

  try {
    const sheets = await getSheets();
    const { title: sheetTitle, sheetId } = await findPedidosSheet(sheets);
    const { lastRow, lastCod } = await getLastRowInfo(sheets, sheetTitle);

    const number    = lastCod + 1;
    const insertRow = lastRow + 1;

    // Formato DD/MM
    const d     = new Date(date);
    const fecha = `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}`;

    // Filas de productos
    const rows = items.map((item, i) => [
      i === 0 ? number     : '',   // A: cod
      i === 0 ? fecha      : '',   // B: fecha
      i === 0 ? clientName : '',   // C: cliente
      item.name,                    // D: producto
      item.price,                   // E: precio unit ← amarillo
      item.qty,                     // F: cantidad    ← amarillo
      parseFloat((item.price * item.qty).toFixed(2)), // G: total
    ]);

    // Fila separadora
    const allRows = [...rows, ['', '', '', '', '', '', '']];

    const range = `${sheetTitle}!A${insertRow}:G${insertRow + allRows.length - 1}`;
    await sheets.spreadsheets.values.update({
      spreadsheetId:    SHEET_ID,
      range,
      valueInputOption: 'USER_ENTERED',
      requestBody:      { values: allRows },
    });

    const firstIdx     = insertRow - 1;
    const lastIdx      = firstIdx + rows.length;
    const separadorIdx = lastIdx;

    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SHEET_ID,
      requestBody: {
        requests: [
          // A-D (cols 0-4) → blanco
          colorRequest(sheetId, firstIdx, lastIdx, 0, 4, COLOR_BLANCO),
          // E-F (cols 4-6) → amarillo
          colorRequest(sheetId, firstIdx, lastIdx, 4, 6, COLOR_AMARILLO),
          // G (col 6-7) → blanco
          colorRequest(sheetId, firstIdx, lastIdx, 6, 7, COLOR_BLANCO),
          // Fila separadora completa → dorado
          colorRequest(sheetId, separadorIdx, separadorIdx + 1, 0, 13, COLOR_SEPARADOR),
        ],
      },
    });

    console.log(`Remito #${number} → "${sheetTitle}" fila ${insertRow} — ${rows.length} producto(s).`);
    res.json({ ok: true, rows: rows.length, sheet: sheetTitle, startRow: insertRow });

  } catch (err) {
    console.error('Error Sheets API:', err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ── Inicia el servidor ────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n  Servidor Málaga activo → http://localhost:${PORT}\n`);
});
