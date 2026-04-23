'use strict';

/* ═══════════════════════════════════════════════════════════
   MÁLAGA · Sistema de Remitos
   ═══════════════════════════════════════════════════════════ */

// ── Estado ────────────────────────────────────────────────
let catalog      = [];   // [{name, sku}]
let combos       = [];   // [{name, price}]
let clients      = [];   // [{name, address, day}]
let remitoItems  = [];   // [{type,name,sku,price,qty}]
let remitos      = [];
let remitoCounter = 0;

// Modal state
let modalMode    = '';   // 'products' | 'combos'
let pendingWb    = null; // workbook esperando confirmación

// Búsqueda (timers)
let prodTimer   = null;
let comboTimer  = null;
let clientTimer = null;

// Producto/combo seleccionado actualmente
let selProduct = null; // {name, sku}
let selCombo   = null; // {name, price}

// Edición inline de ítems
let editIdx = null;

// Edición de remito guardado
let editingRemito = null; // remito del historial que se está editando

// ── Init ──────────────────────────────────────────────────
function init() {
  remitos       = JSON.parse(localStorage.getItem('malaga_remitos')  || '[]');
  remitoCounter = parseInt(localStorage.getItem('malaga_counter')    || '0', 10);
  clients       = JSON.parse(localStorage.getItem('malaga_clients')  || '[]');

  // Restaurar catálogo y combos persistidos
  const savedCatalog = JSON.parse(localStorage.getItem('malaga_catalog') || '[]');
  const savedCombos  = JSON.parse(localStorage.getItem('malaga_combos')  || '[]');
  if (savedCatalog.length) {
    catalog = savedCatalog;
    document.getElementById('productsDot').className       = 'status-dot active';
    document.getElementById('productsStatus').textContent  = `${catalog.length} productos`;
  }
  if (savedCombos.length) {
    combos = savedCombos;
    document.getElementById('combosDot').className         = 'status-dot combo-active';
    document.getElementById('combosStatus').textContent    = `${combos.length} combos`;
  }

  renderRemitoTable();
  renderHistory();
  updateNextNum();
  bindEvents();
}

// ── Utilidades ────────────────────────────────────────────
function fmt(n) {
  return '$ ' + Number(n).toLocaleString('es-AR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtDate(iso) {
  return new Date(iso).toLocaleDateString('es-AR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
  });
}

function padNum(n) { return String(n).padStart(4, '0'); }

function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function showToast(msg, type = 'ok') {
  const t = document.createElement('div');
  t.className = 'toast' + (type === 'error' ? ' toast-error' : '');
  t.textContent = msg;
  document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.remove(), 280);
  }, 3000);
}

function highlight(text, query) {
  const i = text.toLowerCase().indexOf(query.toLowerCase());
  if (i === -1) return esc(text);
  return esc(text.slice(0, i))
    + '<mark>' + esc(text.slice(i, i + query.length)) + '</mark>'
    + esc(text.slice(i + query.length));
}

// ── Eventos ───────────────────────────────────────────────
function bindEvents() {
  // Imports
  document.getElementById('productsFile').addEventListener('change', function(e) {
    handleImportFile(e, 'products');
    this.value = '';
  });
  document.getElementById('combosFile').addEventListener('change', function(e) {
    handleImportFile(e, 'combos');
    this.value = '';
  });

  // Modal
  document.getElementById('closeModalBtn').addEventListener('click',   closeModal);
  document.getElementById('cancelModalBtn').addEventListener('click',  closeModal);
  document.getElementById('confirmModalBtn').addEventListener('click', confirmImport);
  document.getElementById('importModal').addEventListener('click', e => {
    if (e.target === e.currentTarget) closeModal();
  });
  document.getElementById('modalSheetSelect').addEventListener('change', onModalSheetChange);
  document.getElementById('modalNameCol').addEventListener('change',     updateModalPreview);
  document.getElementById('modalSkuCol').addEventListener('change',      updateModalPreview);
  document.getElementById('modalPriceCol').addEventListener('change',    updateModalPreview);

  // Cliente — autocompletado
  const cn = document.getElementById('clientName');
  cn.addEventListener('input', function() {
    clearTimeout(clientTimer);
    clientTimer = setTimeout(() => searchClients(this.value), 120);
  });
  cn.addEventListener('keydown', e => handleDropdownKeys(e, 'clientDropdown'));
  document.getElementById('clientDropdown').addEventListener('click', e => {
    const item = e.target.closest('.dropdown-item');
    if (item) pickClient({
      name:    item.dataset.name,
      address: item.dataset.address,
      day:     item.dataset.day,
    });
  });

  // Forma de pago
  document.getElementById('paymentMethod').addEventListener('change', function() {
    const aliasEl = document.getElementById('aliasDisplay');
    aliasEl.style.display = this.value === 'transferencia' ? '' : 'none';
  });

  // Producto — búsqueda
  const ps = document.getElementById('productSearch');
  ps.addEventListener('input', function() {
    clearTimeout(prodTimer);
    prodTimer = setTimeout(() => searchProducts(this.value), 140);
  });
  ps.addEventListener('keydown', e => handleDropdownKeys(e, 'productDropdown'));

  document.getElementById('productDropdown').addEventListener('click', e => {
    const item = e.target.closest('.dropdown-item');
    if (item) pickProduct(item.dataset.name, item.dataset.sku || '');
  });
  document.getElementById('clearProductBtn').addEventListener('click', clearProductSel);
  document.getElementById('addProductBtn').addEventListener('click',   addProduct);
  document.getElementById('productPrice').addEventListener('keydown', e => {
    if (e.key === 'Enter') document.getElementById('productQty').focus();
  });
  document.getElementById('productQty').addEventListener('keydown', e => {
    if (e.key === 'Enter') addProduct();
  });

  // Combo — búsqueda
  const cs = document.getElementById('comboSearch');
  cs.addEventListener('input', function() {
    clearTimeout(comboTimer);
    comboTimer = setTimeout(() => searchCombos(this.value), 140);
  });
  cs.addEventListener('keydown', e => handleDropdownKeys(e, 'comboDropdown'));

  document.getElementById('comboDropdown').addEventListener('click', e => {
    const item = e.target.closest('.dropdown-item');
    if (item) pickCombo(item.dataset.name, parseFloat(item.dataset.price));
  });
  document.getElementById('clearComboBtn').addEventListener('click', clearComboSel);
  document.getElementById('addComboBtn').addEventListener('click',   addCombo);
  document.getElementById('comboQty').addEventListener('keydown', e => {
    if (e.key === 'Enter') addCombo();
  });

  // Cerrar dropdowns al hacer click fuera
  document.addEventListener('click', e => {
    if (!e.target.closest('.search-container')) {
      closeDropdown('productDropdown');
      closeDropdown('comboDropdown');
      closeDropdown('clientDropdown');
    }
  });

  // Remito
  document.getElementById('clearRemitoBtn').addEventListener('click', clearRemito);
  document.getElementById('generatePdfBtn').addEventListener('click', generatePDF);

  // Tabla — editar / guardar / cancelar / quitar (delegación)
  document.getElementById('remitoBody').addEventListener('click', e => {
    const edit   = e.target.closest('.btn-edit');
    const save   = e.target.closest('.btn-save');
    const cancel = e.target.closest('.btn-cancel');
    const remove = e.target.closest('.btn-remove');
    if (edit)   { editIdx = parseInt(edit.dataset.idx, 10); renderRemitoTable(); return; }
    if (save)   { saveEdit(parseInt(save.dataset.idx, 10)); return; }
    if (cancel) { cancelEdit(); return; }
    if (remove) removeItem(parseInt(remove.dataset.idx, 10));
  });

  // Historial — reimprimir / editar (delegación)
  document.getElementById('historyList').addEventListener('click', e => {
    const reprint = e.target.closest('[data-reprint]');
    const edit    = e.target.closest('[data-edit-remito]');
    if (reprint) reprintRemito(reprint.dataset.reprint);
    if (edit)    loadRemitoForEdit(edit.dataset.editRemito);
  });
}

// ══════════════════════════════════════════════════════════
//  IMPORTACIÓN EXCEL (modal compartido)
// ══════════════════════════════════════════════════════════

function handleImportFile(e, mode) {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = evt => {
    try {
      pendingWb = XLSX.read(new Uint8Array(evt.target.result), { type: 'array' });
      openModal(mode);
    } catch (err) {
      showToast('Error al leer el archivo: ' + err.message, 'error');
    }
  };
  reader.readAsArrayBuffer(file);
}

function openModal(mode) {
  modalMode = mode;

  const isProducts = mode === 'products';
  document.getElementById('modalTitle').textContent =
    isProducts ? 'Importar Catálogo de Productos' : 'Importar Combos';
  document.getElementById('skuColRow').style.display   = isProducts ? '' : 'none';
  document.getElementById('priceColRow').style.display = isProducts ? 'none' : '';

  // Poblar hojas
  const sheetSel = document.getElementById('modalSheetSelect');
  sheetSel.innerHTML = '';
  pendingWb.SheetNames.forEach((name, i) => {
    const opt = new Option(name, i);
    if (/stock|cat[aá]logo|producto|activo|combo|precio/i.test(name)) opt.selected = true;
    sheetSel.appendChild(opt);
  });

  populateColumnSelectors();
  document.getElementById('importModal').style.display = 'flex';
}

function closeModal() {
  document.getElementById('importModal').style.display = 'none';
  pendingWb   = null;
  modalMode   = '';
}

function onModalSheetChange() { populateColumnSelectors(); }

function populateColumnSelectors() {
  const wb       = pendingWb;
  const sheetIdx = parseInt(document.getElementById('modalSheetSelect').value, 10) || 0;
  const rows     = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[sheetIdx]], {
    header: 1, defval: '',
  });

  // Detectar fila de encabezados
  let headerRow = 0;
  for (let i = 0; i < Math.min(12, rows.length); i++) {
    if (rows[i].filter(c => String(c).trim() !== '').length >= 3) { headerRow = i; break; }
  }
  const headers = rows[headerRow] || [];

  function fillSelect(selId, autoMatch) {
    const sel = document.getElementById(selId);
    sel.innerHTML = '<option value="">— ninguna —</option>';
    headers.forEach((h, i) => {
      const label = String(h).trim();
      if (!label) return;
      const opt = new Option(`Col ${i + 1}: ${label}`, JSON.stringify({ headerRow, colIndex: i }));
      if (autoMatch.test(label)) opt.selected = true;
      sel.appendChild(opt);
    });
  }

  fillSelect('modalNameCol',  /descri|product|nombre|artíc|articul|detalle|item|rubro|combo/i);
  fillSelect('modalSkuCol',   /sku|c[oó]d|ref|c[oó]digo|art[ií]culo|id\b/i);
  fillSelect('modalPriceCol', /precio|price|importe|valor|costo/i);

  updateModalPreview();
}

function getColConfig(selId) {
  const v = document.getElementById(selId).value;
  return v ? JSON.parse(v) : null;
}

function colValues(rows, cfg, limit = 5) {
  if (!cfg) return [];
  return rows.slice(cfg.headerRow + 1)
    .map(r => String(r[cfg.colIndex] || '').trim())
    .filter(v => v !== '')
    .slice(0, limit);
}

function updateModalPreview() {
  const wb       = pendingWb;
  if (!wb) return;
  const sheetIdx = parseInt(document.getElementById('modalSheetSelect').value, 10) || 0;
  const rows     = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[sheetIdx]], {
    header: 1, defval: '',
  });

  const nameCfg  = getColConfig('modalNameCol');
  const isProducts = modalMode === 'products';
  const auxCfg   = isProducts
    ? getColConfig('modalSkuCol')
    : getColConfig('modalPriceCol');

  const nameRows = nameCfg ? rows.slice(nameCfg.headerRow + 1) : [];
  const preview  = nameRows
    .map(r => {
      const name = String(r[nameCfg?.colIndex] || '').trim();
      const aux  = auxCfg ? String(r[auxCfg.colIndex] || '').trim() : '';
      return name ? { name, aux } : null;
    })
    .filter(Boolean)
    .slice(0, 6);

  const list = document.getElementById('modalPreview');
  if (!preview.length) {
    list.innerHTML = '<div class="preview-empty">Seleccioná la columna de nombre</div>';
    return;
  }

  list.innerHTML = preview.map(p => `
    <div class="preview-item">
      <span class="preview-item-name">${esc(p.name)}</span>
      ${p.aux ? `<span class="preview-item-detail">${esc(p.aux)}</span>` : ''}
    </div>`).join('');
}

function confirmImport() {
  const wb       = pendingWb;
  const sheetIdx = parseInt(document.getElementById('modalSheetSelect').value, 10) || 0;
  const sheetName = wb.SheetNames[sheetIdx];
  const rows     = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[sheetIdx]], {
    header: 1, defval: '',
  });

  const nameCfg = getColConfig('modalNameCol');
  if (!nameCfg) {
    showToast('Seleccioná la columna de nombre', 'error'); return;
  }

  const dataRows = rows.slice(nameCfg.headerRow + 1);

  if (modalMode === 'products') {
    const skuCfg = getColConfig('modalSkuCol');
    const raw = dataRows.map(r => ({
      name: String(r[nameCfg.colIndex] || '').trim(),
      sku:  skuCfg ? String(r[skuCfg.colIndex] || '').trim() : '',
    })).filter(p => p.name !== '');

    // Deduplicar por nombre
    const seen = new Set();
    catalog = raw.filter(p => {
      if (seen.has(p.name)) return false;
      seen.add(p.name); return true;
    }).sort((a, b) => a.name.localeCompare(b.name, 'es'));

    localStorage.setItem('malaga_catalog', JSON.stringify(catalog));
    document.getElementById('productsDot').className  = 'status-dot active';
    document.getElementById('productsStatus').textContent = `${catalog.length} productos · "${sheetName}"`;
    showToast(`Catálogo cargado: ${catalog.length} productos`);

  } else {
    const priceCfg = getColConfig('modalPriceCol');
    if (!priceCfg) {
      showToast('Seleccioná la columna de precio', 'error'); return;
    }

    const raw = dataRows.map(r => ({
      name:  String(r[nameCfg.colIndex]  || '').trim(),
      price: parseFloat(String(r[priceCfg.colIndex] || '0').replace(',', '.')),
    })).filter(c => c.name !== '' && !isNaN(c.price) && c.price > 0);

    const seen = new Set();
    combos = raw.filter(c => {
      if (seen.has(c.name)) return false;
      seen.add(c.name); return true;
    }).sort((a, b) => a.name.localeCompare(b.name, 'es'));

    localStorage.setItem('malaga_combos', JSON.stringify(combos));
    document.getElementById('combosDot').className  = 'status-dot combo-active';
    document.getElementById('combosStatus').textContent = `${combos.length} combos · "${sheetName}"`;
    showToast(`Combos cargados: ${combos.length}`);
  }

  closeModal();
}

// ══════════════════════════════════════════════════════════
//  BÚSQUEDA — PRODUCTOS
// ══════════════════════════════════════════════════════════

function searchProducts(query) {
  const q  = query.trim().toLowerCase();
  const dd = document.getElementById('productDropdown');

  if (!q) { closeDropdown('productDropdown'); return; }

  if (catalog.length === 0) {
    dd.innerHTML = '<div class="dropdown-empty">Importá el Excel de productos primero</div>';
    dd.style.display = 'block'; return;
  }

  const results = catalog.filter(p =>
    p.name.toLowerCase().includes(q) ||
    (p.sku && p.sku.toLowerCase().includes(q))
  ).slice(0, 10);

  if (results.length === 0) {
    dd.innerHTML = '<div class="dropdown-empty">Sin resultados</div>';
  } else {
    dd.innerHTML = results.map(p => `
      <div class="dropdown-item" data-name="${esc(p.name)}" data-sku="${esc(p.sku)}">
        <span class="dropdown-item-name">${highlight(p.name, q)}</span>
        ${p.sku ? `<span class="dropdown-item-sku">${esc(p.sku)}</span>` : ''}
      </div>`).join('');
  }
  dd.style.display = 'block';
}

function pickProduct(name, sku) {
  selProduct = { name, sku };
  document.getElementById('productSearch').value = '';
  closeDropdown('productDropdown');
  document.getElementById('productSelectedName').textContent = name;
  document.getElementById('productSelectedSku').textContent  = sku ? `SKU: ${sku}` : '';
  document.getElementById('productSelected').style.display   = 'flex';
  document.getElementById('productPrice').focus();
}

function clearProductSel() {
  selProduct = null;
  document.getElementById('productSelected').style.display = 'none';
  document.getElementById('productSearch').focus();
}

// ══════════════════════════════════════════════════════════
//  BÚSQUEDA — COMBOS
// ══════════════════════════════════════════════════════════

function searchCombos(query) {
  const q  = query.trim().toLowerCase();
  const dd = document.getElementById('comboDropdown');

  if (!q) { closeDropdown('comboDropdown'); return; }

  if (combos.length === 0) {
    dd.innerHTML = '<div class="dropdown-empty">Importá el Excel de combos primero</div>';
    dd.style.display = 'block'; return;
  }

  const results = combos.filter(c => c.name.toLowerCase().includes(q)).slice(0, 10);

  if (results.length === 0) {
    dd.innerHTML = '<div class="dropdown-empty">Sin resultados</div>';
  } else {
    dd.innerHTML = results.map(c => `
      <div class="dropdown-item" data-name="${esc(c.name)}" data-price="${c.price}">
        <span class="dropdown-item-name">${highlight(c.name, q)}</span>
        <span class="dropdown-item-price">${fmt(c.price)}</span>
      </div>`).join('');
  }
  dd.style.display = 'block';
}

function pickCombo(name, price) {
  selCombo = { name, price };
  document.getElementById('comboSearch').value = '';
  closeDropdown('comboDropdown');
  document.getElementById('comboSelectedName').textContent  = name;
  document.getElementById('comboSelectedPrice').textContent = fmt(price);
  document.getElementById('comboSelected').style.display    = 'flex';
  document.getElementById('comboPriceDisplay').textContent  = fmt(price);
  document.getElementById('comboQty').focus();
}

function clearComboSel() {
  selCombo = null;
  document.getElementById('comboSelected').style.display   = 'none';
  document.getElementById('comboPriceDisplay').textContent = '—';
  document.getElementById('comboSearch').focus();
}

// ── Keyboard navigation en dropdowns ─────────────────────
function handleDropdownKeys(e, dropdownId) {
  const dd    = document.getElementById(dropdownId);
  const items = dd.querySelectorAll('.dropdown-item');
  const cur   = dd.querySelector('.dropdown-item.kb-active');

  if (e.key === 'ArrowDown') {
    e.preventDefault();
    if (!cur) items[0]?.classList.add('kb-active');
    else { cur.classList.remove('kb-active'); (cur.nextElementSibling || items[0]).classList.add('kb-active'); }
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    if (!cur) items[items.length - 1]?.classList.add('kb-active');
    else { cur.classList.remove('kb-active'); (cur.previousElementSibling || items[items.length - 1]).classList.add('kb-active'); }
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (cur) {
      if (dropdownId === 'productDropdown') pickProduct(cur.dataset.name, cur.dataset.sku || '');
      else if (dropdownId === 'clientDropdown') pickClient({ name: cur.dataset.name, address: cur.dataset.address, day: cur.dataset.day });
      else pickCombo(cur.dataset.name, parseFloat(cur.dataset.price));
    }
  } else if (e.key === 'Escape') {
    closeDropdown(dropdownId);
  }
}

function closeDropdown(id) {
  const dd = document.getElementById(id);
  dd.style.display = 'none';
  dd.innerHTML = '';
}

// ══════════════════════════════════════════════════════════
//  HISTORIAL DE CLIENTES
// ══════════════════════════════════════════════════════════

function searchClients(query) {
  const q  = query.trim().toLowerCase();
  const dd = document.getElementById('clientDropdown');

  if (!q || clients.length === 0) { closeDropdown('clientDropdown'); return; }

  const results = clients.filter(c => c.name.toLowerCase().includes(q)).slice(0, 8);
  if (results.length === 0) { closeDropdown('clientDropdown'); return; }

  dd.innerHTML = results.map(c => `
    <div class="dropdown-item"
      data-name="${esc(c.name)}"
      data-address="${esc(c.address || '')}"
      data-day="${esc(c.day || '')}">
      <span class="dropdown-item-name">${highlight(c.name, q)}</span>
      ${c.address ? `<span class="dropdown-item-sku">${esc(c.address)}</span>` : ''}
    </div>`).join('');
  dd.style.display = 'block';
}

function pickClient({ name, address, day }) {
  document.getElementById('clientName').value    = name;
  document.getElementById('clientAddress').value = address;
  document.getElementById('deliveryDay').value   = day;
  closeDropdown('clientDropdown');
}

function saveClient(name, address, day) {
  if (!name) return;
  // Actualizar si ya existe, sino agregar
  const idx = clients.findIndex(c => c.name.toLowerCase() === name.toLowerCase());
  const entry = { name, address: address || '', day: day || '' };
  if (idx !== -1) clients[idx] = entry;
  else            clients.unshift(entry);
  // Mantener máximo 60 clientes
  if (clients.length > 60) clients.length = 60;
  localStorage.setItem('malaga_clients', JSON.stringify(clients));
}

// ══════════════════════════════════════════════════════════
//  GESTIÓN DEL REMITO
// ══════════════════════════════════════════════════════════

function addProduct() {
  const name  = selProduct?.name || document.getElementById('productSearch').value.trim();
  const sku   = selProduct?.sku  || '';
  const price = parseFloat(document.getElementById('productPrice').value);
  const qty   = parseInt(document.getElementById('productQty').value, 10);

  if (!name)              { showToast('Seleccioná o ingresá un producto',  'error'); return; }
  if (isNaN(price) || price <= 0) { showToast('Ingresá un precio válido', 'error'); return; }
  if (isNaN(qty)   || qty < 1)   { showToast('Cantidad inválida',         'error'); return; }

  remitoItems.push({ type: 'product', name, sku, price, qty });
  renderRemitoTable();
  clearProductSel();
  document.getElementById('productSearch').value = '';
  document.getElementById('productPrice').value  = '';
  document.getElementById('productQty').value    = '1';
  document.getElementById('productSearch').focus();
}

function addCombo() {
  if (!selCombo) { showToast('Seleccioná un combo', 'error'); return; }

  const qty = parseInt(document.getElementById('comboQty').value, 10);
  if (isNaN(qty) || qty < 1) { showToast('Cantidad inválida', 'error'); return; }

  remitoItems.push({ type: 'combo', name: selCombo.name, sku: '', price: selCombo.price, qty });
  renderRemitoTable();
  clearComboSel();
  document.getElementById('comboSearch').value = '';
  document.getElementById('comboQty').value    = '1';
  document.getElementById('comboSearch').focus();
}

function removeItem(idx) {
  if (editIdx === idx) editIdx = null;
  remitoItems.splice(idx, 1);
  renderRemitoTable();
}

function saveEdit(idx) {
  const item       = remitoItems[idx];
  const priceInput = document.getElementById('editPrice');
  const qtyInput   = document.getElementById('editQty');

  const newPrice = priceInput ? parseFloat(priceInput.value) : item.price;
  const newQty   = parseInt(qtyInput.value, 10);

  if (isNaN(newPrice) || newPrice <= 0) { showToast('Precio inválido', 'error'); return; }
  if (isNaN(newQty)   || newQty < 1)   { showToast('Cantidad inválida', 'error'); return; }

  remitoItems[idx].price = newPrice;
  remitoItems[idx].qty   = newQty;
  editIdx = null;
  renderRemitoTable();
}

function cancelEdit() {
  editIdx = null;
  renderRemitoTable();
}

function clearRemito() {
  if (remitoItems.length > 0 && !confirm('¿Limpiar el remito actual?')) return;
  remitoItems    = [];
  editingRemito  = null;
  editIdx        = null;
  ['clientName', 'clientAddress', 'deliveryDay'].forEach(id => {
    document.getElementById(id).value = '';
  });
  renderRemitoTable();
  updateNextNum();
}

function renderRemitoTable() {
  const tbody = document.getElementById('remitoBody');

  if (remitoItems.length === 0) {
    tbody.innerHTML = `
      <tr><td colspan="6">
        <div class="empty-state">Agregá productos o combos para comenzar el remito</div>
      </td></tr>`;
    document.getElementById('totalAmount').textContent = '$ 0,00';
    return;
  }

  let total = 0;
  tbody.innerHTML = remitoItems.map((item, i) => {
    const sub     = item.price * item.qty;
    total        += sub;
    const isCombo = item.type === 'combo';
    const badge   = isCombo
      ? '<span class="badge badge-combo">COMBO</span>'
      : '<span class="badge badge-prod">PROD</span>';
    const skuLine = (!isCombo && item.sku)
      ? `<span class="td-sku">${esc(item.sku)}</span>` : '';

    if (i === editIdx) {
      // ── Fila en modo edición ──
      const priceCell = isCombo
        ? `<span class="edit-fixed">${fmt(item.price)}</span><span class="edit-fixed-note">fijo</span>`
        : `<input class="input-inline" type="number" id="editPrice"
             value="${item.price}" min="0.01" step="0.01">`;
      return `
        <tr class="row-editing">
          <td class="td-type">${badge}</td>
          <td class="td-desc">${esc(item.name)}${skuLine}</td>
          <td class="td-price">${priceCell}</td>
          <td class="td-qty">
            <input class="input-inline input-inline-sm" type="number" id="editQty"
              value="${item.qty}" min="1" step="1">
          </td>
          <td class="td-sub">—</td>
          <td class="td-action-edit">
            <button class="btn-save"   data-idx="${i}" title="Guardar">&#x2713;</button>
            <button class="btn-cancel" title="Cancelar">&#x2715;</button>
          </td>
        </tr>`;
    }

    // ── Fila normal ──
    return `
      <tr>
        <td class="td-type">${badge}</td>
        <td class="td-desc">${esc(item.name)}${skuLine}</td>
        <td class="td-price">${fmt(item.price)}</td>
        <td class="td-qty">${item.qty}</td>
        <td class="td-sub">${fmt(sub)}</td>
        <td class="td-action-edit">
          <button class="btn-edit"   data-idx="${i}" title="Editar">&#x270E;</button>
          <button class="btn-remove" data-idx="${i}" title="Quitar">&#x2715;</button>
        </td>
      </tr>`;
  }).join('');

  document.getElementById('totalAmount').textContent = fmt(total);
}

function updateNextNum() {
  const el = document.getElementById('nextRemitoNum');
  if (editingRemito) {
    el.textContent  = `✎  Editando remito #${editingRemito.number}`;
    el.className    = 'remito-next remito-next--editing';
  } else {
    el.textContent  = 'Próximo: #' + padNum(remitoCounter + 1);
    el.className    = 'remito-next';
  }

  const btn = document.getElementById('generatePdfBtn');
  btn.textContent = editingRemito ? '✎  Guardar cambios' : '💬 Enviar por WhatsApp';
}

// ══════════════════════════════════════════════════════════
//  REGISTRO EN GOOGLE SHEETS
// ══════════════════════════════════════════════════════════

async function registrarEnSheets(remito) {
  try {
    const res = await fetch('http://localhost:3000/api/registrar-remito', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(remito),
    });
    const data = await res.json();
    if (data.ok) {
      showToast(`Sheets: ${data.rows} fila${data.rows !== 1 ? 's' : ''} registrada${data.rows !== 1 ? 's' : ''}`);
    } else {
      showToast('Sheets: ' + data.error, 'error');
    }
  } catch (_) {
    showToast('Sheets: servidor local no disponible', 'error');
  }
}

// ══════════════════════════════════════════════════════════
//  ENVÍO POR WHATSAPP
// ══════════════════════════════════════════════════════════

function buildWhatsappText({ number, date, clientName, clientAddress, deliveryDay, items, total, payment }) {
  const fechaStr = date.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const lines = [];

  lines.push(`*REMITO N° ${number} — MÁLAGA*`);
  lines.push(`📅 ${fechaStr}`);
  lines.push('');
  lines.push(`👤 *Cliente:* ${clientName}`);
  if (clientAddress) lines.push(`📍 *Dirección:* ${clientAddress}`);
  if (deliveryDay)   lines.push(`🚚 *Día de entrega:* ${deliveryDay}`);
  lines.push('');
  lines.push('*Detalle del pedido:*');

  items.forEach(item => {
    const sub = item.price * item.qty;
    lines.push(`• ${item.name}  x${item.qty} — ${fmt(sub)}`);
  });

  lines.push('');
  lines.push(`💰 *TOTAL: ${fmt(total)}*`);
  lines.push('');

  if (payment === 'transferencia') {
    lines.push('💳 Transferencia · Alias: *Malaga.distri*');
  } else if (payment === 'efectivo') {
    lines.push('💵 Pago en efectivo');
  } else if (payment === 'cheque') {
    lines.push('🏦 Cheque diferido');
  }

  return lines.join('\n');
}

async function generatePDF() {
  const clientName    = document.getElementById('clientName').value.trim();
  const clientAddress = document.getElementById('clientAddress').value.trim();
  const deliveryDay   = document.getElementById('deliveryDay').value.trim();

  if (!clientName)         { showToast('Ingresá el nombre del cliente', 'error'); return; }
  if (!remitoItems.length) { showToast('Agregá al menos un ítem',       'error'); return; }

  let number;
  if (editingRemito) {
    number = editingRemito.number;
  } else {
    remitoCounter++;
    localStorage.setItem('malaga_counter', remitoCounter);
    number = padNum(remitoCounter);
  }

  const now     = new Date();
  const items   = [...remitoItems];
  const total   = items.reduce((s, i) => s + i.price * i.qty, 0);
  const payment = document.getElementById('paymentMethod').value;

  saveClient(clientName, clientAddress, deliveryDay);

  const remitoData = { number, date: now.toISOString(), clientName, clientAddress, deliveryDay, items, total, payment };
  if (editingRemito) {
    const idx = remitos.findIndex(x => x.number === number);
    if (idx !== -1) remitos[idx] = remitoData;
    else            remitos.unshift(remitoData);
    showToast(`Remito #${number} actualizado`);
  } else {
    remitos.unshift(remitoData);
    showToast(`Remito #${number} generado`);
  }
  localStorage.setItem('malaga_remitos', JSON.stringify(remitos));

  registrarEnSheets({ number, date: now.toISOString(), clientName, clientAddress, deliveryDay, items });

  editingRemito = null;
  editIdx       = null;
  renderHistory();
  updateNextNum();

  const msg = buildWhatsappText({ number, date: now, clientName, clientAddress, deliveryDay, items, total, payment });
  window.open('https://wa.me/?text=' + encodeURIComponent(msg), '_blank');

  remitoItems = [];
  ['clientName', 'clientAddress', 'deliveryDay'].forEach(id => {
    document.getElementById(id).value = '';
  });
  renderRemitoTable();
}

function buildPDF(doc, { number, date, clientName, clientAddress, deliveryDay, items, logoData, payment = 'transferencia' }) {
  const W  = 210;
  const ML = 14;
  const MR = 14;
  const CW = W - ML - MR;

  // Paleta bordo vino / blanco
  const DARK       = [78, 14, 25];        // vino oscuro (fondo header/total)
  const DARK2      = [95, 20, 34];        // vino medio
  const WINE_ACC   = [107, 20, 36];       // vino acento (líneas, barras)
  const WINE_LIGHT = [142, 37, 56];       // vino claro (hover)
  const WHITE      = [255, 255, 255];
  const CREAM      = [253, 250, 247];     // fondo bloque cliente
  const LIGHT      = [247, 244, 241];     // filas alternas
  const BORDER_PG  = [220, 212, 206];     // borde secciones sobre fondo claro
  const TEXT       = [22, 18, 14];
  const MUTED      = [118, 108, 100];
  const HDR_SUB    = [210, 185, 190];     // subtítulos sobre fondo vino oscuro

  const total = items.reduce((s, i) => s + i.price * i.qty, 0);

  // ── ENCABEZADO ────────────────────────────────────────
  const HEADER_H = 50;

  doc.setFillColor(...DARK);
  doc.rect(0, 0, W, HEADER_H, 'F');

  // Línea vino claro inferior
  doc.setFillColor(...WINE_LIGHT);
  doc.rect(0, HEADER_H - 2.5, W, 2.5, 'F');

  // Logo
  let nameX = ML;
  if (logoData) {
    try {
      const props = doc.getImageProperties(logoData);
      const lh    = 32;
      const lw    = Math.min((props.width / props.height) * lh, 52);
      const ly    = (HEADER_H - 2.5 - lh) / 2;
      doc.addImage(logoData, 'PNG', ML, ly, lw, lh, '', 'FAST');
      nameX = ML + lw + 9;
    } catch (_) {}
  }

  // Nombre empresa
  const midH = (HEADER_H - 2.5) / 2;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(23);
  doc.setTextColor(...WHITE);
  doc.text('MÁLAGA', nameX, midH - 1.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...HDR_SUB);
  doc.text('Distribuidora de Bebidas', nameX, midH + 7);

  // Número de remito (derecha)
  const RX = W - MR;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...HDR_SUB);
  doc.text('REMITO', RX, 13, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(...WHITE);
  doc.text(`N° ${number}`, RX, 26, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...HDR_SUB);
  doc.text(
    date.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }),
    RX, 35, { align: 'right' }
  );

  // ── DATOS DEL CLIENTE ──────────────────────────────────
  const CY = HEADER_H + 7;
  const CH = 30;

  doc.setFillColor(...CREAM);
  doc.setDrawColor(...BORDER_PG);
  doc.setLineWidth(0.25);
  doc.roundedRect(ML, CY, CW, CH, 2, 2, 'FD');

  // Barra izquierda vino
  doc.setFillColor(...WINE_ACC);
  doc.rect(ML, CY, 3, CH, 'F');

  // Encabezado sección
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(...WINE_ACC);
  doc.text('DATOS DEL DESTINATARIO', ML + 7, CY + 7.5);

  doc.setDrawColor(...BORDER_PG);
  doc.setLineWidth(0.3);
  doc.line(ML + 7, CY + 9.5, ML + CW - 4, CY + 9.5);

  // Helper: imprime label + valor en línea
  function pdfField(label, value, x, y, maxW) {
    if (!value) return;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...TEXT);
    doc.text(label + ':', x, y);
    const lw = doc.getTextWidth(label + ':') + 2.5;
    doc.setFont('helvetica', 'normal');
    const lines = doc.splitTextToSize(value, maxW - lw);
    doc.text(lines[0], x + lw, y);
  }

  const halfCW = CW / 2 - 8;
  pdfField('Cliente',   clientName,    ML + 7, CY + 17, halfCW);
  pdfField('Dirección', clientAddress, ML + 7, CY + 25, halfCW);
  if (deliveryDay) {
    pdfField('Día de entrega', deliveryDay, ML + CW / 2 + 6, CY + 17, halfCW);
  }

  // ── TABLA DE PRODUCTOS ─────────────────────────────────
  const TABLE_Y = CY + CH + 6;

  // Separar productos y combos
  const prodItems  = items.filter(i => i.type === 'product');
  const comboItems = items.filter(i => i.type === 'combo');

  // Construir body: primero productos, luego combos (con separador visual en nombre)
  const tableBody = items.map(it => {
    const isCombo = it.type === 'combo';
    const nameStr = isCombo ? `${it.name}` : it.name;
    const skuStr  = (!isCombo && it.sku) ? `\nSKU: ${it.sku}` : '';
    return [nameStr + skuStr, fmt(it.price), String(it.qty), fmt(it.price * it.qty)];
  });

  doc.autoTable({
    startY: TABLE_Y,
    head: [['Descripción', 'Precio unit.', 'Cant.', 'Subtotal']],
    body: tableBody,
    styles: {
      font:        'helvetica',
      fontSize:    9.5,
      cellPadding: { top: 4.5, bottom: 4.5, left: 5, right: 5 },
      textColor:   TEXT,
      lineColor:   [220, 215, 205],
      lineWidth:   0.2,
      overflow:    'linebreak',
    },
    headStyles: {
      fillColor:   DARK,
      textColor:   WHITE,
      fontSize:    8,
      fontStyle:   'bold',
      halign:      'left',
      cellPadding: { top: 5, bottom: 5, left: 5, right: 5 },
    },
    alternateRowStyles: { fillColor: LIGHT },
    columnStyles: {
      0: { cellWidth: 'auto' },
      1: { halign: 'right', cellWidth: 34 },
      2: { halign: 'center', cellWidth: 20 },
      3: { halign: 'right', cellWidth: 34, fontStyle: 'bold' },
    },
    margin:         { left: ML, right: MR },
    tableLineWidth: 0.2,
    showHead:       'firstPage',
    didParseCell(data) {
      if (data.section === 'body' && data.column.index === 3) {
        data.cell.styles.textColor = WINE_ACC;
      }
      // Combos en itálica (fila correspondiente)
      if (data.section === 'body' && items[data.row.index]?.type === 'combo') {
        data.cell.styles.fontStyle = 'italic';
        if (data.column.index === 0) {
          data.cell.styles.textColor = DARK2;
        }
      }
    },
  });

  // ── RESUMEN (si hay ambos tipos) ──────────────────────
  const TY = doc.lastAutoTable.finalY;
  let nextY = TY;

  if (prodItems.length > 0 && comboItems.length > 0) {
    const prodTotal  = prodItems.reduce((s, i) => s + i.price * i.qty, 0);
    const comboTotal = comboItems.reduce((s, i) => s + i.price * i.qty, 0);

    if (nextY + 18 < 265) {
      doc.setFillColor(...DARK2);
      doc.rect(ML, nextY, CW, 18, 'F');

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...HDR_SUB);
      doc.text('Productos:', ML + 5, nextY + 7);
      doc.text(fmt(prodTotal),  ML + 5 + doc.getTextWidth('Productos:') + 2, nextY + 7);

      doc.text('Combos:', ML + CW / 2, nextY + 7);
      doc.text(fmt(comboTotal), ML + CW / 2 + doc.getTextWidth('Combos:') + 2, nextY + 7);

      doc.setDrawColor(...WINE_LIGHT);
      doc.setLineWidth(0.3);
      doc.line(ML + 5, nextY + 10, ML + CW - 5, nextY + 10);
      nextY += 18;
    }
  }

  // ── TOTAL ──────────────────────────────────────────────
  doc.setFillColor(...DARK);
  doc.rect(ML, nextY, CW, 14, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...HDR_SUB);
  doc.text('TOTAL GENERAL:', ML + 5, nextY + 9.5);

  doc.setFontSize(13);
  doc.setTextColor(...WHITE);
  doc.text(fmt(total), W - MR, nextY + 9.5, { align: 'right' });

  // Línea vino claro bajo el total
  doc.setFillColor(...WINE_LIGHT);
  doc.rect(ML, nextY + 13, CW, 1.5, 'F');
  nextY += 14 + 1.5;

  // ── DATOS DE PAGO ──────────────────────────────────────
  const ALIAS_Y = nextY + 8;
  if (ALIAS_Y + 16 < 268) {
    doc.setFillColor(...CREAM);
    doc.setDrawColor(...BORDER_PG);
    doc.setLineWidth(0.25);
    doc.roundedRect(ML, ALIAS_Y, CW, 16, 2, 2, 'FD');

    doc.setFillColor(...WINE_ACC);
    doc.rect(ML, ALIAS_Y, 3, 16, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(...WINE_ACC);
    doc.text('FORMA DE PAGO', ML + 7, ALIAS_Y + 6);

    doc.setDrawColor(...BORDER_PG);
    doc.setLineWidth(0.2);
    doc.line(ML + 7, ALIAS_Y + 7.5, ML + CW - 4, ALIAS_Y + 7.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...TEXT);

    if (payment === 'transferencia') {
      doc.text('Transferencia · Alias:', ML + 7, ALIAS_Y + 13);
      const aliasLabelW = doc.getTextWidth('Transferencia · Alias:') + 3;
      doc.setTextColor(...WINE_ACC);
      doc.setFontSize(9.5);
      doc.text('Malaga.distri', ML + 7 + aliasLabelW, ALIAS_Y + 13);
    } else if (payment === 'efectivo') {
      doc.text('Efectivo', ML + 7, ALIAS_Y + 13);
    } else if (payment === 'cheque') {
      doc.text('Cheque diferido', ML + 7, ALIAS_Y + 13);
    }

    nextY = ALIAS_Y + 16;
  }

  // ── FIRMA ──────────────────────────────────────────────
  const SY = nextY + 10;
  if (SY + 22 < 275) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text('Recibí conforme:', ML, SY);

    const lw = CW / 2 - 12;
    doc.setDrawColor(...BORDER_PG);
    doc.setLineWidth(0.4);
    doc.line(ML,          SY + 18, ML + lw,      SY + 18);
    doc.line(W - MR - lw, SY + 18, W - MR,       SY + 18);

    doc.setFontSize(7.5);
    doc.text('Firma',       ML + lw / 2,         SY + 23, { align: 'center' });
    doc.text('Aclaración',  W - MR - lw / 2,     SY + 23, { align: 'center' });
  }

  // ── PIE EN TODAS LAS PÁGINAS ───────────────────────────
  const PH = 297;
  const totalPages = doc.internal.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFillColor(...DARK);
    doc.rect(0, PH - 11, W, 11, 'F');
    doc.setFillColor(...WINE_LIGHT);
    doc.rect(0, PH - 12.5, W, 1.5, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...HDR_SUB);
    doc.text('MÁLAGA · Distribuidora de Bebidas', ML, PH - 4.5);
    doc.text(`Remito N° ${number}  ·  Pág. ${p} / ${totalPages}`, W - MR, PH - 4.5, { align: 'right' });
  }
}

// Carga logo como base64
function loadLogo() {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        c.getContext('2d').drawImage(img, 0, 0);
        resolve(c.toDataURL('image/png'));
      } catch (_) { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = 'LOGO%20.jpeg?' + Date.now();
  });
}

// ══════════════════════════════════════════════════════════
//  HISTORIAL
// ══════════════════════════════════════════════════════════

function renderHistory() {
  const list  = document.getElementById('historyList');
  const count = document.getElementById('historyCount');
  count.textContent = `${remitos.length} remito${remitos.length !== 1 ? 's' : ''}`;

  if (!remitos.length) {
    list.innerHTML = '<div class="empty-state">Los remitos generados aparecerán aquí</div>';
    return;
  }

  list.innerHTML = remitos.map(r => {
    const prods  = r.items.filter(i => i.type === 'product').length;
    const combosN = r.items.filter(i => i.type === 'combo').length;
    const meta   = [
      prods   ? `${prods} prod.`  : '',
      combosN ? `${combosN} combo${combosN !== 1 ? 's' : ''}` : '',
      fmtDate(r.date),
      r.deliveryDay || '',
    ].filter(Boolean).join(' · ');

    const isEditing = editingRemito?.number === r.number;

    return `
      <div class="history-item ${isEditing ? 'history-item--editing' : ''}">
        <div class="history-left">
          <span class="history-num">#${r.number}</span>
          <div class="history-details">
            <span class="history-client">${esc(r.clientName)}</span>
            <span class="history-meta">${meta}</span>
          </div>
        </div>
        <div class="history-right">
          <span class="history-total">${fmt(r.total)}</span>
          <button class="btn btn-ghost btn-sm" data-edit-remito="${r.number}"
            title="Cargar para editar">&#x270E; Editar</button>
          <button class="btn btn-ghost btn-sm" data-reprint="${r.number}"
            title="Descargar PDF">&#8595; PDF</button>
        </div>
      </div>`;
  }).join('');
}

function loadRemitoForEdit(number) {
  const r = remitos.find(x => x.number === number);
  if (!r) return;

  if (remitoItems.length > 0 && !confirm(`¿Reemplazar el remito en curso para editar el #${number}?`)) return;

  document.getElementById('clientName').value    = r.clientName    || '';
  document.getElementById('clientAddress').value = r.clientAddress || '';
  document.getElementById('deliveryDay').value   = r.deliveryDay   || '';

  remitoItems   = r.items.map(i => ({ ...i }));
  editingRemito = r;
  editIdx       = null;

  renderRemitoTable();
  renderHistory();
  updateNextNum();

  document.querySelector('.remito-panel').scrollIntoView({ behavior: 'smooth' });
  showToast(`Editando remito #${number}`);
}

async function reprintRemito(number) {
  const r = remitos.find(x => x.number === number);
  if (!r) return;

  const logoData = await loadLogo();
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  buildPDF(doc, {
    number:        r.number,
    date:          new Date(r.date),
    clientName:    r.clientName,
    clientAddress: r.clientAddress,
    deliveryDay:   r.deliveryDay,
    items:         r.items,
    payment:       r.payment || 'transferencia',
    logoData,
  });

  doc.save(`Remito_${r.number}_${r.clientName.replace(/\s+/g, '_')}.pdf`);
}

// ── Arrancar ──────────────────────────────────────────────
init();
